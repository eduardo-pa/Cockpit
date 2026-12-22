import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarEncerramento, ESPERA_CONPTY_MS } from './encerramento'

describe('encerramento', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const montar = () => {
    const app = { quit: vi.fn() }
    const liberar = vi.fn()
    return { app, liberar, encerramento: criarEncerramento(app, liberar) }
  }

  it('sem terminal, libera e deixa sair na hora', () => {
    const { app, liberar, encerramento } = montar()
    const preventDefault = vi.fn()
    encerramento.aoAntesDeSair({ preventDefault })
    expect(liberar).toHaveBeenCalledOnce()
    expect(preventDefault).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('com terminal, segura a saída, sai uma única vez e não entra em loop', () => {
    const { app, liberar, encerramento } = montar()
    const preventDefault = vi.fn()
    encerramento.marcarTerminal()
    encerramento.aoAntesDeSair({ preventDefault })
    encerramento.aoAntesDeSair({ preventDefault })
    expect(liberar).toHaveBeenCalledOnce()
    expect(preventDefault).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(ESPERA_CONPTY_MS - 1)
    expect(app.quit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(app.quit).toHaveBeenCalledOnce()

    // O app.quit() acima dispara before-quit de novo.
    preventDefault.mockClear()
    encerramento.aoAntesDeSair({ preventDefault })
    expect(preventDefault).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
