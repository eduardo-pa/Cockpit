# Aceite de diff incompleto e Tarefa que sobrevive ao reinício

## Contexto

Um binário, um arquivo sensível ou uma linha redigida deixavam o diff sempre incompleto, e nunca havia Acordo. A Tarefa ativa vivia só na memória: reiniciar zerava as Rodadas, os Bloqueantes e o Impasse. Não havia como abandonar uma Tarefa.

## Decisão

- O humano pode **aceitar o diff incompleto** quando essa é a única pendência: sem Bloqueantes, sem falha de Revisor e com todo o conteúdo dentro da identificação (nada truncado nem ilegível). O aceite fica na Rodada. Os Agentes não têm como fazê-lo.
- A Tarefa ativa é restaurada do SQLite ao abrir o projeto. Um Impasse volta a esperar o Veredito; uma revisão interrompida vira falha.
- O humano pode **encerrar a Tarefa** (sem Acordo) e **marcá-la como crítica**.

## Consequências

- O aceite libera o commit de conteúdo que nenhum Revisor viu. A tela lista o que ficou de fora antes da confirmação.
- O texto devolvido por um Veredito dado depois do reinício não chega ao Construtor: a chamada original já morreu. O humano o avisa.
- Codex e Gemini passam a rodar numa cópia do que o Git não ignora. Isso reduz, mas não impede, a leitura de arquivos por caminho absoluto.
