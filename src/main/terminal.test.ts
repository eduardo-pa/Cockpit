import { beforeEach, describe, expect, it, vi } from 'vitest'

const handlersOn = new Map<string, (...args: unknown[]) => unknown>()
const handlersHandle = new Map<string, (...args: unknown[]) => unknown>()
const spawns: FakePty[] = []

interface FakePty {
  writes: string[]
  killed: boolean
  exitCb?: (e: { exitCode: number }) => void
  dataCb?: (d: string) => void
  lancarNoResize: boolean
  write(d: string): void
  resize(cols: number, rows: number): void
  kill(): void
  onData(cb: (d: string) => void): void
  onExit(cb: (e: { exitCode: number }) => void): void
}

vi.mock('electron', () => ({
  ipcMain: {
    on: (canal: string, fn: (...args: unknown[]) => unknown) => {
      handlersOn.set(canal, fn)
    },
    off: (canal: string, fn: (...args: unknown[]) => unknown) => {
      if (handlersOn.get(canal) === fn) handlersOn.delete(canal)
    },
    handle: (canal: string, fn: (...args: unknown[]) => unknown) => {
      handlersHandle.set(canal, fn)
    },
    removeHandler: (canal: string) => {
      handlersHandle.delete(canal)
    }
  }
}))

vi.mock('@lydell/node-pty', () => ({
  spawn: vi.fn(() => {
    const p: FakePty = {
      writes: [],
      killed: false,
      lancarNoResize: false,
      write(d) {
        this.writes.push(d)
      },
      resize() {
        if (this.lancarNoResize) throw new Error('Cannot resize a pty that has already exited')
      },
      kill() {
        this.killed = true
      },
      onData(cb) {
        this.dataCb = cb
      },
      onExit(cb) {
        this.exitCb = cb
      }
    }
    spawns.push(p)
    return p
  })
}))

import { spawn } from '@lydell/node-pty'
import { prepararAgente } from './assinaturas'
import { prepararTerminalClaude } from './terminal'

const lancamento = async () => ({ arquivo: 'C:\\Tools\\claude.exe', args: [], env: {} })
const tick = () => new Promise((r) => setTimeout(r, 0))

