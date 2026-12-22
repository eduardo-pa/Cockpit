# Papéis configuráveis por projeto (substitui a restrição do ADR 0001)

Status: proposto. Substitui apenas a consequência "o Claude fica fixo no papel de Construtor" do ADR 0001; o restante do 0001 e todo o ADR 0002 seguem valendo.

Cada projeto escolhe qual Agente (Claude Code, GPT via Codex, Gemini via agy) assume cada função: Construtor interativo, Revisor principal e Revisor secundário (Tarefa crítica e Impasse). São as 6 permutações dos três Agentes, mais a opção "sempre chamar ambos os Revisores" (toda Tarefa passa a ser crítica). A escolha fica no SQLite local, por projeto, e trocar de papéis reinicia a sessão do projeto, com aviso explícito, sem trocar enquanto houver Rodada ou Impasse em andamento.

**Padrão**: Claude constrói, Codex é o Revisor principal e Gemini (agy) é o secundário. Isto muda o padrão anterior do código, em que o agy era o Revisor principal e o Codex o secundário; projetos sem escolha gravada passam a usar o novo padrão.

## Motivo

O ADR 0001 fixou o Claude como Construtor porque a mudança de cobrança anunciada para 15/jun/2026 faria `claude -p` e o Agent SDK consumirem um crédito separado do plano. Essa mudança está suspensa, conforme a página de suporte da Anthropic: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan. Sem a restrição de custo, o Claude também pode ser Revisor e os outros Agentes podem conduzir a sessão.

## Comportamento por Construtor

- **Claude Code**: igual ao de hoje (terminal na gaveta, chat do registro JSONL, MCP `pedir_revisao`, revisão automática).
- **Codex ou agy**: o CLI interativo abre no terminal, em destaque. Não há chat nem servidor MCP. O humano pede a revisão manualmente (título e resumo) sobre o diff do git; o Cockpit mostra o retorno completo e o humano o copia e cola no Construtor. Histórico, Impasse e Veredito funcionam como antes.
- A revisão manual também existe com o Claude como Construtor.

## ADR 0002 intacto

O Cockpit nunca digita no terminal em nome do humano. Com Codex/agy o retorno da revisão só é copiado pelo próprio humano; o canal de envio do chat não existe nessas sessões.

## Limites de cobrança e de uso

- A suspensão vale para o uso do Claude descrito na página citada. Se a cobrança voltar, o Claude como Revisor (execução não interativa) voltaria a consumir o crédito do Agent SDK; o padrão (Claude só Construtor) não é afetado.
- Codex usa a conta ChatGPT e agy usa a conta Google/Gemini. Ver uso ou limite nesses CLIs não prova que a conta está em plano pago nem que não há cobrança extra: cada provedor define seus limites e consumo adicional.
- O contador de tokens do Cockpit soma o que cada CLI informa (ou estima) nas revisões. Ele não é saldo, cota nem fatura; consumo extra deve ser conferido no próprio provedor.
- A autenticação e o modelo de cada Agente vêm de `src/main/assinaturas`; falha de login permite tentar de novo ou reconfigurar os papéis.

## Consequências

- Trocar papéis reinicia a sessão: o terminal e o chat atuais do projeto são encerrados (o histórico de Tarefas e Vereditos permanece).
- Com Codex ou agy como Construtor perde-se o chat e a revisão automática pelo MCP; no lugar entra a revisão manual com copiar e colar.
