import { describe, expect, it } from 'vitest'
import { aplicarLinhas, atualizarFerramentasPendentes, chatVazio } from './chat'

// Amostras no formato do registro do Claude Code 2.1, com conteúdo fictício.
const humano = (texto: string, extra: object = {}) =>
  JSON.stringify({ type: 'user', uuid: 'u-' + texto, timestamp: '2026-10-25T22:00:00Z', message: { role: 'user', content: texto }, ...extra })
const assistente = (msgId: string, bloco: object, extra: object = {}) =>
  JSON.stringify({ type: 'assistant', uuid: 'a-' + Math.random(), message: { id: msgId, role: 'assistant', content: [bloco] }, ...extra })
const resultado = (toolId: string, content: unknown, is_error = false) =>
  JSON.stringify({ type: 'user', uuid: 'r-' + toolId, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content, is_error }] } })

describe('aplicarLinhas', () => {
  it('mostra a mensagem do humano', () => {
    const chat = aplicarLinhas(chatVazio(), [humano('olá')])
    expect(chat.itens).toEqual([{ tipo: 'humano', id: 'u-olá', texto: 'olá' }])
  })

  it('esconde mensagens meta (instruções de skill injetadas)', () => {
    const chat = aplicarLinhas(chatVazio(), [humano('instrução interna', { isMeta: true })])
    expect(chat.itens).toEqual([])
  })

  it('mostra slash command como /nome args', () => {
    const texto =
      '<command-message>engineering:code-review</command-message>\n<command-name>/engineering:code-review</command-name>\n<command-args>src/</command-args>'
    const chat = aplicarLinhas(chatVazio(), [humano(texto)])
    expect(chat.itens[0]).toMatchObject({ tipo: 'humano', texto: '/engineering:code-review src/' })
  })

  it('ignora saída de comandos locais', () => {
    const chat = aplicarLinhas(chatVazio(), [humano('<local-command-stdout>ok</local-command-stdout>')])
    expect(chat.itens).toEqual([])
  })

  it('mantém cada bloco de texto da resposta como um item', () => {
    const chat = aplicarLinhas(chatVazio(), [
      assistente('m1', { type: 'text', text: 'Primeira parte.' }),
      assistente('m1', { type: 'text', text: 'Segunda parte.' })
    ])
    expect(chat.itens).toHaveLength(2)
    expect(chat.itens.map((i) => i.tipo)).toEqual(['texto', 'texto'])
  })

  it('associa o resultado à ferramenta pelo id', () => {
    const chat = aplicarLinhas(chatVazio(), [
      assistente('m1', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git status' } }),
      resultado('t1', 'nada a commitar')
    ])
    expect(chat.itens).toEqual([
      {
        tipo: 'ferramenta',
        id: 't1',
        nome: 'Bash',
        entrada: { command: 'git status' },
        resultado: { texto: 'nada a commitar', erro: false }
      }
    ])
  })

  it('aceita resultado em lista de blocos e marca erro', () => {
    const chat = aplicarLinhas(chatVazio(), [
      assistente('m1', { type: 'tool_use', id: 't1', name: 'Read', input: {} }),
      resultado('t1', [{ type: 'text', text: 'linha 1' }, { type: 'image' }], true)
    ])
    expect(chat.itens[0]).toMatchObject({ resultado: { texto: 'linha 1\n[imagem]', erro: true } })
  })

  it('registra raciocínio com a duração', () => {
    const chat = aplicarLinhas(chatVazio(), [
      assistente('m1', { type: 'thinking', thinking: '' }, { thinkingDurationMs: 1700 })
    ])
    expect(chat.itens[0]).toMatchObject({ tipo: 'raciocinio', duracaoMs: 1700 })
  })

  it('marca fim de resposta e guarda o título da sessão', () => {
    const chat = aplicarLinhas(chatVazio(), [
      JSON.stringify({ type: 'system', subtype: 'turn_duration', uuid: 's1', durationMs: 40000 }),
      JSON.stringify({ type: 'ai-title', aiTitle: 'Itens 1 e 2' })
    ])
    expect(chat.itens).toEqual([{ tipo: 'fim-resposta', id: 's1', duracaoMs: 40000 }])
    expect(chat.titulo).toBe('Itens 1 e 2')
  })

  it('ignora mensagens de subagentes, linhas inválidas e tipos desconhecidos', () => {
    const chat = aplicarLinhas(chatVazio(), [
      humano('do subagente', { isSidechain: true }),
      '{quebrado',
      JSON.stringify({ type: 'tipo-novo-do-futuro' }),
      ''
    ])
    expect(chat.itens).toEqual([])
  })

  it('é incremental: aplicar em partes dá o mesmo resultado', () => {
    const linhas = [
      humano('rode os testes'),
      assistente('m1', { type: 'tool_use', id: 't1', name: 'Bash', input: {} }),
      resultado('t1', 'ok')
    ]
    const deUmaVez = aplicarLinhas(chatVazio(), linhas)
    const emPartes = aplicarLinhas(aplicarLinhas(chatVazio(), linhas.slice(0, 2)), linhas.slice(2))
    expect(emPartes).toEqual(deUmaVez)
  })

  it('preserva identidade dos itens não alterados (compartilhamento estrutural, S03)', () => {
    const inicial = aplicarLinhas(chatVazio(), [
      humano('olá'),
      assistente('m1', { type: 'tool_use', id: 't1', name: 'Bash', input: {} })
    ])
    const atualizado = aplicarLinhas(inicial, [resultado('t1', 'ok')])
    expect(atualizado.itens[0]).toBe(inicial.itens[0])
    expect(atualizado.itens[1]).not.toBe(inicial.itens[1])
    expect(inicial.itens[1]?.tipo === 'ferramenta' ? inicial.itens[1].resultado : undefined).toBeUndefined()
  })
})

describe('atualizarFerramentasPendentes', () => {
  const linha = (o: unknown): string => JSON.stringify(o)
  const uso = (id: string, extra = {}): string =>
    linha({ type: 'assistant', message: { content: [{ type: 'tool_use', id }] }, ...extra })
  const resultado = (id: string): string =>
    linha({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id }] } })

  it('acompanha ferramentas até o resultado, ignorando subagentes', () => {
    const p = new Set<string>()
    atualizarFerramentasPendentes(p, [uso('a'), uso('b'), uso('c', { isSidechain: true }), 'lixo'])
    expect([...p]).toEqual(['a', 'b'])
    atualizarFerramentasPendentes(p, [resultado('a')])
    expect([...p]).toEqual(['b'])
  })

  it.each([
    ['fim da resposta', { type: 'system', subtype: 'turn_duration' }],
    ['mensagem nova do humano', { type: 'user', message: { content: 'segue' } }]
  ])('zera no %s', (_nome, registro) => {
    const p = new Set(['a'])
    atualizarFerramentasPendentes(p, [linha(registro)])
    expect(p.size).toBe(0)
  })
})
