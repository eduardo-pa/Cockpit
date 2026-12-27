import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  extrairErroCodex,
  mensagemErroCodex,
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaCodexJsonl,
  PRAZO_REVISAO_MS,
  SCHEMA_PARECER_REVISOR,
  type EntradaRevisao,
  type OpcoesChamadaRevisor,
  type ParecerRevisor,
  type RevisorPort
} from '../../domain/revisor'
import { ambienteRevisor, ARGS_CODEX_ASSINATURA, resolverAgente, validarAssinatura } from '../assinaturas'
import type { ComandoResolvido } from '../resolver-executavel'
import { copiarArquivosRevisaveis } from './git-diff'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './executar-cli'

export interface OpcoesAdaptadorCodex {
  modelo?: string
  esforco?: 'low' | 'medium' | 'high'
  comandoResolvido?: ComandoResolvido
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  validar?: typeof validarAssinatura
  copiar?: typeof copiarArquivosRevisaveis
}

/**
 * Adaptador do Revisor Codex CLI (`codex exec --sandbox read-only`).
 * Resolve o executável absoluto (ou shim npm → `node.exe + codex.js`) sem `cmd.exe`,
 * envia o prompt via stdin e remove o arquivo temporário do JSON Schema ao finalizar.
 * Sem modelo explícito, vale o padrão do próprio CLI.
 */
export function criarRevisorCodex(opcoesAdaptador: OpcoesAdaptadorCodex = {}): RevisorPort {
  const modelo = (opcoesAdaptador.modelo ?? process.env['COCKPIT_CODEX_MODEL'])?.trim()
  const esforco = opcoesAdaptador.esforco ?? 'medium'
  const rodar = opcoesAdaptador.executar ?? executarCli
  const validar = opcoesAdaptador.validar ?? validarAssinatura
  const copiar = opcoesAdaptador.copiar ?? copiarArquivosRevisaveis

  return {
    nome: 'codex',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
      const comando = opcoesAdaptador.comandoResolvido ?? resolverAgente('codex', opcoes.pastaProjeto)
      const env = ambienteRevisor()
      const sinal = opcoes.sinal ? { sinal: opcoes.sinal } : {}
      await validar({ agente: 'codex', comando, cwd: tmpdir(), env, executar: rodar, ...sinal })

      const pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-codex-'))
      const caminhoSchema = join(pastaTemp, 'parecer-schema.json')
      try {
        writeFileSync(caminhoSchema, JSON.stringify(SCHEMA_PARECER_REVISOR, null, 2), 'utf8')
        const prompt = montarPromptRevisao(entrada)
        // O CLI só enxerga uma cópia do que o Git não ignora: `.env` e afins ficam de fora.
        const copia = join(pastaTemp, 'copia-projeto')
        await copiar(opcoes.pastaProjeto, copia, opcoes.sinal)

        const resultado = await rodar({
          comando: comando.arquivo,
          args: [
            ...comando.args,
            'exec',
            '--sandbox',
            'read-only',
            '--ephemeral',
            '--skip-git-repo-check',
            '--ignore-user-config',
            ...(modelo ? ['-m', modelo] : []),
            ...ARGS_CODEX_ASSINATURA,
            '-c',
            `model_reasoning_effort=${esforco}`,
            '--output-schema',
            caminhoSchema,
            '--json',
            '-C',
            copia,
            '-'
          ],
          cwd: copia,
          env,
          stdin: prompt,
          timeoutMs: opcoes.timeoutMs ?? PRAZO_REVISAO_MS,
          ...sinal
        })

        if (resultado.codigo !== 0) {
          // O diagnóstico real vem no JSONL; o stderr traz avisos (WARN) que o esconderiam.
          const detalhe =
            extrairErroCodex(resultado.stdout) ??
            mensagemErroCodex(resultado.stderr.split(/\r?\n/).find((l) => /^error\b/i.test(l))) ??
            'sem diagnóstico do CLI'
          throw new Error(`Codex encerrou com código ${resultado.codigo}: ${detalhe}`)
        }

        const { texto, uso } = parsearSaidaCodexJsonl(resultado.stdout)
        return parsearParecerRevisor('codex', texto, uso)
      } finally {
        try {
          // Um processo recém-encerrado ainda segura a pasta por um instante no Windows.
          await rm(pastaTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        } catch {
          // Melhor esforço ao limpar arquivo temporário.
        }
      }
    }
  }
}
