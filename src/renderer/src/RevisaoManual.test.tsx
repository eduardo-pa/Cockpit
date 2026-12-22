// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RevisaoManual } from './RevisaoManual'

afterEach(cleanup)

type Pedir = Parameters<typeof RevisaoManual>[0]['aoPedir']

function Host({ aoPedir }: { aoPedir: Pedir }): React.JSX.Element {
  const [aberta, setAberta] = useState(true)
  return <RevisaoManual aoPedir={aoPedir} aberta={aberta} aoAlternar={() => setAberta((a) => !a)} />
}

describe('RevisaoManual', () => {
  it('exige título e resumo, mostra o retorno completo e erro do main', async () => {
    const aoPedir = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, texto: 'Bloqueantes:\n1. [codex] X' })
      .mockResolvedValueOnce({ ok: false, motivo: 'Já existe uma Rodada' })
    render(<Host aoPedir={aoPedir} />)
    const user = userEvent.setup()
    const pedir = (): HTMLButtonElement => screen.getByRole('button', { name: 'Pedir revisão' })
    expect(pedir().disabled).toBe(true)

    await user.type(screen.getByLabelText('Título da tarefa'), '  Meu título ')
    await user.type(screen.getByLabelText('Resumo da mudança'), 'Resumo')
    await user.click(pedir())
    expect(aoPedir).toHaveBeenCalledWith('Meu título', 'Resumo')
    const retorno = (await screen.findByLabelText('Retorno da revisão')) as HTMLTextAreaElement
    expect(retorno.value).toBe('Bloqueantes:\n1. [codex] X')
    expect(retorno.readOnly).toBe(true)

    await user.click(pedir())
    expect(await screen.findByText('Já existe uma Rodada')).toBeTruthy()
    expect(screen.queryByLabelText('Retorno da revisão')).toBeNull()
  })

  it('recolher não perde o texto digitado nem o retorno', async () => {
    render(<Host aoPedir={vi.fn().mockResolvedValue({ ok: true, texto: 'RETORNO' })} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Título da tarefa'), 'T')
    await user.type(screen.getByLabelText('Resumo da mudança'), 'R')
    await user.click(screen.getByRole('button', { name: 'Pedir revisão' }))
    await screen.findByLabelText('Retorno da revisão')

    await user.click(screen.getByRole('button', { name: /Revisão manual do diff atual/ }))
    expect(screen.getByRole('button', { name: /retorno disponível/ }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('Título da tarefa').closest('.revisao-corpo')?.hasAttribute('hidden')).toBe(true)

    await user.click(screen.getByRole('button', { name: /Revisão manual do diff atual/ }))
    expect((screen.getByLabelText('Retorno da revisão') as HTMLTextAreaElement).value).toBe('RETORNO')
    expect((screen.getByLabelText('Título da tarefa') as HTMLInputElement).value).toBe('T')
  })
})
