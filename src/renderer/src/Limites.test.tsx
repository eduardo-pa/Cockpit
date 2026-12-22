// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResumoAgenteConsumo, ResumoConsumo } from '../../domain/consumo'
import { Limites, type EscopoConsumo } from './Limites'

const agente = (total: number): ResumoAgenteConsumo => ({
  agente: 'claude',
  estimativa: true,
  hoje: { entrada: total - 1, saida: 1, total, chamadas: total ? 1 : 0 },
  semana: { entrada: total - 1, saida: 1, total, chamadas: total ? 2 : 0 }
})

const resumo = (local: number, global: number, projeto = 'C:\\a', quando = new Date()): ResumoConsumo => ({
  projeto,
  porAgenteProjeto: [agente(local)],
  porAgente: [agente(global)],
  atualizadoEm: quando.toISOString()
})

let pedir: ReturnType<typeof vi.fn>
let emitir: (r: ResumoConsumo) => void

function Host({ pasta = 'C:\\a', visivel = true }: { pasta?: string; visivel?: boolean }): React.JSX.Element {
  const [escopo, setEscopo] = useState<EscopoConsumo>('projeto')
  return <Limites key={pasta} pasta={pasta} visivel={visivel} escopo={escopo} aoMudarEscopo={setEscopo} />
}

const escoar = (): Promise<void> => act(async () => {})
const total = (): string => screen.getByRole('region', { name: 'Total' }).textContent!

beforeEach(() => {
  pedir = vi.fn().mockImplementation(async () => resumo(111, 999))
  window.cockpit = {
    consumo: {
      resumo: pedir,
      aoAtualizar: (cb: typeof emitir) => {
        emitir = cb
        return () => {}
      }
    }
  } as never
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Limites', () => {
  it('mostra o projeto por padrão e os globais só em "Todos"', async () => {
    render(<Host />)
    await escoar()
    expect(total()).toContain('111 tokens')
    expect(total()).not.toContain('999')
    const claude = screen.getByRole('region', { name: 'Claude Code' })
    expect(within(claude).getByText('estimativa')).toBeTruthy()
    expect(within(claude).queryByText('2 registros')).toBeNull()

    fireEvent.change(screen.getByRole('combobox', { name: 'Escopo do consumo' }), { target: { value: 'todos' } })
    expect(total()).toContain('999 tokens')
  })

  it('expande detalhes por bloco e mantém a expansão ao filtrar e reabrir', async () => {
    const { rerender } = render(<Host />)
    await escoar()
    const botao = (): HTMLElement => screen.getByRole('button', { name: /^Total/ })
    const bloco = (): HTMLElement => screen.getByRole('region', { name: 'Total' })
    expect(botao().getAttribute('aria-expanded')).toBe('false')
    expect(within(bloco()).queryByText('Entrada')).toBeNull()

    fireEvent.click(botao())
    expect(botao().getAttribute('aria-expanded')).toBe('true')
    expect(within(bloco()).getByText('Detalhes de hoje')).toBeTruthy()
    expect(within(bloco()).getByText('Detalhes dos últimos 7 dias')).toBeTruthy()
    expect(within(bloco()).getAllByText('Entrada')).toHaveLength(2)
    expect(within(bloco()).getAllByText('Saída')).toHaveLength(2)
    expect(within(bloco()).getByText('2 registros')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Claude Code/ }).getAttribute('aria-expanded')).toBe('false')

    fireEvent.change(screen.getByRole('combobox', { name: 'Escopo do consumo' }), { target: { value: 'todos' } })
    rerender(<Host visivel={false} />)
    rerender(<Host />)
    await escoar()
    expect(botao().getAttribute('aria-expanded')).toBe('true')
    expect(total()).toContain('999 tokens')
    expect(total()).toContain('998')

    fireEvent.click(botao())
    expect(within(bloco()).queryByText('Entrada')).toBeNull()
    expect(total()).toContain('999 tokens')
  })

  it('sem dados locais não usa os globais', async () => {
    pedir.mockResolvedValue({ porAgente: [agente(999)], atualizadoEm: new Date().toISOString() })
    render(<Host />)
    await escoar()
    expect(screen.getByText('Consumo deste projeto indisponível.')).toBeTruthy()
    expect(screen.queryByText('999 tokens')).toBeNull()
  })

  it('ignora resumo de outra pasta ou mais antigo', async () => {
    render(<Host />)
    await escoar()
    act(() => emitir(resumo(500, 500, 'C:\\outra', new Date(Date.now() + 1000))))
    act(() => emitir(resumo(600, 600, 'C:\\a', new Date(Date.now() - 60_000))))
    expect(total()).toContain('111 tokens')
  })

  it('ao trocar de projeto descarta os números e a resposta atrasada do anterior', async () => {
    let atrasada!: (r: ResumoConsumo) => void
    const { rerender } = render(<Host />)
    await escoar()
    pedir.mockReturnValueOnce(new Promise((r) => (atrasada = r)))
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar consumo' }))
    pedir.mockReturnValue(new Promise(() => {}))
    rerender(<Host pasta="C:\b" />)
    await act(async () => atrasada(resumo(111, 999)))
    expect(screen.queryByRole('region', { name: 'Total' })).toBeNull()
    expect(screen.getByText('Carregando consumo…')).toBeTruthy()
  })

  it('recarrega ao reabrir a lateral e ao voltar do segundo plano', async () => {
    const { rerender } = render(<Host />)
    await escoar()
    rerender(<Host visivel={false} />)
    rerender(<Host />)
    await escoar()
    expect(pedir).toHaveBeenCalledTimes(2)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(pedir).toHaveBeenCalledTimes(3)
  })

  it('na virada do dia recarrega e não mostra ontem como hoje', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 0))
    render(<Host />)
    await escoar()
    pedir.mockRejectedValue(new Error('ipc'))
    await act(() => vi.advanceTimersByTimeAsync(62_000))
    await escoar()
    expect(pedir).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('region', { name: 'Total' })).toBeNull()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('mostra erro com nova tentativa e depois o estado vazio', async () => {
    pedir.mockRejectedValueOnce(new Error('ipc'))
    render(<Host />)
    await escoar()
    expect(screen.getByRole('alert')).toBeTruthy()
    pedir.mockResolvedValue(resumo(0, 0))
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar consumo' }))
    await escoar()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Nenhum consumo observado nos últimos 7 dias.')).toBeTruthy()
  })
})
