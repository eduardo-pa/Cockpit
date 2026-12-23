import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { PAPEIS_PADRAO } from '../domain/papeis'
import { abrirRepositorioSqlite } from './repositorio'

describe('papéis no repositório', () => {
  it('preserva o Revisor local ao reabrir a pasta e não substitui configuração inválida pelo padrão', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-local-'))
    const caminho = join(dir, 'c.sqlite')
    const repo = abrirRepositorioSqlite(caminho)
    const banco = new DatabaseSync(caminho)
    try {
      const local = { ...PAPEIS_PADRAO, revisorSecundario: 'local', modeloLocal: 'codigo' } as const
      repo.salvarPapeis('E:/Projeto', local)
      expect(repo.lerPapeis('e:\\projeto\\')).toEqual(local)
      repo.salvarPapeis('e:/projeto', { ...local, modeloLocal: 'outro' })
      expect(repo.lerPapeis('E:/Projeto')?.modeloLocal).toBe('outro')
      expect(repo.lerPapeis('E:/Projeto2')).toEqual(PAPEIS_PADRAO)
      for (const invalido of ['{', JSON.stringify({ ...local, modeloLocal: '' })]) {
        banco.prepare('UPDATE papeis SET dados_json = ?').run(invalido)
        expect(repo.lerPapeis('E:/Projeto')).toBeUndefined()
      }
    } finally {
      banco.close()
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('usa o padrão, persiste por projeto e recusa papéis inválidos', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-papeis-'))
    const caminho = join(dir, 'c.sqlite')
    let repo = abrirRepositorioSqlite(caminho)
    try {
      expect(repo.lerPapeis('A')).toEqual(PAPEIS_PADRAO)
      const novo = { construtor: 'codex', revisorPrincipal: 'agy', revisorSecundario: 'claude', sempreAmbos: true } as const
      repo.salvarPapeis('A', novo)
      expect(() => repo.salvarPapeis('A', { ...novo, revisorSecundario: 'codex' })).toThrow()
      repo.fechar()
      repo = abrirRepositorioSqlite(caminho)
      expect(repo.lerPapeis('A')).toEqual(novo)
      expect(repo.lerPapeis('B')).toEqual(PAPEIS_PADRAO)
    } finally {
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
