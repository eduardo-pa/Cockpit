# Cockpit

O Cockpit reúne Claude Code, Codex e Gemini na mesma Tarefa. Você acompanha o **Construtor** no terminal, inspeciona o diff e lê os pareceres dos **Revisores** à medida que chegam. Se houver Impasse, você decide.

**[Baixar o Cockpit 1.0.0 para Windows x64](https://github.com/eduardo-pa/Cockpit/releases/tag/v1.0.0)**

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

### Revisor local experimental

Disponível na versão de desenvolvimento. O instalador 1.0.0 ainda usa os três Agentes originais.

1. Carregue um modelo com [saída estruturada](https://lmstudio.ai/docs/developer/openai-compat/structured-output) no LM Studio. Inicie o [servidor local](https://lmstudio.ai/docs/developer/core/server) em `127.0.0.1:1234`. O Cockpit não envia chave de API.
2. Em **Papéis**, marque **Configurar Agente local (LM Studio)**. Clique em **Consultar modelos** e escolha o identificador na lista ou digite-o no campo. A consulta não envia dados do projeto.
3. Escolha **Agente local** como Revisor principal ou secundário e confirme o reinício da sessão.

Confira se o serviço nessa porta é de confiança e processa os dados na própria máquina. O Construtor e o outro Revisor continuam usando seus provedores. Se o Agente local falhar, a Rodada termina sem Acordo e sem substituição automática.

A [lista do LM Studio](https://lmstudio.ai/docs/developer/openai-compat/models) pode incluir modelos que ainda precisam ser carregados. Confirme se o escolhido aceita saída estruturada antes de pedir uma revisão.

Antes de voltar à versão 1.0.0, escolha outro Revisor e remova a configuração local. A versão antiga ignora Papéis com o campo novo e volta ao padrão.

## Revisão

1. O Construtor muda o projeto e pede a revisão. O Cockpit calcula o diff pelo Git.
2. Cada Revisor aponta **Bloqueantes** (impedem o Acordo) e **Sugestões** (não impedem).
3. Se a revisão for completa, o projeto permanecer igual e não houver Bloqueantes, há **Acordo**. Se os Bloqueantes persistirem por duas Rodadas concluídas, há **Impasse**.
4. No Impasse, você emite o **Veredito**, gravado em `docs/vereditos.md` do projeto.

Com o Claude como Construtor há chat e pedido de revisão pelo próprio Agente. Com Codex ou agy, use **Revisão manual do diff atual**, copie o parecer e cole no terminal.

Os termos estão no [glossário](GLOSSARY.md).

## Limitações

- O Cockpit não impede commits feitos fora do fluxo. Use **Verificar antes do commit**.
- Um Acordo não garante ausência de defeitos. Revise a mudança e rode os testes.
- Diffs e arquivos grandes têm limites de tamanho. O visor mostra os primeiros 512 KiB de um arquivo, e a busca vale só para o arquivo aberto.
- A aba **Limites** soma tokens informados ou estimados. Confira saldo, cota e cobrança no site do provedor.
- Revisores remotos consomem cota do provedor.
- Não há atualização automática.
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

- [Guia de testes](docs/TESTES.md)
- [Plano de construção](docs/PLANO.md)
- [Decisões de arquitetura](docs/adr/)
- [Padrões do projeto](AGENTS.md)
