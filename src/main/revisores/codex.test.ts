import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ErroRespostaRevisor } from '../../domain/revisor'
import { criarRevisorCodex } from './codex'
import type { OpcoesExecucaoCli } from './executar-cli'

describe('criarRevisorCodex', () => {
  it('invoca codex read-only com schema temporário, envia prompt via stdin e limpa temporário', async () => {
    let argsUsados: string[] = []
    let stdinUsado = ''
    let schemaDuranteChamada = ''

    const executar = vi.fn(async (opcoes: OpcoesExecucaoCli) => {
      argsUsados = opcoes.args
      stdinUsado = opcoes.stdin ?? ''
      const idx = argsUsados.indexOf('--output-schema')
      schemaDuranteChamada = idx >= 0 ? (argsUsados[idx + 1] ?? '') : ''
      expect(existsSync(schemaDuranteChamada)).toBe(true)
      const parecer = JSON.stringify({
        semBloqueantes: true,
        resumo: 'Sem problemas.',
        bloqueantes: [],
        sugestoes: []
      })
      return {
        codigo: 0,
        stderr: '',
        stdout: [
          JSON.stringify({ type: 'item.completed', item: { id: '1', type: 'agent_message', text: parecer } }),
          JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 50, output_tokens: 15 } })
        ].join('\n')
      }
    })

    const revisor = criarRevisorCodex({
      modelo: 'gpt-teste',
      validar: async () => {}, copiar: async () => {},
      comandoResolvido: { arquivo: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\codex.js'] },
      executar
    })
    const parecer = await revisor.revisar(
      { tarefa: 'T1', resumoMudanca: 'R1', diff: '+const x = 1' },
      { pastaProjeto: 'E:\\GQD' }
    )

    expect(argsUsados).toContain('--sandbox')
    expect(argsUsados).toContain('read-only')
    expect(argsUsados).toContain('--ephemeral')
    expect(argsUsados).toContain('--ignore-user-config')
    expect(argsUsados).toContain('gpt-teste')
    expect(argsUsados).toContain('model_provider=openai')
    expect(argsUsados).toContain('forced_login_method=chatgpt')
    expect(stdinUsado).toContain('+const x = 1')
    expect(existsSync(schemaDuranteChamada)).toBe(false)
    expect(parecer).toEqual({
      revisor: 'codex',
      semBloqueantes: true,
      resumo: 'Sem problemas.',
      bloqueantes: [],
      sugestoes: [],
      uso: { entrada: 50, saida: 15, total: 65, estimativa: false }
    })
  })

  it('dá à revisão o mesmo prazo do Agente local, não os 3 minutos padrão dos CLIs', async () => {
    const executar = vi.fn(async (_opcoes: OpcoesExecucaoCli) => ({ codigo: 1, stdout: '', stderr: '' }))
    const revisor = criarRevisorCodex({
      validar: async () => {}, copiar: async () => {}, comandoResolvido: { arquivo: process.execPath, args: [] }, executar
    })
    const entrada = { tarefa: 'T', resumoMudanca: 'R', diff: '+x' }
    await revisor.revisar(entrada, { pastaProjeto: process.cwd() }).catch(() => {})
    await revisor.revisar(entrada, { pastaProjeto: process.cwd(), timeoutMs: 700 }).catch(() => {})
    expect(executar.mock.calls.map(([o]) => o.timeoutMs)).toEqual([15 * 60_000, 700])
  })

  it('apaga a cópia do projeto quando o tempo esgota, mesmo com um processo neto nela', async () => {
    let copia = ''
    const neto = "require('node:child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'ignore'});setTimeout(()=>{},8000)"
    const revisor = criarRevisorCodex({
      validar: async () => {},
      comandoResolvido: { arquivo: process.execPath, args: ['-e', neto] },
      copiar: async (_origem, destino) => {
        copia = destino
        mkdirSync(destino)
        writeFileSync(join(destino, 'fonte.ts'), 'código')
      }
    })
    await expect(
      revisor.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+x' }, { pastaProjeto: process.cwd(), timeoutMs: 700 })
    ).rejects.toThrow(/Tempo limite/)
    expect(existsSync(join(copia, '..'))).toBe(false)
  }, 20_000)

  it('falha quando código de saída não é zero ou resposta é inválida', async () => {
    const falhaExit = criarRevisorCodex({
      validar: async () => {}, copiar: async () => {},
      comandoResolvido: { arquivo: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\codex.js'] },
      executar: async () => ({ codigo: 1, stdout: '', stderr: 'sem login' })
    })
    await expect(
      falhaExit.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+a' }, { pastaProjeto: 'E:\\GQD' })
    ).rejects.toThrow(/código 1/)

    const falhaJson = criarRevisorCodex({
      validar: async () => {}, copiar: async () => {},
      comandoResolvido: { arquivo: 'C:\\Program Files\\nodejs\\node.exe', args: ['C:\\npm\\codex.js'] },
      executar: async () => ({
        codigo: 0,
        stderr: '',
        stdout: JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'texto solto' } })
      })
    })
    await expect(
      falhaJson.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+a' }, { pastaProjeto: 'E:\\GQD' })
    ).rejects.toThrow(ErroRespostaRevisor)
  })

  it('mostra o diagnóstico do JSONL, saneado, em vez dos avisos do stderr', async () => {
    const apiErro = JSON.stringify({ error: { code: 'invalid_json_schema', message: 'Invalid schema: linha' } })
    const revisar = (stdout: string, stderr: string): Promise<unknown> =>
      criarRevisorCodex({
        validar: async () => {}, copiar: async () => {},
        comandoResolvido: { arquivo: 'C:\\Tools\\codex.exe', args: [] },
        executar: async () => ({ codigo: 1, stdout, stderr })
      }).revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+a' }, { pastaProjeto: 'E:\\GQD' })

    const stdout = [
      JSON.stringify({ type: 'thread.started' }),
      JSON.stringify({ type: 'turn.failed', error: { message: apiErro } })
    ].join('\n')
    await expect(revisar(stdout, 'WARN ruido')).rejects.toThrow(/^Codex encerrou com código 1: Invalid schema: linha$/)
    await expect(revisar('saída bruta', 'WARN ruido')).rejects.toThrow(/: sem diagnóstico do CLI$/)
    await expect(revisar('', 'WARN x\nerror: unexpected argument')).rejects.toThrow(/: error: unexpected argument$/)
  })

  it('não executa a revisão sem login do ChatGPT', async () => {
    const executar = vi.fn(async () => ({ codigo: 0, stdout: '', stderr: 'Logged in using an API key' }))
    const revisor = criarRevisorCodex({ comandoResolvido: { arquivo: 'C:\\Tools\\codex.exe', args: [] }, executar })
    await expect(
      revisor.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+a' }, { pastaProjeto: 'E:\\GQD' })
    ).rejects.toThrow(/login do ChatGPT/)
    expect(executar).toHaveBeenCalledTimes(1)
  })
})
