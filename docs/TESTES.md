# Guia curto de testes (Windows)

## 1. Pré-requisitos

- Windows, Node 24+ e Git no `PATH`.
- Login feito nos CLIs que você pretende usar, cada um no seu terminal normal.
  - Claude Code com `claude` (abre o login na primeira vez).
  - GPT via Codex com `codex login`.
  - Gemini via agy com `agy`, seguindo o login da conta Google.
- No PowerShell, use `npm.cmd` em vez de `npm` para evitar o bloqueio de scripts `.ps1`.

## 2. Gerar o pacote de teste

Este é o jeito preferido de testar. Ele cria o programa descompactado, sem instalador.

```powershell
npm.cmd run pack:win
```

O comando já compila o projeto. O programa fica em `dist\Cockpit-Windows\win-unpacked\Cockpit.exe`.

```powershell
# O Electron não abre a janela com ELECTRON_RUN_AS_NODE=1. A linha remove só neste terminal.
if ($env:ELECTRON_RUN_AS_NODE -eq '1') { Remove-Item Env:ELECTRON_RUN_AS_NODE }
.\dist\Cockpit-Windows\win-unpacked\Cockpit.exe
```

Para gerar ao lado, sem tocar no anterior (por exemplo, com ele aberto), escolha outra pasta:

```powershell
npm.cmd run pack:win -- --config.directories.output=dist/Cockpit-Teste-Extra
```

