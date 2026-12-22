import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ErroRespostaRevisor } from '../../domain/revisor'
import { criarRevisorClaude } from './claude'
import type { OpcoesExecucaoCli } from './executar-cli'

const comandoResolvido = { arquivo: 'C:\\Tools\\claude.exe', args: [] }
const entrada = { tarefa: 'T', resumoMudanca: 'R', diff: '+const x = 1' }
const opcoes = { pastaProjeto: 'E:\\GQD' }
const parecer = { semBloqueantes: true, resumo: 'Ok', bloqueantes: [], sugestoes: [] }

describe('criarRevisorClaude', () => {
  it('roda sem ferramentas, fora do projeto, e lê structured_output e usage', async () => {
    let capturado: OpcoesExecucaoCli | undefined
    const revisor = criarRevisorClaude({
      comandoResolvido,
      validar: async () => {},
      executar: async (o) => {
        capturado = o
        const usage = { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 }
        return {
          codigo: 0,
          stderr: '',
          stdout: JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: parecer, usage })
        }
      }
    })

    await expect(revisor.revisar(entrada, opcoes)).resolves.toEqual({
      revisor: 'claude',
      ...parecer,
      uso: { entrada: 15, saida: 3, total: 18, estimativa: false }
    })
    const args = capturado!.args
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args).not.toContain('--bare')
    expect(args).not.toContain('--add-dir')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(args).toContain('--no-session-persistence')
    expect(capturado!.stdin).toContain('+const x = 1')
    expect(capturado!.cwd).not.toBe(opcoes.pastaProjeto)
    expect(existsSync(capturado!.cwd)).toBe(false)
  })

  it.each([
    { subtype: 'error_max_turns', is_error: true, structured_output: parecer },
    { subtype: 'success', is_error: true, structured_output: parecer },
    { subtype: 'success', is_error: false, result: JSON.stringify(parecer) }
  ])('não produz Acordo em resposta com erro ou sem structured_output', async (envelope) => {
    const revisor = criarRevisorClaude({
      comandoResolvido,
      validar: async () => {},
      executar: async () => ({ codigo: 0, stderr: '', stdout: JSON.stringify(envelope) })
    })
    await expect(revisor.revisar(entrada, opcoes)).rejects.toThrow(ErroRespostaRevisor)
  })
})
