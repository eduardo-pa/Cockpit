export interface ContextoVeredito {
  tarefa: string
  rodadas: number
  critica: boolean
  decisao: string
  criadoEm: string
}

const CABECALHO_VEREDITOS = [
  '# Vereditos',
  '',
  'Decisões do humano que encerram Impasses. Valem como diretriz incontestável para todos os Agentes.'
].join('\n')

/** Formata um novo Veredito em Markdown legível e append-only para `docs/vereditos.md`. */
export function formatarEntradaVeredito(ctx: ContextoVeredito): string {
  const data = ctx.criadoEm.slice(0, 10)
  const etiquetaCritica = ctx.critica ? ' (Tarefa crítica)' : ''
  return [
    `## ${data} — ${ctx.tarefa}${etiquetaCritica}`,
    '',
    `- **Rodadas até o Impasse:** ${ctx.rodadas}`,
    `- **Registrado em:** ${ctx.criadoEm}`,
    '',
    ctx.decisao.trim()
  ].join('\n')
}

/** Acrescenta um Veredito preservando o conteúdo anterior (normaliza quebras de linha finais). */
export function acrescentarVeredito(conteudoAtual: string, ctx: ContextoVeredito): string {
  const entrada = formatarEntradaVeredito(ctx)
  const base = conteudoAtual.trim() ? conteudoAtual.trimEnd() : CABECALHO_VEREDITOS
  return `${base}\n\n${entrada}\n`
}
