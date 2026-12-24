// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConstrutorLocal } from './ConstrutorLocal'

let gerar: ReturnType<typeof vi.fn>
let aplicar: ReturnType<typeof vi.fn>
let cancelar: ReturnType<typeof vi.fn>

beforeEach(() => {
  gerar = vi.fn()
  aplicar = vi.fn().mockResolvedValue(undefined)
  cancelar = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(window, 'cockpit', {
    configurable: true,
    value: {
      local: { gerar, aplicar, cancelar }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('ConstrutorLocal', () => {
  it('cria arquivo novo mostrando conteúdo completo e chama aoAplicar', async () => {
    const user = userEvent.setup()
    const aoAplicar = vi.fn()
    gerar.mockResolvedValueOnce({
      id: 'p1',
      caminho: 'index.html',
      anterior: null,
      conteudo: '<html><body>Novo</body></html>'
    })

    render(<ConstrutorLocal ocupado={false} aoAplicar={aoAplicar} />)
    await user.type(screen.getByLabelText('Tarefa'), 'crie uma página simples')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))

    expect(gerar).toHaveBeenCalledWith('crie uma página simples', 'index.html')
    expect(await screen.findByText('<html><body>Novo</body></html>')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'Diferenças' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Aplicar proposta' }))
    expect(aplicar).toHaveBeenCalledExactlyOnceWith('p1')
    expect(aoAplicar).toHaveBeenCalledExactlyOnceWith('index.html')
    expect(await screen.findByText(/Arquivo salvo e conferido em index\.html/)).toBeTruthy()
  })

  it('usa o arquivo selecionado, exibe Diferenças por padrão na edição e alterna para Arquivo completo', async () => {
    const user = userEvent.setup()
    gerar.mockResolvedValueOnce({
      id: 'p2',
      caminho: 'src/soma.js',
      anterior: 'export const soma = (a, b) => a - b\n',
      conteudo: 'export const soma = (a, b) => a + b\n'
    })

    render(<ConstrutorLocal selecionado="src/soma.js" ocupado={false} aoAplicar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /Usar src\/soma\.js/ }))
    await user.type(screen.getByLabelText('Tarefa'), 'corrija a soma')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))

    expect(gerar).toHaveBeenCalledWith('corrija a soma', 'src/soma.js')
    const abaDiff = await screen.findByRole('tab', { name: 'Diferenças' })
    expect(abaDiff.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText(/a - b/)).toBeTruthy()
    expect(screen.getByText(/a \+ b/)).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Arquivo completo' }))
    expect(screen.getByText('Conteúdo atual')).toBeTruthy()
    expect(screen.getByText('Conteúdo proposto')).toBeTruthy()
    expect(screen.getByText('export const soma = (a, b) => a + b')).toBeTruthy()
  })

  it('permite cancelar geração em andamento e descartar proposta pronta mantendo a Tarefa', async () => {
    const user = userEvent.setup()
    let resolver!: (v: unknown) => void
    gerar.mockReturnValueOnce(new Promise((r) => (resolver = r)))

    render(<ConstrutorLocal ocupado={false} aoAplicar={vi.fn()} />)
    await user.type(screen.getByLabelText('Tarefa'), 'minha tarefa')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))

    expect(await screen.findByText(/Gerando proposta no LM Studio/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(cancelar).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Geração cancelada.')).toBeTruthy()
    // Resposta atrasada da geração cancelada não deve aparecer.
    resolver({ id: 'velha', caminho: 'index.html', anterior: null, conteudo: 'velho' })
    await waitFor(() => expect(screen.queryByText('velho')).toBeNull())

    gerar.mockResolvedValueOnce({ id: 'p3', caminho: 'index.html', anterior: null, conteudo: '<html>ok</html>' })
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))
    await screen.findByText('<html>ok</html>')
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(cancelar).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Proposta descartada.')).toBeTruthy()
    expect((screen.getByLabelText('Tarefa') as HTMLTextAreaElement).value).toBe('minha tarefa')
  })

  it('desabilita Aplicar proposta quando ocupado e limpa prefixo do erro IPC', async () => {
    const user = userEvent.setup()
    gerar.mockRejectedValueOnce(new Error("Error invoking remote method 'local:gerar': Error: Servidor indisponível."))

    const { rerender } = render(<ConstrutorLocal ocupado={true} aoAplicar={vi.fn()} />)
    await user.type(screen.getByLabelText('Tarefa'), 'algo')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))

    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toBe('Servidor indisponível.')

    gerar.mockResolvedValueOnce({ id: 'p4', caminho: 'index.html', anterior: null, conteudo: '<html></html>' })
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))
    const botaoAplicar = (await screen.findByRole('button', { name: 'Aplicar proposta' })) as HTMLButtonElement
    expect(botaoAplicar.disabled).toBe(true)
    expect(screen.getByText('Conclua a Rodada antes de aplicar.')).toBeTruthy()

    rerender(<ConstrutorLocal ocupado={false} aoAplicar={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Aplicar proposta' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
