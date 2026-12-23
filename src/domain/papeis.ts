import type { AgenteCli, NomeAgente, NomeConstrutor } from './revisor'

export type FuncaoAgente = 'construtor' | 'revisorPrincipal' | 'revisorSecundario'

export interface Papeis {
  construtor: NomeConstrutor
  revisorPrincipal: NomeAgente
  revisorSecundario: NomeAgente
  /** Trata toda Tarefa como crítica: os dois Revisores atuam em toda Rodada. */
  sempreAmbos: boolean
  /** Configurar o Agente local não o atribui a nenhum Papel. */
  modeloLocal?: string
  /** Agente fora dos três Papéis que o humano habilitou para substituir a falha de um Revisor (ADR 0006). */
  reserva?: NomeAgente
}

export const AGENTES_CLI: readonly AgenteCli[] = ['claude', 'codex', 'agy']
export const AGENTES: readonly NomeAgente[] = [...AGENTES_CLI, 'local']

export const ROTULO_AGENTE: Record<NomeAgente, string> = {
  claude: 'Claude Code',
  codex: 'GPT (Codex)',
  agy: 'Gemini (agy)',
  local: 'Agente local'
}

/** Quem aparece em falhas e pareceres: um Agente ou o próprio Cockpit. */
export const ROTULO_PARTICIPANTE: Record<NomeAgente | 'cockpit', string> = { ...ROTULO_AGENTE, cockpit: 'Cockpit' }

export const ROTULO_FUNCAO: Record<FuncaoAgente, string> = {
  construtor: 'Construtor interativo',
  revisorPrincipal: 'Revisor principal',
  revisorSecundario: 'Revisor secundário (Tarefa crítica e Impasse)'
}

export const PAPEIS_PADRAO: Papeis = {
  construtor: 'claude',
  revisorPrincipal: 'codex',
  revisorSecundario: 'agy',
  sempreAmbos: false
}

const CHAVES = ['construtor', 'revisorPrincipal', 'revisorSecundario', 'sempreAmbos']

export function modeloLocalValido(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:@+/-]{0,199}$/.test(valor) && !valor.includes('://')
}

/** Validação estrita para qualquer valor vindo do renderer ou do disco. */
export function validarPapeis(valor: unknown): Papeis | undefined {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return undefined
  if (Object.getPrototypeOf(valor) !== Object.prototype) return undefined
  const v = valor as Record<string, unknown>
  const chaves = Object.keys(v)
  const configurado = chaves.includes('modeloLocal')
  const comReserva = chaves.includes('reserva')
  if (chaves.length !== CHAVES.length + Number(configurado) + Number(comReserva)) return undefined
  if (!CHAVES.every((c) => chaves.includes(c))) return undefined
  const agente = (x: unknown): x is NomeAgente => typeof x === 'string' && (AGENTES as readonly string[]).includes(x)
  const { construtor, revisorPrincipal, revisorSecundario, sempreAmbos, modeloLocal, reserva } = v
  if (!agente(construtor) || !agente(revisorPrincipal) || !agente(revisorSecundario)) return undefined
  if (typeof sempreAmbos !== 'boolean') return undefined
  if (new Set([construtor, revisorPrincipal, revisorSecundario]).size !== 3) return undefined
  const papeis = { construtor, revisorPrincipal, revisorSecundario, sempreAmbos }
  if (configurado) {
    if (!modeloLocalValido(modeloLocal)) return undefined
    if (!comReserva) return { ...papeis, modeloLocal }
    const livre = agente(reserva) && ![construtor, revisorPrincipal, revisorSecundario].includes(reserva)
    return livre ? { ...papeis, modeloLocal, reserva } : undefined
  }
  if (comReserva || [construtor, revisorPrincipal, revisorSecundario].includes('local')) return undefined
  return papeis
}

export function mesmosPapeis(a: Papeis, b: Papeis): boolean {
  return (
    a.construtor === b.construtor &&
    a.revisorPrincipal === b.revisorPrincipal &&
    a.revisorSecundario === b.revisorSecundario &&
    a.sempreAmbos === b.sempreAmbos &&
    a.modeloLocal === b.modeloLocal &&
    a.reserva === b.reserva
  )
}

/** O único Agente que pode ser reserva: o que sobra dos três Papéis, com o Agente local configurado. */
export function agenteLivre(papeis: Papeis): NomeAgente | undefined {
  if (!modeloLocalValido(papeis.modeloLocal)) return undefined
  const ocupados = [papeis.construtor, papeis.revisorPrincipal, papeis.revisorSecundario]
  return AGENTES.find((a) => !ocupados.includes(a))
}

/** O Agente local só é oferecido depois de configurado (ou onde já está). */
export function opcoesPapel(papeis: Papeis, funcao: FuncaoAgente): readonly NomeAgente[] {
  return papeis[funcao] === 'local' || modeloLocalValido(papeis.modeloLocal) ? AGENTES : AGENTES_CLI
}

export function atribuirPapel(papeis: Papeis, funcao: FuncaoAgente, agente: NomeAgente): Papeis {
  const anterior = papeis[funcao]
  if (anterior === agente || !opcoesPapel(papeis, funcao).includes(agente)) return papeis
  const novo: Papeis = { ...papeis, [funcao]: agente }
  // O Agente reserva que assume um Papel deixa de ser reserva; a nova escolha é sempre do humano.
  if (novo.reserva === agente) delete novo.reserva
  for (const f of ['construtor', 'revisorPrincipal', 'revisorSecundario'] as const) {
    if (f !== funcao && papeis[f] === agente) return { ...novo, [f]: anterior }
  }
  return novo
}
