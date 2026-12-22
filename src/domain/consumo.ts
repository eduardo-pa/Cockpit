import type { NomeAgente } from './revisor'

export interface RegistroConsumo {
  id: string
  agente: NomeAgente
  projeto: string
  tokensEntrada: number
  tokensSaida: number
  tokensTotal: number
  estimativa: boolean
  criadoEm: string
}

export interface TotaisConsumo {
  entrada: number
  saida: number
  total: number
  chamadas: number
}

export interface ResumoAgenteConsumo {
  agente: NomeAgente
  estimativa: boolean
  hoje: TotaisConsumo
  semana: TotaisConsumo
}

export interface ResumoConsumo {
  porAgente: ResumoAgenteConsumo[]
  atualizadoEm: string
  /** Projeto da sessão ativa; `porAgente` continua somando todos os projetos. */
  projeto?: string
  porAgenteProjeto?: ResumoAgenteConsumo[]
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)

function zero(): TotaisConsumo {
  return { entrada: 0, saida: 0, total: 0, chamadas: 0 }
}

/**
 * Extrai estimativa de consumo de tokens das linhas `assistant` do JSONL do
 * Claude Code. Deduplica por `message.id` mantendo o maior total observado
 * para evitar contar duas vezes snapshots parciais da mesma resposta.
 */
export function extrairConsumoClaude(linhas: string[], projeto: string, agoraIso = new Date().toISOString()): RegistroConsumo[] {
  const porMensagem = new Map<string, RegistroConsumo>()

  for (const linha of linhas) {
    if (!linha.trim()) continue
    let reg: unknown
    try {
      reg = JSON.parse(linha)
    } catch {
      continue
    }
    if (!ehObjeto(reg) || reg['type'] !== 'assistant' || !ehObjeto(reg['message'])) continue
    const msg = reg['message']
    if (!ehObjeto(msg['usage'])) continue

    const msgId = typeof msg['id'] === 'string' && msg['id'].trim() ? msg['id'].trim() : undefined
    const uuid = typeof reg['uuid'] === 'string' && reg['uuid'].trim() ? reg['uuid'].trim() : undefined
    const idBase = msgId ?? uuid
    if (!idBase) continue

    const usage = msg['usage']
    const entrada =
      num(usage['input_tokens']) +
      num(usage['cache_creation_input_tokens']) +
      num(usage['cache_read_input_tokens'])
    const saida = num(usage['output_tokens'])
    const total = entrada + saida
    if (total === 0) continue

    const criadoEm = typeof reg['timestamp'] === 'string' && !Number.isNaN(Date.parse(reg['timestamp']))
      ? reg['timestamp']
      : agoraIso

    const registro: RegistroConsumo = {
      id: `claude:${idBase}`,
      agente: 'claude',
      projeto,
      tokensEntrada: entrada,
      tokensSaida: saida,
      tokensTotal: total,
      estimativa: true,
      criadoEm
    }

    const anterior = porMensagem.get(registro.id)
    if (!anterior || registro.tokensTotal >= anterior.tokensTotal) {
      porMensagem.set(registro.id, registro)
    }
  }

  return [...porMensagem.values()]
}

export interface LinhaAgregadaConsumo {
  agente: NomeAgente
  estimativa: boolean
  hojeEntrada: number
  hojeSaida: number
  hojeTotal: number
  hojeChamadas: number
  semanaEntrada: number
  semanaSaida: number
  semanaTotal: number
  semanaChamadas: number
}

/**
 * Monta o `ResumoConsumo` a partir de linhas já agregadas em SQL (S04),
 * garantindo presença dos 3 Agentes e marcando o Claude como estimativa.
 */
export function montarResumoConsumo(
  linhas: LinhaAgregadaConsumo[],
  agora = new Date(),
  doProjeto?: { projeto: string; linhas: LinhaAgregadaConsumo[] }
): ResumoConsumo {
  const agentes: NomeAgente[] = ['claude', 'agy', 'codex']
  const mapa = new Map<NomeAgente, ResumoAgenteConsumo>(
    agentes.map((agente) => [
      agente,
      {
        agente,
        estimativa: agente === 'claude',
        hoje: zero(),
        semana: zero()
      }
    ])
  )

  for (const l of linhas) {
    const alvo = mapa.get(l.agente)
    if (!alvo) continue
    if (l.estimativa) alvo.estimativa = true
    alvo.hoje.entrada += l.hojeEntrada
    alvo.hoje.saida += l.hojeSaida
    alvo.hoje.total += l.hojeTotal
    alvo.hoje.chamadas += l.hojeChamadas
    alvo.semana.entrada += l.semanaEntrada
    alvo.semana.saida += l.semanaSaida
    alvo.semana.total += l.semanaTotal
    alvo.semana.chamadas += l.semanaChamadas
  }

  return {
    porAgente: agentes.map((a) => mapa.get(a)!),
    atualizadoEm: agora.toISOString(),
    ...(doProjeto
      ? { projeto: doProjeto.projeto, porAgenteProjeto: montarResumoConsumo(doProjeto.linhas, agora).porAgente }
      : {})
  }
}

/** Data local do início da janela de 7 dias (hoje inclusive), resistente a horário de verão. */
export function inicioJanelaSeteDias(agora = new Date()): Date {
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 6)
}

/** Data local do início do dia atual. */
export function inicioDiaHoje(agora = new Date()): Date {
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
}

/**
 * Agrega consumo de tokens por Agente para hoje (dia local atual) e semana
 * (últimos 7 dias). O Claude é sempre marcado como estimativa.
 */
export function resumirConsumo(registros: RegistroConsumo[], agora = new Date()): ResumoConsumo {
  const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime()
  const inicioSemana = inicioJanelaSeteDias(agora).getTime()

  const agentes: NomeAgente[] = ['claude', 'agy', 'codex']
  const mapa = new Map<NomeAgente, ResumoAgenteConsumo>(
    agentes.map((agente) => [
      agente,
      {
        agente,
        estimativa: agente === 'claude',
        hoje: zero(),
        semana: zero()
      }
    ])
  )

  for (const r of registros) {
    const ms = Date.parse(r.criadoEm)
    if (Number.isNaN(ms) || ms < inicioSemana || ms > agora.getTime()) continue
    const alvo = mapa.get(r.agente)
    if (!alvo) continue
    if (r.estimativa) alvo.estimativa = true

    alvo.semana.entrada += r.tokensEntrada
    alvo.semana.saida += r.tokensSaida
    alvo.semana.total += r.tokensTotal
    alvo.semana.chamadas += 1

    if (ms >= inicioHoje) {
      alvo.hoje.entrada += r.tokensEntrada
      alvo.hoje.saida += r.tokensSaida
      alvo.hoje.total += r.tokensTotal
      alvo.hoje.chamadas += 1
    }
  }

  return {
    porAgente: agentes.map((a) => mapa.get(a)!),
    atualizadoEm: agora.toISOString()
  }
}
