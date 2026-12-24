import { describe, expect, it } from 'vitest'
import { lerDiff } from '../renderer/src/CodigoInspecao'
import { gerarDiffUnificado } from './diff-texto'

describe('gerarDiffUnificado', () => {
  it('devolve string vazia quando os conteúdos normalizados são idênticos', () => {
    expect(gerarDiffUnificado('a.ts', 'linha 1\r\nlinha 2\r\n', 'linha 1\nlinha 2\n')).toBe('')
    expect(gerarDiffUnificado('a.ts', '', '')).toBe('')
  })

  it('gera hunk com contexto em edição pontual e é compatível com lerDiff', () => {
    const anterior = ['l1', 'l2', 'l3', 'l4', 'return a - b', 'l6', 'l7', 'l8', 'l9'].join('\n') + '\n'
    const novo = ['l1', 'l2', 'l3', 'l4', 'return a + b', 'l6', 'l7', 'l8', 'l9'].join('\n') + '\n'

    const diff = gerarDiffUnificado('src/soma.js', anterior, novo, 2)
    expect(diff).toContain('diff --git a/src/soma.js b/src/soma.js')
    expect(diff).toContain('@@ -3,5 +3,5 @@')
    expect(diff).toContain('-return a - b')
    expect(diff).toContain('+return a + b')
    expect(diff).not.toContain(' l1')
    expect(diff).not.toContain(' l9')

    const lido = lerDiff(diff)
    expect(lido.arquivos).toHaveLength(1)
    expect(lido.arquivos[0]).toMatchObject({ caminho: 'src/soma.js', adicionadas: 1, removidas: 1 })
  })

  it('separa múltiplos hunks distantes e conta inserções/remoções corretamente', () => {
    const linhas = Array.from({ length: 20 }, (_, i) => `linha ${i + 1}`)
    const editadas = [...linhas]
    editadas[0] = 'linha 1 alterada'
    editadas[19] = 'linha 20 alterada'
    editadas.push('linha 21 nova')

    const diff = gerarDiffUnificado('app.ts', linhas.join('\n'), editadas.join('\n'), 2)
    const hunks = diff.split('\n').filter((l) => l.startsWith('@@ '))
    expect(hunks).toHaveLength(2)

    const lido = lerDiff(diff)
    expect(lido.arquivos[0]).toMatchObject({ adicionadas: 3, removidas: 2 })
  })

  it('trata inserção no início e remoção total de linhas', () => {
    const insercao = lerDiff(gerarDiffUnificado('a.ts', 'b\n', 'a\nb\n'))
    expect(insercao.arquivos[0]).toMatchObject({ adicionadas: 1, removidas: 0 })

    const remocao = lerDiff(gerarDiffUnificado('a.ts', 'a\nb\n', ''))
    expect(remocao.arquivos[0]).toMatchObject({ adicionadas: 0, removidas: 2 })
  })

  it('preserva desempenho com arquivos grandes usando fallback quando excede o limite de células LCS', () => {
    const antigas = Array.from({ length: 700 }, (_, i) => `a${i}`).join('\n')
    const novas = Array.from({ length: 700 }, (_, i) => `b${i}`).join('\n')
    const diff = gerarDiffUnificado('grande.txt', antigas, novas)
    const lido = lerDiff(diff)
    expect(lido.arquivos[0]).toMatchObject({ adicionadas: 700, removidas: 700 })
  })
})
