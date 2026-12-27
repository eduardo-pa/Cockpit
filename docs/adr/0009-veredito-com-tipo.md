# Veredito aprova ou exige mudanças

## Contexto

Todo Veredito liberava o commit do código revisado, mesmo quando o texto pedia correções. E os Revisores recebiam os Vereditos anteriores de `docs/vereditos.md`, um arquivo que o Construtor pode editar.

## Decisão

No Impasse o humano escolhe um de dois Vereditos:

- **Aprovar o código atual**: há Acordo sobre o que foi revisado, se nada mudou durante a espera.
- **Exigir mudanças**: não há Acordo. A Tarefa volta ao Construtor, que corrige e pede nova Rodada. A contagem de Rodadas recomeça depois do Veredito: se os Bloqueantes persistirem pelo mesmo limite de Rodadas, há novo Impasse.

Os Revisores passam a receber os Vereditos guardados pelo Cockpit no SQLite. `docs/vereditos.md` continua sendo gravado, como registro legível no projeto.

## Consequências

- Vereditos antigos presentes no Histórico continuam valendo como diretriz, sem tipo.
- Texto escrito à mão em `docs/vereditos.md` não chega mais aos Revisores como diretriz. Ele só aparece a eles quando faz parte do diff.
- Outra máquina ou outro perfil de usuário não herda os Vereditos pelo repositório.
