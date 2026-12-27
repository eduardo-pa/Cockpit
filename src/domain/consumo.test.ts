import { describe, expect, it } from 'vitest'
import {
  extrairConsumoClaude,
  inicioDiaHoje,
  inicioJanelaSeteDias,
  montarResumoConsumo,
  type LinhaAgregadaConsumo
} from './consumo'

describe('montarResumoConsumo', () => {
  const linha: LinhaAgregadaConsumo = {
    agente: 'codex',
    estimativa: false,
    hojeEntrada: 1,
    hojeSaida: 2,
    hojeTotal: 3,
    hojeChamadas: 1,
    semanaEntrada: 4,
    semanaSaida: 5,
    semanaTotal: 9,
    semanaChamadas: 2
  }

  it('separa o total global do projeto, com os 3 Agentes em ambos', () => {
    const resumo = montarResumoConsumo([linha], new Date(), { projeto: 'E:\\GQD', linhas: [] })
    expect(resumo.projeto).toBe('E:\\GQD')
    expect(resumo.porAgente[2]?.semana.total).toBe(9)
    expect(resumo.porAgenteProjeto?.map((a) => a.agente)).toEqual(['claude', 'agy', 'codex'])
    expect(resumo.porAgenteProjeto?.[2]?.semana.total).toBe(0)
  })

  it('omite os campos de projeto sem sessão', () => {
    const resumo = montarResumoConsumo([linha])
    expect(resumo).not.toHaveProperty('projeto')
    expect(resumo).not.toHaveProperty('porAgenteProjeto')
  })

  it('mostra o Agente local apenas onde houve consumo na semana', () => {
    const agora = new Date(2026, 11, 22, 15)
    const resumo = montarResumoConsumo([{ ...linha, agente: 'local' }], agora, { projeto: 'A', linhas: [] })
    expect(resumo.porAgente.at(-1)).toMatchObject({ agente: 'local', semana: { total: 9 } })
    expect(resumo.porAgenteProjeto?.some((a) => a.agente === 'local')).toBe(false)
  })
})

describe('períodos locais', () => {
  it('começa hoje e a janela de 7 dias na meia-noite local, cruzando o ano', () => {
    const agora = new Date(2027, 0, 3, 23, 59)
    expect(inicioDiaHoje(agora)).toEqual(new Date(2027, 0, 3))
    expect(inicioJanelaSeteDias(agora)).toEqual(new Date(2026, 11, 28))
  })
})

describe('extrairConsumoClaude', () => {
  it('deduplica por message.id mantendo o maior total e marca estimativa=true', () => {
    const linhas = [
      JSON.stringify({
        type: 'assistant',
        timestamp: '2026-12-22T10:00:00.000Z',
        message: { id: 'm1', usage: { input_tokens: 100, output_tokens: 10 } }
      }),
      JSON.stringify({
        type: 'assistant',
        timestamp: '2026-12-22T10:00:01.000Z',
        message: { id: 'm1', usage: { input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 40 } }
      }),
      JSON.stringify({ type: 'user', message: { content: 'ignorar' } }),
      '{quebrado'
    ]
    const out = extrairConsumoClaude(linhas, 'E:\\GQD')
    expect(out).toEqual([
      {
        id: 'claude:m1',
        agente: 'claude',
        projeto: 'E:\\GQD',
        tokensEntrada: 150,
        tokensSaida: 40,
        tokensTotal: 190,
        estimativa: true,
        criadoEm: '2026-12-22T10:00:01.000Z'
      }
    ])
  })
})
