export interface ContextoVeredito {
  tarefa: string
  rodadas: number
  critica: boolean
  decisao: string
  criadoEm: string
  idVeredito?: string
}

const CABECALHO_VEREDITOS = [
  '# Vereditos',
  '',
  'Decisões do humano que encerram Impasses. Valem como diretriz incontestável para todos os Agentes.'
].join('\n')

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
    `## ${data} — ${ctx.tarefa}${etiquetaCritica}`,
    '',
    `- **Rodadas até o Impasse:** ${ctx.rodadas}`,
    `- **Registrado em:** ${ctx.criadoEm}`,
    '',
    ctx.decisao.trim()
  ]
  return linhas.join('\n')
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
