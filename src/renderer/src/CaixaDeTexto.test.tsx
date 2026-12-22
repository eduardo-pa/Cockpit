// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { COMANDOS_NATIVOS } from '../../shared/comandos'
import { CaixaDeTexto } from './CaixaDeTexto'

beforeEach(() => {
  Object.defineProperty(window, 'cockpit', {
    configurable: true,
    value: {
      comandos: { listar: vi.fn(async () => COMANDOS_NATIVOS) }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('CaixaDeTexto', () => {
  it('preserva o novo rascunho enquanto o envio anterior termina', async () => {
    const user = userEvent.setup()
    let finalizar!: (v: { ok: boolean }) => void
    const resposta = new Promise<{ ok: boolean }>((resolve) => { finalizar = resolve })
    render(<CaixaDeTexto aoEnviar={() => resposta} aoAbrirTerminal={vi.fn()} />)
    const campo = screen.getByRole('textbox') as HTMLTextAreaElement
    await user.type(campo, 'primeira{Enter}')
    await user.clear(campo)
    await user.type(campo, 'segunda')
    finalizar({ ok: true })
    await waitFor(() => expect((screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement).disabled).toBe(false))
    expect(campo.value).toBe('segunda')
  })

  it('mantém rascunho e exibe motivo quando envio falha ou retorna colado=true (B08)', async () => {
    const user = userEvent.setup()
    const aoEnviar = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, motivo: 'Claude encerrado.' })
      .mockResolvedValueOnce({ ok: false, colado: true, motivo: 'Texto colado sem Enter.' })

    render(<CaixaDeTexto aoEnviar={aoEnviar} aoAbrirTerminal={vi.fn()} />)
    const campo = screen.getByRole('textbox') as HTMLTextAreaElement
    await user.type(campo, 'minha mensagem')
    await user.click(screen.getByRole('button', { name: 'Enviar' }))

    expect(await screen.findByText('Claude encerrado.')).toBeTruthy()
    expect(campo.value).toBe('minha mensagem')

    await user.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(await screen.findByText('Texto colado sem Enter.')).toBeTruthy()
    expect(campo.value).toBe('minha mensagem')
  })

  it('envia /co literal com Enter e só usa sugestão após navegar com seta para baixo', async () => {
    const user = userEvent.setup()
    const aoEnviar = vi.fn().mockResolvedValue({ ok: true })
    render(<CaixaDeTexto aoEnviar={aoEnviar} aoAbrirTerminal={vi.fn()} />)

    const campo = screen.getByRole('textbox')
    await user.type(campo, '/co')
    await user.keyboard('{Enter}')
    expect(aoEnviar).toHaveBeenLastCalledWith('/co')

    await user.type(campo, '/co')
    await screen.findByText('/compact')
    await user.keyboard('{ArrowDown}{Enter}')
    // selecionado inicia em 0 (/compact); uma seta para baixo seleciona o índice 1 (/config).
    expect(aoEnviar).toHaveBeenLastCalledWith('/config')
  })

  it('desabilita botão enquanto envio está pendente', async () => {
    const user = userEvent.setup()
    let resolver: ((v: { ok: boolean }) => void) | undefined
    const aoEnviar = vi.fn(() => new Promise<{ ok: boolean }>((r) => (resolver = r)))

    render(<CaixaDeTexto aoEnviar={aoEnviar} aoAbrirTerminal={vi.fn()} />)
    await user.type(screen.getByRole('textbox'), 'ola')
    const botao = screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement
    await user.click(botao)

    await waitFor(() => expect(botao.disabled).toBe(true))
    resolver?.({ ok: true })
    await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(''))
  })
})
