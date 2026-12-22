export type NomeAgente = 'claude' | 'agy' | 'codex'
export type NomeRevisor = 'agy' | 'codex'

export interface Achado {
  titulo: string
  detalhe: string
  arquivo?: string
  linha?: number
}

export interface UsoTokens {
  entrada: number
  saida: number
  total: number
  estimativa: boolean
}

export interface ParecerRevisor {
  revisor: NomeRevisor
  semBloqueantes: boolean
  resumo: string
  bloqueantes: Achado[]
  sugestoes: Achado[]
  uso?: UsoTokens
}

export interface EntradaRevisao {
  tarefa: string
  resumoMudanca: string
  diff: string
  diffTruncado?: boolean
  agentsMd?: string
  vereditosMd?: string
  argumentosConstrutor?: string
  rodada?: number
}

export interface OpcoesChamadaRevisor {
  pastaProjeto: string
  timeoutMs?: number
  sinal?: AbortSignal
}

export interface RevisorPort {
  readonly nome: NomeRevisor
  revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor>
}

export class ErroRespostaRevisor extends Error {
  readonly revisor: NomeRevisor

  constructor(revisor: NomeRevisor, mensagem: string) {
    super(`Resposta inválida do Revisor ${revisor}: ${mensagem}`)
    this.name = 'ErroRespostaRevisor'
    this.revisor = revisor
  }
}

export const SCHEMA_PARECER_REVISOR = {
  type: 'object',
  properties: {
    semBloqueantes: {
      type: 'boolean',
      description: 'true somente quando a lista bloqueantes estiver vazia.'
    },
    resumo: {
      type: 'string',
      description: 'Resumo objetivo do parecer técnico sobre a mudança.'
    },
    bloqueantes: {
      type: 'array',
      description: 'Problemas que impedem o Acordo (bugs, segurança, requisitos ou ADRs quebrados).',
      items: {
        type: 'object',
        properties: {
          titulo: { type: 'string' },
          detalhe: { type: 'string' },
          arquivo: { type: 'string' },
          linha: { type: 'integer' }
        },
        required: ['titulo', 'detalhe'],
        additionalProperties: false
      }
    },
    sugestoes: {
      type: 'array',
      description: 'Melhorias que não impedem o Acordo.',
      items: {
        type: 'object',
        properties: {
          titulo: { type: 'string' },
          detalhe: { type: 'string' },
          arquivo: { type: 'string' },
          linha: { type: 'integer' }
        },
        required: ['titulo', 'detalhe'],
        additionalProperties: false
      }
    }
  },
  required: ['semBloqueantes', 'resumo', 'bloqueantes', 'sugestoes'],
  additionalProperties: false
} as const

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const numeroNaoNegativo = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)

export function montarPromptRevisao(entrada: EntradaRevisao): string {
  const avisoDiff = entrada.diffTruncado
    ? 'ATENÇÃO: o diff abaixo está TRUNCADO ou com arquivos grandes omitidos. Não assuma que partes ausentes estão corretas; aponte a lacuna caso impeça validar a mudança.'
    : 'Todo o diff real calculado pelo Cockpit está incluído abaixo.'
  const secoes: string[] = [
    'Você é um Revisor independente do projeto Cockpit.',
    `NÃO execute comandos de shell nem modifique arquivos; ${avisoDiff}`,
    'Devolva EXCLUSIVAMENTE um objeto JSON conforme o schema pedido (`semBloqueantes`, `resumo`, `bloqueantes`, `sugestoes`).',
    'Classifique como `bloqueantes` apenas bugs reais, falhas de segurança, requisitos/ADRs quebrados ou lacunas graves de teste.',
    'Classifique melhorias não impeditivas como `sugestoes`.',
    'Se houver qualquer item em `bloqueantes`, `semBloqueantes` DEVE ser `false`.',
    '',
    `## Tarefa${entrada.rodada ? ` (Rodada ${entrada.rodada})` : ''}`,
    entrada.tarefa,
    '',
    '## Resumo do Construtor',
    entrada.resumoMudanca
  ]

  if (entrada.argumentosConstrutor?.trim()) {
    secoes.push('', '## Argumentos do Construtor', entrada.argumentosConstrutor.trim())
  }

  if (entrada.agentsMd?.trim()) {
    secoes.push('', '## AGENTS.md do projeto', entrada.agentsMd.trim())
  }

  if (entrada.vereditosMd?.trim()) {
    secoes.push('', '## Vereditos anteriores (diretrizes incontestáveis do humano)', entrada.vereditosMd.trim())
  }

  secoes.push('', '## Diff real do repositório', '```diff', entrada.diff, '```')
  return secoes.join('\n')
}

function extrairJson(bruto: string): string {
  const aparado = bruto.trim()
  const bloco = aparado.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  if (bloco) return bloco.trim()
  return aparado
}

function normalizarAchados(valor: unknown, campo: string, revisor: NomeRevisor): Achado[] {
  if (!Array.isArray(valor)) {
    throw new ErroRespostaRevisor(revisor, `campo "${campo}" precisa ser uma lista`)
  }
  return valor.map((item, idx) => {
    if (!ehObjeto(item)) {
      throw new ErroRespostaRevisor(revisor, `item ${idx} de "${campo}" não é um objeto`)
    }
    const titulo = item['titulo']
    const detalhe = item['detalhe']
    if (typeof titulo !== 'string' || !titulo.trim() || typeof detalhe !== 'string' || !detalhe.trim()) {
      throw new ErroRespostaRevisor(revisor, `item ${idx} de "${campo}" precisa ter "titulo" e "detalhe"`)
    }
    const arquivo = typeof item['arquivo'] === 'string' && item['arquivo'].trim() ? item['arquivo'].trim() : undefined
    const linha =
      typeof item['linha'] === 'number' && Number.isInteger(item['linha']) && item['linha'] > 0
        ? item['linha']
        : undefined
    return {
      titulo: titulo.trim(),
      detalhe: detalhe.trim(),
      ...(arquivo ? { arquivo } : {}),
      ...(linha !== undefined ? { linha } : {})
    }
  })
}