/** `prepararAgente` real, só com o CLI de login simulado. */
function prepararClaude(logado: boolean, env: NodeJS.ProcessEnv = {}) {
  const status = { loggedIn: logado, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max' }
  return vi.fn(() =>
    prepararAgente('claude', 'E:\\GQD', {
      resolver: () => ({ arquivo: 'C:\\Tools\\claude.exe', args: [] }),
      executar: async () => ({ codigo: 0, stdout: JSON.stringify(status), stderr: '' }) as never,
      env
    })
  )
}

function criarWebFake() {
  const enviados: { canal: string; dados: unknown[] }[] = []
  return {
    enviados,
    isDestroyed: () => false,
    send: (canal: string, ...dados: unknown[]) => enviados.push({ canal, dados }),
    once: vi.fn()
  }
}

describe('prepararTerminalClaude', () => {
  beforeEach(() => {
    handlersOn.clear()
    handlersHandle.clear()
    spawns.length = 0
  })

  it('serializa envios, cancela /clear quando interrompido, protege resize e reinicia sem duplicar (B08/B11/S05/B10)', async () => {
    const web = criarWebFake()
    const preparar = vi.fn(() => ({ id: 1 }))
    const confirmar = vi.fn()
    const cancelar = vi.fn()
    const enviado = vi.fn()

    const term = prepararTerminalClaude(web as never, 'E:\\GQD', ['--session-id', 's1'], {
      validar: (e) => (e.sender as unknown) === web,
      prepararLancamento: lancamento,
      prepararTrocaSessao: preparar,
      confirmarTrocaSessao: confirmar,
      cancelarTrocaSessao: cancelar,
      aoTextoEnviado: enviado,
      argsReinicio: () => ['--resume', 's1'],
      atrasoEnterMs: 25
    })

    // Remetente inválido é ignorado (B10).
    handlersOn.get('terminal:pronto')!({ sender: {} }, 80, 24)
    expect(spawns).toHaveLength(0)

    // Inicialização válida.
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    await tick()
    expect(spawns).toHaveLength(1)
    const pty1 = spawns[0]!

    // B08: dois envios simultâneos serializam colagem + Enter.
    const enviar = handlersHandle.get('chat:enviar')!
    const [r1, r2] = (await Promise.all([
      enviar({ sender: web }, 'msg A'),
      enviar({ sender: web }, 'msg B')
    ])) as { ok: boolean }[]
    expect(r1?.ok).toBe(true)
    expect(r2?.ok).toBe(true)
    expect(pty1.writes).toEqual(['\x1b[200~msg A\x1b[201~', '\r', '\x1b[200~msg B\x1b[201~', '\r'])
    expect(enviado).toHaveBeenCalledTimes(2)

    // B07: /clear interrompido por tecla humana chama cancelarTrocaSessao.
    const pClear = enviar({ sender: web }, '/clear')
    await new Promise((r) => setTimeout(r, 5))
    handlersOn.get('terminal:digitar')!({ sender: web }, 'x')
    const resClear = (await pClear) as { ok: boolean; colado?: boolean }
    expect(resClear.ok).toBe(false)
    expect(resClear.colado).toBe(true)
    expect(preparar).toHaveBeenCalledTimes(1)
    expect(cancelar).toHaveBeenCalledTimes(1)
    expect(confirmar).not.toHaveBeenCalled()

    // B11: resize após saída no ConPTY não lança.
    pty1.lancarNoResize = true
    expect(() => handlersOn.get('terminal:redimensionar')!({ sender: web }, 100, 30)).not.toThrow()
    pty1.exitCb?.({ exitCode: 0 })

    // S05: reload com PTY morto reenvia terminal:saiu e reiniciar cria exatamente 1 novo PTY.
    web.enviados.length = 0
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    expect(web.enviados.some((x) => x.canal === 'terminal:saiu')).toBe(true)

    const resReinicio = (await handlersHandle.get('terminal:reiniciar')!({ sender: web }, 90, 25)) as { ok: boolean }
    expect(resReinicio.ok).toBe(true)
    expect(spawns).toHaveLength(2)

    web.enviados.length = 0
    pty1.dataCb?.('mensagem antiga')
    term.encerrar()
    spawns[1]!.dataCb?.('dados depois do encerramento')
    spawns[1]!.exitCb?.({ exitCode: 0 })
    expect(web.enviados).toEqual([])
    expect(spawns[1]!.killed).toBe(true)
  })

  it('permite tentar de novo sem --resume quando o primeiro início falhou', async () => {
    const web = criarWebFake()
    const argsReinicio = vi.fn(() => ['--resume', 's1'])
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', ['--session-id', 's1'], {
      prepararLancamento: lancamento,
      argsReinicio
    })
    vi.mocked(spawn).mockImplementationOnce(() => { throw new Error('Falha simulada') })
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    await tick()
    expect(web.enviados.at(-1)).toEqual({ canal: 'terminal:saiu', dados: [-1] })
    expect(await handlersHandle.get('terminal:reiniciar')!({ sender: web }, 80, 24)).toEqual({ ok: true })
    expect(argsReinicio).not.toHaveBeenCalled()
    term.encerrar()
  })

  it('prepara a cada início e reinício, com ambiente limpo e args base antes dos extras', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'chave-paga')
    const web = criarWebFake()
    const preparar = prepararClaude(true, { ANTHROPIC_API_KEY: 'chave-paga', MANTIDA: '1' })
    const comuns = ['--mcp-config', 'mcp.json', '--append-system-prompt', 'prompt']
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', ['--session-id', 's1', ...comuns], {
      prepararLancamento: preparar,
      argsReinicio: () => ['--resume', 's1', ...comuns]
    })
    const chamada = () => vi.mocked(spawn).mock.calls.at(-1)!
    const envEntregue = () => (chamada()[2] as { env: Record<string, string> }).env

    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    await tick()
    const base = ['--add-dir', 'E:\\GQD', '--setting-sources', '']
    expect(chamada()[1]).toEqual([...base, '--session-id', 's1', ...comuns])
    expect(envEntregue()['MANTIDA']).toBe('1')
    expect(envEntregue()).not.toHaveProperty('ANTHROPIC_API_KEY')

    spawns[0]!.exitCb?.({ exitCode: 0 })
    await handlersHandle.get('terminal:reiniciar')!({ sender: web }, 80, 24)
    expect(preparar).toHaveBeenCalledTimes(2)
    expect(chamada()[1]).toEqual([...base, '--resume', 's1', ...comuns])
    expect(envEntregue()).not.toHaveProperty('ANTHROPIC_API_KEY')
    term.encerrar()
    vi.unstubAllEnvs()
  })

  it('substitui TERM herdado em qualquer caixa por xterm-256color', async () => {
    const web = criarWebFake()
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', [], {
      prepararLancamento: async () => ({ ...(await lancamento()), env: { TERM: 'dumb', Term: 'dumb', term: 'dumb' } })
    })
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    await tick()
    const { env } = vi.mocked(spawn).mock.calls.at(-1)![2] as { env: Record<string, string> }
    expect(Object.entries(env).filter(([chave]) => chave.toUpperCase() === 'TERM')).toEqual([['TERM', 'xterm-256color']])
    term.encerrar()
  })

  it('não abre PTY quando o login falha', async () => {
    const web = criarWebFake()
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', [], { prepararLancamento: prepararClaude(false) })
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    await tick()
    expect(spawns).toHaveLength(0)
    expect(web.enviados.at(-1)).toEqual({ canal: 'terminal:saiu', dados: [-1] })
    term.encerrar()
  })

  it('não abre PTY se a sessão encerrar durante a preparação', async () => {
    const web = criarWebFake()
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', [], { prepararLancamento: lancamento })
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    term.encerrar()
    await tick()
    expect(spawns).toHaveLength(0)
    expect(web.enviados).toEqual([])
  })

  it('Construtor externo: falha na preparação permite tentar de novo e não registra chat:enviar', async () => {
    const web = criarWebFake()
    const preparar = vi
      .fn()
      .mockRejectedValueOnce(new Error('não autenticado'))
      .mockResolvedValue({ arquivo: 'C:\\Tools\\codex.exe', args: ['--model', 'm'], env: { X: '1' } })
    const term = prepararTerminalClaude(web as never, 'E:\\GQD', [], {
      prepararLancamento: preparar,
      rotulo: 'GPT (Codex)',
      habilitarChat: false
    })
    expect(handlersHandle.has('chat:enviar')).toBe(false)

    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24)
    handlersOn.get('terminal:pronto')!({ sender: web }, 80, 24) // reload durante a preparação
    await new Promise((r) => setTimeout(r, 0))
    expect(preparar).toHaveBeenCalledTimes(1)
    expect(spawns).toHaveLength(0)
    expect(web.enviados.at(-1)).toEqual({ canal: 'terminal:saiu', dados: [-1] })
    expect(String(web.enviados.at(-2)?.dados[0])).toContain('não autenticado')

    const res = (await handlersHandle.get('terminal:reiniciar')!({ sender: web }, 80, 24)) as { ok: boolean }
    expect(res.ok).toBe(true)
    expect(spawns).toHaveLength(1)
    expect(vi.mocked(spawn).mock.calls.at(-1)![1]).toEqual(['--model', 'm'])
    term.encerrar()
  })
})
