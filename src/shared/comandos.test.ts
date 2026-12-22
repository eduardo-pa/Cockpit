import { describe, expect, it } from 'vitest'
import { filtrarComandos, lerFrontmatter, type Comando } from './comandos'

describe('lerFrontmatter', () => {
  it('lê nome e descrição, tirando aspas', () => {
    const md = '---\nname: code-review\ndescription: "Revisa o diff atual"\n---\n# corpo'
    expect(lerFrontmatter(md)).toEqual({ name: 'code-review', description: 'Revisa o diff atual' })
  })

  it('aceita descrição em bloco e quebras de linha do Windows', () => {
    const md = '---\r\nname: x\r\ndescription: >\r\n  Primeira linha do bloco\r\n  segunda\r\n---\r\n'
    expect(lerFrontmatter(md).description).toBe('Primeira linha do bloco')
  })

  it('devolve vazio sem frontmatter', () => {
    expect(lerFrontmatter('# só corpo')).toEqual({})
  })
})

describe('filtrarComandos', () => {
  const c = (nome: string): Comando => ({ nome, descricao: '', origem: 'nativo', interativo: false })
  const todos = [c('clear'), c('compact'), c('engineering:code-review'), c('model')]

  it('põe quem começa com o termo antes de quem só contém', () => {
    expect(filtrarComandos(todos, 'co').map((x) => x.nome)).toEqual(['compact', 'engineering:code-review'])
  })

  it('termo vazio lista tudo', () => {
    expect(filtrarComandos(todos, '')).toHaveLength(4)
  })
})
