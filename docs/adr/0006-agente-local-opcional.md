# Agente local opcional

A [etapa 9](../PLANO.md#etapa-9--agente-local-opcional) registra a validação com um modelo real. O [ADR 0007](0007-construtor-local-e-reserva.md) amplia esta decisão na versão 1.1.0, incluindo o Construtor local, a consulta no início desse terminal e a reserva explícita.

O adaptador `RevisorPort` do Agente local usa o [servidor local do LM Studio](https://lmstudio.ai/docs/developer/core/server) e sua [saída estruturada por JSON Schema](https://lmstudio.ai/docs/developer/openai-compat/structured-output). Essa escolha permite usar o schema dos Revisores sem acoplar o Cockpit ao carregamento do modelo ou ao hardware. O humano escolhe o modelo e inicia o servidor.

## Diretrizes

- **Agentes disponíveis e Papéis são coisas distintas.** Continuam três Papéis (Construtor, Revisor principal, Revisor secundário); a lista de Agentes que podem ocupá-los é que cresce. O ADR 0005, com suas 6 permutações, vale enquanto houver três Agentes.
- **Ativação consciente.** O Agente local só aparece e só é usado depois que o humano o configura e o atribui a um Papel. Não há detecção com uso automático.
- **Reserva explícita.** Se um Agente falhar, outro só o substitui se o humano tiver escolhido essa reserva. Nunca há fallback silencioso, em especial para um Agente que gere cobrança.
- **Mesmas garantias dos outros Revisores.** O Parecer segue o mesmo schema (resposta inválida não vale como Acordo), o contexto passa pelo mesmo saneamento de credenciais e o processo principal é o único que chama o modelo.
- **Local não significa confiável.** Modelo pequeno pode deixar passar Bloqueantes; o humano decide se ele basta como Revisor.

## Funcionamento

O identificador fica em `modeloLocal` junto aos Papéis do projeto no SQLite. As seis combinações originais continuam disponíveis. Depois da configuração, há outras doze combinações com o Agente local como Revisor principal ou secundário. Atribuir um Papel e alterar o identificador seguem a mesma confirmação de reinício da sessão. Se o registro estiver inválido, voltar ao padrão exige confirmação.

O Cockpit não consulta o servidor ao abrir o projeto. Somente ao clicar em **Consultar modelos** o processo principal faz um GET para [`/v1/models`](https://lmstudio.ai/docs/developer/openai-compat/models) em `127.0.0.1:1234`, com prazo de cinco segundos. A consulta não envia contexto nem seleciona um Agente. O preload recebe somente identificadores válidos e sem duplicatas. A entrada manual continua disponível.

Em cada revisão local o processo principal faz um único POST para `http://127.0.0.1:1234/v1/chat/completions`. Ambas as operações usam conexão direta, sem autenticação, proxy ou redirecionamento. Não há ferramentas disponíveis para o Agente local. A resposta deve identificar o modelo escolhido, indicar conclusão normal e conter um parecer válido. O prazo é de 15 minutos, o mesmo dos Revisores remotos, e a resposta tem limite de 1 MiB. O consumo informado entra na aba Limites.

## Consequências

O endereço restringe o destino da conexão do Cockpit. Cabe ao humano verificar qual serviço escuta nessa porta e se ele processa o contexto na própria máquina. O Construtor e o outro Revisor mantêm suas integrações externas.

A capacidade de contexto e a qualidade da revisão em Tarefas maiores ainda precisam ser avaliadas. Um Agente local como Construtor exigiria uma ferramenta que trabalhe no projeto e um novo ADR.
