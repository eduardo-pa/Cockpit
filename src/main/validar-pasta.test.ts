import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validarPastaProjeto } from './validar-pasta'

describe('validarPastaProjeto (S06)', () => {
  it('aceita diretório real e rejeita arquivo, inexistente e vazio', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-pasta-'))
    const arquivo = join(dir, 'arq.txt')
    writeFileSync(arquivo, 'x', 'utf8')
    try {
      expect(validarPastaProjeto(dir)).toEqual({ ok: true, caminho: dir })
      expect(validarPastaProjeto(arquivo).ok).toBe(false)
      expect(validarPastaProjeto(join(dir, 'nao-existe')).ok).toBe(false)
      expect(validarPastaProjeto('   ').ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('torna absolutos os caminhos relativos, inclusive `D:pasta` e `\\pasta`', () => {
    const cwd = process.cwd()
    const unidade = cwd.slice(0, 2)
    for (const [entrada, esperado] of [
      ['.', cwd],
      ['src', join(cwd, 'src')],
      [`${unidade}src`, join(cwd, 'src')],
      [join(cwd, 'src').slice(2), join(cwd, 'src')]
    ] as const) {
      expect(validarPastaProjeto(entrada)).toEqual({ ok: true, caminho: esperado })
    }
  })

  it('não reescreve caminho já completo, usado como chave', () => {
    const comBarras = `${process.cwd().replaceAll('\\', '/')}/src/`
    expect(validarPastaProjeto(comBarras)).toEqual({ ok: true, caminho: comBarras })
  })
})
