# Construtor local com proposta de arquivo

Esta decisão substitui a seção sobre o Construtor local do [ADR 0007](0007-construtor-local-e-reserva.md). A reserva, a revisão manual e os outros Papéis continuam iguais.

## Contexto

Nas duas tentativas de criar uma página com o Qwen 2.5 Coder 14B, o terminal tinha permissão de escrita e a sessão terminou sem chamar ferramentas. As entradas consumiram 7.233 e 6.353 tokens de um contexto de 8.192. O LM Studio já consegue restringir a resposta do Revisor local com JSON Schema.

## Decisão

O humano escolhe um arquivo por proposta. O processo principal confere o identificador ao gerar, lê o arquivo inteiro se existir e envia a Tarefa, o caminho relativo e o conteúdo ao LM Studio local pela mesma conexão do Revisor. A resposta só pode fornecer o novo conteúdo. Não há terminal, comandos, exclusões, criação de diretórios, substituição de Agente ou revisão automática.

O Cockpit mostra o texto para conferência. Aplicar exige o identificador da proposta guardada na sessão, a mesma base em disco e ausência de Rodada ou Impasse em andamento. O processo principal confere novamente o caminho e o conteúdo, grava e verifica o resultado. Descartar, cancelar ou sair da sessão invalida a proposta.

## Consequências

A Tarefa pode ser repetida para editar outro arquivo. O limite de tamanho preserva espaço para a resposta em modelos pequenos. O Construtor não explora o repositório, não lê instruções de outros arquivos e não executa testes. Cabe ao humano conferir a proposta e testar o código antes de usá-lo. Os Revisores remotos recebem o diff apenas mediante pedido de revisão.
