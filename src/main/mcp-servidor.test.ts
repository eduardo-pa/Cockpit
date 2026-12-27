import { existsSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { iniciarServidorMcpLocal, type ServidorMcpLocal } from './mcp-servidor'

let servidor: ServidorMcpLocal | undefined

afterEach(async () => {
  await servidor?.encerrar()
  servidor = undefined
})

async function postar(url: string, corpo: unknown, token?: string): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(corpo)
  })
}

describe('iniciarServidorMcpLocal', () => {
  it('cria arquivo de configuração MCP válido em localhost e remove ao encerrar', async () => {
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok' })
    expect(servidor.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/)
    expect(existsSync(servidor.caminhoConfig)).toBe(true)

    const config = JSON.parse(readFileSync(servidor.caminhoConfig, 'utf8'))
    expect(config.mcpServers.cockpit).toEqual({
      type: 'http',
      timeout: 24 * 60 * 60 * 1000,
      url: servidor.url,
      headers: { Authorization: `Bearer ${servidor.token}` }
    })

    const caminho = servidor.caminhoConfig
    await servidor.encerrar()
    servidor = undefined
    expect(existsSync(caminho)).toBe(false)
  })

  it('exige token Bearer válido e rejeita rota/método errados', async () => {
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok' })
    expect((await postar(servidor.url, { jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(401)
    expect((await postar(servidor.url, { jsonrpc: '2.0', id: 1, method: 'ping' }, 'token-errado')).status).toBe(401)
    expect((await fetch(`http://127.0.0.1:${servidor.porta}/outra`, { method: 'POST' })).status).toBe(404)
    expect((await fetch(servidor.url, { method: 'GET' })).status).toBe(405)
  })

  it('responde initialize, notifications/initialized, ping e tools/list', async () => {
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok' })

    const init = await postar(servidor.url, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, servidor.token)
    expect(init.status).toBe(200)
    expect(await init.json()).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: { serverInfo: { name: 'cockpit' }, capabilities: { tools: {} } }
    })

    const notif = await postar(servidor.url, { jsonrpc: '2.0', method: 'notifications/initialized' }, servidor.token)
    expect(notif.status).toBe(202)

    const ping = await postar(servidor.url, { jsonrpc: '2.0', id: 2, method: 'ping' }, servidor.token)
    expect(await ping.json()).toEqual({ jsonrpc: '2.0', id: 2, result: {} })

    const lista = await postar(servidor.url, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, servidor.token)
    const corpoLista = (await lista.json()) as { result: { tools: { name: string }[] } }
    expect(corpoLista.result.tools.map((t) => t.name)).toEqual(['pedir_revisao', 'resultado_revisao'])
  })

  it('executa pedir_revisao assíncrona e valida parâmetros', async () => {
    const aoPedirRevisao = vi.fn(async (entrada: { tarefa: string; resumo_mudanca: string }) => {
      await new Promise((r) => setTimeout(r, 80))
      return `Revisão recebida: ${entrada.tarefa}`
    })
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao })

    const invalida = await postar(
      servidor.url,
      { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'pedir_revisao', arguments: { tarefa: '' } } },
      servidor.token
    )
    expect(await invalida.json()).toMatchObject({ id: 10, error: { code: -32602 } })

    const desconhecida = await postar(
      servidor.url,
      { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'outra_coisa', arguments: {} } },
      servidor.token
    )
    expect(await desconhecida.json()).toMatchObject({ id: 11, error: { code: -32602 } })

    const valida = await postar(
      servidor.url,
      {
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'pedir_revisao',
          arguments: { tarefa: 'Etapa 3', resumo_mudanca: 'Servidor MCP criado', tarefa_critica: true }
        }
      },
      servidor.token
    )
    expect(await valida.json()).toEqual({
      jsonrpc: '2.0',
      id: 12,
      result: { content: [{ type: 'text', text: 'Revisão recebida: Etapa 3' }] }
    })
    expect(aoPedirRevisao).toHaveBeenCalledWith({
      tarefa: 'Etapa 3',
      resumo_mudanca: 'Servidor MCP criado',
      tarefa_critica: true
    })
  })

  it('negocia protocolVersion em initialize e responde 413 acima de 1 MiB', async () => {
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok' })

    const negociada = await postar(
      servidor.url,
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      servidor.token
    )
    expect(await negociada.json()).toMatchObject({ result: { protocolVersion: '2025-06-18' } })

    const fallback = await postar(
      servidor.url,
      { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
      servidor.token
    )
    expect(await fallback.json()).toMatchObject({ result: { protocolVersion: '2025-03-26' } })

    const grande = await fetch(servidor.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${servidor.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping', pad: 'x'.repeat(1024 * 1024 + 100) })
    })
    expect(grande.status).toBe(413)
  })

  it('expõe e executa verificar_commit quando configurado', async () => {
    const aoVerificarCommit = vi.fn(async () => 'OK: conteúdo idêntico.')
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok', aoVerificarCommit })

    const lista = await postar(servidor.url, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, servidor.token)
    const corpoLista = (await lista.json()) as { result: { tools: { name: string }[] } }
    expect(corpoLista.result.tools.map((t) => t.name)).toEqual(['pedir_revisao', 'resultado_revisao', 'verificar_commit'])

    const chamada = await postar(
      servidor.url,
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'verificar_commit', arguments: {} } },
      servidor.token
    )
    expect(await chamada.json()).toEqual({
      jsonrpc: '2.0',
      id: 2,
      result: { content: [{ type: 'text', text: 'OK: conteúdo idêntico.' }] }
    })
    expect(aoVerificarCommit).toHaveBeenCalledTimes(1)
  })

  it('resultado_revisao recupera a resposta quando a conexão cai, sem iniciar outra Rodada', async () => {
    let concluir = (_texto: string): void => {}
    const aoPedirRevisao = vi
      .fn<(entrada: unknown) => Promise<string>>()
      .mockImplementationOnce(() => new Promise((r) => (concluir = r)))
      .mockRejectedValueOnce(new Error('Já existe uma Rodada de revisão'))
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao })
    const { url, token } = servidor
    const chamar = (nome: string, sinal?: AbortSignal): Promise<Response> =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nome, arguments: { tarefa: 'T', resumo_mudanca: 'R' } }
        }),
        ...(sinal ? { signal: sinal } : {})
      })
    const texto = async (r: Response): Promise<string> =>
      ((await r.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text

    expect(await texto(await chamar('resultado_revisao'))).toContain('Nenhuma revisão')
    const queda = new AbortController()
    const perdida = chamar('pedir_revisao', queda.signal).catch(() => 'caiu')
    await vi.waitFor(() => expect(aoPedirRevisao).toHaveBeenCalledTimes(1))
    queda.abort()
    expect(await perdida).toBe('caiu')

    // Repetir o pedido durante a Rodada é recusado e não apaga o resultado dela.
    expect(await texto(await chamar('pedir_revisao'))).toContain('Já existe uma Rodada')
    const recuperada = chamar('resultado_revisao')
    concluir('Acordo alcançado')
    expect(await texto(await recuperada)).toBe('Acordo alcançado')
    expect(await texto(await chamar('resultado_revisao'))).toBe('Acordo alcançado')
    expect(aoPedirRevisao).toHaveBeenCalledTimes(2)
  })

  it('devolve erro JSON-RPC em método desconhecido e JSON inválido', async () => {
    servidor = await iniciarServidorMcpLocal({ aoPedirRevisao: async () => 'ok' })
    const metodo = await postar(servidor.url, { jsonrpc: '2.0', id: 5, method: 'nao/existe' }, servidor.token)
    expect(await metodo.json()).toMatchObject({ id: 5, error: { code: -32601 } })

    const quebrado = await fetch(servidor.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${servidor.token}` },
      body: '{nao-json'
    })
    expect(quebrado.status).toBe(400)
    expect(await quebrado.json()).toMatchObject({ error: { code: -32700 } })
  })
})
