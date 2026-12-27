import type { Tarefa, TipoVeredito, Veredito } from './rodadas'

const ROTULO_TIPO: Record<TipoVeredito, string> = {
  aprovar: 'Aprovou o código',
  mudar: 'Exigiu mudanças'
}

export interface ContextoVeredito {
  tipo?: TipoVeredito
  tarefa: string
  rodadas: number
  critica: boolean
  decisao: string
  criadoEm: string
  idVeredito?: string
}

const LIMITE_VEREDITOS_CHARS = 12_000

const CABECALHO_VEREDITOS = [
  '# Vereditos',
  '',
  'Decisões do humano que encerram Impasses. Valem como diretriz incontestável para todos os Agentes.'
].join('\n')

/** O título vem do Construtor: em uma linha só, não consegue abrir seções próprias. */
const tituloEmLinha = (titulo: string): string => titulo.replace(/\s+/g, ' ').trim().slice(0, 200)

function marcadorVeredito(idVeredito: string): string {
  return `<!-- veredito:${idVeredito} -->`
}

export function contemVeredito(conteudoAtual: string, idVeredito: string): boolean {
  return conteudoAtual.includes(marcadorVeredito(idVeredito))
}

/** Formata um novo Veredito em Markdown legível e append-only para `docs/vereditos.md`. */
export function formatarEntradaVeredito(ctx: ContextoVeredito): string {
  const data = ctx.criadoEm.slice(0, 10)
  const etiquetaCritica = ctx.critica ? ' (Tarefa crítica)' : ''
  const linhas = [
    ...(ctx.idVeredito ? [marcadorVeredito(ctx.idVeredito)] : []),
    `## ${data} — ${tituloEmLinha(ctx.tarefa)}${etiquetaCritica}`,
    '',
    `- **Rodadas até o Impasse:** ${ctx.rodadas}`,
    `- **Registrado em:** ${ctx.criadoEm}`,
    ...(ctx.tipo ? [`- **Tipo:** ${ROTULO_TIPO[ctx.tipo]}`] : []),
    '',
    ctx.decisao.trim()
  ]
  return linhas.join('\n')
}

/** Vereditos guardados pelo Cockpit, do mais antigo ao mais novo, para os Revisores (ADR 0009). */
export function formatarVereditosAnteriores(tarefas: Tarefa[]): string | undefined {
  const itens: { titulo: string; veredito: Veredito }[] = []
  for (const t of tarefas) {
    // Uma aprovação cuja Rodada foi invalidada não vale para o código que veio depois.
    const porRodada = t.rodadas.flatMap((r) => (r.veredito && !(r.status === 'invalidada' && r.veredito.tipo === 'aprovar') ? [r.veredito] : []))
    // Histórico antigo guarda o Veredito só na Tarefa.
    const vereditos = !t.rodadas.some((r) => r.veredito) && t.veredito ? [t.veredito] : porRodada
    for (const veredito of vereditos) itens.push({ titulo: t.titulo, veredito })
  }
  if (itens.length === 0) return undefined
  const textos = itens
    .sort((a, b) => a.veredito.emitidoEm.localeCompare(b.veredito.emitidoEm))
    .map(({ titulo, veredito }) =>
      [
        `### ${veredito.emitidoEm.slice(0, 10)}`,
        // Citado: no prompt, só o que está fora de citação vem do humano.
        `> Tarefa: ${tituloEmLinha(titulo)}`,
        ...(veredito.tipo ? [`Tipo: ${ROTULO_TIPO[veredito.tipo]}`] : []),
        veredito.decisao.trim()
      ].join('\n')
    )
  // Os mais novos têm prioridade: o prompt não pode crescer sem limite.
  let primeiro = textos.length - 1
  for (let soma = textos[primeiro]!.length; primeiro > 0; primeiro--) {
    soma += textos[primeiro - 1]!.length
    if (soma > LIMITE_VEREDITOS_CHARS) break
  }
  const aviso = primeiro > 0 ? [`(${primeiro} Veredito(s) mais antigo(s) omitido(s) por tamanho.)`] : []
  return [...aviso, ...textos.slice(primeiro)].join('\n\n')
}

/**
 * Acrescenta um Veredito preservando o conteúdo anterior (normaliza quebras de
 * linha finais). Se `idVeredito` já estiver presente, não duplica.
 */
export function acrescentarVeredito(conteudoAtual: string, ctx: ContextoVeredito): string {
  if (ctx.idVeredito && contemVeredito(conteudoAtual, ctx.idVeredito)) {
    return conteudoAtual
  }
  const entrada = formatarEntradaVeredito(ctx)
  const base = conteudoAtual.trim() ? conteudoAtual.trimEnd() : CABECALHO_VEREDITOS
  return `${base}\n\n${entrada}\n`
}
