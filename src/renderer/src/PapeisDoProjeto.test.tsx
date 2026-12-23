// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAPEIS_PADRAO } from '../../domain/papeis'
import { PapeisDoProjeto } from './PapeisDoProjeto'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const botao = (nome: RegExp): HTMLButtonElement => screen.getByRole('button', { name: nome })

describe('PapeisDoProjeto', () => {
  it('só consulta sob demanda e mantém o modelo e os Papéis até uma escolha explícita', async () => {
    const listarModelosLocais = vi.fn().mockResolvedValue(['qwen/codigo', 'outro'])
    vi.stubGlobal('cockpit', { papeis: { listarModelosLocais } })
    const aoAplicar = vi.fn().mockResolvedValue({ ok: true })
    const configurado = { ...PAPEIS_PADRAO, modeloLocal: 'anterior' }
    render(<PapeisDoProjeto papeis={configurado} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />)
    const user = userEvent.setup()
    expect(listarModelosLocais).not.toHaveBeenCalled()
    await user.click(botao(/Consultar modelos/))
    expect(listarModelosLocais).toHaveBeenCalledExactlyOnceWith()
    const campo = screen.getByLabelText(/Identificador do modelo local/) as HTMLInputElement
    expect(campo.value).toBe('anterior')
    expect(botao(/Aplicar papéis/).disabled).toBe(true)
    await user.selectOptions(await screen.findByLabelText(/Modelos no LM Studio/), 'qwen/codigo')
    expect(campo.value).toBe('qwen/codigo')
    expect(aoAplicar).not.toHaveBeenCalled()
    await user.click(botao(/Aplicar papéis/))
    await user.click(botao(/Confirmar e reiniciar/))
    expect(aoAplicar).toHaveBeenCalledWith({ ...PAPEIS_PADRAO, modeloLocal: 'qwen/codigo' })
  })

  it('permite tentar de novo ou digitar o identificador se a consulta falhar ou vier vazia', async () => {
    const listarModelosLocais = vi.fn().mockRejectedValueOnce(new Error('falha')).mockResolvedValueOnce([])
    vi.stubGlobal('cockpit', { papeis: { listarModelosLocais } })
    render(<PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado={false} aoAplicar={vi.fn()} aoFechar={() => {}} />)
    const user = userEvent.setup()
    await user.click(screen.getByLabelText(/Configurar Agente local/))
    expect(listarModelosLocais).not.toHaveBeenCalled()
    await user.click(botao(/Consultar modelos/))
    expect((await screen.findByRole('alert')).textContent).toContain('127.0.0.1:1234')
    await user.click(botao(/Consultar modelos/))
    expect(await screen.findByText(/Nenhum identificador/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    await user.type(screen.getByLabelText(/Identificador do modelo local/), 'manual')
    expect(botao(/Aplicar papéis/).disabled).toBe(false)
  })

  it('libera o Agente local só para revisão após configurar e exige atribuição explícita', async () => {
    const aoAplicar = vi.fn().mockResolvedValue({ ok: true })
    render(<PapeisDoProjeto papeis={PAPEIS_PADRAO} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />)
    const user = userEvent.setup()
    const configurar = screen.getByLabelText(/Configurar Agente local/) as HTMLInputElement
    expect(screen.queryByRole('option', { name: 'Agente local' })).toBeNull()
    await user.click(configurar)
    expect(botao(/Aplicar papéis/).disabled).toBe(true)
    await user.type(screen.getByLabelText(/Identificador do modelo local/), 'org/codigo')
    expect(screen.getAllByRole('option', { name: 'Agente local' })).toHaveLength(2)
    expect(within(screen.getByLabelText(/Construtor interativo/)).queryByText('Agente local')).toBeNull()
    const principal = screen.getByLabelText(/Revisor principal/) as HTMLSelectElement
    expect(principal.value).toBe('codex')
    await user.selectOptions(principal, 'local')
    expect(configurar.disabled).toBe(true)
    await user.click(botao(/Aplicar papéis/))
    await user.click(botao(/Confirmar e reiniciar/))
    expect(aoAplicar).toHaveBeenCalledWith({ ...PAPEIS_PADRAO, modeloLocal: 'org/codigo', revisorPrincipal: 'local' })
  })

  it('permite remover a configuração depois de escolher outro Revisor', async () => {
    const aoAplicar = vi.fn().mockResolvedValue({ ok: true })
    const local = { ...PAPEIS_PADRAO, revisorSecundario: 'local', modeloLocal: 'codigo' } as const
    render(<PapeisDoProjeto papeis={local} ocupado={false} aoAplicar={aoAplicar} aoFechar={() => {}} />)
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText(/Revisor secundário/), 'agy')
    await user.click(screen.getByLabelText(/Configurar Agente local/))
    expect(screen.queryByRole('option', { name: 'Agente local' })).toBeNull()
    await user.click(botao(/Aplicar papéis/))
    await user.click(botao(/Confirmar e reiniciar/))
    expect(aoAplicar).toHaveBeenCalledWith(PAPEIS_PADRAO)
  })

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
