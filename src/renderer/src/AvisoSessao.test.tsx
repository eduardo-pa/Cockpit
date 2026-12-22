// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AvisoSessao } from './AvisoSessao'

afterEach(() => {
  cleanup()
})

describe('AvisoSessao (B07)', () => {
  it('lista candidatos e dispara aoEscolher ao clicar', async () => {
    const user = userEvent.setup()
    const aoEscolher = vi.fn()
    render(
      <AvisoSessao
        candidatos={[
          { id: 'sessao-aaaa-1111', criadoEm: '2026-12-22T00:00:00Z', confirmado: true },
          { id: 'sessao-bbbb-2222', criadoEm: '2026-12-22T00:00:01Z', confirmado: false }
        ]}
        aoEscolher={aoEscolher}
        aoFechar={vi.fn()}
      />
    )

    await user.click(screen.getByRole('button', { name: /sessao-a/ }))
    expect(aoEscolher).toHaveBeenCalledWith('sessao-aaaa-1111')
  })

  it('pede escolha mesmo com um único candidato sem confirmação (R06)', async () => {
    const user = userEvent.setup()
    const aoEscolher = vi.fn()
    render(
      <AvisoSessao
        candidatos={[{ id: 'paralela-0000', criadoEm: '2026-12-22T00:00:00Z', confirmado: false }]}
        aoEscolher={aoEscolher}
        aoFechar={vi.fn()}
      />
    )
    expect(screen.getByText(/não foi possível identificar com segurança/i)).toBeTruthy()
    const botao = screen.getByRole('button', { name: /paralela \(sem confirmação\)/ })
    await user.click(botao)
    expect(aoEscolher).toHaveBeenCalledWith('paralela-0000')
  })

  it('não renderiza nada sem candidatos e sem expiração', () => {
    const { container } = render(<AvisoSessao aoEscolher={vi.fn()} aoFechar={vi.fn()} />)
    expect(container.textContent).toBe('')
  })

  it('exibe aviso quando troca expira', async () => {
    const user = userEvent.setup()
    const aoFechar = vi.fn()
    render(<AvisoSessao expirou aoEscolher={vi.fn()} aoFechar={aoFechar} />)
    expect(screen.getByText(/expirou/i)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalledTimes(1)
  })
})
