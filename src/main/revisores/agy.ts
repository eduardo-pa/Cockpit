import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, sep } from 'node:path'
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
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
}

function ehArquivoSensivel(nome: string): boolean {
  const lower = nome.toLowerCase()
  return lower === '.env' || lower.startsWith('.env.') || lower.endsWith('.pem') || lower.endsWith('.key')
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
      return !ehArquivoSensivel(basename(caminho))
    }
  })
}

function localizarExecutavelAgy(): string {
  if (process.platform === 'win32' && process.env['LOCALAPPDATA']) {
    const candidato = join(process.env['LOCALAPPDATA'], 'agy', 'bin', 'agy.exe')
    if (existsSync(candidato)) return candidato
  }
  return 'agy'
}

/**
 * Adaptador do Revisor Antigravity CLI (`agy --mode plan --sandbox`).
 * Quando o prompt passa de 20.000 caracteres, grava-o em arquivo temporário
 * e informa via `--add-dir` para respeitar o limite de linha de comando do Windows.
 */
export function criarRevisorAgy(opcoesAdaptador: OpcoesAdaptadorAgy = {}): RevisorPort {
  const modelo = opcoesAdaptador.modelo ?? process.env['COCKPIT_AGY_MODEL']
  const usarCopiaDescartavel = opcoesAdaptador.usarCopiaDescartavel ?? USAR_COPIA_DESCARTAVEL_PADRAO
  const rodar = opcoesAdaptador.executar ?? executarCli

  return {
    nome: 'agy',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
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
        const args = ['--mode', 'plan', '--sandbox', '--output-format', 'json', '--json-schema', caminhoSchema]
        if (modelo?.trim()) {
          args.push('--model', modelo.trim())
        }

        const comandoAgy = localizarExecutavelAgy()
        const exigeArquivoPrompt =
          promptCompleto.length > LIMITE_PROMPT_DIRETO_CHARS ||
          (process.platform === 'win32' && !comandoAgy.toLowerCase().endsWith('.exe'))

        if (exigeArquivoPrompt) {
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
          comando: comandoAgy,
          args,
          cwd: cwdExecucao,
          ...(opcoes.timeoutMs !== undefined ? { timeoutMs: opcoes.timeoutMs } : {}),
          ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
        })

        if (resultado.codigo !== 0) {
          const detalhe = resultado.stderr.trim() || resultado.stdout.trim() || `código ${resultado.codigo}`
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
