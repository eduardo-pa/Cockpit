import { describe, expect, it } from 'vitest'
import {
  extrairConsumoClaude,
  inicioDiaHoje,
  inicioJanelaSeteDias,
  montarResumoConsumo,
  resumirConsumo,
  type LinhaAgregadaConsumo,
  type RegistroConsumo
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
    const registro: RegistroConsumo = {
      id: '1', agente: 'local', projeto: 'B', tokensEntrada: 4, tokensSaida: 5, tokensTotal: 9,
      estimativa: false, criadoEm: agora.toISOString()
    }
    expect(resumirConsumo([registro], agora).porAgente.at(-1)).toMatchObject({ agente: 'local', hoje: { total: 9 } })
    expect(resumirConsumo([registro], new Date(2027, 0, 3)).porAgente).toHaveLength(3)
  })
})

describe('períodos locais', () => {
  it('começa hoje e a janela de 7 dias na meia-noite local, cruzando o ano', () => {
    const agora = new Date(2027, 0, 3, 23, 59)
    expect(inicioDiaHoje(agora)).toEqual(new Date(2027, 0, 3))
    expect(inicioJanelaSeteDias(agora)).toEqual(new Date(2026, 11, 28))
  })

  it('ignora registros futuros', () => {
    const agora = new Date(2026, 11, 22, 15)
    const futuro: RegistroConsumo = {
      id: 'f',
      agente: 'agy',
      projeto: 'p',
      tokensEntrada: 1,
      tokensSaida: 1,
      tokensTotal: 2,
      estimativa: false,
      criadoEm: new Date(2026, 11, 22, 16).toISOString()
    }
    expect(resumirConsumo([futuro], agora).porAgente[1]?.semana.chamadas).toBe(0)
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

describe('resumirConsumo', () => {
  it('agrega hoje e últimos 7 dias por Agente ignorando registros antigos', () => {
    const agora = new Date(2026, 11, 22, 15, 0, 0)
    const registros: RegistroConsumo[] = [
      {
        id: '1',
        agente: 'agy',
        projeto: 'p',
        tokensEntrada: 100,
        tokensSaida: 20,
        tokensTotal: 120,
        estimativa: false,
        criadoEm: new Date(2026, 11, 22, 9, 0, 0).toISOString()
      },
      {
        id: '2',
        agente: 'agy',
        projeto: 'p',
        tokensEntrada: 200,
        tokensSaida: 50,
        tokensTotal: 250,
        estimativa: false,
        criadoEm: new Date(2026, 11, 19, 9, 0, 0).toISOString()
      },
      {
        id: '3',
        agente: 'codex',
        projeto: 'p',
        tokensEntrada: 500,
        tokensSaida: 100,
        tokensTotal: 600,
        estimativa: false,
        criadoEm: new Date(2026, 11, 1, 9, 0, 0).toISOString()
      }
    ]

    const resumo = resumirConsumo(registros, agora)
    const agy = resumo.porAgente.find((a) => a.agente === 'agy')!
    const codex = resumo.porAgente.find((a) => a.agente === 'codex')!
    const claude = resumo.porAgente.find((a) => a.agente === 'claude')!

    expect(agy.estimativa).toBe(false)
    expect(agy.hoje).toEqual({ entrada: 100, saida: 20, total: 120, chamadas: 1 })
    expect(agy.semana).toEqual({ entrada: 300, saida: 70, total: 370, chamadas: 2 })
    expect(codex.semana.total).toBe(0)
    expect(claude.estimativa).toBe(true)
  })
})
