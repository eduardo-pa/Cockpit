import { AGENTES } from './papeis'
import type { NomeAgente } from './revisor'
import type { Tarefa } from './rodadas'

export interface DesempenhoRevisor {
  agente: NomeAgente
  concluidas: number
  falhas: number
  /** Chamadas sem desfecho registrado: em andamento ou interrompidas. */
  semDesfecho: number
  /** Ausente quando nenhuma chamada concluída tem horários válidos. */
  tempo?: { mediaMs: number; chamadas: number }
  /** Ausente quando nenhum parecer informa uso; ausência não é zero. */
  tokens?: { total: number; chamadas: number; estimativa: boolean }
  /** Ausente quando não há parecer deste Agente. */
  bloqueantes?: { total: number; pareceres: number }
}

interface Acumulado {
  concluidas: number
  falhas: number
  semDesfecho: number
  duracoes: number[]
  tokens: number[]
  estimativa: boolean
  bloqueantes: number[]
}

const soma = (valores: number[]): number => valores.reduce((s, v) => s + v, 0)

/**
 * Compara as chamadas aos Revisores registradas nas Rodadas das Tarefas
 * recebidas. Quem chama deve passar o Histórico de um só projeto.
 */
export function compararRevisores(tarefas: Tarefa[]): DesempenhoRevisor[] {
  const porAgente = new Map<NomeAgente, Acumulado>()
  const de = (agente: NomeAgente): Acumulado => {
    let a = porAgente.get(agente)
    if (!a) {
      a = { concluidas: 0, falhas: 0, semDesfecho: 0, duracoes: [], tokens: [], estimativa: false, bloqueantes: [] }
      porAgente.set(agente, a)
    }
    return a
  }

  for (const rodada of tarefas.flatMap((t) => t.rodadas)) {
    if (rodada.execucoes) {
      for (const e of rodada.execucoes) {
        const a = de(e.revisor)
        if (e.estado === 'falhou') a.falhas += 1
        else if (e.estado === 'revisando') a.semDesfecho += 1
        else {
          a.concluidas += 1
          const ms = Date.parse(e.finalizadaEm ?? '') - Date.parse(e.iniciadaEm)
          if (Number.isFinite(ms) && ms >= 0) a.duracoes.push(ms)
        }
      }
    } else {
      // Histórico anterior a `execucoes`: há o desfecho, mas não a duração.
      for (const p of rodada.pareceres) de(p.revisor).concluidas += 1
      for (const f of rodada.falhas) if (f.revisor !== 'cockpit') de(f.revisor).falhas += 1
    }

    for (const p of rodada.pareceres) {
      const a = de(p.revisor)
      a.bloqueantes.push(p.bloqueantes.length)
      if (p.uso && Number.isFinite(p.uso.total) && p.uso.total >= 0) {
        a.tokens.push(p.uso.total)
        a.estimativa ||= p.uso.estimativa
      }
    }
  }

  return AGENTES.flatMap((agente) => {
    const a = porAgente.get(agente)
    if (!a) return []
    return [
      {
        agente,
        concluidas: a.concluidas,
        falhas: a.falhas,
        semDesfecho: a.semDesfecho,
        ...(a.duracoes.length ? { tempo: { mediaMs: soma(a.duracoes) / a.duracoes.length, chamadas: a.duracoes.length } } : {}),
        ...(a.tokens.length ? { tokens: { total: soma(a.tokens), chamadas: a.tokens.length, estimativa: a.estimativa } } : {}),
        ...(a.bloqueantes.length ? { bloqueantes: { total: soma(a.bloqueantes), pareceres: a.bloqueantes.length } } : {})
      }
    ]
  })
}
