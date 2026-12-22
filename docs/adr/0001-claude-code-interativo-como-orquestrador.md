# Claude Code interativo como orquestrador, outros agentes via CLI

O orquestrador não é um programa próprio (o handoff v1 previa AutoGen + LiteLLM + CustomTkinter). É uma sessão interativa do Claude Code, que atua como Construtor e chama os outros Agentes (Antigravity CLI, Codex CLI) pelo terminal para revisar. Motivo: desde 15/jun/2026, `claude -p` e o Agent SDK no plano Pro consomem um crédito separado de US$20/mês, enquanto o uso interativo fica no limite do plano. Além disso, o humano já está na sessão, então o Veredito acontece ali mesmo, sem precisar de interface própria.

## Opções consideradas

- **Orquestrador Python externo chamando `claude -p`**: rejeitado por esgotar o crédito do Agent SDK e exigir interface própria.
- **AutoGen GroupChat com APIs de modelos**: rejeitado porque orquestra modelos, não agentes, e joga fora as ferramentas que os CLIs já trazem.

## Consequências

- O Claude fica fixo no papel de Construtor (é quem conduz a sessão); os outros Agentes só podem ser Revisores. _(Restrição substituída pelo ADR 0005.)_
- Rodar sem supervisão (ex: tarefas agendadas) voltaria a consumir o crédito do Agent SDK.
