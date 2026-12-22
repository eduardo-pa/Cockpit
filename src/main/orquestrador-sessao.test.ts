import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RevisorPort } from '../domain/revisor'
import { criarOrquestradorSessao } from './orquestrador-sessao'

describe('criarOrquestradorSessao', () => {
  it('resolve Impasse com Veredito e grava em docs/vereditos.md', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'cockpit-orq-'))
    try {
      writeFileSync(join(pasta, 'AGENTS.md'), 'Padrões locais', 'utf8')
      const bloqueia = (nome: 'agy' | 'codex'): RevisorPort => ({
        nome,
        revisar: async () => ({
          revisor: nome,
          semBloqueantes: false,
          resumo: 'Bloqueante',
          bloqueantes: [{ titulo: 'X', detalhe: 'Y' }],
          sugestoes: []
        })
      })
      let tarefaId = ''
      let avisarImpasse: (() => void) | undefined
      const emImpasse = new Promise<void>((resolve) => {
        avisarImpasse = resolve
      })
      const sessao = criarOrquestradorSessao({
        pastaProjeto: pasta,
        revisorPrincipal: bloqueia('agy'),
        revisorSecundario: bloqueia('codex'),
        obterDiff: async () => ({ texto: '+linha', vazio: false, truncado: false, arquivos: ['a.ts'] }),
        aoAtualizar: (t) => {
          tarefaId = t.id
          if (t.estado === 'impasse') avisarImpasse?.()
        }
      })

      await sessao.pedirRevisao({ tarefa: 'Decisão arquitetural', resumo_mudanca: 'R1' })
      const p2 = sessao.pedirRevisao({ tarefa: 'Decisão arquitetural', resumo_mudanca: 'R2' })

      await emImpasse
      expect(sessao.responderVeredito('id-errado', 'x').ok).toBe(false)
      expect(sessao.responderVeredito(tarefaId, '   ').ok).toBe(false)
      expect(sessao.responderVeredito(tarefaId, 'Manter design simples').ok).toBe(true)

      const textoFinal = await p2
      expect(textoFinal).toContain('Manter design simples')
      const arquivo = readFileSync(join(pasta, 'docs', 'vereditos.md'), 'utf8')
      expect(arquivo).toContain('Decisão arquitetural')
      expect(arquivo).toContain('Manter design simples')
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })
})
