import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { acompanharSessao } from './registro-sessao'

it('oferece a conversa aberta por /clear no terminal, sem trocar sozinho', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'cockpit-clear-'))
  const ambigua = vi.fn()
  writeFileSync(join(pasta, 'atual.jsonl'), '{}\n')
  const acompanhamento = acompanharSessao(pasta, 'atual', {
    aoReiniciar: () => {},
    aoReceberLinhas: () => {},
    aoSessaoAmbigua: ambigua
  }, { intervaloMs: 20 })
  try {
    const clear = { type: 'user', message: { content: '<command-name>/clear</command-name>' } }
    writeFileSync(join(pasta, 'nova.jsonl'), JSON.stringify(clear) + '\n')
    writeFileSync(join(pasta, 'paralela.jsonl'), '{"type":"user","message":{"content":"oi"}}\n')
    await vi.waitFor(() => expect(ambigua).toHaveBeenCalled())
    expect(ambigua.mock.lastCall![0]).toMatchObject([{ id: 'nova' }])
    expect(acompanhamento.sessaoAtual()).toBe('atual')
    expect(acompanhamento.escolherSessao('nova')).toBe(true)
    expect(acompanhamento.sessaoAtual()).toBe('nova')
  } finally {
    acompanhamento.parar()
    rmSync(pasta, { recursive: true, force: true })
  }
})
