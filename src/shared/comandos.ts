export interface Comando {
  /** Sem a barra: `model`, `engineering:code-review`. */
  nome: string
  descricao: string
  origem: 'nativo' | 'skill' | 'comando' | 'plugin'
  /** Abre um menu ou tela no terminal: a gaveta precisa abrir para o humano responder. */
  interativo: boolean
}

/** Comandos nativos do Claude Code mais usados. Os interativos abrem menus no terminal. */
export const COMANDOS_NATIVOS: Comando[] = (
  [
    ['add-dir', 'Adiciona outra pasta de trabalho', false],
    ['agents', 'Gerencia subagentes', true],
    ['clear', 'Limpa a conversa e começa uma sessão nova', false],
    ['compact', 'Resume a conversa para liberar contexto', false],
    ['config', 'Abre as configurações', true],
    ['context', 'Mostra o uso da janela de contexto', false],
    ['cost', 'Mostra o custo e a duração da sessão', false],
    ['doctor', 'Verifica a instalação do Claude Code', true],
    ['exit', 'Encerra o Claude Code', false],
    ['export', 'Exporta a conversa', true],
    ['help', 'Ajuda e lista de comandos', true],
    ['hooks', 'Gerencia hooks', true],
    ['init', 'Cria um CLAUDE.md para o projeto', false],
    ['login', 'Entra com outra conta', true],
    ['logout', 'Sai da conta', true],
    ['mcp', 'Gerencia servidores MCP', true],
    ['memory', 'Edita os arquivos de memória', true],
    ['model', 'Troca o modelo', true],
    ['permissions', 'Gerencia permissões', true],
    ['plugin', 'Gerencia plugins', true],
    ['resume', 'Retoma uma conversa anterior', true],
    ['rewind', 'Volta a conversa ou o código a um ponto anterior', true],
    ['status', 'Mostra conta, modelo e conexões', true],
    ['usage', 'Mostra o uso do plano', true]
  ] as const
).map(([nome, descricao, interativo]) => ({ nome, descricao, origem: 'nativo', interativo }))

/** Lê `name` e `description` do frontmatter YAML simples de um SKILL.md ou comando .md. */
export function lerFrontmatter(conteudo: string): { name?: string; description?: string } {
  const bloco = conteudo.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]
  if (!bloco) return {}
  const campo = (chave: string): string | undefined => {
    const linha = bloco.match(new RegExp(`^${chave}:[ \\t]*(.*)$`, 'm'))?.[1]?.trim()
    if (!linha || linha === '|' || linha === '>') {
      // Valor em bloco: primeira linha indentada seguinte.
      return bloco.match(new RegExp(`^${chave}:[^\\n]*\\n[ \\t]+(.+)$`, 'm'))?.[1]?.trim()
    }
    return linha.replace(/^(['"])(.*)\1$/, '$2')
  }
  return { name: campo('name'), description: campo('description') }
}

/** Filtra para o menu: primeiro quem começa com o termo, depois quem contém. */
export function filtrarComandos(comandos: Comando[], termo: string): Comando[] {
  const t = termo.toLowerCase()
  const comeca = comandos.filter((c) => c.nome.toLowerCase().startsWith(t))
  const contem = comandos.filter((c) => !c.nome.toLowerCase().startsWith(t) && c.nome.toLowerCase().includes(t))
  return [...comeca, ...contem]
}
