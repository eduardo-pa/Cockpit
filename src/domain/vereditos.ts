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
    const porRodada = t.rodadas.flatMap((r) => (r.veredito ? [r.veredito] : []))
    // Histórico antigo guarda o Veredito só na Tarefa.
    const vereditos = porRodada.length === 0 && t.veredito ? [t.veredito] : porRodada
    for (const veredito of vereditos) itens.push({ titulo: t.titulo, veredito })
  }
  if (itens.length === 0) return undefined
  return itens
    .sort((a, b) => a.veredito.emitidoEm.localeCompare(b.veredito.emitidoEm))
    .map(({ titulo, veredito }) =>
      [
        `### ${veredito.emitidoEm.slice(0, 10)} — ${titulo}`,
        ...(veredito.tipo ? [`Tipo: ${ROTULO_TIPO[veredito.tipo]}`] : []),
        veredito.decisao.trim()
      ].join('\n')
    )
    .join('\n\n')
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
