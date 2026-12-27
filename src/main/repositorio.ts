import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, win32 } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { LinhaAgregadaConsumo, RegistroConsumo } from '../domain/consumo'
import { PAPEIS_PADRAO, validarPapeis, type Papeis } from '../domain/papeis'
import type { NomeAgente, ParecerRevisor } from '../domain/revisor'
import type { Tarefa } from '../domain/rodadas'

export interface RepositorioCockpit {
  salvarTarefa(projeto: string, tarefa: Tarefa): void
  listarTarefas(projeto: string): Tarefa[]
  /** Só projetos sem registro recebem o padrão. Registro inválido exige escolha humana. */
  lerPapeis(projeto: string): Papeis | undefined
  salvarPapeis(projeto: string, papeis: Papeis): void
  registrarConsumo(registro: RegistroConsumo): void
  registrarConsumos(registros: RegistroConsumo[]): void
  listarConsumos(desdeIso: string): RegistroConsumo[]
  /** Sem `ateIso` não há limite superior; sem `projeto`, soma todos os projetos. */
  agregarConsumo(inicioHojeIso: string, inicioSemanaIso: string, ateIso?: string, projeto?: string): LinhaAgregadaConsumo[]
  fechar(): void
}

/** O consumo pertence ao parecer recebido, independentemente do desfecho da Rodada. */
export function registrarConsumoParecer(
  repo: RepositorioCockpit,
  projeto: string,
  tarefaId: string,
  rodada: number,
  parecer: ParecerRevisor
): boolean {
  if (!parecer.uso) return false
  repo.registrarConsumo({
    id: `${parecer.revisor}:${tarefaId}:r${rodada}:${randomUUID()}`,
    agente: parecer.revisor,
    projeto,
    tokensEntrada: parecer.uso.entrada,
    tokensSaida: parecer.uso.saida,
    tokensTotal: parecer.uso.total,
    estimativa: parecer.uso.estimativa,
    criadoEm: new Date().toISOString()
  })
  return true
}

/** Chave de comparação de pastas no Windows: ignora caixa, tipo de barra e barra final. */
function chavePasta(caminho: string): string {
  return win32.normalize(caminho).replace(/\\+$/, '').toLowerCase()
}

function normalizarIso(valor: string): string {
  const ms = Date.parse(valor)
  return Number.isNaN(ms) ? new Date().toISOString() : new Date(ms).toISOString()
}

/**
 * Persistência local em SQLite usando `node:sqlite` (nativo no Node 24+).
 * Guarda histórico de Tarefas/Rodadas/Vereditos e consumo por Agente,
 * com gravações em transação e agregação diretamente em SQL (S04).
 */
