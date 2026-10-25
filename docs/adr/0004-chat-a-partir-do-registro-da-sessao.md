# Chat no estilo Hermes montado a partir do registro da sessão

O centro do Cockpit é um chat no estilo Hermes Desktop (mensagens, ferramentas em cartões, prévia lado a lado, navegador de arquivos), mas o Claude continua rodando no terminal interativo (ADR 0002). O chat é desenhado a partir do registro que o próprio Claude Code grava enquanto trabalha (`~/.claude/projects/<pasta>/<sessão>.jsonl`). A caixa de texto do chat repassa à sessão interativa o que o humano escreveu, e o terminal fica numa gaveta para permissões, menus e slash commands. Assim, a experiência é de chat sem os eventos estruturados do Agent SDK, que consumiriam o crédito de US$20/mês.

## Opções consideradas

- **Chat via Agent SDK / `claude -p` com stream-json**: eventos estruturados e permissões em botões, mas reverte os ADRs 0001 e 0002 pelo custo.
- **Fork do Hermes Desktop (MIT)**: interface pronta, mas o Hermes só usa o Claude com créditos extras do plano Max, e traria uma base de código grande de terceiros.
- **Layout Hermes em volta do terminal, sem chat**: risco zero, mas não entrega a experiência de chat que o humano quer.

## Consequências

- O formato do registro é interno do Claude Code e pode mudar sem aviso: o parser fica isolado, tolera tipos desconhecidos e tem testes com amostras reais.
- O humano precisa abrir a gaveta do terminal para responder a pedidos de permissão e menus interativos.
