import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, sep } from 'node:path'
import { ehCaminhoSensivel, sanitizarTexto } from '../../domain/protecao-credenciais'
import {
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaAgyJson,
  SCHEMA_PARECER_REVISOR,
  type EntradaRevisao,
  type OpcoesChamadaRevisor,
  type ParecerRevisor,
  type RevisorPort
} from '../../domain/revisor'
import { ambienteLimpo, ARGS_AGY_SEM_CREDITOS, modeloAgy, resolverAgente, validarAssinatura } from '../assinaturas'
import type { ComandoResolvido } from '../resolver-executavel'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './executar-cli'

/**
 * Validado empiricamente no Windows: `agy --mode plan --sandbox` negou
 * criação de arquivos e `RunCommand` (`denied_actions`). Ainda assim,
 * `usarCopiaDescartavel` fica disponível como opção de isolamento extra.
 */
export const USAR_COPIA_DESCARTAVEL_PADRAO = false
const LIMITE_PROMPT_DIRETO_CHARS = 20_000

export interface OpcoesAdaptadorAgy {
  modelo?: string
  usarCopiaDescartavel?: boolean
  comandoResolvido?: ComandoResolvido
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  validar?: typeof validarAssinatura
}

function copiarProjetoDescartavel(origem: string, destino: string): void {
  cpSync(origem, destino, {
    recursive: true,
    filter: (caminho) => {
      if (caminho === origem) return true
      const rel = relative(origem, caminho)
      const partes = rel.split(sep)
      if (partes.includes('node_modules') || partes.includes('out') || partes.includes('.git')) {
        return false
      }
      return !ehCaminhoSensivel(basename(caminho))
    }
  })
}

/**
 * Adaptador do Revisor Antigravity CLI (`agy --mode plan --sandbox`).
 * Resolve caminho absoluto confiável (sem `cmd.exe`) e usa arquivo temporário
 * quando o prompt ultrapassa 20.000 caracteres.
 */
export function criarRevisorAgy(opcoesAdaptador: OpcoesAdaptadorAgy = {}): RevisorPort {
  const validar = opcoesAdaptador.validar ?? validarAssinatura
  const usarCopiaDescartavel = opcoesAdaptador.usarCopiaDescartavel ?? USAR_COPIA_DESCARTAVEL_PADRAO
  const rodar = opcoesAdaptador.executar ?? executarCli

  return {
    nome: 'agy',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
      const comando = opcoesAdaptador.comandoResolvido ?? resolverAgente('agy', opcoes.pastaProjeto)
      const modelo = modeloAgy(opcoesAdaptador.modelo)
      const env = ambienteLimpo()
      await validar({
        agente: 'agy',
        comando,
        cwd: opcoes.pastaProjeto,
        env,
        executar: rodar,
        ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
      })

      const pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-agy-'))
      const caminhoSchema = join(pastaTemp, 'parecer-schema.json')
      let cwdExecucao = opcoes.pastaProjeto
      try {
        writeFileSync(caminhoSchema, JSON.stringify(SCHEMA_PARECER_REVISOR, null, 2), 'utf8')
        if (usarCopiaDescartavel) {
          cwdExecucao = join(pastaTemp, 'copia-projeto')
          copiarProjetoDescartavel(opcoes.pastaProjeto, cwdExecucao)
        }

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
          ...(opcoes.timeoutMs !== undefined ? { timeoutMs: opcoes.timeoutMs } : {}),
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
          rmSync(pastaTemp, { recursive: true, force: true })
        } catch {
          // Melhor esforço ao limpar pasta temporária.
        }
      }
    }
  }
}
