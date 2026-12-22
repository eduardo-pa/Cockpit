// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAPEIS_PADRAO } from '../../domain/papeis'
import { PapeisDoProjeto } from './PapeisDoProjeto'

afterEach(cleanup)

const botao = (nome: RegExp): HTMLButtonElement => screen.getByRole('button', { name: nome })

describe('PapeisDoProjeto', () => {
  it('troca papéis por permutação, avisa o reinício e só aplica após confirmar', async () => {
    const aoAplicar = vi.fn().mockResolvedValue({ ok: true })
    render(<PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />)
    const user = userEvent.setup()

    expect(botao(/Aplicar papéis/).disabled).toBe(true)
    await user.selectOptions(screen.getByLabelText(/Construtor interativo/), 'codex')
    // Claude assumiu a função que o Codex tinha (Revisor principal).
    expect((screen.getByLabelText(/Revisor principal/) as HTMLSelectElement).value).toBe('claude')
    expect(screen.getByText(/reinicia a sessão do projeto/)).toBeTruthy()

    await user.click(botao(/Aplicar papéis/))
    expect(aoAplicar).not.toHaveBeenCalled()
    await user.click(botao(/Confirmar e reiniciar/))
    expect(aoAplicar).toHaveBeenCalledWith({
      construtor: 'codex',
      revisorPrincipal: 'claude',
      revisorSecundario: 'agy',
      sempreAmbos: false
    })
  })

  it('bloqueia a troca durante Rodada/Impasse, inclusive confirmação já aberta, e mostra o motivo do main', async () => {
    const aoAplicar = vi.fn().mockResolvedValue({ ok: false, motivo: 'Recusado pelo main' })
    const { rerender } = render(
      <PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />
    )
    const user = userEvent.setup()
    await user.click(screen.getByLabelText(/Sempre chamar os dois/))
    await user.click(botao(/Aplicar papéis/))
    expect(botao(/Confirmar e reiniciar/).disabled).toBe(false)

    // Uma Rodada começa com a confirmação já aberta.
    rerender(<PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado aoAplicar={aoAplicar} aoFechar={() => {}} />)
    expect(screen.getByText(/Rodada ou Impasse em andamento/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Confirmar e reiniciar/ })).toBeNull()
    expect(botao(/Aplicar papéis/).disabled).toBe(true)

    rerender(<PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />)
    await user.click(botao(/Aplicar papéis/))
    await user.click(botao(/Confirmar e reiniciar/))
    expect(await screen.findByText('Recusado pelo main')).toBeTruthy()
  })
})
