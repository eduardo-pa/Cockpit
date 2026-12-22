// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AvisoFalha } from './AvisoFalha'

afterEach(cleanup)

describe('AvisoFalha', () => {
  it('mostra a mensagem como alerta e dispara ações e fechar', async () => {
    const user = userEvent.setup()
    const aoClicar = vi.fn()
    const aoFechar = vi.fn()
    render(<AvisoFalha mensagem="Falhou" acoes={[{ rotulo: 'Tentar de novo', aoClicar }]} aoFechar={aoFechar} />)

    expect(screen.getByRole('alert').textContent).toContain('Falhou')
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await user.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(aoClicar).toHaveBeenCalledTimes(1)
    expect(aoFechar).toHaveBeenCalledTimes(1)
  })

  it('desabilita a ação enquanto ocupada', () => {
    render(<AvisoFalha mensagem="x" acoes={[{ rotulo: 'Tentar de novo', aoClicar: vi.fn(), desabilitada: true }]} />)
    expect((screen.getByRole('button', { name: 'Tentar de novo' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
