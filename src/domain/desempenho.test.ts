import { describe, expect, it } from 'vitest'
import { compararRevisores } from './desempenho'
import type { ParecerRevisor } from './revisor'
import type { ExecucaoRevisor, Rodada, Tarefa } from './rodadas'

const parecer = (bloqueantes: number, total?: number): ParecerRevisor => ({
  revisor: 'codex',
  semBloqueantes: bloqueantes === 0,
  resumo: 'ok',
  bloqueantes: Array.from({ length: bloqueantes }, () => ({ titulo: 't', detalhe: 'd' })),
  sugestoes: [],
  ...(total === undefined ? {} : { uso: { entrada: total, saida: 0, total, estimativa: false } })
})

const execucao = (estado: ExecucaoRevisor['estado'], segundos?: number): ExecucaoRevisor => ({
  revisor: 'codex',
  estado,
  iniciadaEm: '2026-12-01T10:00:00.000Z',
  ...(segundos === undefined ? {} : { finalizadaEm: new Date(Date.UTC(2026, 11, 1, 10, 0, segundos)).toISOString() })
})

const tarefa = (...rodadas: Partial<Rodada>[]): Tarefa =>
  ({ id: 't', rodadas: rodadas.map((r) => ({ pareceres: [], falhas: [], ...r })) }) as Tarefa

describe('compararRevisores', () => {
  it('sem chamadas não lista Agentes', () => {
    expect(compararRevisores([])).toEqual([])
    expect(compararRevisores([tarefa({ falhas: [{ revisor: 'cockpit', mensagem: 'x' }] })])).toEqual([])
  })

  it('agrega chamadas, tempo só das concluídas, tokens e Bloqueantes', () => {
    const [codex] = compararRevisores([
      tarefa(
        { execucoes: [execucao('concluida', 10)], pareceres: [parecer(2, 100)] },
        { execucoes: [execucao('concluida', 30)], pareceres: [parecer(0)] }
      ),
      tarefa({ execucoes: [execucao('falhou', 50)] }, { execucoes: [execucao('revisando')] })
    ])
    expect(codex).toEqual({
      agente: 'codex',
      concluidas: 2,
      falhas: 1,
      semDesfecho: 1,
      tempo: { mediaMs: 20_000, chamadas: 2 },
      tokens: { total: 100, chamadas: 1, estimativa: false },
      bloqueantes: { total: 2, pareceres: 2 }
    })
  })

  it('dados ausentes ficam ausentes, não zero', () => {
    const [codex] = compararRevisores([tarefa({ execucoes: [execucao('falhou')] })])
    expect(codex).toEqual({ agente: 'codex', concluidas: 0, falhas: 1, semDesfecho: 0 })
  })

  it('conta o histórico sem execucoes, sem inventar duração', () => {
    const [codex, agy] = compararRevisores([
      tarefa({ pareceres: [parecer(1)], falhas: [{ revisor: 'agy', mensagem: 'x' }] })
    ])
    expect(codex).toMatchObject({ concluidas: 1, falhas: 0, bloqueantes: { total: 1, pareceres: 1 } })
    expect(codex!.tempo).toBeUndefined()
    expect(codex!.tokens).toBeUndefined()
    expect(agy).toEqual({ agente: 'agy', concluidas: 0, falhas: 1, semDesfecho: 0 })
  })
})
