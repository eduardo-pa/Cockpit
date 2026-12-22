import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { NomeRevisor, RevisorPort } from '../domain/revisor'
import { criarOrquestradorSessao } from './orquestrador-sessao'
import { abrirRepositorioSqlite, registrarConsumoParecer } from './repositorio'

function revisor(nome: NomeRevisor, total: number, espera?: Promise<void>): RevisorPort {
  return {
    nome,
    async revisar() {
      await espera
      return {
        revisor: nome, semBloqueantes: true, resumo: 'Sem Bloqueantes', bloqueantes: [], sugestoes: [],
        uso: { entrada: total - 1, saida: 1, total, estimativa: false }
      }
    }
  }
}

it('persiste cada parecer e seu consumo uma única vez, com Acordo só após ambos os Revisores', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'cockpit-progresso-'))
  const repo = abrirRepositorioSqlite(':memory:')
  let concluirPrincipal!: () => void
  const espera = new Promise<void>((resolve) => { concluirPrincipal = resolve })
  const sessao = criarOrquestradorSessao({
    pastaProjeto: pasta,
    revisorPrincipal: revisor('codex', 10, espera),
    revisorSecundario: revisor('agy', 20),
    obterDiff: async () => ({
      texto: '+linha', vazio: false, incompleto: false, motivosIncompleto: [], arquivos: ['a.ts'], identificacao: 'h1'
    }),
    obterIdentificacao: async () => 'h1',
    aoAtualizar: (tarefa) => repo.salvarTarefa(pasta, tarefa),
    aoRegistrarParecer: (tarefa, rodada, parecer) => {
      registrarConsumoParecer(repo, pasta, tarefa.id, rodada, parecer)
    }
  })
  const historico = () => repo.listarTarefas(pasta)
  const consumos = () => repo.listarConsumos('1970-01-01T00:00:00Z').map((c) => [c.agente, c.tokensTotal]).sort()

  try {
    const pedido = sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R', tarefa_critica: true })
    await vi.waitFor(() => expect(historico()[0]?.rodadas[0]?.pareceres).toHaveLength(1))
    expect(historico()).toMatchObject([{
      estado: 'em_revisao',
      rodadas: [{
        status: 'em_andamento',
        pareceres: [{ revisor: 'agy' }],
        execucoes: [{ revisor: 'codex', estado: 'revisando' }, { revisor: 'agy', estado: 'concluida' }]
      }]
    }])
    expect(consumos()).toEqual([['agy', 20]])

    concluirPrincipal()
    expect(await pedido).toContain('Acordo alcançado')
    expect(historico()).toMatchObject([{
      estado: 'acordo',
      identificacaoAcordo: 'h1',
      rodadas: [{
        status: 'concluida',
        pareceres: [{ revisor: 'codex' }, { revisor: 'agy' }],
        execucoes: [{ estado: 'concluida' }, { estado: 'concluida' }]
      }]
    }])
    expect(consumos()).toEqual([['agy', 20], ['codex', 10]])
  } finally {
    sessao.encerrar()
    repo.fechar()
    rmSync(pasta, { recursive: true, force: true })
  }
})
