# Agente local opcional (futuro)

Status: proposto. Nada implementado; o runtime e o modelo não foram escolhidos.

O humano pretende rodar um modelo local. Quando isso acontecer, ele entra como mais um Agente opcional, começando apenas no papel de Revisor, por um adaptador que implementa `RevisorPort`.

## Diretrizes

- **Agentes disponíveis e Papéis são coisas distintas.** Continuam três Papéis (Construtor, Revisor principal, Revisor secundário); a lista de Agentes que podem ocupá-los é que cresce. O ADR 0005, com suas 6 permutações, vale enquanto houver três Agentes.
- **Ativação consciente.** O Agente local só aparece e só é usado depois que o humano o configura e o atribui a um Papel. Não há detecção com uso automático.
- **Reserva explícita.** Se um Agente falhar, outro só o substitui se o humano tiver escolhido essa reserva. Nunca há fallback silencioso, em especial para um Agente que gere cobrança.
- **Mesmas garantias dos outros Revisores.** O Parecer segue o mesmo schema (resposta inválida não vale como Acordo), o contexto passa pelo mesmo saneamento de credenciais e o processo principal é o único que chama o modelo.
- **Local não significa confiável.** Modelo pequeno pode deixar passar Bloqueantes; o humano decide se ele basta como Revisor.

## Em aberto

Runtime, modelo, forma de chamada (CLI ou servidor local) e requisitos de hardware. Um Agente local como Construtor exigiria uma ferramenta que trabalhe no projeto, não só um modelo, e um novo ADR.

## Consequências

Até a escolha do runtime não há código, configuração nem item na interface. Na implementação, `NomeAgente`, a validação de Papéis e a escolha de Papéis no Cockpit precisarão aceitar o novo Agente.
