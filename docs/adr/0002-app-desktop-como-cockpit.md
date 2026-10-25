# App desktop como cockpit em volta do Claude Code interativo

O produto é um app desktop, mas ele não comanda o Claude: embute o terminal interativo do Claude Code, onde o humano digita, e mostra ao lado as revisões, o quadro de Impasse, o consumo de limites e o histórico. O Claude pede revisões por um servidor MCP local exposto pelo app; o app nunca digita no terminal do Claude. Assim o uso continua interativo e fica no limite do plano Pro, sem consumir o crédito de US$20/mês do Agent SDK (ver ADR 0001).

## Opções consideradas

- **App que conduz o Claude via `claude -p`**: experiência mais "produto", rejeitado por consumir o crédito do Agent SDK.
- **App com chave de API da Anthropic**: rejeitado pelo custo por uso, além das assinaturas.
- **Só uma skill do Claude Code, sem app**: rejeitado porque o humano quer uma interface própria.
