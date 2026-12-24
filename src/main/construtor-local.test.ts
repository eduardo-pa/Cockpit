import { once } from 'node:events'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarConstrutorLocal } from './construtor-local'

let pasta: string
let servidor: Server
let porta: number
let corpo: string
let aguardar: boolean
let disponivel: boolean
let modelo: string
let fim: string
const uso = vi.fn()

beforeEach(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'cockpit-construir-'))
  corpo = ''
  aguardar = false
  disponivel = true
  modelo = 'org/codigo'
  fim = 'stop'
  uso.mockClear()
  servidor = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.end(JSON.stringify({ data: disponivel ? [{ id: 'org/codigo' }] : [] }))
      return
    }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      res.writeHead(404).end()
      return
    }
    req.setEncoding('utf8')
    req.on('data', (parte: string) => { corpo += parte })
    req.on('end', () => {
      if (aguardar) return
      const message = { role: 'assistant', content: JSON.stringify({ conteudo: 'return a + b' }) }
      res.end(JSON.stringify({
        model: modelo, choices: [{ message, finish_reason: fim }],
        usage: { prompt_tokens: 132, completion_tokens: 21 }
      }))
    })
  })
  servidor.listen(0, '127.0.0.1')
  await once(servidor, 'listening')
  const endereco = servidor.address()
  if (!endereco || typeof endereco === 'string') throw new Error('Servidor indisponível')
  porta = endereco.port
})

afterEach(async () => {
  servidor.closeAllConnections()
  await new Promise<void>((resolve) => servidor.close(() => resolve()))
  rmSync(pasta, { recursive: true, force: true })
})

describe('Construtor local nativo', () => {
  it('envia só o arquivo escolhido e aplica somente a proposta guardada no processo principal', async () => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    mkdirSync(join(pasta, 'src'))
    const alvo = join(pasta, 'src', 'a.js')
    writeFileSync(alvo, 'return a - b')
    writeFileSync(join(pasta, 'b.txt'), 'conteúdo privado')
    const proposta = await local.gerar('corrija', 'src/a.js')
    expect(JSON.parse(corpo)).toMatchObject({
      model: modelo, stream: false, response_format: { type: 'json_schema' },
      messages: [expect.anything(), { role: 'user', content: JSON.stringify({
        tarefa: 'corrija', caminho: 'src/a.js', anterior: 'return a - b'
      }) }]
    })
    expect(corpo).not.toContain('privado')
    expect(uso).toHaveBeenCalledWith({ entrada: 132, saida: 21, total: 153, estimativa: false })
    expect(readFileSync(alvo, 'utf8')).toBe('return a - b')
    expect(() => local.aplicar('id errado')).toThrow(/expirada/)
    proposta.conteudo = 'outro'
    local.aplicar(proposta.id)
    expect(readFileSync(alvo, 'utf8')).toBe('return a + b')
    expect(() => local.aplicar(proposta.id)).toThrow(/expirada/)
    expect(readdirSync(join(pasta, 'src'))).toEqual(['a.js'])
  })

  it('cria somente após aplicar e invalida a proposta descartada ou de sessão encerrada', async () => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    const p = await local.gerar('crie', 'a.js')
    expect(p.anterior).toBeNull()
    local.cancelar()
    expect(() => local.aplicar(p.id)).toThrow()
    expect(readdirSync(pasta)).toEqual([])
    const outra = await local.gerar('crie', 'a.js')
    local.aplicar(outra.id)
    expect(readFileSync(join(pasta, 'a.js'), 'utf8')).toBe(outra.conteudo)
    const fim = await local.gerar('crie', 'b.js')
    local.encerrar()
    expect(() => local.aplicar(fim.id)).toThrow()
    expect(existsSync(join(pasta, 'b.js'))).toBe(false)
    await expect(local.gerar('crie', 'b.js')).rejects.toThrow(/encerrada/)
  })

  it.each([true, false])('preserva mudanças concorrentes com arquivo prévio %s', async (existia) => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    const alvo = join(pasta, 'a.js')
    if (existia) writeFileSync(alvo, 'original')
    const p = await local.gerar('corrija', 'a.js')
    writeFileSync(alvo, 'meu trabalho')
    expect(() => local.aplicar(p.id)).toThrow(/mudou/)
    expect(readFileSync(alvo, 'utf8')).toBe('meu trabalho')
  })

  it('não segue junções ou links físicos nem envia dados de arquivo binário', async () => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    mkdirSync(join(pasta, 'src'))
    symlinkSync(join(pasta, 'src'), join(pasta, 'atalho'), 'junction')
    writeFileSync(join(pasta, 'a.js'), 'original')
    linkSync(join(pasta, 'a.js'), join(pasta, 'b.js'))
    writeFileSync(join(pasta, 'c.js'), Buffer.from([0, 255]))
    for (const alvo of ['atalho/a.js', 'a.js', 'c.js', 'ausente/a.js']) {
      await expect(local.gerar('corrija', alvo)).rejects.toThrow()
    }
    expect(corpo).toBe('')
  })

  it('impede requisições simultâneas e cancela a geração em andamento', async () => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    aguardar = true
    const p = local.gerar('crie', 'a.js')
    await vi.waitFor(() => expect(corpo).not.toBe(''))
    await expect(local.gerar('outra', 'b.js')).rejects.toThrow(/Aguarde/)
    local.cancelar()
    await expect(p).rejects.toThrow(/cancelada/)
    expect(readdirSync(pasta)).toEqual([])
  })

  it('recusa modelo ausente, incorreto ou resposta interrompida', async () => {
    const local = criarConstrutorLocal(pasta, modelo, uso, porta)
    disponivel = false
    await expect(local.gerar('crie', 'a.js')).rejects.toThrow(/disponível/)
    expect(corpo).toBe('')
    disponivel = true
    fim = 'length'
    await expect(local.gerar('crie', 'a.js')).rejects.toThrow(/incompleta/)
    fim = 'stop'
    modelo = 'outro'
    await expect(local.gerar('crie', 'a.js')).rejects.toThrow(/identificador/)
    expect(readdirSync(pasta)).toEqual([])
  })
})
