import { describe, expect, it } from 'vitest'
import { AGENTES, PAPEIS_PADRAO, atribuirPapel, mesmosPapeis, opcoesPapel, validarPapeis } from './papeis'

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

  it('com o Agente local configurado aceita 18 combinações e toda troca oferecida mantém os Papéis válidos', () => {
    let aceitas = 0
    for (const c of AGENTES) for (const p of AGENTES) for (const s of AGENTES) {
      const r = validarPapeis({
        construtor: c, revisorPrincipal: p, revisorSecundario: s, sempreAmbos: true, modeloLocal: 'org/codigo-1.2'
      })
      if (!r) continue
      aceitas++
      expect(c).not.toBe('local')
      for (const funcao of ['construtor', 'revisorPrincipal', 'revisorSecundario'] as const) {
        for (const a of opcoesPapel(r, funcao)) {
          const trocado = atribuirPapel(r, funcao, a)
          expect(trocado[funcao]).toBe(a)
          expect(validarPapeis(trocado)).toEqual(trocado)
        }
      }
    }
    expect(aceitas).toBe(18)
  })

  it('exige configuração explícita e não troca o Agente local pelo Construtor', () => {
    const local = { ...PAPEIS_PADRAO, revisorPrincipal: 'local', modeloLocal: 'codigo' } as const
    expect(atribuirPapel(PAPEIS_PADRAO, 'revisorPrincipal', 'local')).toBe(PAPEIS_PADRAO)
    expect(atribuirPapel(local, 'revisorPrincipal', 'claude')).toBe(local)
    expect(atribuirPapel(local, 'construtor', 'local')).toBe(local)
    expect(mesmosPapeis(local, { ...local, modeloLocal: 'outro' })).toBe(false)
    for (const modeloLocal of ['', '  ', undefined, 1, 'https://exemplo', 'x\ny', 'a'.repeat(201)]) {
      expect(validarPapeis({ ...local, modeloLocal })).toBeUndefined()
    }
    expect(validarPapeis({ ...local, url: 'https://exemplo' })).toBeUndefined()
  })

  it('atribuirPapel troca com quem tinha a função e preserva a permutação', () => {
    const r = atribuirPapel(PAPEIS_PADRAO, 'construtor', 'codex')
    expect(r).toEqual({ construtor: 'codex', revisorPrincipal: 'claude', revisorSecundario: 'agy', sempreAmbos: false })
    expect(validarPapeis(r)).toBeDefined()
    expect(atribuirPapel(PAPEIS_PADRAO, 'construtor', 'claude')).toBe(PAPEIS_PADRAO)
  })
})
