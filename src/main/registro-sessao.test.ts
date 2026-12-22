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
    await new Promise((r) => setTimeout(r, 25))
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
      const ac = acompanharSessao(
        dir,
        'sessao-1',
        { aoReiniciar: vi.fn(), aoReceberLinhas: (linhas) => recebidas.push(...linhas) },
        { intervaloMs: 30 }
      )
      try {
        const completa = Buffer.from('{"texto":"ação"}\n', 'utf8')
        const idx = completa.indexOf(0xc3)
        expect(idx).toBeGreaterThan(-1)
        writeFileSync(arquivo, completa.subarray(0, idx + 1))
        await new Promise((r) => setTimeout(r, 80))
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
      const ac = acompanharSessao(
        dir,
        'sessao-2',
        {
          aoReiniciar: () => {
            reinicios++
            linhas = []
          },
          aoReceberLinhas: (novas) => linhas.push(...novas)
        },
        { intervaloMs: 30 }
      )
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

  it('segue apenas a sessão confirmada após /clear, ignorando paralela criada primeiro (B07)', async () => {
    await comPastaTemp(async (dir) => {
      const projeto = 'E:\\ProjetoTeste'
      writeFileSync(join(dir, 'orig.jsonl'), JSON.stringify({ cwd: projeto, type: 'user', message: { content: 'oi' } }) + '\n')
      let linhas: string[] = []
      const ac = acompanharSessao(
        dir,
        'orig',
        {
          aoReiniciar: () => {
            linhas = []
          },
          aoReceberLinhas: (novas) => linhas.push(...novas)
        },
        { pastaProjeto: projeto, intervaloMs: 30, assentamentoMs: 60, semConfirmacaoMs: 500 }
      )
      try {
        ac.reenviar()
        const token = ac.prepararTrocaSessao()
        ac.confirmarTrocaSessao(token)
        ac.registrarTextoEnviado('nova pergunta unica')

        // Sessão paralela criada primeiro, sem confirmação.
        writeFileSync(
          join(dir, 'paralela.jsonl'),
          JSON.stringify({ cwd: projeto, type: 'user', message: { content: 'outra coisa' } }) + '\n'
        )
        await new Promise((r) => setTimeout(r, 80))

        // Sessão correta contendo o texto enviado.
        writeFileSync(
          join(dir, 'correta.jsonl'),
          JSON.stringify({ cwd: projeto, type: 'user', message: { content: 'nova pergunta unica' } }) + '\n'
        )

        await esperar(() => ac.sessaoAtual() === 'correta')
        expect(linhas.join('\n')).toContain('nova pergunta unica')
      } finally {
        ac.parar()
      }
    })
  })

  it('sinaliza ambiguidade quando duas sessões ecoam o texto enviado e permite escolha humana (B07)', async () => {
    await comPastaTemp(async (dir) => {
      const projeto = 'E:\\ProjetoAmb'
      writeFileSync(join(dir, 'orig.jsonl'), '{"s":"orig"}\n')
      let ambiguidade: string[] = []
      const ac = acompanharSessao(
        dir,
        'orig',
        {
          aoReiniciar: () => {},
          aoReceberLinhas: () => {},
          aoSessaoAmbigua: (cands) => {
            ambiguidade = cands.map((c) => c.id)
          }
        },
        { pastaProjeto: projeto, intervaloMs: 30, assentamentoMs: 60 }
      )
      try {
        const token = ac.prepararTrocaSessao()
        ac.confirmarTrocaSessao(token)
        ac.registrarTextoEnviado('pergunta sintetica repetida')
        const eco = JSON.stringify({ cwd: projeto, type: 'user', message: { content: 'pergunta sintetica repetida' } }) + '\n'
        writeFileSync(join(dir, 'c1.jsonl'), eco)
        writeFileSync(join(dir, 'c2.jsonl'), eco)

        await esperar(() => ambiguidade.length === 2)
        expect(ac.sessaoAtual()).toBe('orig')
        expect(ac.escolherSessao('c2')).toBe(true)
        expect(ac.sessaoAtual()).toBe('c2')
      } finally {
        ac.parar()
      }
    })
  })

  it('não adota sessão paralela só pelo marcador /clear: pede escolha humana e aceita o eco correto depois (R06)', async () => {
    await comPastaTemp(async (dir) => {
      const projeto = 'E:\\ProjetoClearDuplo'
      const marcador = JSON.stringify({ cwd: projeto, type: 'user', message: { content: '<command-name>/clear</command-name>' } }) + '\n'
      writeFileSync(join(dir, 'orig.jsonl'), '{"s":"orig"}\n')
      const avisos: { id: string; confirmado: boolean }[][] = []
      const ac = acompanharSessao(
        dir,
        'orig',
        {
          aoReiniciar: () => {},
          aoReceberLinhas: () => {},
          aoSessaoAmbigua: (cands) => avisos.push(cands.map((c) => ({ id: c.id, confirmado: c.confirmado })))
        },
        { pastaProjeto: projeto, intervaloMs: 30, assentamentoMs: 40, semConfirmacaoMs: 120 }
      )
      try {
        const token = ac.prepararTrocaSessao()
        ac.confirmarTrocaSessao(token)
        ac.registrarTextoEnviado('segunda pergunta sintetica')

        // Paralela com marcador genérico, criada antes da sessão correta: não pode ser adotada.
        writeFileSync(join(dir, 'paralela.jsonl'), marcador)
        await new Promise((r) => setTimeout(r, 90))
        expect(ac.sessaoAtual()).toBe('orig')

        // Sem eco após o tempo limite, o humano decide, vendo que nenhuma está confirmada.
        await esperar(() => avisos.length === 1)
        expect(avisos[0]).toEqual([{ id: 'paralela', confirmado: false }])
        expect(ac.sessaoAtual()).toBe('orig')

        // Chega a sessão com o eco inequívoco: é a única confirmada e é adotada.
        writeFileSync(
          join(dir, 'correta.jsonl'),
          marcador + JSON.stringify({ cwd: projeto, type: 'user', message: { content: 'segunda pergunta sintetica' } }) + '\n'
        )
        await esperar(() => ac.sessaoAtual() === 'correta')
      } finally {
        ac.parar()
      }
    })
  })

  it('atualiza a lista de candidatos, sem repetir aviso idêntico, e reexibe após reenviar() (R06)', async () => {
    await comPastaTemp(async (dir) => {
      const projeto = 'E:\\ProjetoRecarga'
      const marcador = JSON.stringify({ cwd: projeto, type: 'user', message: { content: '<command-name>/clear</command-name>' } }) + '\n'
      writeFileSync(join(dir, 'orig.jsonl'), '{"s":"orig"}\n')
      const avisos: string[][] = []
      const ac = acompanharSessao(
        dir,
        'orig',
        {
          aoReiniciar: () => {},
          aoReceberLinhas: () => {},
          aoSessaoAmbigua: (cands) => avisos.push(cands.map((c) => c.id).sort())
        },
        { pastaProjeto: projeto, intervaloMs: 25, semConfirmacaoMs: 60 }
      )
      try {
        ac.confirmarTrocaSessao(ac.prepararTrocaSessao())
        writeFileSync(join(dir, 'c1.jsonl'), marcador)
        writeFileSync(join(dir, 'c2.jsonl'), marcador)
        await esperar(() => avisos.length === 1)
        expect(avisos[0]).toEqual(['c1', 'c2'])

        writeFileSync(join(dir, 'c3.jsonl'), marcador)
        await esperar(() => avisos.length === 2)
        expect(avisos[1]).toEqual(['c1', 'c2', 'c3'])

        await new Promise((r) => setTimeout(r, 120))
        expect(avisos).toHaveLength(2)

        ac.reenviar()
        expect(avisos).toHaveLength(3)
        expect(avisos[2]).toEqual(['c1', 'c2', 'c3'])
        expect(ac.escolherSessao('c3')).toBe(true)
        expect(ac.sessaoAtual()).toBe('c3')
      } finally {
        ac.parar()
      }
    })
  })

  it('não troca quando o envio de /clear é cancelado e avisa na expiração (B07)', async () => {
    await comPastaTemp(async (dir) => {
      const projeto = 'E:\\ProjetoCancel'
      writeFileSync(join(dir, 'orig.jsonl'), '{"s":"orig"}\n')
      let expirou = false
      const ac = acompanharSessao(
        dir,
        'orig',
        {
          aoReiniciar: () => {},
          aoReceberLinhas: () => {},
          aoTrocaExpirada: () => {
            expirou = true
          }
        },
        { pastaProjeto: projeto, intervaloMs: 25, assentamentoMs: 40, expiracaoMs: 120 }
      )
      try {
        const t1 = ac.prepararTrocaSessao()
        ac.cancelarTrocaSessao(t1)
        writeFileSync(
          join(dir, 'nova.jsonl'),
          JSON.stringify({ cwd: projeto, type: 'user', message: { content: '<command-name>/clear</command-name>' } }) + '\n'
        )
        await new Promise((r) => setTimeout(r, 150))
        expect(ac.sessaoAtual()).toBe('orig')

        const t2 = ac.prepararTrocaSessao()
        ac.confirmarTrocaSessao(t2)
        await esperar(() => expirou)
        expect(expirou).toBe(true)
      } finally {
        ac.parar()
      }
    })
  })

  it('retém e reentrega linhas sem duplicar quando o callback falha uma vez (S02)', async () => {
    await comPastaTemp(async (dir) => {
      writeFileSync(join(dir, 's.jsonl'), '{"n":1}\n')
      let falhar = true
      const recebidas: string[] = []
      const ac = acompanharSessao(
        dir,
        's',
        {
          aoReiniciar: () => {},
          aoReceberLinhas: (l) => {
            if (falhar) {
              falhar = false
              throw new Error('falha transitória')
            }
            recebidas.push(...l)
          }
        },
        { intervaloMs: 30 }
      )
      try {
        ac.reenviar()
        expect(recebidas).toEqual([])
        await esperar(() => recebidas.length === 1)
        expect(recebidas).toEqual(['{"n":1}'])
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

  it('entrega histórico com centenas de milhares de linhas sem estourar a pilha (R06)', () => {
    comPastaTemp((dir) => {
      const total = 300_000
      writeFileSync(join(dir, 'enorme.jsonl'), '{}\n'.repeat(total), 'utf8')
      let recebidas = 0
      let maiorLote = 0
      const ac = acompanharSessao(dir, 'enorme', {
        aoReiniciar: () => {
          recebidas = 0
        },
        aoReceberLinhas: (novas) => {
          recebidas += novas.length
          maiorLote = Math.max(maiorLote, novas.length)
        }
      })
      try {
        ac.reenviar()
        expect(recebidas).toBe(total)
        expect(maiorLote).toBeLessThanOrEqual(1000)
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

  it('retoma histórico de 160 mil linhas a partir do lote que falhou', async () => {
    await comPastaTemp(async (dir) => {
      writeFileSync(join(dir, 'longo.jsonl'), '{}\n'.repeat(160_000))
      let total = 0
      let tentativa = 0
      const ac = acompanharSessao(dir, 'longo', {
        aoReiniciar: () => { total = 0 },
        aoReceberLinhas: (linhas) => {
          expect(linhas.length).toBeLessThanOrEqual(65_536)
          if (++tentativa === 2) throw new Error('falha transitória')
          total += linhas.length
        }
      }, { intervaloMs: 25 })
      try {
        ac.reenviar()
        await esperar(() => total === 160_000)
        expect(tentativa).toBeGreaterThan(2)
      } finally {
        ac.parar()
      }
    })
  })
})
