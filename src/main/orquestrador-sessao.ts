import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ParecerRevisor, RevisorPort } from '../domain/revisor'
import { OrquestradorRodadas, type DiffCalculado, type Tarefa, type Veredito } from '../domain/rodadas'
import { acrescentarVeredito } from '../domain/vereditos'
import type { EntradaPedirRevisao } from './mcp-servidor'
import { criarRevisorAgy } from './revisores/agy'
import { criarRevisorCodex } from './revisores/codex'
import { obterDiffProjeto } from './revisores/git-diff'

export interface OpcoesOrquestradorSessao {
  pastaProjeto: string
  revisorPrincipal?: RevisorPort
  revisorSecundario?: RevisorPort
  obterDiff?: () => Promise<DiffCalculado>
  aoAtualizar?: (tarefa: Tarefa) => void
  aoRegistrarParecer?: (tarefa: Tarefa, rodada: number, parecer: ParecerRevisor) => void
}

export interface OrquestradorSessao {
  pedirRevisao(entrada: EntradaPedirRevisao): Promise<string>
  obterTarefaAtiva(): Tarefa | undefined
  responderVeredito(tarefaId: string, decisao: string): { ok: boolean; motivo?: string }
  encerrar(): void
}

function lerOpcional(caminho: string): string | undefined {
  try {
    return readFileSync(caminho, 'utf8')
  } catch (erro) {
    const codigo = (erro as NodeJS.ErrnoException).code
    if (codigo === 'ENOENT') return undefined
    throw erro
  }
}

/**
 * Conecta o `OrquestradorRodadas` aos arquivos reais do projeto (`AGENTS.md`,
 * `docs/vereditos.md`, `git diff`) e à resolução de Veredito via Cockpit.
 */
export function criarOrquestradorSessao(opcoes: OpcoesOrquestradorSessao): OrquestradorSessao {
  let esperaVeredito:
    | { tarefaId: string; resolver: (v: Veredito) => void; rejeitar: (e: Error) => void }
    | undefined

  const orquestrador = new OrquestradorRodadas({
    revisorPrincipal: opcoes.revisorPrincipal ?? criarRevisorAgy(),
    revisorSecundario: opcoes.revisorSecundario ?? criarRevisorCodex(),
    pastaProjeto: opcoes.pastaProjeto,
    obterDiff: opcoes.obterDiff ?? (() => obterDiffProjeto(opcoes.pastaProjeto)),
    lerAgentsMd: async () => lerOpcional(join(opcoes.pastaProjeto, 'AGENTS.md')),
    lerVereditosMd: async () => lerOpcional(join(opcoes.pastaProjeto, 'docs', 'vereditos.md')),
    gravarVeredito: async (tarefa, veredito) => {
      const dirDocs = join(opcoes.pastaProjeto, 'docs')
      mkdirSync(dirDocs, { recursive: true })
      const caminho = join(dirDocs, 'vereditos.md')
      const atual = lerOpcional(caminho) ?? ''
      const novo = acrescentarVeredito(atual, {
        tarefa: tarefa.titulo,
        rodadas: tarefa.rodadas.length,
        critica: tarefa.critica,
        decisao: veredito.decisao,
        criadoEm: veredito.emitidoEm
      })
      writeFileSync(caminho, novo, 'utf8')
    },
    aguardarVeredito: (tarefa) =>
      new Promise<Veredito>((resolve, reject) => {
        esperaVeredito = { tarefaId: tarefa.id, resolver: resolve, rejeitar: reject }
      }),
    aoAtualizar: (tarefa) => opcoes.aoAtualizar?.(tarefa),
    aoRegistrarParecer: (tarefa, rodada, parecer) => opcoes.aoRegistrarParecer?.(tarefa, rodada, parecer)
  })

  return {
    async pedirRevisao(entrada) {
      const res = await orquestrador.pedirRevisao({
        tarefa: entrada.tarefa,
        resumoMudanca: entrada.resumo_mudanca,
        ...(entrada.tarefa_critica !== undefined ? { tarefaCritica: entrada.tarefa_critica } : {}),
        ...(entrada.argumentos_construtor !== undefined ? { argumentosConstrutor: entrada.argumentos_construtor } : {})
      })
      return res.textoConstrutor
    },
    obterTarefaAtiva: () => orquestrador.obterTarefaAtiva(),
    responderVeredito(tarefaId, decisao) {
      if (!esperaVeredito || esperaVeredito.tarefaId !== tarefaId) {
        return { ok: false, motivo: 'Não há Impasse pendente para esta tarefa.' }
      }
      if (!decisao.trim()) {
        return { ok: false, motivo: 'Informe a decisão do Veredito.' }
      }
      const atual = esperaVeredito
      esperaVeredito = undefined
      atual.resolver({ decisao: decisao.trim(), emitidoEm: new Date().toISOString() })
      return { ok: true }
    },
    encerrar() {
      if (esperaVeredito) {
        const atual = esperaVeredito
        esperaVeredito = undefined
        atual.rejeitar(new Error('Sessão encerrada antes do Veredito.'))
      }
    }
  }
}
