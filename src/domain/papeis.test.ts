import { describe, expect, it } from 'vitest'
import { AGENTES, PAPEIS_PADRAO, atribuirPapel, validarPapeis } from './papeis'

describe('papeis', () => {
  it('aceita as 6 permutações e rejeita o resto', () => {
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

  it('atribuirPapel troca com quem tinha a função e preserva a permutação', () => {
    const r = atribuirPapel(PAPEIS_PADRAO, 'construtor', 'codex')
    expect(r).toEqual({ construtor: 'codex', revisorPrincipal: 'claude', revisorSecundario: 'agy', sempreAmbos: false })
    expect(validarPapeis(r)).toBeDefined()
    expect(atribuirPapel(PAPEIS_PADRAO, 'construtor', 'claude')).toBe(PAPEIS_PADRAO)
  })
})
