// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tarefa } from '../../domain/rodadas'
import { QuadroImpasse } from './QuadroImpasse'

afterEach(() => {
  cleanup()
})

const tarefaImpasse = (id: string, titulo = 'Tarefa Impasse'): Tarefa => ({
  id,
  titulo,
  critica: false,
  estado: 'impasse',
  rodadas: [
    {
      numero: 1,
      status: 'concluida',
      resumoMudanca: 'Resumo',
      arquivosDiff: ['a.ts'],
      identificacao: 'h1',
      diffRevisado: '+a',
      diffIncompleto: false,
      motivosIncompleto: [],
      pareceres: [
        {
          revisor: 'agy',
          semBloqueantes: false,
          resumo: 'Bloqueante',
          bloqueantes: [{ titulo: 'Bug', detalhe: 'Quebra em null' }],
          sugestoes: []
        }
      ],
      falhas: [],
      criadaEm: '2026-12-22T00:00:00Z'
    }
  ],
  criadaEm: '2026-12-22T00:00:00Z',
  atualizadaEm: '2026-12-22T00:00:00Z'
})

describe('QuadroImpasse', () => {
  it('mantém texto em ok=false, permite nova tentativa e limpa ao trocar de Tarefa (B03)', async () => {
    const user = userEvent.setup()
    const aoEnviarVeredito = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, motivo: 'Falha ao gravar docs/vereditos.md: EISDIR' })
      .mockResolvedValueOnce({ ok: true })

    const { rerender } = render(
      <QuadroImpasse tarefa={tarefaImpasse('t1')} aoVerRevisoes={vi.fn()} aoEnviarVeredito={aoEnviarVeredito} />
    )

    const campo = screen.getByRole('textbox') as HTMLTextAreaElement
    await user.type(campo, 'Minha decisão')
    const aprovar = async (): Promise<void> => {
      await user.click(screen.getByRole('button', { name: 'Aprovar o código atual' }))
      await user.click(screen.getByRole('button', { name: /^Confirmar/ }))
    }
    await aprovar()

    expect(await screen.findByText(/EISDIR/)).toBeTruthy()
    expect(campo.value).toBe('Minha decisão')
    expect((screen.getByRole('button', { name: 'Aprovar o código atual' }) as HTMLButtonElement).disabled).toBe(false)

    // Nova tentativa chama novamente.
    await aprovar()
    expect(aoEnviarVeredito).toHaveBeenCalledTimes(2)

    // Trocar Tarefa limpa o rascunho.
    await user.type(campo, 'Texto antigo')
    rerender(
      <QuadroImpasse tarefa={tarefaImpasse('t2', 'Outra')} aoVerRevisoes={vi.fn()} aoEnviarVeredito={aoEnviarVeredito} />
    )
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('')
  })

  it('exibe falha com rótulo Cockpit em erro_revisor (B05)', () => {
    const t: Tarefa = {
      ...tarefaImpasse('t3', 'Falha contexto'),
      estado: 'erro_revisor',
      rodadas: [
        {
          ...tarefaImpasse('t3').rodadas[0]!,
          status: 'falhou',
          pareceres: [],
          falhas: [{ revisor: 'cockpit', mensagem: 'Falha ao ler AGENTS.md: EACCES' }]
        }
      ]
    }
    render(<QuadroImpasse tarefa={t} aoVerRevisoes={vi.fn()} aoEnviarVeredito={vi.fn()} />)
    expect(screen.getByText(/Cockpit: Falha ao ler AGENTS\.md: EACCES/)).toBeTruthy()
  })

  it.each([
    ['claude', 'no chat'],
    ['codex', 'no terminal'],
    [undefined, 'no chat ou no terminal']
  ] as const)('orienta o Construtor %s %s e indica a substituição', (construtor, destino) => {
    const t: Tarefa = {
      ...tarefaImpasse('t4'),
      estado: 'erro_revisor',
      rodadas: [
        {
          ...tarefaImpasse('t4').rodadas[0]!,
          status: 'falhou',
          pareceres: [],
          falhas: [{ revisor: 'codex', mensagem: 'tempo esgotado', substituidaPor: 'claude' }]
        }
      ]
    }
    render(<QuadroImpasse tarefa={t} construtor={construtor} aoVerRevisoes={vi.fn()} aoEnviarVeredito={vi.fn()} />)
    const texto = screen.getByText(/tempo esgotado/).textContent
    expect(texto).toContain(`Oriente o Construtor ${destino} após conferir`)
    expect(texto).toContain('(coberta pela reserva ')
  })
})

describe('QuadroImpasse: tipo do Veredito', () => {
  it('"Exigir mudanças" envia com um clique', async () => {
    const user = userEvent.setup()
    const enviar = vi.fn().mockResolvedValue({ ok: true })
    render(<QuadroImpasse tarefa={tarefaImpasse('t9')} aoVerRevisoes={vi.fn()} aoEnviarVeredito={enviar} />)
    await user.type(screen.getByRole('textbox', { name: 'Veredito' }), 'Decisão')
    await user.click(screen.getByRole('button', { name: 'Exigir mudanças' }))
    expect(enviar).toHaveBeenCalledWith('t9', 'Decisão', 'mudar')
  })

  it('aprovar pede confirmação, e mudar o texto a desfaz', async () => {
    const user = userEvent.setup()
    const enviar = vi.fn().mockResolvedValue({ ok: true })
    render(<QuadroImpasse tarefa={tarefaImpasse('t9')} aoVerRevisoes={vi.fn()} aoEnviarVeredito={enviar} />)
    await user.type(screen.getByRole('textbox'), 'Decisão')
    await user.click(screen.getByRole('button', { name: 'Aprovar o código atual' }))
    expect(enviar).not.toHaveBeenCalled()
    await user.type(screen.getByRole('textbox'), '!')
    await user.click(screen.getByRole('button', { name: 'Aprovar o código atual' }))
    expect(enviar).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirmar: aprovar com os Bloqueantes' }))
    expect(enviar).toHaveBeenCalledExactlyOnceWith('t9', 'Decisão!', 'aprovar')
  })
})
