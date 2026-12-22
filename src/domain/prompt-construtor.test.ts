import { describe, expect, it } from 'vitest'
import { construirPromptConstrutor } from './prompt-construtor'

describe('construirPromptConstrutor', () => {
  it('inclui a pasta do projeto, a ferramenta MCP e o vocabulário do domínio', () => {
    const texto = construirPromptConstrutor({ pastaProjeto: 'E:\\GQD' })
    expect(texto).toContain('E:\\GQD')
    expect(texto).toContain('mcp__cockpit__pedir_revisao')
    expect(texto).toContain('mcp__cockpit__verificar_commit')
    expect(texto).toContain('Construtor')
    expect(texto).toContain('Rodada')
    expect(texto).toContain('Bloqueantes')
    expect(texto).toContain('Acordo')
    expect(texto).toContain('Impasse')
    expect(texto).toContain('Veredito')
    expect(texto).toContain('git diff')
  })

  it('permite personalizar o nome do servidor MCP', () => {
    const texto = construirPromptConstrutor({ pastaProjeto: 'E:\\App', nomeServidorMcp: 'meu_mcp' })
    expect(texto).toContain('mcp__meu_mcp__pedir_revisao')
  })

  it('sinaliza claramente quando está em modo de prova da ponte', () => {
    const texto = construirPromptConstrutor({ pastaProjeto: 'E:\\GQD', modoProvaPonte: true })
    expect(texto).toContain('modo de prova da ponte')
    expect(texto).toContain('ainda não executa Revisores automáticos')
  })
})