- **Não guarde projetos dentro de `dist\` ou `out\`.** São pastas de saída da compilação e podem ser limpas ao recompilar, apagando o que estiver dentro.
- Para levar o programa a outro lugar, mova a pasta `win-unpacked` inteira. O `.exe` sozinho não funciona.
- O pacote não é assinado, então o Windows SmartScreen pode avisar.
- O pacote novo e os antigos usam os mesmos dados do seu usuário (histórico e Papéis). Feche o antigo antes de abrir o novo.
- Sem `COCKPIT_PROJETO`, o pacote abre o seletor de pasta.

Para rodar sem empacotar, use `npm.cmd run build` e depois `npm.cmd start`. Nesse caso, sem `COCKPIT_PROJETO`, o Cockpit abre a pasta atual. Fora do pacote, o histórico e os Papéis ficam em `%APPDATA%\cockpit-dev`, separados dos do programa instalado.

### Instalador (Windows x64)

```powershell
npm.cmd run dist:win
npm.cmd run verificar:pacote
```

O primeiro comando gera `dist\Cockpit-Windows\Cockpit-Setup-1.2.0.exe` e recria `win-unpacked` na mesma pasta. Feche o Cockpit aberto a partir dessa pasta antes de executar. A versão vem do `package.json`.

O segundo confere o pacote descompactado, verifica a presença e o cabeçalho do instalador e calcula seu SHA256. Para outra pasta de saída, use `npm.cmd run verificar:pacote -- dist/Cockpit-Teste-Extra`. A instalação e o fluxo abaixo ainda precisam ser testados.

Confira:

1. O assistente aparece em português, instala só para o seu usuário (normalmente em `%LOCALAPPDATA%\Programs\Cockpit`), sem pedir administrador, e não abre o programa no final. Abra pelo menu Iniciar ou pelo atalho.
2. Instale e rode uma Tarefa de ponta a ponta (seção 9).
3. Com o Cockpit aberto, execute o instalador e depois o desinstalador. Os dois devem avisar para fechar manualmente e sair sem encerrar o programa.
4. Repita a instalação em modo silencioso com o Cockpit aberto. Não há aviso nem pergunta, e o código de saída é 2.

   ```powershell
   (Start-Process .\dist\Cockpit-Windows\Cockpit-Setup-1.2.0.exe -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru).ExitCode
   ```

5. Desinstale com o programa fechado. O histórico e os Papéis em `%APPDATA%` continuam lá.
6. Com uma versão mais nova publicada, abra o Cockpit pelo menu Iniciar. Ele mostra o progresso, fecha e reabre atualizado. Repita sem internet e fechando a janela de progresso: nos dois casos ele abre na versão atual.

Limitações:

- A verificação olha apenas o nome `Cockpit.exe`: qualquer cópia aberta, inclusive a descompactada de teste, bloqueia a instalação e a desinstalação. Se a consulta ao Windows falhar, também aborta.
- No assistente, o aviso só aparece depois de clicar em instalar ou desinstalar, e a janela fecha em seguida.
- O desinstalador silencioso (`/S`) continua em outro processo, então o código de saída dele não indica se abortou.
- `/allusers` é recusado. Exceção: no desinstalador com janela, o Windows pode pedir administrador antes da recusa.
- A desinstalação apaga a pasta de instalação inteira. Não guarde arquivos nela.
- O instalador não é assinado, então o SmartScreen pode avisar.

## 3. Projeto de teste pequeno

Rode antes de abrir o programa, no mesmo terminal.

```powershell
$dir = Join-Path $env:TEMP ("cockpit-teste-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $dir | Out-Null
Push-Location $dir
git init
"export const soma = (a, b) => a + b`n" | Set-Content soma.js
git add soma.js
Pop-Location
$env:COCKPIT_PROJETO = $dir
```

O `soma.js` fica preparado, sem commit, e já forma o primeiro diff. Apague a pasta quando terminar.

## 4. Janela e navegação

- A barra lateral tem as abas **Arquivos**, **Histórico** e **Limites**, além da lista de **Agentes**.
- No centro ficam o chat e o terminal. À direita fica a prévia, com as abas **Revisões**, **Diff** e **Arquivo**.
- O topo tem o nome da pasta (clique para abrir outra) e os botões **Diff**, **Revisões** e **Terminal**.
- A barra de baixo mostra o ramo, o número de alterações, a Rodada, o Construtor e o terminal.
- Confira se a janela não fica menor que 960×600. Abaixo de 1120 de largura, só um painel lateral deve abrir por vez.
- O menu do Electron fica escondido. A tecla Alt o mostra.

## 5. Prévia e busca

1. Na aba **Arquivos**, abra pastas e clique em `soma.js`. O conteúdo aparece na aba **Arquivo**, somente para leitura.
2. Digite em **Buscar no arquivo**. Enter vai à próxima linha encontrada, Shift+Enter volta. Os botões **Próximo** e **Anterior** fazem o mesmo.
3. Busque algo que não existe e confira o texto **sem resultados**.
4. Teste o botão **Copiar caminho**.
5. Crie um arquivo fora do Cockpit e clique no botão **Atualizar arquivos** da barra lateral.
6. Arraste a divisória da prévia. Com o foco nela, as setas esquerda e direita mudam a largura.

Arquivos com mais de 2000 linhas são divididos em páginas. Arquivos grandes mostram o selo **primeiros 512 KiB**. A busca vale só para o arquivo aberto, não para o projeto inteiro.

## 6. Git

1. Abra **Diff**. O `soma.js` deve aparecer na seção de alterações preparadas.
2. Altere o arquivo fora do Cockpit e clique em **Atualizar**. A mudança deve aparecer como local, não preparada.
3. Teste **Diff bruto** e recolha um arquivo clicando no nome.
4. Confira o ramo na barra de baixo. Ele aparece mesmo antes do primeiro commit. Fora de um ramo (detached), aparece o código curto do commit.
5. Abra uma pasta sem Git. A barra de baixo mostra **sem Git** e a barra lateral oferece **Inicializar Git**.

O botão **Atualizar** renova o diff e o ramo.

## 7. Atalhos

- `Ctrl+B` mostra ou esconde a barra lateral.
- `Ctrl+J` abre ou fecha o terminal (só com o Claude como Construtor).
- `Ctrl+Shift+D` abre o Diff.
- `Esc` fecha um painel por vez, na ordem revisão manual, terminal e prévia. Com Codex ou agy, fecha só a prévia.
- Na caixa de mensagem, Enter envia e Shift+Enter quebra a linha.
- Digitando `/`, as setas escolhem o comando, Tab completa e Esc fecha a lista.
- No terminal, `Ctrl+C` copia quando há texto selecionado e `Ctrl+V` cola.

Com o foco dentro do terminal, os atalhos do Cockpit não agem, pois as teclas vão para o Agente.

## 8. Diálogo Papéis

1. Abra pelo nome do Construtor na barra de baixo, pelo botão **Configurar papéis** da lista de Agentes ou clicando em um Agente dessa lista.
2. Confira que o foco vai para a primeira escolha, que Tab não sai do diálogo e que `Esc`, **Fechar** ou um clique fora o fecham.
3. Troque uma função. Os Agentes trocam de lugar entre si, sem repetir.
4. Marque ou não **Sempre chamar os dois Revisores**.
5. Clique em **Aplicar papéis…**, teste **Voltar**, depois aplique e use **Confirmar e reiniciar a sessão**.
6. Com Rodada ou Impasse em andamento, a troca deve ficar bloqueada.

O padrão é Claude construindo, Codex revisando e Gemini como Revisor secundário.

## 9. Rodadas, Impasse e Veredito

1. Na primeira vez com o Claude, abra o terminal (ou **Conferir no terminal**) e confirme a confiança na pasta e as permissões antes de enviar mensagens.
2. Peça uma pequena mudança. O Claude chama `pedir_revisao` e a Rodada aparece na aba **Revisões**.
3. Para provocar um Impasse, peça uma mudança com defeito óbvio e mande o Construtor insistir. O Impasse só ocorre se houver Bloqueantes até o limite de Rodadas (2 por padrão). Chamar os dois Revisores não basta.
4. No **Quadro de Impasse**, escreva o Veredito e clique em **Aprovar o código atual**. Confira `docs/vereditos.md` no projeto e a aba **Histórico**.
5. Após o Acordo, use **Verificar antes do commit** para checar se o repositório mudou desde a revisão.
6. Com Codex ou agy como Construtor não há chat, e o terminal fica em destaque. Se o login falhar, use **Reiniciar** ou **Configurar papéis**.
7. Para a revisão manual, abra **Revisão manual do diff atual**, preencha título e resumo e clique em **Pedir revisão**. Use **Copiar** e cole você mesmo no terminal. O Cockpit não digita no terminal (ADR 0002).

Sem alterações, a revisão responde que não há nenhuma mudança.

### Progresso dos Revisores

1. Em **Papéis**, marque **Sempre chamar os dois Revisores**. Peça a revisão de uma mudança pequena.
2. Em **Revisões**, a Rodada mais recente vem primeiro. Confira o tempo de cada Revisor em minutos e segundos. Assim que um terminar, o tempo dele para e o parecer ou a falha aparece. O outro pode continuar revisando. A barra de baixo indica **1/2** nesse intervalo.
3. Abra o Diff ou um arquivo durante a revisão. Um parecer parcial deve manter sua escolha. Clique na Rodada na barra de baixo para voltar. Um Impasse ou uma falha que exige sua atenção abre **Revisões**.
4. Confira no **Histórico** se as durações finais permanecem iguais. Uma revisão interrompida em outra sessão não deve ter cronômetro ativo. Rodadas anteriores ao recurso continuam legíveis, sem duração.

### Revisor local experimental

Use a versão 1.1.1 e o projeto temporário da seção 3. A versão 1.0.0 não reconhece a configuração local.

1. Inicie o servidor do LM Studio em `127.0.0.1:1234` com um modelo local que aceite JSON Schema. Registre o identificador, o hardware e o tamanho do contexto.
2. Em **Papéis**, marque **Configurar Agente local (LM Studio)**. Clique em **Consultar modelos**. Confira que apenas a consulta à lista ocorreu e que nenhum modelo foi escolhido automaticamente. Selecione o identificador e confira se **Agente local** aparece nos três Papéis. Escolha o Papel de Revisor principal, deixe a reserva e **Sempre chamar os dois Revisores** desmarcadas e confirme a troca.
3. Peça revisão manual com a Tarefa “Somar dois números”. Confira o parecer, a duração, o Histórico e o consumo, se informado. Troque `a + b` por `a - b`, prepare o arquivo e repita. Registre se o Revisor apontou o Bloqueante.
4. Pare o servidor e peça outra revisão comum. Confira a falha da Rodada, sem Acordo e sem chamada de outro Revisor. Reabra o projeto e confira se o Papel e o identificador foram preservados. Clique em **Consultar modelos** e confira se o aviso de falha preserva o campo editável.
5. Para remover, escolha outro Revisor no lugar do Agente local, desmarque a configuração e confirme. Faça isso antes de voltar à versão 1.0.0.

### Construtor local experimental

1. Inicie o LM Studio na porta 1234 com um modelo que aceite JSON Schema. Na pasta temporária da seção 3, escolha **Agente local** como Construtor. Confira o identificador no topo e a ausência de terminal.
2. Em uma pasta sem `index.html`, peça “faz uma landing page”. Clique em **Gerar proposta**. Verifique que a prévia é exibida como texto e o arquivo continua ausente. Descarte, gere de novo e aplique. Confira o HTML gravado, a árvore de arquivos e o consumo em **Limites**.
3. Troque a soma por uma subtração em `soma.js`. Selecione o arquivo, clique em **Usar soma.js** e peça “Corrija a função soma para somar os dois números”. Confira a aba **Diferenças** e alterne para **Arquivo completo** (com **Conteúdo atual**) antes de aplicar. Edite o arquivo por fora antes de aplicar. O Cockpit deve preservar a edição e pedir uma nova proposta. Gere novamente, aplique e confira o diff.
4. Confirme que a revisão permanece manual. Só peça uma Rodada se quiser enviar o diff aos Revisores remotos e consumir cota.
5. Cancele uma geração. Desligue o servidor e tente gerar de novo. Verifique a mensagem de falha local e confirme que não houve troca de Agente nem gravação.

### Reserva e desempenho

1. Use o projeto de teste, com o Agente local como Revisor principal e **Sempre chamar os dois Revisores** desmarcado. Desligue o servidor. Sem reserva, confirme a falha da Rodada.
2. Para testar uma substituição com envio externo, habilite o quarto Agente como reserva e confirme a troca. Peça nova revisão. Confira a causa original, a identificação da reserva e o parecer ou a segunda falha no Histórico. Só um parecer válido pode cobrir a falha.
3. Atribua um Papel ao Agente reserva e confira que a reserva fica desativada. Cancele para manter a escolha anterior.
4. Compare as execuções em **Limites → Desempenho dos Revisores** com o Histórico. Uma falha coberta continua na contagem do Agente original. Só chamadas concluídas com duração conhecida entram na média. Troque de projeto e confira a separação dos dados.

## 10. Segurança, limites e consumo

- O Claude abre sem carregar settings pessoais, do projeto ou locais, que poderiam injetar chave de API ou outro provedor.
- O `CLAUDE.md` do projeto ainda é lido, então o conteúdo da pasta influencia o Claude. Não abra pastas em que você não confia.
- As variáveis de chave e endpoint (`ANTHROPIC_*`, `OPENAI_*`, `GEMINI_*` etc.) são removidas do ambiente dos CLIs. Vale o login da assinatura.
- A aba **Limites** soma os tokens que os CLIs informam ou estimam. Não é saldo nem cota.
- O seletor de escopo da aba começa em **Este projeto** (a pasta da sessão ativa). **Todos** soma tudo o que o Cockpit registrou, de qualquer pasta. Os períodos são hoje e os últimos 7 dias (hoje incluído), no horário local.
- Para testar, gere consumo em duas pastas e troque entre elas: **Este projeto** mostra só o da pasta aberta e **Todos**, a soma. Caixa, tipo de barra e barra final não separam projetos; subpastas e pastas de nome parecido contam à parte.
- Cobertura: o que o Cockpit observa do Claude como Construtor (estimativa) e o uso informado nas revisões e nas propostas do Construtor local. Ficam de fora o terminal do Codex ou agy como Construtor e o uso feito fora do Cockpit.
- Um caminho relativo em `COCKPIT_PROJETO` é convertido em absoluto, e essa é a chave de consumo, Histórico e Papéis. Registros antigos gravados com caminho relativo são ambíguos e não são migrados: o consumo deles aparece só em **Todos**, e o Histórico e os Papéis gravados assim não aparecem na pasta absoluta.
- Uso exibido pelo Codex ou agy não prova plano pago nem ausência de cobrança extra. Confira no site do provedor.
- Rodadas com Revisores remotos consomem cota. Teste com diffs pequenos.

## 11. Fechar o Cockpit

1. Abra o terminal, espere o Agente carregar e feche a janela. O processo termina cerca de 1,3 segundo depois.
2. Repita algumas vezes. No Visualizador de Eventos do Windows (Logs do Windows, Aplicativo) não deve surgir falha do Cockpit com o código `0xc0000409`.
3. Cancele o seletor de pasta inicial. O Cockpit deve sair na hora.

## 12. Antes de dar por pronto

`npm.cmd run typecheck` e `npm.cmd test` precisam passar.
