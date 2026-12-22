# Orquestrador

Coordena agentes de código de diferentes fornecedores numa mesma tarefa, com o humano como árbitro final quando eles discordam.

## Linguagem

**Cockpit**:
O app desktop onde o humano conversa com o Construtor e acompanha Rodadas, Impasses e Vereditos.
_Evitar_: Painel, dashboard, interface

**Agente**:
Uma ferramenta de código autônoma (ex: Claude Code, Antigravity CLI) que recebe uma tarefa e trabalha nela com suas próprias ferramentas.
_Evitar_: Modelo, LLM, bot

**Construtor**:
O papel do agente que produz a mudança no projeto.
_Evitar_: Heavy Lifter, builder

**Revisor**:
O papel do agente que critica a mudança do Construtor; de preferência de outra família de modelo.
_Evitar_: Auditor, crítico

**Tarefa crítica**:
Uma tarefa que o humano marcou para ter um segundo Revisor em toda Rodada.
_Evitar_: Tarefa importante, prioridade alta

**Papéis**:
A escolha, por projeto, de qual Agente é o Construtor, o Revisor principal e o Revisor secundário (ADR 0005). O Revisor secundário atua em Tarefa crítica e em Impasse.
_Evitar_: Perfil, configuração de modelos

**Rodada**:
Um ciclo de proposta do Construtor seguida de crítica do Revisor.
_Evitar_: Turno, iteração

**Bloqueante**:
Um problema apontado pelo Revisor que impede o Acordo: bug, falha de segurança ou requisito quebrado.
_Evitar_: Erro, issue

**Sugestão**:
Uma melhoria apontada pelo Revisor que não impede o Acordo.
_Evitar_: Nitpick, recomendação

**Acordo**:
Estado em que nenhum Revisor aponta Bloqueantes na mudança do Construtor.
_Evitar_: Consenso, aprovação

**Impasse**:
Estado em que Construtor e Revisor seguem discordando após o limite de Rodadas.
_Evitar_: Loop, deadlock

**Veredito**:
A decisão do humano que encerra um Impasse e vale como diretriz incontestável para os Agentes.
_Evitar_: Palavra final, override