export function abrirRepositorioSqlite(caminhoBanco: string): RepositorioCockpit {
  mkdirSync(dirname(caminhoBanco), { recursive: true })
  const db = new DatabaseSync(caminhoBanco)

  // Espera um escritor concorrente em vez de falhar na hora.
  db.exec('PRAGMA busy_timeout = 5000')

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

    CREATE TABLE IF NOT EXISTS papeis (
      projeto TEXT PRIMARY KEY,
      dados_json TEXT NOT NULL
    );
  `)

  // `lower()` do SQLite só cobre ASCII; a comparação fica em JS.
  db.function('chave_pasta', { deterministic: true }, (caminho) => chavePasta(String(caminho)))

  const stmtLerPapeis = db.prepare(`
    SELECT projeto, dados_json FROM papeis WHERE chave_pasta(projeto) = ?
    ORDER BY projeto = ? DESC LIMIT 1
  `)
  const buscarPapeis = (projeto: string) =>
    stmtLerPapeis.get(chavePasta(projeto), projeto) as { projeto: string; dados_json: string } | undefined
  const stmtSalvarPapeis = db.prepare(`
    INSERT INTO papeis (projeto, dados_json) VALUES (?, ?)
    ON CONFLICT(projeto) DO UPDATE SET dados_json = excluded.dados_json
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
    WHERE chave_pasta(projeto) = ?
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

  const stmtAgregarConsumo = db.prepare(`
    SELECT
      agente,
      MAX(estimativa) AS estimativa,
      SUM(CASE WHEN criado_em >= ? THEN tokens_entrada ELSE 0 END) AS hoje_entrada,
      SUM(CASE WHEN criado_em >= ? THEN tokens_saida ELSE 0 END) AS hoje_saida,
      SUM(CASE WHEN criado_em >= ? THEN tokens_total ELSE 0 END) AS hoje_total,
      SUM(CASE WHEN criado_em >= ? THEN 1 ELSE 0 END) AS hoje_chamadas,
      SUM(tokens_entrada) AS semana_entrada,
      SUM(tokens_saida) AS semana_saida,
      SUM(tokens_total) AS semana_total,
      COUNT(*) AS semana_chamadas
    FROM consumos
    WHERE criado_em >= ? AND criado_em <= ?
      AND (? IS NULL OR chave_pasta(projeto) = ?)
    GROUP BY agente
  `)

  const gravarUm = (r: RegistroConsumo): void => {
    stmtRegistrarConsumo.run(
      r.id,
      r.agente,
      r.projeto,
      r.tokensEntrada,
      r.tokensSaida,
      r.tokensTotal,
      r.estimativa ? 1 : 0,
      normalizarIso(r.criadoEm)
    )
  }

  return {
    salvarTarefa(projeto, tarefa) {
      stmtSalvarTarefa.run(tarefa.id, projeto, normalizarIso(tarefa.atualizadaEm), JSON.stringify(tarefa))
    },
    listarTarefas(projeto) {
      const linhas = stmtListarTarefas.all(chavePasta(projeto)) as { dados_json: string }[]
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
    lerPapeis(projeto) {
      const linha = buscarPapeis(projeto)
      if (!linha) return PAPEIS_PADRAO
      try {
        return validarPapeis(JSON.parse(linha.dados_json))
      } catch {
        return undefined
      }
    },
    salvarPapeis(projeto, papeis) {
      const validos = validarPapeis(papeis)
      if (!validos) throw new Error('Papéis inválidos.')
      stmtSalvarPapeis.run(buscarPapeis(projeto)?.projeto ?? projeto, JSON.stringify(validos))
    },
    registrarConsumo(r) {
      gravarUm(r)
    },
    registrarConsumos(registros) {
      if (registros.length === 0) return
      db.exec('BEGIN')
      try {
        for (const r of registros) gravarUm(r)
        db.exec('COMMIT')
      } catch (erro) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignora erro de rollback.
        }
        throw erro
      }
    },
    listarConsumos(desdeIso) {
      const linhas = stmtListarConsumos.all(normalizarIso(desdeIso)) as {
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
    agregarConsumo(inicioHojeIso, inicioSemanaIso, ateIso, projeto) {
      const hoje = normalizarIso(inicioHojeIso)
      const semana = normalizarIso(inicioSemanaIso)
      const ate = normalizarIso(ateIso ?? '9999-12-31T23:59:59.999Z')
      const chave = projeto === undefined ? null : chavePasta(projeto)
      const linhas = stmtAgregarConsumo.all(hoje, hoje, hoje, hoje, semana, ate, chave, chave) as {
        agente: NomeAgente
        estimativa: number
        hoje_entrada: number
        hoje_saida: number
        hoje_total: number
        hoje_chamadas: number
        semana_entrada: number
        semana_saida: number
        semana_total: number
        semana_chamadas: number
      }[]
      return linhas.map((l) => ({
        agente: l.agente,
        estimativa: l.estimativa === 1,
        hojeEntrada: Number(l.hoje_entrada ?? 0),
        hojeSaida: Number(l.hoje_saida ?? 0),
        hojeTotal: Number(l.hoje_total ?? 0),
        hojeChamadas: Number(l.hoje_chamadas ?? 0),
        semanaEntrada: Number(l.semana_entrada ?? 0),
        semanaSaida: Number(l.semana_saida ?? 0),
        semanaTotal: Number(l.semana_total ?? 0),
        semanaChamadas: Number(l.semana_chamadas ?? 0)
      }))
    },
    fechar() {
      db.close()
    }
  }
}
