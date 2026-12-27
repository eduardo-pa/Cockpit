import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sanitizarTexto } from '../../domain/protecao-credenciais'
import {
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaAgyJson,
  PRAZO_REVISAO_MS,
  SCHEMA_PARECER_REVISOR,
  type EntradaRevisao,
  type OpcoesChamadaRevisor,
  type ParecerRevisor,
  type RevisorPort
} from '../../domain/revisor'
import { ambienteRevisor, ARGS_AGY_SEM_CREDITOS, modeloAgy, resolverAgente, validarAssinatura } from '../assinaturas'
import type { ComandoResolvido } from '../resolver-executavel'
import { copiarArquivosRevisaveis } from './git-diff'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './executar-cli'

const LIMITE_PROMPT_DIRETO_CHARS = 20_000

export interface OpcoesAdaptadorAgy {
  modelo?: string
  copiar?: typeof copiarArquivosRevisaveis
  comandoResolvido?: ComandoResolvido
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  validar?: typeof validarAssinatura
}

/**
 * Adaptador do Revisor Antigravity CLI (`agy --mode plan --sandbox`).
 * Resolve caminho absoluto confiável (sem `cmd.exe`) e usa arquivo temporário
 * quando o prompt ultrapassa 20.000 caracteres.
 */
export function criarRevisorAgy(opcoesAdaptador: OpcoesAdaptadorAgy = {}): RevisorPort {
  const validar = opcoesAdaptador.validar ?? validarAssinatura
  const copiar = opcoesAdaptador.copiar ?? copiarArquivosRevisaveis
  const rodar = opcoesAdaptador.executar ?? executarCli

  return {
    nome: 'agy',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
      const comando = opcoesAdaptador.comandoResolvido ?? resolverAgente('agy', opcoes.pastaProjeto)
      const modelo = modeloAgy(opcoesAdaptador.modelo)
      const env = ambienteRevisor()
      await validar({
        agente: 'agy',
        comando,
        // Fora do projeto: o CLI não carrega a configuração dele.
        cwd: tmpdir(),
        env,
        executar: rodar,
        ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
      })

      const pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-agy-'))
      const caminhoSchema = join(pastaTemp, 'parecer-schema.json')
      // O CLI só enxerga uma cópia do que o Git não ignora: `.env` e afins ficam de fora.
      const cwdExecucao = join(pastaTemp, 'copia-projeto')
      try {
        writeFileSync(caminhoSchema, JSON.stringify(SCHEMA_PARECER_REVISOR, null, 2), 'utf8')
        await copiar(opcoes.pastaProjeto, cwdExecucao, opcoes.sinal)

        const promptCompleto = montarPromptRevisao(entrada)
        const args = [
          ...comando.args,
          ...ARGS_AGY_SEM_CREDITOS,
          '--mode',
          'plan',
          '--sandbox',
          '--output-format',
          'json',
          '--json-schema',
          caminhoSchema,
          '--model',
          modelo
        ]

        if (promptCompleto.length > LIMITE_PROMPT_DIRETO_CHARS) {
          const caminhoPrompt = join(pastaTemp, 'prompt-revisao.md')
          writeFileSync(caminhoPrompt, promptCompleto, 'utf8')
          args.push(
            '--add-dir',
            pastaTemp,
            '-p',
            `Leia integralmente o arquivo "${caminhoPrompt}" e siga as instruções de revisão, devolvendo apenas o JSON pedido.`
          )
        } else {
          args.push('-p', promptCompleto)
        }

        const resultado = await rodar({
          comando: comando.arquivo,
          args,
          cwd: cwdExecucao,
          env,
          timeoutMs: opcoes.timeoutMs ?? PRAZO_REVISAO_MS,
          ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
        })

        if (resultado.codigo !== 0) {
          const detalhe = sanitizarTexto(resultado.stderr.trim() || resultado.stdout.trim()).texto
          throw new Error(`AGY encerrou com código ${resultado.codigo}: ${detalhe.slice(0, 500)}`)
        }

        const { texto, uso } = parsearSaidaAgyJson(resultado.stdout)
        return parsearParecerRevisor('agy', texto, uso)
      } finally {
        try {
          // Um processo recém-encerrado ainda segura a pasta por um instante no Windows.
          await rm(pastaTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        } catch {
          // Melhor esforço ao limpar pasta temporária.
        }
      }
    }
  }
}
