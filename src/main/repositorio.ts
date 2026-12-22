import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { RegistroConsumo } from '../domain/consumo'
import type { NomeAgente } from '../domain/revisor'
import type { Tarefa } from '../domain/rodadas'

export interface RepositorioCockpit {
  salvarTarefa(projeto: string, tarefa: Tarefa): void
  listarTarefas(projeto: string): Tarefa[]
  registrarConsumo(registro: RegistroConsumo): void
  listarConsumos(desdeIso: string): RegistroConsumo[]
  fechar(): void
}

/**
 * Persistência local em SQLite usando `node:sqlite` (nativo no Node 24+).
 * Guarda histórico de Tarefas/Rodadas/Vereditos e consumo por Agente.
 */
export function abrirRepositorioSqlite(caminhoBanco: string): RepositorioCockpit {
  mkdirSync(dirname(caminhoBanco), { recursive: true })
  const db = new DatabaseSync(caminhoBanco)

  db.exec(`
    CREATE TABLE IF NOT EXISTS tarefas (
      id TEXT PRIMARY KEY,
      projeto TEXT NOT NULL,
      atualizada_em TEXT NOT NULL,
      dados_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tarefas_projeto ON tarefas(projeto, atualizada_em DESC);

    CREATE TABLE IF NOT EXISTS consumos (
      id TEXT PRIMARY KEY,
      agente TEXT NOT NULL,
      projeto TEXT NOT NULL,
      tokens_entrada INTEGER NOT NULL,
      tokens_saida INTEGER NOT NULL,
      tokens_total INTEGER NOT NULL,
      estimativa INTEGER NOT NULL,
      criado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_consumos_criado ON consumos(criado_em);
  `)

  const stmtSalvarTarefa = db.prepare(`
    INSERT INTO tarefas (id, projeto, atualizada_em, dados_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      atualizada_em = excluded.atualizada_em,
      dados_json = excluded.dados_json
  `)

  const stmtListarTarefas = db.prepare(`
    SELECT dados_json FROM tarefas
    WHERE projeto = ?
    ORDER BY atualizada_em DESC
  `)

  const stmtRegistrarConsumo = db.prepare(`
    INSERT INTO consumos (id, agente, projeto, tokens_entrada, tokens_saida, tokens_total, estimativa, criado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      tokens_entrada = excluded.tokens_entrada,
      tokens_saida = excluded.tokens_saida,
      tokens_total = excluded.tokens_total,
      estimativa = excluded.estimativa,
      criado_em = excluded.criado_em
    WHERE excluded.tokens_total >= consumos.tokens_total
  `)

  const stmtListarConsumos = db.prepare(`
    SELECT id, agente, projeto, tokens_entrada, tokens_saida, tokens_total, estimativa, criado_em
    FROM consumos
    WHERE criado_em >= ?
    ORDER BY criado_em ASC
  `)

  return {
    salvarTarefa(projeto, tarefa) {
      stmtSalvarTarefa.run(tarefa.id, projeto, tarefa.atualizadaEm, JSON.stringify(tarefa))
    },
    listarTarefas(projeto) {
      const linhas = stmtListarTarefas.all(projeto) as { dados_json: string }[]
      const tarefas: Tarefa[] = []
      for (const l of linhas) {
        try {
          tarefas.push(JSON.parse(l.dados_json) as Tarefa)
        } catch {
          // Ignora registro corrompido sem quebrar o histórico.
        }
      }
      return tarefas
    },
    registrarConsumo(r) {
      stmtRegistrarConsumo.run(
        r.id,
        r.agente,
        r.projeto,
        r.tokensEntrada,
        r.tokensSaida,
        r.tokensTotal,
        r.estimativa ? 1 : 0,
        r.criadoEm
      )
    },
    listarConsumos(desdeIso) {
      const linhas = stmtListarConsumos.all(desdeIso) as {
        id: string
        agente: NomeAgente
        projeto: string
        tokens_entrada: number
        tokens_saida: number
        tokens_total: number
        estimativa: number
        criado_em: string
      }[]
      return linhas.map((l) => ({
        id: l.id,
        agente: l.agente,
        projeto: l.projeto,
        tokensEntrada: l.tokens_entrada,
        tokensSaida: l.tokens_saida,
        tokensTotal: l.tokens_total,
        estimativa: l.estimativa === 1,
        criadoEm: l.criado_em
      }))
    },
    fechar() {
      db.close()
    }
  }
}
