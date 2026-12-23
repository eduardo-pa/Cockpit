# Construtor local e reserva explícita de Revisor

A versão 1.1.0 amplia os Papéis previstos nos ADRs 0005 e 0006. O ADR 0002 permanece em vigor.

## Construtor local experimental

O modelo local precisa de uma ferramenta que leia, edite e teste arquivos. O Cockpit abre o [Codex CLI interativo em modo local](https://developers.openai.com/codex/cli/reference/) com `--oss --local-provider lmstudio --model <identificador>`. O Codex fornece as ferramentas. O LM Studio faz a inferência pela [API Responses](https://lmstudio.ai/docs/developer/openai-compat/responses). O Revisor local continua usando Chat Completions e JSON Schema. A capacidade de revisar uma mudança não garante que o mesmo modelo saiba chamar ferramentas.

O humano habilita o Agente local, informa o identificador e escolhe um Papel. São seis combinações sem o Agente local configurado e 24 com ele configurado. Há uma exceção à regra de consulta sob demanda do ADR 0006. Quando o humano escolhe o Construtor local, o processo principal confere a lista de modelos em `127.0.0.1:1234` a cada início e reinício do terminal. Se o servidor ou o modelo estiver indisponível, o Cockpit oferece nova tentativa ou troca de Papéis. A reserva vale somente para Revisores.

O modo local usa `CODEX_HOME` próprio em `userData/codex-local`, uma lista restrita de variáveis de ambiente e endereço de inferência fixo. O terminal solicita `workspace-write` e aprovação `on-request`. Restrições do [sandbox do Windows](https://developers.openai.com/codex/windows/) podem manter a sessão em modo somente leitura até a configuração pelo humano. O Cockpit não automatiza permissões. O Codex pode ler instruções do projeto e executar ferramentas com as permissões concedidas. Abra apenas projetos de confiança.

O terminal é o canal de interação. O humano solicita revisão manual, confere o diff e decide se quer repassar o parecer. Não há chat do Claude nem MCP nessa sessão. Os Revisores continuam independentes e podem usar provedores externos.

## Reserva de Revisor

O quarto Agente livre pode ficar como reserva por escolha explícita do humano no projeto. Sem essa escolha, uma falha continua impedindo Acordo. Quando a reserva ocupa um dos três Papéis, a escolha da reserva é apagada. Habilitá-la de novo exige nova ação humana.

Uma única falha de Revisor pode ser coberta por Rodada. A reserva recebe o mesmo contexto saneado e deve produzir um parecer válido. Não se substitui um parecer com Bloqueantes. Se ambos falharem ou se a reserva também falhar, a Rodada termina sem Acordo. Em Tarefa crítica e Impasse continuam sendo necessários dois pareceres de Agentes distintos.

O Histórico preserva a falha original, os tempos e o parecer da reserva. A substituição aparece em Revisões e no retorno ao Construtor. O consumo pertence a quem emitiu o parecer. Uma reserva remota pode enviar dados e consumir cota mesmo quando o Revisor que falhou é local.
