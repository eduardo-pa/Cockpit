import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sanitizarTexto } from '../../domain/protecao-credenciais'
import {
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaClaudeJson,
  SCHEMA_PARECER_REVISOR,
  type EntradaRevisao,
  type OpcoesChamadaRevisor,
  type ParecerRevisor,
  type RevisorPort
} from '../../domain/revisor'
import { ambienteLimpo, ARGS_CLAUDE_SEM_SETTINGS, resolverAgente, validarAssinatura } from '../assinaturas'
import type { ComandoResolvido } from '../resolver-executavel'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './executar-cli'

export interface OpcoesAdaptadorClaude {
  comandoResolvido?: ComandoResolvido
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  validar?: typeof validarAssinatura
}

/**
 * Adaptador do Revisor Claude Code (`claude -p`, ADR 0005). Roda sem ferramentas nem MCP,
 * numa pasta temporária vazia: o diff chega só pelo stdin e o projeto não é carregado.
 */
export function criarRevisorClaude(opcoesAdaptador: OpcoesAdaptadorClaude = {}): RevisorPort {
  const rodar = opcoesAdaptador.executar ?? executarCli
  const validar = opcoesAdaptador.validar ?? validarAssinatura

  return {
    nome: 'claude',
    async revisar(entrada: EntradaRevisao, opcoes: OpcoesChamadaRevisor): Promise<ParecerRevisor> {
      const comando = opcoesAdaptador.comandoResolvido ?? resolverAgente('claude', opcoes.pastaProjeto)
      const env = ambienteLimpo()
      const pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-claude-'))
      try {
        const sinal = opcoes.sinal ? { sinal: opcoes.sinal } : {}
        await validar({ agente: 'claude', comando, cwd: pastaTemp, env, executar: rodar, ...sinal })

        const resultado = await rodar({
          comando: comando.arquivo,
          args: [
            ...comando.args,
            ...ARGS_CLAUDE_SEM_SETTINGS,
            '-p',
            '--output-format',
            'json',
            '--json-schema',
            JSON.stringify(SCHEMA_PARECER_REVISOR),
            '--tools',
            '',
            '--strict-mcp-config',
            '--no-session-persistence'
          ],
          cwd: pastaTemp,
          env,
          stdin: montarPromptRevisao(entrada),
          ...(opcoes.timeoutMs !== undefined ? { timeoutMs: opcoes.timeoutMs } : {}),
          ...sinal
        })

        if (resultado.codigo !== 0) {
          const detalhe = sanitizarTexto(resultado.stderr.trim() || resultado.stdout.trim()).texto
          throw new Error(`Claude encerrou com código ${resultado.codigo}: ${detalhe.slice(0, 500)}`)
        }

        const { texto, uso } = parsearSaidaClaudeJson(resultado.stdout)
        return parsearParecerRevisor('claude', texto, uso)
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
