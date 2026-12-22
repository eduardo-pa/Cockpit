import { describe, expect, it } from 'vitest'
import { executarCli } from './executar-cli'

describe('executarCli', () => {
  it('envia stdin e captura stdout e stderr', async () => {
    const r = await executarCli({
      comando: process.execPath,
      args: [
        '-e',
        "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>{process.stdout.write('OUT:'+d);process.stderr.write('ERR:ok')})"
      ],
      cwd: process.cwd(),
      stdin: 'olá ação'
    })
    expect(r.codigo).toBe(0)
    expect(r.stdout).toBe('OUT:olá ação')
    expect(r.stderr).toBe('ERR:ok')
  })

  it('rejeita quando excede timeout', async () => {
    await expect(
      executarCli({
        comando: process.execPath,
        args: ['-e', 'setTimeout(() => {}, 5000)'],
        cwd: process.cwd(),
        timeoutMs: 120
      })
    ).rejects.toThrow(/Tempo limite/)
  })

  it('rejeita quando AbortSignal é acionado', async () => {
    const controller = new AbortController()
    const promessa = executarCli({
      comando: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      cwd: process.cwd(),
      sinal: controller.signal
    })
    setTimeout(() => controller.abort(), 50)
    await expect(promessa).rejects.toThrow(/cancelada/)
  })

  it('rejeita quando stdout excede o limite de buffer', async () => {
    await expect(
      executarCli({
        comando: process.execPath,
        args: ['-e', "process.stdout.write('x'.repeat(2000))"],
        cwd: process.cwd(),
        limiteBufferBytes: 256
      })
    ).rejects.toThrow(/excedeu/)
  })

  it('não derruba o processo se o filho sair antes de consumir o stdin (EPIPE)', async () => {
    const r = await executarCli({
      comando: process.execPath,
      args: ['-e', 'process.exit(0)'],
      cwd: process.cwd(),
      stdin: 'x'.repeat(512 * 1024)
    })
    expect(r.codigo).toBe(0)
  })

  it('rejeita metacaracteres perigosos ao invocar fallback cmd.exe no Windows', async () => {
    if (process.platform !== 'win32') return
    await expect(
      executarCli({
        comando: 'echo',
        args: ['%PATH%'],
        cwd: process.cwd()
      })
    ).rejects.toThrow(/caractere não permitido/)
    await expect(
      executarCli({
        comando: 'echo',
        args: ['a&whoami'],
        cwd: process.cwd()
      })
    ).rejects.toThrow(/caractere não permitido/)
  })
})
