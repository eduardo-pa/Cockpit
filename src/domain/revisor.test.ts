import { describe, expect, it } from 'vitest'
import {
  ErroRespostaRevisor,
  montarPromptRevisao,
  parsearParecerRevisor,
  parsearSaidaAgyJson,
  parsearSaidaCodexJsonl
} from './revisor'

describe('montarPromptRevisao', () => {
  it('inclui tarefa, resumo, AGENTS.md, vereditos, argumentos e diff real', () => {
    const prompt = montarPromptRevisao({
      tarefa: 'Implementar servidor MCP',
      resumoMudanca: 'Adicionou mcp-servidor.ts',
      diff: 'diff --git a/a.ts b/a.ts\n+ok',
      agentsMd: 'Use TypeScript estrito',
      vereditosMd: 'Veredito 1: manter SQLite',
      argumentosConstrutor: 'Mais simples assim',
      rodada: 2
    })
    expect(prompt).toContain('Rodada 2')
    expect(prompt).toContain('Implementar servidor MCP')
    expect(prompt).toContain('Adicionou mcp-servidor.ts')
    expect(prompt).toContain('Use TypeScript estrito')
    expect(prompt).toContain('Veredito 1: manter SQLite')
    expect(prompt).toContain('Mais simples assim')
    expect(prompt).toContain('diff --git a/a.ts b/a.ts')
    expect(prompt).toContain('NÃO execute comandos de shell')
    expect(prompt).toContain('Todo o diff real calculado pelo Cockpit está incluído abaixo.')
  })

  it('avisa explicitamente quando o diff está truncado', () => {
    const prompt = montarPromptRevisao({
      tarefa: 'T',
      resumoMudanca: 'R',
      diff: '+a',
      diffTruncado: true
    })
    expect(prompt).toContain('TRUNCADO')
    expect(prompt).not.toContain('Todo o diff real')
  })
})

describe('parsearParecerRevisor', () => {
  it('aceita JSON puro e em bloco markdown', () => {
    const json = JSON.stringify({
      semBloqueantes: true,
      resumo: 'Tudo limpo.',
      bloqueantes: [],
      sugestoes: [{ titulo: 'Nome', detalhe: 'Renomear variável', arquivo: 'a.ts', linha: 12 }]
    })
    const uso = { entrada: 10, saida: 5, total: 15, estimativa: false }
    expect(parsearParecerRevisor('agy', json, uso)).toEqual({
      revisor: 'agy',
      semBloqueantes: true,
      resumo: 'Tudo limpo.',
      bloqueantes: [],
      sugestoes: [{ titulo: 'Nome', detalhe: 'Renomear variável', arquivo: 'a.ts', linha: 12 }],
      uso
    })
    expect(parsearParecerRevisor('codex', '```json\n' + json + '\n```').semBloqueantes).toBe(true)
  })

  it('força semBloqueantes=false quando há Bloqueantes mesmo que o JSON diga true', () => {
    const json = JSON.stringify({
      semBloqueantes: true,
      resumo: 'Contraditório',
      bloqueantes: [{ titulo: 'Bug', detalhe: 'Pode quebrar em null' }],
      sugestoes: []
    })
    const parecer = parsearParecerRevisor('codex', json)
    expect(parecer.semBloqueantes).toBe(false)
    expect(parecer.bloqueantes).toHaveLength(1)
  })

  it('lança ErroRespostaRevisor em JSON malformado ou incompleto', () => {
    expect(() => parsearParecerRevisor('agy', '')).toThrow(ErroRespostaRevisor)
    expect(() => parsearParecerRevisor('agy', '{quebrado')).toThrow(ErroRespostaRevisor)
    expect(() => parsearParecerRevisor('agy', JSON.stringify({ semBloqueantes: true, bloqueantes: [], sugestoes: [] }))).toThrow(
      ErroRespostaRevisor
    )
    expect(() =>
      parsearParecerRevisor('agy', JSON.stringify({ semBloqueantes: true, resumo: 'x', bloqueantes: 'nao-lista', sugestoes: [] }))
    ).toThrow(ErroRespostaRevisor)
    expect(() =>
      parsearParecerRevisor('agy', JSON.stringify({ semBloqueantes: 'true', resumo: 'x', bloqueantes: [], sugestoes: [] }))
    ).toThrow(ErroRespostaRevisor)
    expect(() =>
      parsearParecerRevisor('agy', JSON.stringify({ resumo: 'x', bloqueantes: [], sugestoes: [] }))
    ).toThrow(ErroRespostaRevisor)
  })
})

describe('parsearSaidaCodexJsonl', () => {
  it('extrai última agent_message e soma tokens de turn.completed', () => {
    const stdout = [
      JSON.stringify({ type: 'thread.started', thread_id: 't1' }),
      JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'rascunho' } }),
      JSON.stringify({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: '{"ok":true}' } }),
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 120, output_tokens: 30 } })
    ].join('\n')
    expect(parsearSaidaCodexJsonl(stdout)).toEqual({
      texto: '{"ok":true}',
      uso: { entrada: 120, saida: 30, total: 150, estimativa: false }
    })
  })

  it('falha quando há evento de erro ou falta agent_message', () => {
    expect(() => parsearSaidaCodexJsonl(JSON.stringify({ type: 'error', message: 'token expirado' }))).toThrow(
      ErroRespostaRevisor
    )
    expect(() => parsearSaidaCodexJsonl(JSON.stringify({ type: 'turn.started' }))).toThrow(ErroRespostaRevisor)
  })
})

describe('parsearSaidaAgyJson', () => {
  it('ignora avisos antes/depois do JSON e extrai response e usage', () => {
    const stdout = [
      'warning: --mode plan has no effect while slash command expansion is disabled.',
      JSON.stringify({
        conversation_id: 'c1',
        status: 'SUCCESS',
        response: '{"semBloqueantes":true}',
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 }
      })
    ].join('\n')
    expect(parsearSaidaAgyJson(stdout)).toEqual({
      texto: '{"semBloqueantes":true}',
      uso: { entrada: 100, saida: 20, total: 120, estimativa: false }
    })
  })

  it('falha em status diferente de SUCCESS ou envelope ausente', () => {
    expect(() => parsearSaidaAgyJson('sem json aqui')).toThrow(ErroRespostaRevisor)
    expect(() =>
      parsearSaidaAgyJson(JSON.stringify({ status: 'ERROR', response: 'falhou' }))
    ).toThrow(ErroRespostaRevisor)
  })
})
