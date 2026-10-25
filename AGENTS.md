# Padrões do projeto Cockpit

Lido por todos os Agentes (Construtor e Revisores).

## Contexto

- Vocabulário do domínio: `GLOSSARY.md`. Use esses termos no código e nos textos (Rodada, Impasse, Veredito…), não os da lista _Evitar_.
- Decisões de arquitetura: `docs/adr/`. Não contrarie um ADR sem propor um novo.
- Ordem de construção: `docs/PLANO.md`.

## Código

- TypeScript estrito. Nada de `any` sem comentário justificando.
- Lógica de domínio (Rodadas, Acordo, Impasse) fica em módulos puros, sem importar Electron, e tem testes Vitest.
- Processos externos (`claude`, `agy`, `codex`, `git`) só são chamados pelo processo principal, nunca pelo renderer.
- Renderer com `contextIsolation`, `sandbox` e sem `nodeIntegration`; tudo que ele precisa passa pelo preload.
- O Cockpit nunca escreve no terminal do Claude em nome do humano (ADR 0002).

## Antes de considerar uma mudança pronta

- `npm run typecheck` e `npm test` passando.
- Windows é a única plataforma da v1.
