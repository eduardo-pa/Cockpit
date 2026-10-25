# Plano de construção — Cockpit v1

Ordem pensada para atacar primeiro o que pode derrubar o desenho (ADRs 0001–0004). Cada etapa termina com um critério verificável; se um spike falhar, paramos e revisamos o ADR correspondente antes de seguir.

## Etapa 0 — Pré-requisitos

- **Claude Code CLI instalado por você** (o Cockpit embute o `claude`; hoje ele não está no PATH). Instalações globais feitas por mim ficam presas no meu sandbox, então globais são sempre com você.
- `git init` em `E:\GQD`, `.gitignore`, `AGENTS.md` com os padrões do próprio projeto.
- Scaffold Electron + TypeScript + Vite, Vitest para testes.

**Pronto quando:** `npm run dev` abre uma janela vazia.

## Etapa 1 — Spike: terminal do Claude embutido (maior risco)

- xterm.js no renderer + node-pty (ConPTY) no processo principal rodando `claude` na pasta do projeto.
- Risco conhecido: node-pty é nativo; no Windows pode exigir Build Tools. Tentar primeiro um fork com binários prontos.

**Pronto quando:** dentro do Cockpit dá para fazer login, usar slash commands, Ctrl+C, colar texto, redimensionar a janela e ver cores/acentos corretos, com a mesma sensação do terminal normal.

## Etapa 2 — Spike: chat a partir do registro da sessão (ADR 0004)

- Renderer migra para React; o terminal vira uma gaveta recolhível.
- O Cockpit inicia o `claude` com `--session-id <uuid>` próprio, para saber exatamente qual `~/.claude/projects/<pasta>/<uuid>.jsonl` acompanhar.
- Leitor no processo principal acompanha o arquivo enquanto ele cresce; parser puro converte cada linha em eventos de chat (mensagem do humano, texto, raciocínio, ferramenta + resultado) e ignora tipos desconhecidos. Testes com amostras reais anonimizadas.
- Caixa de texto do chat repassa ao PTY o texto que o humano escreveu (colagem entre colchetes + Enter). Nada é enviado sem ação do humano (ADR 0002).
- Primeira versão visual: mensagens, ferramentas como cartões recolhíveis, raciocínio recolhido.

**Pronto quando:** uma conversa inteira acontece pelo chat (enviar, ver texto e cartões de ferramentas aparecendo em tempo real), permissões são respondidas pela gaveta, e o chat continua correto depois de recarregar a janela.

## Etapa 3 — Spike: ponte MCP Cockpit ↔ Claude

- Servidor MCP local (localhost, só aceita conexões da própria máquina) no processo principal.
- O Cockpit inicia o `claude` com `--mcp-config` apontando para ele e um `--append-system-prompt` com o fluxo (plano → aprovação → construção → testes → revisão → commit).
- Ferramenta `pedir_revisao` com resposta fixa, só para provar o caminho.
- Verificar o timeout de ferramentas MCP do Claude Code: o Veredito precisa poder esperar minutos pelo humano.

**Pronto quando:** o Claude chama `pedir_revisao`, o Cockpit mostra a chamada e o Claude recebe a resposta. Ferramenta bloqueante de ~5 min não estoura timeout.

## Etapa 4 — Adaptadores dos Revisores

- Interface única: recebe tarefa + diff + AGENTS.md + Vereditos; devolve `APROVADO` ou lista de Bloqueantes + Sugestões, mais tokens usados.
- `agy` (`gemini-3.8-flash-high`, `-p`, `--output-format json`) e Codex (`exec --sandbox read-only`, com schema de saída). GPT-OSS 120B via `agy` como reserva do Codex.
- **Provar que o `agy` é só leitura:** testar `--mode plan` / `--sandbox` pedindo explicitamente que ele crie um arquivo; ele não pode conseguir. Se não houver modo seguro, o adaptador roda o `agy` numa cópia descartável do repositório.
- Testes unitários do parse das respostas (incluindo respostas malformadas).

**Pronto quando:** os dois Revisores revisam um diff real e o resultado sai normalizado; o teste de escrita do `agy` falha como esperado.

## Etapa 5 — Lógica das Rodadas (núcleo do domínio, com TDD)

- Máquina de estados pura, sem Electron: Tarefa → Rodada 1 → (Acordo | Rodada 2) → (Acordo | Impasse) → Veredito → Acordo.
- O diff é calculado pelo Cockpit (`git diff`), não informado pelo Claude.
- Tarefa crítica liga o Codex em toda Rodada; Impasse sempre chama o Codex.
- Revisor que falha: nunca pular em silêncio; devolver ao Claude um estado que obrigue a confirmação do humano.
- Veredito gravado em `docs/vereditos.md` do repositório e devolvido ao Claude como diretriz.

**Pronto quando:** testes cobrem Acordo na 1ª/2ª Rodada, Impasse, Veredito, falha de Revisor e Tarefa crítica.

## Etapa 6 — Interface do Cockpit (estilo Hermes)

- Tema e estilo próprios no espírito do Hermes Desktop; chat como centro.
- Prévia lado a lado: arquivos, diffs e revisões (por Rodada) abrem num painel ao lado do chat.
- Navegador de arquivos do projeto.
- Quadro de Impasse com prós/contras e campo do Veredito, histórico (SQLite local: Tarefas, Rodadas, revisões, Vereditos).
- Abrir pasta de projeto; se não for git, oferecer `git init`.

**Pronto quando:** uma Tarefa real percorre o fluxo inteiro, incluindo um Impasse forçado, e aparece no histórico.

## Etapa 7 — Consumo de limites

- Revisores: somar tokens que `agy` e Codex informam por chamada.
- Claude: investigar o que o Claude Code expõe (ex: dados da statusline); exibir como estimativa.

**Pronto quando:** o painel mostra consumo por Agente no dia/semana, com o Claude marcado como estimativa.

## Etapa 8 — Empacotamento

- Instalador Windows (electron-builder).

**Pronto quando:** instalar numa pasta limpa e rodar uma Tarefa de ponta a ponta.
