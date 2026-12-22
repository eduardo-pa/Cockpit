import type { NomeAgente } from './revisor'

export type FuncaoAgente = 'construtor' | 'revisorPrincipal' | 'revisorSecundario'

export interface Papeis {
  construtor: NomeAgente
  revisorPrincipal: NomeAgente
  revisorSecundario: NomeAgente
  /** Trata toda Tarefa como crítica: os dois Revisores atuam em toda Rodada. */
  sempreAmbos: boolean
}

export const AGENTES: readonly NomeAgente[] = ['claude', 'codex', 'agy']

export const ROTULO_AGENTE: Record<NomeAgente, string> = {
  claude: 'Claude Code',
  codex: 'GPT (Codex)',
  agy: 'Gemini (agy)'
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

/** Validação estrita para qualquer valor vindo do renderer ou do disco: só aceita permutações exatas. */
export function validarPapeis(valor: unknown): Papeis | undefined {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return undefined
  if (Object.getPrototypeOf(valor) !== Object.prototype) return undefined
  const v = valor as Record<string, unknown>
  const chaves = Object.keys(v)
  if (chaves.length !== CHAVES.length || !CHAVES.every((c) => chaves.includes(c))) return undefined
  const agente = (x: unknown): x is NomeAgente => typeof x === 'string' && (AGENTES as readonly string[]).includes(x)
  const { construtor, revisorPrincipal, revisorSecundario, sempreAmbos } = v
  if (!agente(construtor) || !agente(revisorPrincipal) || !agente(revisorSecundario)) return undefined
  if (typeof sempreAmbos !== 'boolean') return undefined
  if (new Set([construtor, revisorPrincipal, revisorSecundario]).size !== 3) return undefined
  return { construtor, revisorPrincipal, revisorSecundario, sempreAmbos }
}

export function mesmosPapeis(a: Papeis, b: Papeis): boolean {
  return (
    a.construtor === b.construtor &&
    a.revisorPrincipal === b.revisorPrincipal &&
    a.revisorSecundario === b.revisorSecundario &&
    a.sempreAmbos === b.sempreAmbos
  )
}

/** Atribui o Agente à função e troca com quem a tinha, mantendo sempre uma permutação válida. */
export function atribuirPapel(papeis: Papeis, funcao: FuncaoAgente, agente: NomeAgente): Papeis {
  const anterior = papeis[funcao]
  if (anterior === agente) return papeis
  const novo: Papeis = { ...papeis, [funcao]: agente }
  for (const f of ['construtor', 'revisorPrincipal', 'revisorSecundario'] as const) {
    if (f !== funcao && papeis[f] === agente) novo[f] = anterior
  }
  return novo
}