export function parsearParecerRevisor(revisor: NomeRevisor, texto: string, uso?: UsoTokens): ParecerRevisor {
  const limpo = extrairJson(texto)
  if (!limpo) throw new ErroRespostaRevisor(revisor, 'texto vazio')

  let parsed: unknown
  try {
    parsed = JSON.parse(limpo)
  } catch {
    throw new ErroRespostaRevisor(revisor, 'não foi possível interpretar JSON')
  }
  if (!ehObjeto(parsed)) {
    throw new ErroRespostaRevisor(revisor, 'JSON precisa ser um objeto')
  }

  const resumo = parsed['resumo']
  if (typeof resumo !== 'string' || !resumo.trim()) {
    throw new ErroRespostaRevisor(revisor, 'campo "resumo" ausente ou vazio')
  }

  if (typeof parsed['semBloqueantes'] !== 'boolean') {
    throw new ErroRespostaRevisor(revisor, 'campo "semBloqueantes" precisa ser booleano')
  }

  const bloqueantes = normalizarAchados(parsed['bloqueantes'], 'bloqueantes', revisor)
  const sugestoes = normalizarAchados(parsed['sugestoes'], 'sugestoes', revisor)

  // Invariante de segurança: qualquer Bloqueante impede Acordo mesmo se o JSON vier contraditório.
  const semBloqueantes = bloqueantes.length === 0 && parsed['semBloqueantes'] === true

  return {
    revisor,
    semBloqueantes,
    resumo: resumo.trim(),
    bloqueantes,
    sugestoes,
    ...(uso ? { uso } : {})
  }
}

export function parsearSaidaCodexJsonl(stdout: string): { texto: string; uso?: UsoTokens } {
  let textoFinal = ''
  let entrada = 0
  let saida = 0
  let temUso = false

  for (const linha of stdout.split(/\r?\n/)) {
    const aparada = linha.trim()
    if (!aparada) continue
    let evento: unknown
    try {
      evento = JSON.parse(aparada)
    } catch {
      continue
    }
    if (!ehObjeto(evento)) continue

    if (evento['type'] === 'error') {
      const msg = typeof evento['message'] === 'string' ? evento['message'] : 'falha informada pelo Codex'
      throw new ErroRespostaRevisor('codex', msg)
    }

    if (evento['type'] === 'item.completed' && ehObjeto(evento['item'])) {
      const item = evento['item']
      if (item['type'] === 'agent_message' && typeof item['text'] === 'string') {
        textoFinal = item['text']
      }
    }

    if (evento['type'] === 'turn.completed' && ehObjeto(evento['usage'])) {
      const u = evento['usage']
      entrada += numeroNaoNegativo(u['input_tokens'])
      saida += numeroNaoNegativo(u['output_tokens'])
      temUso = true
    }
  }

  if (!textoFinal.trim()) {
    throw new ErroRespostaRevisor('codex', 'saída JSONL não contém agent_message final')
  }

  return {
    texto: textoFinal,
    ...(temUso ? { uso: { entrada, saida, total: entrada + saida, estimativa: false } } : {})
  }
}

export function parsearSaidaAgyJson(stdout: string): { texto: string; uso?: UsoTokens } {
  // O CLI do agy pode imprimir avisos (`warning: ...`) antes ou depois do JSON.
  const candidatos = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') && l.endsWith('}'))

  let envelope: Record<string, unknown> | undefined
  for (let i = candidatos.length - 1; i >= 0; i--) {
    try {
      const parsed: unknown = JSON.parse(candidatos[i]!)
      if (ehObjeto(parsed) && ('response' in parsed || 'status' in parsed)) {
        envelope = parsed
        break
      }
    } catch {
      continue
    }
  }

  if (!envelope) {
    // Fallback para JSON multilinha.
    const inicio = stdout.indexOf('{')
    const fim = stdout.lastIndexOf('}')
    if (inicio >= 0 && fim > inicio) {
      try {
        const parsed: unknown = JSON.parse(stdout.slice(inicio, fim + 1))
        if (ehObjeto(parsed) && ('response' in parsed || 'status' in parsed)) {
          envelope = parsed
        }
      } catch {
        // Tratado abaixo.
      }
    }
  }

  if (!envelope) {
    throw new ErroRespostaRevisor('agy', 'envelope JSON não encontrado na saída')
  }

  if (typeof envelope['status'] === 'string' && envelope['status'] !== 'SUCCESS') {
    throw new ErroRespostaRevisor('agy', `status inesperado: ${envelope['status']}`)
  }

  const response = envelope['response']
  if (typeof response !== 'string' || !response.trim()) {
    throw new ErroRespostaRevisor('agy', 'campo "response" ausente ou vazio')
  }

  let uso: UsoTokens | undefined
  if (ehObjeto(envelope['usage'])) {
    const u = envelope['usage']
    const entrada = numeroNaoNegativo(u['input_tokens'])
    const saida = numeroNaoNegativo(u['output_tokens'])
    const totalBruto = numeroNaoNegativo(u['total_tokens'])
    uso = {
      entrada,
      saida,
      total: totalBruto > 0 ? totalBruto : entrada + saida,
      estimativa: false
    }
  }

  return { texto: response, ...(uso ? { uso } : {}) }
}
