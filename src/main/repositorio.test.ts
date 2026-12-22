import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Tarefa } from '../domain/rodadas'
import { abrirRepositorioSqlite } from './repositorio'

describe('abrirRepositorioSqlite', () => {
  it('salva, atualiza e lista Tarefas ordenadas por atualização', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-db-'))
    const repo = abrirRepositorioSqlite(join(dir, 'cockpit.sqlite'))
    try {
      const t1: Tarefa = {
        id: 't1',
        titulo: 'Primeira',
        critica: false,
        estado: 'em_andamento',
        rodadas: [],
        criadaEm: '2026-12-20T10:00:00Z',
        atualizadaEm: '2026-12-20T10:00:00Z'
      }
      const t2: Tarefa = {
        id: 't2',
        titulo: 'Segunda',
        critica: true,
        estado: 'acordo',
        rodadas: [],
        criadaEm: '2026-12-21T10:00:00Z',
        atualizadaEm: '2026-12-21T10:00:00Z'
      }
      repo.salvarTarefa('E:\\GQD', t1)
      repo.salvarTarefa('E:\\GQD', t2)
      repo.salvarTarefa('E:\\Outro', { ...t1, id: 't3', titulo: 'Outro projeto' })

      expect(repo.listarTarefas('E:\\GQD').map((t) => t.id)).toEqual(['t2', 't1'])

      repo.salvarTarefa('E:\\GQD', { ...t1, estado: 'acordo', atualizadaEm: '2026-12-22T10:00:00Z' })
      expect(repo.listarTarefas('E:\\GQD').map((t) => t.id)).toEqual(['t1', 't2'])
      expect(repo.listarTarefas('E:\\GQD')[0]?.estado).toBe('acordo')
    } finally {
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('deduplica consumos pelo id mantendo o maior total', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-db-'))
    const repo = abrirRepositorioSqlite(join(dir, 'cockpit.sqlite'))
    try {
      repo.registrarConsumo({
        id: 'claude:m1',
        agente: 'claude',
        projeto: 'E:\\GQD',
        tokensEntrada: 100,
        tokensSaida: 10,
        tokensTotal: 110,
        estimativa: true,
        criadoEm: '2026-12-22T10:00:00Z'
      })
      repo.registrarConsumo({
        id: 'claude:m1',
        agente: 'claude',
        projeto: 'E:\\GQD',
        tokensEntrada: 150,
        tokensSaida: 40,
        tokensTotal: 190,
        estimativa: true,
        criadoEm: '2026-12-22T10:00:01Z'
      })
      // Valor menor não deve sobrescrever o maior.
      repo.registrarConsumo({
        id: 'claude:m1',
        agente: 'claude',
        projeto: 'E:\\GQD',
        tokensEntrada: 10,
        tokensSaida: 1,
        tokensTotal: 11,
        estimativa: true,
        criadoEm: '2026-12-22T10:00:02Z'
      })

      const lista = repo.listarConsumos('2026-12-22T00:00:00Z')
      expect(lista).toHaveLength(1)
      expect(lista[0]?.tokensTotal).toBe(190)
    } finally {
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
