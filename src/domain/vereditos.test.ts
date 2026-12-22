import { describe, expect, it } from 'vitest'
import { acrescentarVeredito, contemVeredito, formatarEntradaVeredito } from './vereditos'

describe('vereditos', () => {
  it('cria cabeçalho quando o arquivo ainda está vazio', () => {
    const out = acrescentarVeredito('', {
      tarefa: 'Escolha de banco',
      rodadas: 2,
      critica: true,
      decisao: 'Usar SQLite nativo.',
      criadoEm: '2026-12-22T03:00:00.000Z'
    })
    expect(out).toContain('# Vereditos')
    expect(out).toContain('## 2026-12-22 — Escolha de banco (Tarefa crítica)')
    expect(out).toContain('Rodadas até o Impasse:** 2')
    expect(out).toContain('Usar SQLite nativo.')
  })

  it('preserva entradas anteriores ao acrescentar novo Veredito', () => {
    const primeiro = acrescentarVeredito('', {
      tarefa: 'T1',
      rodadas: 2,
      critica: false,
      decisao: 'Decisão 1',
      criadoEm: '2026-12-20T10:00:00.000Z'
    })
    const segundo = acrescentarVeredito(primeiro, {
      tarefa: 'T2',
      rodadas: 2,
      critica: false,
      decisao: 'Decisão 2',
      criadoEm: '2026-12-21T10:00:00.000Z'
    })
    expect(segundo).toContain('Decisão 1')
    expect(segundo).toContain('Decisão 2')
    expect(segundo.indexOf('Decisão 1')).toBeLessThan(segundo.indexOf('Decisão 2'))
  })

  it('omite etiqueta quando não é Tarefa crítica', () => {
    const texto = formatarEntradaVeredito({
      tarefa: 'Ajuste CSS',
      rodadas: 2,
      critica: false,
      decisao: 'Manter tema escuro',
      criadoEm: '2026-12-22T00:00:00.000Z'
    })
    expect(texto).toContain('## 2026-12-22 — Ajuste CSS')
    expect(texto).not.toContain('Tarefa crítica')
  })

  it('evita duplicar Veredito com o mesmo idVeredito', () => {
    const ctx = {
      tarefa: 'T',
      rodadas: 2,
      critica: false,
      decisao: 'Seguir X',
      criadoEm: '2026-12-22T00:00:00.000Z',
      idVeredito: 't1:r2'
    }
    const primeiro = acrescentarVeredito('', ctx)
    expect(contemVeredito(primeiro, 't1:r2')).toBe(true)
    const segundo = acrescentarVeredito(primeiro, ctx)
    expect(segundo).toBe(primeiro)
  })
})
