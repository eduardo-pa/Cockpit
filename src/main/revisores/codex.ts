import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaCodexJsonl,
  SCHEMA_PARECER_REVISOR,
  type EntradaRevisao,
  type OpcoesChamadaRevisor,
  type ParecerRevisor,
  type RevisorPort
} from '../../domain/revisor'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './executar-cli'

export interface OpcoesAdaptadorCodex {
  modelo?: string
  esforco?: 'low' | 'medium' | 'high'
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
}

export const MODELO_CODEX_PADRAO = 'gpt-6.1-terra'

/**
 * Adaptador do Revisor Codex CLI (`codex exec --sandbox read-only`).
 * Envia o prompt (com o diff real calculado pelo Cockpit) via stdin e
 * remove o arquivo temporário do JSON Schema ao finalizar.
 */
export function criarRevisorCodex(opcoesAdaptador: OpcoesAdaptadorCodex = {}): RevisorPort {
  const modelo = opcoesAdaptador.modelo ?? process.env['COCKPIT_CODEX_MODEL'] ?? MODELO_CODEX_PADRAO
  const esforco = opcoesAdaptador.esforco ?? 'medium'
  const rodar = opcoesAdaptador.executar ?? executarCli

  return {
    nome: 'codex',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
      const pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-codex-'))
      const caminhoSchema = join(pastaTemp, 'parecer-schema.json')
      try {
        writeFileSync(caminhoSchema, JSON.stringify(SCHEMA_PARECER_REVISOR, null, 2), 'utf8')
        const prompt = montarPromptRevisao(entrada)

        const resultado = await rodar({
          comando: 'codex',
          args: [
            'exec',
            '--sandbox',
            'read-only',
            '--ephemeral',
            '--ignore-user-config',
            '-m',
            modelo,
            '-c',
            `model_reasoning_effort=${esforco}`,
            '--output-schema',
            caminhoSchema,
            '--json',
            '-C',
            opcoes.pastaProjeto,
            '-'
          ],
          cwd: opcoes.pastaProjeto,
          stdin: prompt,
          ...(opcoes.timeoutMs !== undefined ? { timeoutMs: opcoes.timeoutMs } : {}),
          ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
        })

        if (resultado.codigo !== 0) {
          const detalhe = resultado.stderr.trim() || resultado.stdout.trim() || `código ${resultado.codigo}`
          throw new Error(`Codex encerrou com código ${resultado.codigo}: ${detalhe.slice(0, 500)}`)
        }

        const { texto, uso } = parsearSaidaCodexJsonl(resultado.stdout)
        return parsearParecerRevisor('codex', texto, uso)
      } finally {
        try {
          rmSync(pastaTemp, { recursive: true, force: true })
        } catch {
          // Melhor esforço ao limpar arquivo temporário.
        }
      }
    }
  }
}
