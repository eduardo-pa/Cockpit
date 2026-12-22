import { existsSync } from 'node:fs'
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

    const revisor = criarRevisorCodex({ modelo: 'gpt-6.1-terra', executar })
    const parecer = await revisor.revisar(
      { tarefa: 'T1', resumoMudanca: 'R1', diff: '+const x = 1' },
      { pastaProjeto: 'E:\\GQD' }
    )

    expect(argsUsados).toContain('--sandbox')
    expect(argsUsados).toContain('read-only')
    expect(argsUsados).toContain('--ephemeral')
    expect(argsUsados).toContain('--ignore-user-config')
    expect(argsUsados).toContain('gpt-6.1-terra')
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

  it('falha quando código de saída não é zero ou resposta é inválida', async () => {
    const falhaExit = criarRevisorCodex({
      executar: async () => ({ codigo: 1, stdout: '', stderr: 'sem login' })
    })
    await expect(
      falhaExit.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+a' }, { pastaProjeto: 'E:\\GQD' })
    ).rejects.toThrow(/código 1/)

    const falhaJson = criarRevisorCodex({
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
})
