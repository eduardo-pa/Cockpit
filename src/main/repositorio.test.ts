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

  it('agrega por pasta sem misturar projetos, sem duplicados nem futuros', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-db-'))
    const repo = abrirRepositorioSqlite(join(dir, 'cockpit.sqlite'))
    try {
      const base = {
        agente: 'codex' as const,
        tokensEntrada: 10,
        tokensSaida: 5,
        tokensTotal: 15,
        estimativa: false,
        criadoEm: '2026-12-22T10:00:00.000Z'
      }
      repo.registrarConsumos([
        { ...base, id: 'a', projeto: 'E:\\Área\\App' },
        { ...base, id: 'a', projeto: 'E:\\Área\\App' },
        { ...base, id: 'b', projeto: 'e:/área/app/', criadoEm: '2026-12-19T10:00:00.000Z' },
        { ...base, id: 'c', projeto: 'E:\\Área\\App2' },
        { ...base, id: 'd', projeto: 'E:\\Área\\App\\sub' },
        { ...base, id: 'e', projeto: 'E:\\Área\\App', criadoEm: '2026-12-23T10:00:00.000Z' },
        { ...base, id: 'f', projeto: 'E:\\Área\\App', criadoEm: '2026-12-01T10:00:00.000Z' }
      ])
      const periodo = ['2026-12-22T00:00:00.000Z', '2026-12-16T00:00:00.000Z', '2026-12-22T12:00:00.000Z'] as const

      expect(repo.agregarConsumo(...periodo, 'E:\\Área\\App')[0]).toMatchObject({
        hojeChamadas: 1,
        hojeTotal: 15,
        semanaChamadas: 2,
        semanaTotal: 30
      })
      expect(repo.agregarConsumo(...periodo)[0]).toMatchObject({ hojeChamadas: 3, semanaChamadas: 4 })
      expect(repo.agregarConsumo(...periodo, 'E:\\Vazio')).toEqual([])
    } finally {
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('grava 10.000 consumos em transação e agrega em SQL abaixo de 1s (S04)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cockpit-db-perf-'))
    const repo = abrirRepositorioSqlite(join(dir, 'cockpit.sqlite'))
    try {
      const lote = Array.from({ length: 10_000 }, (_, i) => ({
        id: `agy:${i}`,
        agente: 'agy' as const,
        projeto: 'E:\\GQD',
        tokensEntrada: 10,
        tokensSaida: 5,
        tokensTotal: 15,
        estimativa: false,
        criadoEm: i < 4_000 ? '2026-12-22T12:00:00.000Z' : '2026-12-19T12:00:00.000Z'
      }))
      repo.registrarConsumos(lote)

      const t0 = performance.now()
      const agg = repo.agregarConsumo('2026-12-22T00:00:00.000Z', '2026-12-16T00:00:00.000Z')
      const duracao = performance.now() - t0

      expect(duracao).toBeLessThan(1000)
      expect(agg).toHaveLength(1)
      expect(agg[0]).toMatchObject({
        agente: 'agy',
        hojeChamadas: 4000,
        hojeTotal: 60_000,
        semanaChamadas: 10_000,
        semanaTotal: 150_000
      })
    } finally {
      repo.fechar()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
