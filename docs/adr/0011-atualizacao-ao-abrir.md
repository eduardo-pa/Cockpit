# O Cockpit se atualiza ao abrir

## Contexto

Cada versão exigia baixar e executar o instalador à mão. O humano quer um instalador único e que o Cockpit se atualize sozinho.

## Decisão

- Ao abrir, antes de escolher a pasta e iniciar a sessão, o Cockpit consulta a última versão publicada nos Releases do GitHub (`electron-updater`). Se houver uma nova, baixa, fecha, instala em silêncio e reabre.
- A atualização só acontece na abertura, então nunca interrompe uma Rodada, um Impasse ou o terminal.
- Sem rede, com a consulta acima de 5 s, com falha no download ou se o humano fechar a janela de progresso, o Cockpit abre na versão atual.
- Uma versão cuja instalação já falhou só é tentada de novo se o humano pedir.
- Enviar uma tag `v*` gera o instalador no GitHub Actions como rascunho. O humano publica.

## Consequências

- O instalador é sempre baixado inteiro (cerca de 110 MB).
- O instalador não é assinado. O SHA512 do `latest.yml` detecta um download corrompido, mas quem controlar a conta do GitHub consegue distribuir código a todas as instalações.
- Cada abertura faz uma requisição ao GitHub, sem dados do projeto.
- Versões até a 1.1.1 não têm o atualizador. A 1.2.0 precisa ser instalada à mão uma vez.
