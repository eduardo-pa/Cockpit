import { describe, expect, it } from 'vitest'
import { AGENTES, PAPEIS_PADRAO, agenteLivre, atribuirPapel, mesmosPapeis, opcoesPapel, validarPapeis } from './papeis'

describe('papeis', () => {
  it('sem configuração local aceita as 6 permutações e rejeita o resto', () => {
    let aceitas = 0
    for (const c of AGENTES) for (const p of AGENTES) for (const s of AGENTES) {
      const r = validarPapeis({ construtor: c, revisorPrincipal: p, revisorSecundario: s, sempreAmbos: false })
      if (r) aceitas++
    }
    expect(aceitas).toBe(6)
    expect(validarPapeis(PAPEIS_PADRAO)).toEqual(PAPEIS_PADRAO)
    expect(validarPapeis({ ...PAPEIS_PADRAO, extra: 1 })).toBeUndefined()
    expect(validarPapeis({ ...PAPEIS_PADRAO, sempreAmbos: 'sim' })).toBeUndefined()
    expect(validarPapeis({ ...PAPEIS_PADRAO, construtor: 'gpt' })).toBeUndefined()
    expect(validarPapeis(null)).toBeUndefined()
    expect(validarPapeis([])).toBeUndefined()
    expect(validarPapeis(Object.create({ construtor: 'claude' }))).toBeUndefined()
  })

  it('com o Agente local configurado aceita 24 combinações e toda troca oferecida mantém os Papéis válidos', () => {
    let aceitas = 0
    for (const c of AGENTES) for (const p of AGENTES) for (const s of AGENTES) {
      const r = validarPapeis({
        construtor: c, revisorPrincipal: p, revisorSecundario: s, sempreAmbos: true, modeloLocal: 'org/codigo-1.2'
      })
      if (!r) continue
      aceitas++
      expect(new Set([c, p, s]).size).toBe(3)
      for (const funcao of ['construtor', 'revisorPrincipal', 'revisorSecundario'] as const) {
        for (const a of opcoesPapel(r, funcao)) {
          const trocado = atribuirPapel(r, funcao, a)
          expect(trocado[funcao]).toBe(a)
          expect(validarPapeis(trocado)).toEqual(trocado)
        }
      }
    }
    expect(aceitas).toBe(24)
  })

  it('exige configuração explícita e troca o Agente local entre Papéis sem repetir', () => {
    const local = { ...PAPEIS_PADRAO, revisorPrincipal: 'local', modeloLocal: 'codigo' } as const
    expect(atribuirPapel(PAPEIS_PADRAO, 'revisorPrincipal', 'local')).toBe(PAPEIS_PADRAO)
    expect(atribuirPapel(PAPEIS_PADRAO, 'construtor', 'local')).toBe(PAPEIS_PADRAO)
    expect(atribuirPapel(local, 'construtor', 'local')).toEqual({
      ...local, construtor: 'local', revisorPrincipal: 'claude'
    })
    expect(validarPapeis({ ...PAPEIS_PADRAO, construtor: 'local' })).toBeUndefined()
    expect(mesmosPapeis(local, { ...local, modeloLocal: 'outro' })).toBe(false)
    for (const modeloLocal of ['', '  ', undefined, 1, 'https://exemplo', 'x\ny', 'a'.repeat(201)]) {
      expect(validarPapeis({ ...local, modeloLocal })).toBeUndefined()
    }
    expect(validarPapeis({ ...local, url: 'https://exemplo' })).toBeUndefined()
  })

  it('aceita como reserva só o quarto Agente, com o modelo local válido', () => {
    const base = { ...PAPEIS_PADRAO, modeloLocal: 'codigo' }
    expect(validarPapeis(base)).toEqual(base)
    expect(agenteLivre(base)).toBe('local')
    expect(agenteLivre(PAPEIS_PADRAO)).toBeUndefined()
    expect(agenteLivre({ ...base, revisorPrincipal: 'local' })).toBe('codex')
    for (const reserva of AGENTES) {
      const r = validarPapeis({ ...base, reserva })
      expect(r).toEqual(reserva === 'local' ? { ...base, reserva } : undefined)
    }
    const remota = { ...base, revisorPrincipal: 'local', reserva: 'codex' } as const
    expect(validarPapeis(remota)).toEqual(remota)
    expect(validarPapeis({ ...PAPEIS_PADRAO, reserva: 'local' })).toBeUndefined()
    expect(validarPapeis({ ...base, modeloLocal: '', reserva: 'local' })).toBeUndefined()
    for (const reserva of [undefined, null, '', 'gpt', ['local']]) {
      expect(validarPapeis({ ...base, reserva })).toBeUndefined()
    }
    expect(validarPapeis({ ...base, reserva: 'local', extra: 1 })).toBeUndefined()
    expect(mesmosPapeis(base, { ...base, reserva: 'local' })).toBe(false)
  })

  it('trocar Papéis nunca habilita nem muda a reserva; ocupar o Agente reserva a desativa', () => {
    const comReserva = { ...PAPEIS_PADRAO, modeloLocal: 'codigo', reserva: 'local' } as const
    expect(atribuirPapel(comReserva, 'construtor', 'codex').reserva).toBe('local')
    const ocupada = atribuirPapel(comReserva, 'revisorPrincipal', 'local')
    expect('reserva' in ocupada).toBe(false)
    expect(validarPapeis(ocupada)).toEqual(ocupada)
    const devolvida = atribuirPapel(ocupada, 'revisorPrincipal', 'codex')
    expect('reserva' in devolvida).toBe(false)
  })

  it('atribuirPapel troca com quem tinha a função e preserva a permutação', () => {
    const r = atribuirPapel(PAPEIS_PADRAO, 'construtor', 'codex')
    expect(r).toEqual({ construtor: 'codex', revisorPrincipal: 'claude', revisorSecundario: 'agy', sempreAmbos: false })
    expect(validarPapeis(r)).toBeDefined()
    expect(atribuirPapel(PAPEIS_PADRAO, 'construtor', 'claude')).toBe(PAPEIS_PADRAO)
  })
})
