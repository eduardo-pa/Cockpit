import { describe, expect, it } from 'vitest'
import { cortarUtf8 } from './texto'

describe('cortarUtf8', () => {
  it('devolve string intacta quando cabe no limite', () => {
    expect(cortarUtf8('ação', 10)).toEqual({ texto: 'ação', truncado: false })
  })

  it('corta exatamente em fronteira UTF-8 sem gerar caractere de substituição', () => {
    // 'é' ocupa 2 bytes (0xC3 0xA9).
    const r = cortarUtf8('ééé', 3)
    expect(r.truncado).toBe(true)
    expect(r.texto).toBe('é')
    expect(Buffer.byteLength(r.texto, 'utf8')).toBeLessThanOrEqual(3)
    expect(r.texto).not.toContain('\uFFFD')

    // Emoji ocupa 4 bytes.
    const emoji = cortarUtf8('a🚀b', 3)
    expect(emoji.truncado).toBe(true)
    expect(emoji.texto).toBe('a')
    expect(emoji.texto).not.toContain('\uFFFD')
  })
})
