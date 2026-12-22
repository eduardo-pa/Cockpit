// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Terminal } from './Terminal'

vi.mock('@xterm/xterm/css/xterm.css', () => ({}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit(): void {} } }))
vi.mock('@xterm/addon-unicode11', () => ({ Unicode11Addon: class {} }))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    unicode = { activeVersion: '' }
    loadAddon(): void {}
    open(): void {}
    write(): void {}
    focus(): void {}
    dispose(): void {}
    attachCustomKeyEventHandler(): void {}
    onData(): { dispose(): void } {
      return { dispose() {} }
    }
  }
}))

let sair: (codigo: number) => void
const terminal = {
  pronto: vi.fn(),
  reiniciar: vi.fn(),
  digitar: vi.fn(),
  redimensionar: vi.fn(),
  aoReceber: vi.fn(() => () => {}),
  aoSair: vi.fn((cb: (c: number) => void) => {
    sair = cb
    return () => {}
  })
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
  window.cockpit = { terminal } as never
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('Terminal: falha de processo', () => {
  it('informa o pai quando o processo encerra, mesmo sem a gaveta ativa', () => {
    const aoMudarEstado = vi.fn()
    render(<Terminal ativo={false} aoMudarEstado={aoMudarEstado} />)
    act(() => sair(127))
    expect(aoMudarEstado).toHaveBeenLastCalledWith(expect.objectContaining({ encerrado: true, codigo: 127 }))
  })

  it('reinicia uma só vez com duplo clique, sem enviar teclas, e mostra o motivo da falha', async () => {
    const user = userEvent.setup()
    let responder!: (v: { ok: boolean; motivo?: string }) => void
    terminal.reiniciar.mockReturnValue(new Promise((r) => (responder = r)))
    render(<Terminal ativo />)
    act(() => sair(1))

    await user.dblClick(screen.getByRole('button', { name: 'Reiniciar Claude Code' }))
    expect(terminal.reiniciar).toHaveBeenCalledTimes(1)
    await act(async () => responder({ ok: false, motivo: 'claude não encontrado' }))
    expect(screen.getByText(/claude não encontrado/)).toBeTruthy()
    expect(terminal.digitar).not.toHaveBeenCalled()
  })
})
