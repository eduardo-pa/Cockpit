export interface OpcoesPromptConstrutor {
  pastaProjeto: string
  nomeServidorMcp?: string
  /** Enquanto os Revisores automáticos não estiverem ligados, avisa o Construtor. */
  modoProvaPonte?: boolean
}

/**
 * Gera o texto anexado ao prompt de sistema do Construtor (Claude Code)
 * para alinhá-lo ao fluxo de Rodadas, Acordo, Impasse e Veredito do Cockpit.
 */
export function construirPromptConstrutor({
  pastaProjeto,
  nomeServidorMcp = 'cockpit',
  modoProvaPonte = false
}: OpcoesPromptConstrutor): string {
  const ferramenta = `mcp__${nomeServidorMcp}__pedir_revisao`
  const trechoRevisao = modoProvaPonte
    ? [
        `5. Revisão: a ferramenta MCP \`${ferramenta}\` está em modo de prova da ponte (ainda não executa Revisores automáticos nem calcula \`git diff\`). Ao chamá-la, ela apenas confirma a comunicação com o Cockpit.`
      ]
    : [
        `5. Revisão: chame a ferramenta MCP \`${ferramenta}\` informando \`tarefa\`, \`resumo_mudanca\` e, quando aplicável, \`tarefa_critica\` e \`argumentos_construtor\`.`,
        '   - Não envie o diff na mão: o Cockpit calcula o `git diff` real diretamente do repositório.',
        '   - Se houver Bloqueantes, corrija-os, rode os testes de novo e chame `pedir_revisao` para a próxima Rodada.',
        '   - Em caso de Impasse, a ferramenta pode aguardar vários minutos pelo Veredito do humano; não cancele nem contorne essa espera.',
        '   - O Veredito do humano é diretriz incontestável: siga-o integralmente.'
      ]

  return [
    '# Fluxo de trabalho do Cockpit',
    '',
    `Você atua como Construtor no projeto em: ${pastaProjeto}`,
    'O humano acompanha tudo pelo Cockpit e arbitra qualquer Impasse.',
    '',
    'Siga esta ordem em cada tarefa:',
    '1. Plano: apresente um plano curto e objetivo antes de editar arquivos.',
    '2. Confirmação do humano: aguarde o humano confirmar o plano.',
    '3. Construção: implemente a mudança respeitando AGENTS.md, GLOSSARY.md e os ADRs.',
    '4. Testes: rode a verificação de tipos e os testes automatizados antes de pedir revisão.',
    ...trechoRevisao,
    '6. Commit: só faça commit depois de alcançar Acordo (ou seguir o Veredito do humano).',
    '',
    'Se o Revisor falhar ou a revisão não puder ser concluída, pare e peça confirmação explícita do humano antes de prosseguir.'
  ].join('\n')
}
