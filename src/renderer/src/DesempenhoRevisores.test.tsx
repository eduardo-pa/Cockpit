// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Tarefa } from '../../domain/rodadas'
import { DesempenhoRevisores } from './DesempenhoRevisores'

const historico = [
  {
    id: 't',
    rodadas: [
      {
        execucoes: [
          {
            revisor: 'codex',
            estado: 'concluida',
            iniciadaEm: '2026-12-01T10:00:00.000Z',
            finalizadaEm: '2026-12-01T10:01:05.000Z'
          }
        ],
        pareceres: [{ revisor: 'codex', bloqueantes: [], sugestoes: [] }],
        falhas: []
      }
    ]
  }
] as unknown as Tarefa[]

afterEach(cleanup)

describe('DesempenhoRevisores', () => {
  it('mostra as medidas e distingue dado ausente de zero', () => {
    render(<DesempenhoRevisores historico={historico} />)
    expect(screen.getByText('Desempenho dos Revisores').tagName).toBe('SUMMARY')
    const codex = within(screen.getByRole('region', { name: 'Desempenho de GPT (Codex)', hidden: true }))
    const medida = (rotulo: string): string => codex.getByText(rotulo).nextElementSibling!.textContent!
    expect(medida('Falhas')).toBe('0')
    expect(medida('Tempo médio')).toContain('1 min 5 s')
    expect(medida('Tokens')).toBe('Sem dados')
    expect(medida('Bloqueantes')).toContain('0')
  })

  it('não guarda números quando o Histórico é esvaziado', () => {
    const { rerender } = render(<DesempenhoRevisores historico={historico} />)
    rerender(<DesempenhoRevisores historico={[]} />)
    expect(screen.queryByRole('region', { hidden: true })).toBeNull()
    expect(screen.getByText('Nenhuma chamada a Revisor no Histórico carregado.')).toBeTruthy()
  })
})
