import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PAPEIS_PADRAO } from '../domain/papeis'
import { abrirRepositorioSqlite } from './repositorio'

describe('papéis no repositório', () => {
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
