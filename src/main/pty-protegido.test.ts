import { describe, expect, it, vi } from 'vitest'
import { protegerPty, type PtyMinimo } from './pty-protegido'

describe('protegerPty (B11)', () => {
  it('não propaga erro de resize antes do onExit e notifica aoSair uma única vez', () => {
    let dispararExit: ((e: { exitCode: number }) => void) | undefined
    const ptyFake: PtyMinimo = {
      write: vi.fn(),
      resize: vi.fn(() => {
        throw new Error('Cannot resize a pty that has already exited')
      }),
      kill: vi.fn(),
      onExit: (cb) => {
        dispararExit = cb
      }
    }
    const aoSair = vi.fn()
    const protegido = protegerPty(ptyFake, { aoSair })

    expect(protegido.vivo()).toBe(true)
    expect(() => protegido.redimensionar(80, 24)).not.toThrow()
    expect(protegido.redimensionar(80, 24)).toBe(false)
    expect(protegido.vivo()).toBe(false)
    expect(protegido.escrever('oi')).toBe(false)

    dispararExit?.({ exitCode: 0 })
    dispararExit?.({ exitCode: 0 })
    expect(aoSair).toHaveBeenCalledTimes(1)
    expect(aoSair).toHaveBeenCalledWith(0)
  })
})
