import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { criarRevisorAgy } from './agy'
import type { OpcoesExecucaoCli } from './executar-cli'

describe('criarRevisorAgy', () => {
  it('chama agy em modo plan + sandbox e interpreta JSON com tokens', async () => {
    let capturado: OpcoesExecucaoCli | undefined
    const executar = vi.fn(async (opcoes: OpcoesExecucaoCli) => {
      capturado = opcoes
      const parecer = JSON.stringify({
        semBloqueantes: false,
        resumo: 'Há um bug.',
        bloqueantes: [{ titulo: 'Nulo', detalhe: 'Checar undefined' }],
        sugestoes: []
      })
      return {
        codigo: 0,
        stderr: '',
        stdout: JSON.stringify({
          status: 'SUCCESS',
          response: parecer,
          usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }
        })
      }
    })

    const revisor = criarRevisorAgy({
      modelo: 'gemini-4-neon-high',
      validar: async () => {}, copiar: async () => {},
      comandoResolvido: { arquivo: 'C:\\Tools\\agy.exe', args: [] },
      executar
    })
    const parecer = await revisor.revisar(
      { tarefa: 'T1', resumoMudanca: 'R1', diff: '+const a = 1' },
      { pastaProjeto: 'E:\\GQD' }
    )

    expect(capturado?.args.slice(0, 2)).toEqual(['--settings', '{"useG1Credits":false}'])
    expect(capturado?.args).toContain('--mode')
    expect(capturado?.args).toContain('plan')
    expect(capturado?.args).toContain('--sandbox')
    expect(capturado?.args).toContain('--model')
    expect(capturado?.args).toContain('gemini-4-neon-high')
    expect(parecer).toEqual({
      revisor: 'agy',
      semBloqueantes: false,
      resumo: 'Há um bug.',
      bloqueantes: [{ titulo: 'Nulo', detalhe: 'Checar undefined' }],
      sugestoes: [],
      uso: { entrada: 80, saida: 20, total: 100, estimativa: false }
    })
  })

  it('usa arquivo temporário com --add-dir quando o prompt é maior que 20000 chars', async () => {
    let conteudoPrompt = ''
    let pastaPrompt = ''
    const executar = vi.fn(async (opcoes: OpcoesExecucaoCli) => {
      const idxAdd = opcoes.args.indexOf('--add-dir')
      pastaPrompt = idxAdd >= 0 ? (opcoes.args[idxAdd + 1] ?? '') : ''
      expect(pastaPrompt).not.toBe('')
      conteudoPrompt = readFileSync(join(pastaPrompt, 'prompt-revisao.md'), 'utf8')
      return {
        codigo: 0,
        stderr: '',
        stdout: JSON.stringify({
          status: 'SUCCESS',
          response: JSON.stringify({ semBloqueantes: true, resumo: 'Ok', bloqueantes: [], sugestoes: [] })
        })
      }
    })

    const revisor = criarRevisorAgy({
      validar: async () => {}, copiar: async () => {},
      comandoResolvido: { arquivo: 'C:\\Tools\\agy.exe', args: [] },
      executar
    })
    await revisor.revisar(
      { tarefa: 'Diff grande', resumoMudanca: 'R', diff: 'a'.repeat(25_000) },
      { pastaProjeto: 'E:\\GQD' }
    )

    expect(conteudoPrompt).toContain('a'.repeat(100))
    expect(existsSync(pastaPrompt)).toBe(false)
  })

  it('roda numa cópia sem arquivos ignorados, sensíveis nem .git', async () => {
    const origem = mkdtempSync(join(tmpdir(), 'cockpit-agy-src-'))
    try {
      mkdirSync(join(origem, 'src'), { recursive: true })
      mkdirSync(join(origem, 'node_modules', 'pkg'), { recursive: true })
      mkdirSync(join(origem, 'out'), { recursive: true })
      mkdirSync(join(origem, '.git'), { recursive: true })
      writeFileSync(join(origem, 'src', 'a.ts'), 'ok', 'utf8')
      writeFileSync(join(origem, '.env.local'), 'SEGREDO=1', 'utf8')
      writeFileSync(join(origem, 'node_modules', 'pkg', 'x.js'), 'ignorar', 'utf8')
      writeFileSync(join(origem, 'out', 'b.js'), 'ignorar', 'utf8')
      execFileSync('git', ['init'], { cwd: origem, windowsHide: true })
      writeFileSync(join(origem, '.gitignore'), 'node_modules/\nout/\n', 'utf8')

      let cwdUsado = ''
      const revisor = criarRevisorAgy({
        validar: async () => {},
        comandoResolvido: { arquivo: 'C:\\Tools\\agy.exe', args: [] },
        executar: async (opcoes) => {
          cwdUsado = opcoes.cwd
          expect(cwdUsado).not.toBe(origem)
          expect(existsSync(join(cwdUsado, 'src', 'a.ts'))).toBe(true)
          expect(existsSync(join(cwdUsado, '.env.local'))).toBe(false)
          expect(existsSync(join(cwdUsado, 'node_modules'))).toBe(false)
          expect(existsSync(join(cwdUsado, 'out'))).toBe(false)
          expect(existsSync(join(cwdUsado, '.git'))).toBe(false)
          return {
            codigo: 0,
            stderr: '',
            stdout: JSON.stringify({
              status: 'SUCCESS',
              response: JSON.stringify({ semBloqueantes: true, resumo: 'Ok', bloqueantes: [], sugestoes: [] })
            })
          }
        }
      })
      await revisor.revisar({ tarefa: 'T', resumoMudanca: 'R', diff: '+x' }, { pastaProjeto: origem })
      expect(existsSync(cwdUsado)).toBe(false)
    } finally {
      rmSync(origem, { recursive: true, force: true })
    }
  })
})
