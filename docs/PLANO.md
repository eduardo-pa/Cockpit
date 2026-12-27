# Plano de construção — Cockpit v1

**Versão 1.2.0 para Windows x64 em validação.** A sequência abaixo registra o plano de construção. Consulte o [guia de testes](TESTES.md), os [Papéis por projeto](adr/0005-papeis-configuraveis-por-projeto.md), a [reserva](adr/0007-construtor-local-e-reserva.md) e o [Construtor local nativo](adr/0008-construtor-local-nativo.md).

A etapa 9 registra a validação do Revisor local com o LM Studio. As etapas 11 a 14 cobrem a versão 1.1.0. A etapa 15 registra a mudança na 1.1.1 e a etapa 16, a atualização automática da 1.2.0.

## Etapa 0 — Pré-requisitos

- Com o Claude como Construtor, instalar o Claude Code e fazer login antes de iniciar o Cockpit.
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
- Gemini via `agy`, Codex e Claude Code usam saídas estruturadas. O Cockpit segue os Papéis escolhidos e avisa se um Revisor falhar.
- **Provar que o `agy` é só leitura:** testar `--mode plan` / `--sandbox` pedindo explicitamente que ele crie um arquivo; ele não pode conseguir. Se não houver modo seguro, o adaptador roda o `agy` numa cópia descartável do repositório.
- Testes unitários do parse das respostas (incluindo respostas malformadas).

**Pronto quando:** os dois Revisores revisam um diff real e o resultado sai normalizado; o teste de escrita do `agy` falha como esperado.

## Etapa 5 — Lógica das Rodadas (núcleo do domínio, com TDD)

- Máquina de estados pura, sem Electron: Tarefa → Rodada 1 → (Acordo | Rodada 2) → (Acordo | Impasse) → Veredito → Acordo.
- O diff é calculado pelo Cockpit (`git diff`), não informado pelo Claude.
- Em Tarefa crítica, chamar os dois Revisores em toda Rodada. No Impasse, chamar o Revisor secundário caso ainda não tenha participado da Rodada.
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

### Validação da versão 1.0.0

- Instalação por usuário em pasta limpa. Os 92 arquivos do pacote descompactado coincidiram com os instalados. Com o Cockpit aberto, o instalador silencioso saiu com código 2 e preservou a sessão.
- Tarefa crítica em um repositório Git temporário. O Claude implementou a soma de inteiros seguros e os 17 testes da Tarefa passaram. Em uma sessão separada do Claude Code, o Construtor chamou o MCP do Cockpit instalado. Codex e Gemini responderam sem Bloqueantes, e o SQLite registrou os dois pareceres e o consumo individual.
- A verificação antes do commit retornou `OK`, detectou uma edição posterior como `DIVERGENTE` e voltou a retornar `OK` depois de restaurado o conteúdo revisado.
- Em teste separado do pacote com Revisores simulados, dois ciclos com Bloqueantes provocaram um Impasse. O Veredito de teste foi registrado no Histórico e em `docs/vereditos.md`.

## Etapa 9 — Agente local opcional

- O projeto pode configurar o identificador do modelo e atribuir o Agente local a um dos Papéis de Revisor. O adaptador usa a API local do LM Studio, valida o parecer e registra o consumo informado.
- Os testes automatizados cobrem Papéis, Rodadas com Git real, persistência em SQLite e respostas HTTP simuladas, incluindo falhas sem substituição automática.
- Em 23/12/2026, o [teste com o LM Studio](TESTES.md#revisor-local-experimental) usou `qwen/qwen2.5-coder-14b` em uma máquina com Intel Arc B580 e 24 GB de RAM. Nas duas Rodadas concluídas, o Revisor identificou como Bloqueante a subtração no lugar da soma. As revisões duraram 26,0 s e 11,3 s. Ambas receberam 443 tokens de entrada e geraram 157 e 156 tokens de saída, respectivamente.
- Uma resposta com falha na validação do modelo e duas tentativas sem conexão terminaram sem Acordo. O teste não mediu a capacidade máxima de contexto nem a qualidade em diffs grandes.

## Etapa 10 — Escolha do modelo local em Papéis

- **Consultar modelos** lista os identificadores do LM Studio mediante pedido do humano. A escolha continua explícita e a digitação manual permanece disponível.
- Os testes automatizados verificam a consulta sem dados do projeto, a seleção, o tratamento de falhas e a preservação dos Papéis. Falta conferir a lista no LM Studio real pelo [roteiro de teste](TESTES.md#revisor-local-experimental).

## Etapa 11 — Construtor local experimental

- O Agente local pode ocupar qualquer um dos três Papéis. Como Construtor, usa o Codex CLI em modo local, com terminal interativo e revisão manual. O Cockpit confere o modelo escolhido antes de iniciar ou reiniciar.
- O Codex CLI 0.164.0 abriu o terminal com o identificador solicitado e consultou a API Responses de um servidor simulado. No teste não interativo, a sessão indicou somente leitura. Falta validar o ciclo de edição com o modelo real e a configuração do sandbox do Windows.

## Etapa 12 — Reserva de Revisor

- O quarto Agente pode cobrir uma única falha de Revisor por Rodada se o humano o habilitar em Papéis. Um diff incompleto ou alterado impede a chamada da reserva. O Histórico registra a falha e a substituição.
- Testes cobrem falha dupla, Impasse, Tarefa crítica, cancelamento, custo de uma chamada desnecessária e preservação do contexto.

## Etapa 13 — Desempenho dos Revisores

- A aba Limites compara o Histórico do projeto atual por Agente. A média de tempo usa somente chamadas concluídas com duração disponível. A contagem de tokens indica quantos pareceres informaram uso.

## Etapa 14 — Instalador 1.1.0

- Em 23/12/2026, a verificação de tipos e os 318 testes passaram. O instalador Windows x64 foi gerado e o pacote passou em `npm.cmd run verificar:pacote`. O Electron carregou o conteúdo empacotado com um SQLite temporário e mostrou o Construtor local, a reserva selecionada, a revisão manual e a comparação dos Revisores.
- Nas duas tentativas reais de criar uma página, o Qwen encerrou a resposta sem chamar ferramentas. O [ADR 0008](adr/0008-construtor-local-nativo.md) substitui essa integração.

## Etapa 15 — Construtor local nativo na versão 1.1.1

- O humano escolhe o arquivo, pede uma proposta e confere o conteúdo antes de aplicar. A revisão continua manual. Veja o [roteiro de teste](TESTES.md#construtor-local-experimental).
- Em 23/12/2026, o Qwen 2.5 Coder 14B corrigiu uma soma, criou uma página HTML e alterou o título em uma pasta temporária. No Electron com o conteúdo empacotado e SQLite temporário, o pedido “faz uma landing page” consumiu 135 tokens de entrada e 448 de saída. A prévia não criou arquivos. Após aplicar, o arquivo coincidiu com a prévia e apareceu na árvore.
- Falta validar a instalação do novo pacote antes de publicar.

## Etapa 16 — Atualização automática na versão 1.2.0

- O Cockpit procura, baixa e instala a versão nova ao abrir ([ADR 0011](adr/0011-atualizacao-ao-abrir.md)). O workflow `publicar.yml` gera o rascunho da versão a partir da tag.
- Em 26/12/2026, um pacote de teste com identidade própria e um servidor local foi da 9.0.0 para a 9.0.1 e reabriu em cerca de 11 s. A instalação manual com o app aberto continua recusada.
- Falta validar o workflow e uma atualização real pelo GitHub.
