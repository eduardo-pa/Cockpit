import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parsearSaidaLocal, SCHEMA_PARECER_REVISOR } from '../../domain/revisor'
import { criarOrquestradorSessao } from '../orquestrador-sessao'
import { abrirRepositorioSqlite, registrarConsumoParecer } from '../repositorio'
import { inicializarGit } from './git-diff'
import { criarRevisorLocal, listarModelosLocais } from './local'

const modelo = 'org/codigo'
const parecer = { semBloqueantes: true, resumo: 'Sem problemas.', bloqueantes: [], sugestoes: [] }
const mensagem = { role: 'assistant', content: JSON.stringify(parecer) }
const escolha = { finish_reason: 'stop', message: mensagem }
const resposta = { model: modelo, choices: [escolha], usage: { prompt_tokens: 10, completion_tokens: 3 } }
const entrada = { tarefa: 'T', resumoMudanca: 'R', diff: '+linha' }
const opcoes = { pastaProjeto: 'E:\\teste' }

let servidor: Server | undefined
async function iniciar(atender: RequestListener): Promise<number> {
  servidor = createServer(atender)
  servidor.listen(0, '127.0.0.1')
  await once(servidor, 'listening')
  const endereco = servidor.address()
  if (!endereco || typeof endereco === 'string') throw new Error('Servidor de teste indisponível')
  return endereco.port
}

afterEach(async () => {
  if (!servidor) return
  servidor.closeAllConnections()
  await new Promise<void>((resolve) => servidor!.close(() => resolve()))
  servidor = undefined
})

describe('consulta de modelos locais', () => {
  it('faz GET sem enviar contexto e devolve apenas identificadores válidos e únicos', async () => {
    let destino = ''
    let corpo = ''
    const porta = await iniciar((req, res) => {
      destino = `${req.method} ${req.url}`
      req.on('data', (parte: Buffer) => { corpo += parte.toString() })
      req.on('end', () => res.end(JSON.stringify({
        data: [
          { id: 'qwen/qwen2.5-coder-14b', extra: 'ignorado' }, { id: 'a' }, { id: 'a' },
          null, {}, { id: 123 }, { id: 'https://servidor' }, { id: 'x'.repeat(201) }
        ]
      })))
    })
    expect(await listarModelosLocais(porta)).toEqual(['a', 'qwen/qwen2.5-coder-14b'])
    expect(destino).toBe('GET /v1/models')
    expect(corpo).toBe('')
  })

  it('distingue lista vazia, respostas inválidas e redirecionamento', async () => {
    const respostas = ['{"data":[]}', 'dados sensíveis', '{"data":1}', '{"error":"falha","data":[]}']
    const porta = await iniciar((_req, res) => {
      const corpo = respostas.shift()
      if (!corpo) res.writeHead(302, { Location: '/outra' })
      res.end(corpo)
    })
    expect(await listarModelosLocais(porta)).toEqual([])
    for (let i = 0; i < 3; i++) await expect(listarModelosLocais(porta)).rejects.toThrow('Lista de modelos inválida.')
    await expect(listarModelosLocais(porta)).rejects.toThrow(/HTTP 302/)
  })
})

