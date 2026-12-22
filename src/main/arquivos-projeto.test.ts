import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lerArquivoProjeto, LIMITE_LEITURA_BYTES, listarEntradaPasta } from './arquivos-projeto'

describe('arquivos-projeto', () => {
  it('lista pastas antes de arquivos ignorando .git e node_modules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-arq-'))
    try {
      mkdirSync(join(dir, 'src'))
      mkdirSync(join(dir, '.git'))
      mkdirSync(join(dir, 'node_modules'))
      writeFileSync(join(dir, 'README.md'), '# oi', 'utf8')
      writeFileSync(join(dir, 'src', 'index.ts'), 'export {}', 'utf8')

      const raiz = listarEntradaPasta(dir)
      expect(raiz).toEqual([
        { nome: 'src', caminho: 'src', diretorio: true },
        { nome: 'README.md', caminho: 'README.md', diretorio: false }
      ])
      expect(listarEntradaPasta(dir, 'src')).toEqual([
        { nome: 'index.ts', caminho: 'src/index.ts', diretorio: false }
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('lê texto, detecta binário e bloqueia path traversal e caminho absoluto', () => {
    const pai = mkdtempSync(join(tmpdir(), 'cockpit-arq-pai-'))
    const projeto = join(pai, 'projeto')
    mkdirSync(projeto)
    writeFileSync(join(pai, 'segredo.txt'), 'nao-ler', 'utf8')
    writeFileSync(join(projeto, 'a.txt'), 'olá', 'utf8')
    writeFileSync(join(projeto, 'b.bin'), Buffer.from([1, 0, 2]))

    try {
      expect(lerArquivoProjeto(projeto, 'a.txt')).toEqual({
        caminho: 'a.txt',
        conteudo: 'olá',
        truncado: false,
        binario: false
      })
      expect(lerArquivoProjeto(projeto, 'b.bin').binario).toBe(true)
      writeFileSync(join(projeto, 'grande.txt'), 'a'.repeat(LIMITE_LEITURA_BYTES + 1000), 'utf8')
      const grande = lerArquivoProjeto(projeto, 'grande.txt')
      expect(grande.truncado).toBe(true)
      expect(grande.conteudo.length).toBe(LIMITE_LEITURA_BYTES)
      expect(() => lerArquivoProjeto(projeto, '../segredo.txt')).toThrow(/fora da pasta/)
      expect(() => lerArquivoProjeto(projeto, join(pai, 'segredo.txt'))).toThrow(/absoluto/)

      try {
        symlinkSync(join(pai, 'segredo.txt'), join(projeto, 'link.txt'), 'file')
        expect(() => lerArquivoProjeto(projeto, 'link.txt')).toThrow(/Link simbólico/)
      } catch (erro) {
        // Windows sem permissão de desenvolvedor pode recusar criar symlink.
        const code = (erro as NodeJS.ErrnoException).code
        if (code !== 'EPERM') throw erro
      }
    } finally {
      rmSync(pai, { recursive: true, force: true })
    }
  })
})
