# Cockpit

O Cockpit reúne Claude Code, Codex, Gemini e um Agente local opcional na mesma Tarefa. Você acompanha o trabalho do **Construtor**, inspeciona o diff e lê os pareceres dos **Revisores** à medida que chegam. Se houver Impasse, você decide.

**[Versão publicada 1.0.0 para Windows x64](https://github.com/eduardo-pa/Cockpit/releases/tag/v1.0.0)**. A versão 1.2.0 deste código inclui a atualização automática, o Construtor local nativo, a reserva explícita e a comparação de Revisores. Para gerar o novo instalador, consulte [Desenvolvimento](#desenvolvimento).

## Antes de instalar

- [Git](https://git-scm.com/) no `PATH`.
- Instale as ferramentas de linha de comando dos Agentes que vai usar e faça login com suas assinaturas. O Cockpit não exige chaves de API.

| Agente | Login | Conferência |
| --- | --- | --- |
| Claude Code | `claude auth login` | `claude auth status` |
| GPT via Codex | `codex login` | `codex login status` |
| Gemini via agy | `agy` | `agy usage` |

## Instalar e iniciar

1. Baixe `Cockpit-Setup-1.0.0.exe` e confira o SHA256 antes de executar. Na pasta de downloads, rode o comando abaixo e compare o resultado com o publicado na página da versão.

   ```powershell
   Get-FileHash .\Cockpit-Setup-1.0.0.exe -Algorithm SHA256
   ```

2. Execute o instalador. A instalação é só para o seu usuário, sem administrador. O instalador **não é assinado** e o SmartScreen pode avisar. Só prossiga se confiar na origem.
3. Abra o Cockpit pelo menu Iniciar e escolha a pasta do projeto.

A partir da 1.2.0, o Cockpit procura uma versão nova no GitHub ao abrir. Se houver, baixa, instala e reabre sozinho. Feche a janela de progresso para continuar na versão atual ([ADR 0011](docs/adr/0011-atualizacao-ao-abrir.md)). Quem tem uma versão anterior precisa instalar a 1.2.0 uma vez.

### Antes da primeira Tarefa

- **Abra somente pastas em que você confia.** O `CLAUDE.md` e o conteúdo do projeto influenciam os Agentes, que trabalham com as permissões do seu usuário.
- Com o Claude como Construtor, abra o terminal na primeira vez e confirme a confiança na pasta. Leia cada pedido de permissão.
- As revisões **enviam o diff e o contexto aos provedores** dos Revisores. O saneamento de credenciais reduz o risco, mas não garante que todo segredo seja removido.
- O Cockpit nunca digita no terminal em seu nome.

## Papéis

Clique no nome do Construtor na barra inferior para definir os Papéis de cada projeto.

| Papel | Padrão | Quando atua |
| --- | --- | --- |
| Construtor | Claude Code | Sempre |
| Revisor principal | Codex | Em toda Rodada |
| Revisor secundário | Gemini (agy) | Em Tarefa crítica e em Impasse |

A opção **Sempre chamar os dois Revisores** torna toda Tarefa crítica. Trocar os Papéis reinicia a sessão e fica bloqueado durante uma Rodada ou um Impasse.

### Agente local experimental

1. Carregue um modelo com [saída estruturada](https://lmstudio.ai/docs/developer/openai-compat/structured-output) no LM Studio. Inicie o [servidor local](https://lmstudio.ai/docs/developer/core/server) em `127.0.0.1:1234`. O Cockpit não envia chave de API.
2. Em **Papéis**, marque **Configurar Agente local (LM Studio)**. Clique em **Consultar modelos** e escolha o identificador na lista ou digite-o no campo. A consulta não envia dados do projeto.
3. Escolha **Agente local** como Construtor ou Revisor e confirme o reinício da sessão.

Como **Construtor**, o Agente local usa o LM Studio diretamente, sem precisar do Codex CLI. Para criar uma página, deixe `index.html` no campo **Arquivo no projeto**, descreva a Tarefa e clique em **Gerar proposta**. Para editar outro arquivo, digite o caminho relativo ou abra um arquivo na lateral e clique em **Usar**.

Confira o conteúdo completo e escolha **Aplicar proposta** ou **Descartar**. O Cockpit recusa a gravação se o arquivo tiver mudado desde a leitura. A geração usa apenas a Tarefa e um arquivo por vez, em uma pasta existente. O limite é de 2.000 caracteres para a Tarefa e 10.000 para o arquivo de texto UTF-8. Inclua na Tarefa as orientações relevantes de outros arquivos. O Cockpit não executa comandos ou testes do código gerado.

Como **Revisor**, o Agente local recebe o diff e o contexto pela API do LM Studio. Confira se o serviço nessa porta é de confiança e processa os dados na própria máquina. Os outros Agentes continuam usando seus provedores. Com um Construtor local, os dois Revisores são remotos. Acionar uma revisão envia dados para fora da máquina.

A [lista do LM Studio](https://lmstudio.ai/docs/developer/openai-compat/models) pode incluir modelos que ainda precisam ser carregados. Confirme se o escolhido aceita saída estruturada antes de pedir uma revisão.

Antes de voltar à versão 1.0.0, retire o Agente local dos Papéis e remova a configuração local e a reserva. A versão antiga ignora Papéis com os campos novos e volta ao padrão.

### Reserva e desempenho

Com o modelo local configurado, marque **Usar … como reserva** para autorizar o quarto Agente a cobrir uma falha de Revisor por Rodada. A opção começa desmarcada. Uma reserva remota recebe o mesmo contexto e pode consumir cota. A reserva não substitui um parecer com Bloqueantes. Se houver duas falhas ou a reserva também falhar, a Rodada termina sem Acordo.

Em **Limites → Desempenho dos Revisores**, compare chamadas concluídas, falhas, tempo médio, tokens e Bloqueantes em todo o Histórico do projeto atual. A contagem inclui repetições de um Bloqueante em Rodadas diferentes. O seletor de escopo do consumo não altera a comparação.

## Revisão

1. O Construtor muda o projeto, prepara os arquivos com `git add` e pede a revisão. Sem nada preparado, o pedido dele é recusado; a revisão manual não exige isso. O Cockpit calcula o diff pelo Git.
2. Cada Revisor aponta **Bloqueantes** (impedem o Acordo) e **Sugestões** (não impedem).
3. Se a revisão for completa, o projeto permanecer igual e não houver Bloqueantes, há **Acordo**. Se os Bloqueantes persistirem por duas Rodadas concluídas, há **Impasse**. Depois de um Veredito, a contagem recomeça.
4. No Impasse, você emite o **Veredito**: **Aprovar o código atual** libera o commit; **Exigir mudanças** devolve a Tarefa ao Construtor. O Veredito fica em `docs/vereditos.md` do projeto e os Revisores o recebem a partir do banco do Cockpit ([ADR 0009](docs/adr/0009-veredito-com-tipo.md)).

A Tarefa ativa continua depois de fechar o app, inclusive um Impasse. Você pode **encerrá-la** sem Acordo, **marcá-la como crítica** e, quando a única pendência for um diff incompleto, **aceitá-lo** depois de conferir o que ficou de fora ([ADR 0010](docs/adr/0010-aceite-de-diff-incompleto-e-tarefa-persistente.md)).

Codex e Gemini rodam numa cópia temporária só com o que o Git não ignora, sem arquivos sensíveis nem instruções de agentes (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) e com as credenciais reconhecidas trocadas por `[REDIGIDO]`. Os Revisores também recebem o `AGENTS.md`, o `GLOSSARY.md` e os ADRs, até um limite de tamanho. Se os ADRs não couberem todos, vão os mais novos.

Com o Claude como Construtor há chat e pedido de revisão pelo próprio Agente. Para os outros Construtores, use **Revisão manual do diff atual**. Você pode copiar o parecer para o terminal do Codex ou agy ou usar as orientações em uma nova Tarefa do Construtor local.

Os termos estão no [glossário](GLOSSARY.md).

## Limitações

- O Cockpit não impede commits feitos fora do fluxo. Use **Verificar antes do commit**.
- O Cockpit não calcula o diff se a configuração Git da própria pasta definir um filtro `clean` ou `process`, pois o Git o executaria. Filtros da sua configuração global, como o Git LFS, funcionam.
- Com o Claude trabalhando numa ferramenta, o chat não envia: pode haver um pedido de permissão no terminal.
- Um Acordo não garante ausência de defeitos. Revise a mudança e rode os testes.
- Diffs e arquivos grandes têm limites de tamanho. O visor mostra os primeiros 512 KiB de um arquivo, e a busca vale só para o arquivo aberto.
- A aba **Limites** soma tokens informados ou estimados. Confira saldo, cota e cobrança no site do provedor.
- Revisores remotos consomem cota do provedor.
- A atualização automática baixa o instalador inteiro (cerca de 110 MB) e só acontece ao abrir o Cockpit.
- Desinstalar preserva o histórico e os Papéis em `%APPDATA%`. A pasta de instalação é apagada inteira.
- Feche todas as janelas do Cockpit antes de instalar ou desinstalar.

## Desenvolvimento

Requer Windows x64, Node 24+ e Git. No PowerShell, use `npm.cmd`.

```powershell
npm.cmd ci
npm.cmd run dev               # desenvolvimento
npm.cmd run typecheck
npm.cmd test
npm.cmd run pack:win          # app descompactado
npm.cmd run dist:win          # instalador em dist\Cockpit-Windows
npm.cmd run verificar:pacote  # confere o pacote e mostra o SHA256
```

`verificar:pacote` inspeciona os arquivos sem executar o aplicativo ou o instalador. O guia abaixo descreve como testar a instalação.

Para publicar uma versão, com o `master` atualizado, rode os comandos abaixo. O primeiro muda o `package.json` e cria o commit e a tag. O GitHub Actions testa, gera o instalador e cria um rascunho em [Releases](https://github.com/eduardo-pa/Cockpit/releases). Os Cockpits instalados só recebem a versão depois que você publicar o rascunho.

```powershell
npm.cmd version patch         # ou minor, major
git push origin master --follow-tags
```

- [Guia de testes](docs/TESTES.md)
- [Plano de construção](docs/PLANO.md)
- [Decisões de arquitetura](docs/adr/)
- [Padrões do projeto](AGENTS.md)