describe('Revisor local por HTTP', () => {
  it('revisa o diff real, grava Acordo e consumo e rejeita uma resposta truncada', { timeout: 15_000 }, async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'cockpit-revisor-local-'))
    const repo = abrirRepositorioSqlite(':memory:')
    let recebido = ''
    const porta = await iniciar((req, res) => {
      req.setEncoding('utf8')
      req.on('data', (parte: string) => { recebido += parte })
      req.on('end', () => res.end(recebido.includes('return 42') ? JSON.stringify(resposta) : '{'))
    })
    const sessao = criarOrquestradorSessao({
      pastaProjeto: pasta,
      revisorPrincipal: criarRevisorLocal(modelo, porta),
      aoAtualizar: (t) => repo.salvarTarefa(pasta, t),
      aoRegistrarParecer: (t, n, p) => registrarConsumoParecer(repo, pasta, t.id, n, p)
    })
    try {
      await inicializarGit(pasta)
      const arquivo = join(pasta, 'codigo.ts')
      writeFileSync(arquivo, 'function valor() { return 42 }\n')
      await sessao.pedirRevisao({ tarefa: 'Valor', resumo_mudanca: 'Implementar valor' })
      expect(repo.listarTarefas(pasta)[0]?.estado).toBe('acordo')
      expect(repo.listarConsumos('2000-01-01')).toMatchObject([{ agente: 'local', tokensTotal: 13 }])
      recebido = ''
      writeFileSync(arquivo, 'function valor() { return 1 }\n')
      await sessao.pedirRevisao({ tarefa: 'Novo valor', resumo_mudanca: 'Alterar valor' })
      expect(recebido).toContain('return 1')
      expect(sessao.obterTarefaAtiva()?.estado).toBe('erro_revisor')
      expect(repo.listarConsumos('2000-01-01')).toHaveLength(1)
    } finally {
      sessao.encerrar()
      repo.fechar()
      rmSync(pasta, { recursive: true, force: true })
    }
  })

  it('envia o schema e só o contexto saneado, com uso real de tokens', async () => {
    let destino = ''
    let corpo = ''
    const porta = await iniciar((req, res) => {
      destino = `${req.method} ${req.url}`
      req.setEncoding('utf8')
      req.on('data', (parte: string) => { corpo += parte })
      req.on('end', () => res.end(JSON.stringify(resposta)))
    })
    const resultado = await criarRevisorLocal(modelo, porta).revisar({
      ...entrada, agentsMd: 'password: EXAMPLE_JSON_VALUE', vereditosMd: 'Manter SQLite'
    }, opcoes)
    expect(destino).toBe('POST /v1/chat/completions')
    expect(corpo).not.toContain('EXAMPLE_JSON_VALUE')
    expect(corpo).not.toContain('E:')
    expect(corpo).toContain('[REDIGIDO]')
    expect(corpo).toContain('Manter SQLite')
    expect(JSON.parse(corpo)).toEqual({
      model: modelo, stream: false,
      messages: [{ role: 'user', content: expect.stringContaining('+linha') }],
      response_format: { type: 'json_schema', json_schema: { name: 'parecer', strict: true, schema: SCHEMA_PARECER_REVISOR } }
    })
    expect(resultado).toEqual({
      ...parecer, revisor: 'local', uso: { entrada: 10, saida: 3, total: 13, estimativa: false }
    })
  })

  it('não faz chamadas sem configuração nem segue redirecionamentos', async () => {
    let chamadas = 0
    const porta = await iniciar((_req, res) => {
      chamadas++
      res.writeHead(307, { Location: '/outro' })
      res.end('erro interno')
    })
    await expect(criarRevisorLocal('', porta).revisar(entrada, opcoes)).rejects.toThrow(/Configure/)
    expect(chamadas).toBe(0)
    await expect(criarRevisorLocal(modelo, porta).revisar(entrada, opcoes)).rejects.toThrow(/HTTP 307/)
    expect(chamadas).toBe(1)
  })

  it('encerra a conexão por prazo ou cancelamento da sessão durante a resposta', async () => {
    const controlador = new AbortController()
    let chamadas = 0
    const porta = await iniciar((_req, res) => {
      res.write('{')
      if (++chamadas === 1) controlador.abort()
    })
    const local = criarRevisorLocal(modelo, porta)
    await expect(local.revisar(entrada, { ...opcoes, sinal: controlador.signal })).rejects.toThrow(/cancelada/)
    await expect(local.revisar(entrada, { ...opcoes, timeoutMs: 50 })).rejects.toThrow(/Tempo limite/)
  })

  it('informa o motivo do servidor, saneado, e o tamanho do pedido', async () => {
    const porta = await iniciar((_req, res) => {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'context length exceeded' } }))
    })
    await expect(criarRevisorLocal(modelo, porta).revisar(entrada, opcoes))
      .rejects.toThrow(/HTTP 400.*tokens\. Motivo informado: context length exceeded/)
  })

  it('recusa respostas grandes', async () => {
    const porta = await iniciar((_req, res) => res.end('x'.repeat(1024 * 1024 + 1)))
    await expect(criarRevisorLocal(modelo, porta).revisar(entrada, opcoes)).rejects.toThrow(/1 MiB/)
  })
})

describe('parecer local', () => {
  it.each([
    'quebrado',
    JSON.stringify({ ...resposta, model: 'outro' }),
    JSON.stringify({ ...resposta, error: 'falha' }),
    JSON.stringify({ ...resposta, choices: [{ ...escolha, finish_reason: 'length' }] }),
    JSON.stringify({ ...resposta, choices: [{ ...escolha, message: { ...mensagem, refusal: 'recusa' } }] }),
    JSON.stringify({ ...resposta, choices: [{ ...escolha, message: { ...mensagem, tool_calls: [{}] } }] }),
    JSON.stringify({ ...resposta, choices: [] })
  ])('recusa envelope inválido ou incompleto (%#)', (bruto) => {
    expect(() => parsearSaidaLocal(bruto, modelo)).toThrow(/Resposta inválida/)
  })

  function comConteudo(content: string) {
    return parsearSaidaLocal(JSON.stringify({
      model: modelo, choices: [{ ...escolha, message: { ...mensagem, content } }]
    }), modelo)
  }

  it('rejeita contradição, texto misturado ao JSON e campos fora do schema', () => {
    for (const conteudo of [
      JSON.stringify({ ...parecer, semBloqueantes: false }),
      'Falhei. ```json' + mensagem.content + '```',
      JSON.stringify({ ...parecer, resumo: '' }),
      JSON.stringify({ ...parecer, sugestoes: [{ titulo: 'A', detalhe: 'B' }] }),
      JSON.stringify({ ...parecer, erro: 'falhou' })
    ]) expect(() => comConteudo(conteudo)).toThrow(/Resposta inválida/)
  })

  it('preserva Bloqueantes e não inventa consumo quando ausente', () => {
    const bloqueantes = [{ titulo: 'Bug', detalhe: 'Falha na soma', arquivo: 'a.ts', linha: 2 }]
    const comBug = { ...parecer, semBloqueantes: false, bloqueantes }
    expect(comConteudo(JSON.stringify(comBug))).toEqual({ ...comBug, revisor: 'local' })
  })
})
