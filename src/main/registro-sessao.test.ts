import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { acompanharSessao, pastaDoRegistro, separarLinhas } from './registro-sessao'

function comPastaTemp(fn: (dir: string) => Promise<void> | void): Promise<void> | void {
  const dir = mkdtempSync(join(tmpdir(), 'cockpit-registro-'))
  const limpar = (): void => rmSync(dir, { recursive: true, force: true })
  try {
    const resultado = fn(dir)
    if (resultado instanceof Promise) return resultado.finally(limpar)
    limpar()
  } catch (erro) {
    limpar()
    throw erro
  }
}

async function esperar(condicao: () => boolean, limiteMs = 3000): Promise<void> {
  const inicio = Date.now()
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error('Tempo esgotado aguardando condição')
    await new Promise((r) => setTimeout(r, 40))
  }
}

describe('pastaDoRegistro', () => {
  it('troca todo caractere não alfanumérico por hífen, como o Claude Code', () => {
    expect(pastaDoRegistro('C:\\Users\\x', 'E:\\GQD')).toBe(join('C:\\Users\\x', '.claude', 'projects', 'E--GQD'))
    expect(pastaDoRegistro('C:\\Users\\x', 'E:\\meu projeto\\app_1')).toBe(
      join('C:\\Users\\x', '.claude', 'projects', 'E--meu-projeto-app-1')
    )
  })
})

describe('separarLinhas', () => {
  it('guarda a linha incompleta para a próxima leitura', () => {
    const a = separarLinhas('', '{"a":1}\n{"b":')
    expect(a).toEqual({ linhas: ['{"a":1}'], resto: '{"b":' })
    const b = separarLinhas(a.resto, '2}\n')
    expect(b).toEqual({ linhas: ['{"b":2}'], resto: '' })
  })
})

describe('acompanharSessao', () => {
  it('lê incrementalmente incluindo caractere UTF-8 dividido entre duas escritas', async () => {
    await comPastaTemp(async (dir) => {
      const arquivo = join(dir, 'sessao-1.jsonl')
      const recebidas: string[] = []
      const aoReiniciar = vi.fn()
      const ac = acompanharSessao(dir, 'sessao-1', {
        aoReiniciar,
        aoReceberLinhas: (linhas) => recebidas.push(...linhas)
      })
      try {
        // Divide o caractere "ç" (0xC3 0xA7) entre dois writes.
        const completa = Buffer.from('{"texto":"ação"}\n', 'utf8')
        const idx = completa.indexOf(0xc3)
        expect(idx).toBeGreaterThan(-1)
        writeFileSync(arquivo, completa.subarray(0, idx + 1))
        await new Promise((r) => setTimeout(r, 150))
        appendFileSync(arquivo, completa.subarray(idx + 1))

        await esperar(() => recebidas.length === 1)
        expect(recebidas).toEqual(['{"texto":"ação"}'])
      } finally {
        ac.parar()
      }
    })
  })

  it('reinicia e relê o arquivo inteiro em truncamento e em reenviar()', async () => {
    await comPastaTemp(async (dir) => {
      const arquivo = join(dir, 'sessao-2.jsonl')
      writeFileSync(arquivo, '{"n":1}\n{"n":2}\n')
      let linhas: string[] = []
      let reinicios = 0
      const ac = acompanharSessao(dir, 'sessao-2', {
        aoReiniciar: () => {
          reinicios++
          linhas = []
        },
        aoReceberLinhas: (novas) => linhas.push(...novas)
      })
      try {
        ac.reenviar()
        expect(reinicios).toBe(1)
        expect(linhas).toEqual(['{"n":1}', '{"n":2}'])

        writeFileSync(arquivo, '{"n":3}\n')
        await esperar(() => reinicios >= 2 && linhas.includes('{"n":3}'))
        expect(linhas).toEqual(['{"n":3}'])

        ac.reenviar()
        expect(linhas).toEqual(['{"n":3}'])
      } finally {
        ac.parar()
      }
    })
  })

  it('não troca para outra sessão da mesma pasta sem autorização', async () => {
    await comPastaTemp(async (dir) => {
      const propria = join(dir, 'sessao-a.jsonl')
      writeFileSync(propria, '{"s":"a"}\n')
      const linhas: string[] = []
      let reinicios = 0
      const ac = acompanharSessao(dir, 'sessao-a', {
        aoReiniciar: () => {
          reinicios++
          linhas.length = 0
        },
        aoReceberLinhas: (novas) => linhas.push(...novas)
      })
      try {
        ac.reenviar()
        expect(linhas).toEqual(['{"s":"a"}'])

        writeFileSync(join(dir, 'outra-janela.jsonl'), '{"s":"outra"}\n')
        await new Promise((r) => setTimeout(r, 250))
        expect(reinicios).toBe(1)
        expect(linhas).toEqual(['{"s":"a"}'])
      } finally {
        ac.parar()
      }
    })
  })

  it('troca para novo arquivo .jsonl apenas após permitirTrocaSessao() e trava nele', async () => {
    await comPastaTemp(async (dir) => {
      const primeira = join(dir, 'sessao-a.jsonl')
      writeFileSync(primeira, '{"s":"a"}\n')
      let linhas: string[] = []
      let reinicios = 0
      const ac = acompanharSessao(dir, 'sessao-a', {
        aoReiniciar: () => {
          reinicios++
          linhas = []
        },
        aoReceberLinhas: (novas) => linhas.push(...novas)
      })
      try {
        ac.reenviar()
        expect(linhas).toEqual(['{"s":"a"}'])

        ac.permitirTrocaSessao()
        await new Promise((r) => setTimeout(r, 80))
        writeFileSync(join(dir, 'sessao-b.jsonl'), '{"s":"b"}\n')
        await esperar(() => reinicios >= 2 && linhas.includes('{"s":"b"}'))
        expect(linhas).toEqual(['{"s":"b"}'])

        // Uma terceira sessão sem novo /clear não deve sequestrar o chat.
        writeFileSync(join(dir, 'sessao-c.jsonl'), '{"s":"c"}\n')
        await new Promise((r) => setTimeout(r, 250))
        expect(reinicios).toBe(2)
        expect(linhas).toEqual(['{"s":"b"}'])
      } finally {
        ac.parar()
      }
    })
  })

  it('lê arquivos maiores que 64 KiB em blocos sem perder linhas', () => {
    comPastaTemp((dir) => {
      const arquivo = join(dir, 'sessao-grande.jsonl')
      const esperado = Array.from({ length: 1200 }, (_, i) => JSON.stringify({ i, texto: 'x'.repeat(80) }))
      writeFileSync(arquivo, esperado.join('\n') + '\n', 'utf8')
      const recebidas: string[] = []
      const ac = acompanharSessao(dir, 'sessao-grande', {
        aoReiniciar: () => {
          recebidas.length = 0
        },
        aoReceberLinhas: (novas) => recebidas.push(...novas)
      })
      try {
        ac.reenviar()
        expect(recebidas).toEqual(esperado)
      } finally {
        ac.parar()
      }
    })
  })

  it('torna parar() idempotente mesmo quando a pasta não existe', () => {
    const inexistente = join(tmpdir(), `cockpit-nao-existe-${Date.now()}`)
    const ac = acompanharSessao(inexistente, 's', {
      aoReiniciar: () => {},
      aoReceberLinhas: () => {}
    })
    expect(() => ac.reenviar()).not.toThrow()
    expect(() => ac.parar()).not.toThrow()
    expect(() => ac.parar()).not.toThrow()
  })
})
