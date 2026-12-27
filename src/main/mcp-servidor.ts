import { sanitizarTexto } from '../domain/protecao-credenciais'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface EntradaPedirRevisao {
  tarefa: string
  resumo_mudanca: string
  tarefa_critica?: boolean
  argumentos_construtor?: string
}

export interface OpcoesServidorMcp {
  aoPedirRevisao: (entrada: EntradaPedirRevisao) => Promise<string>
  aoVerificarCommit?: () => Promise<string>
  nomeServidor?: string
  descricaoPedirRevisao?: string
}

export interface ServidorMcpLocal {
  url: string
  porta: number
  token: string
  caminhoConfig: string
  encerrar(): Promise<void>
}

const LIMITE_CORPO_BYTES = 1024 * 1024
const LIMITE_CAMPO_CHARS = 20_000
const ESPERA_MAXIMA_MS = 24 * 60 * 60 * 1000
const VERSOES_PROTOCOLO_SUPORTADAS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const
const VERSAO_PROTOCOLO_PADRAO = '2025-03-26'

const SCHEMA_PEDIR_REVISAO = {
  type: 'object',
  properties: {
    tarefa: { type: 'string', description: 'Descrição clara da tarefa que foi implementada.' },
    resumo_mudanca: { type: 'string', description: 'Resumo objetivo do que foi alterado e testado.' },
    tarefa_critica: {
      type: 'boolean',
      description: 'Se verdadeiro, aciona também o segundo Revisor em toda Rodada.'
    },
    argumentos_construtor: {
      type: 'string',
      description: 'Argumentos técnicos do Construtor (especialmente útil em caso de Impasse).'
    }
  },
  required: ['tarefa', 'resumo_mudanca'],
  additionalProperties: false
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function tokenValido(cabecalho: string | undefined, esperado: Buffer): boolean {
  if (!cabecalho?.startsWith('Bearer ')) return false
  const recebido = Buffer.from(cabecalho.slice('Bearer '.length), 'utf8')
  if (recebido.length !== esperado.length) return false
  return timingSafeEqual(recebido, esperado)
}

function responderJson(res: ServerResponse, status: number, corpo: unknown, fecharConexao = false): void {
  const payload = JSON.stringify(corpo)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    ...(fecharConexao ? { connection: 'close' } : {})
  })
  res.end(payload)
}

function negociarVersaoProtocolo(params: unknown): string {
  if (ehObjeto(params) && typeof params['protocolVersion'] === 'string') {
    const pedida = params['protocolVersion']
    if ((VERSOES_PROTOCOLO_SUPORTADAS as readonly string[]).includes(pedida)) return pedida
  }
  return VERSAO_PROTOCOLO_PADRAO
}

function erroJsonRpc(id: unknown, code: number, message: string): Record<string, unknown> {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message }
  }
}

class ErroCorpoGrande extends Error {
  constructor() {
    super('Corpo da requisição excede 1 MiB.')
  }
}

function lerCorpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const pedacos: Buffer[] = []
    let total = 0
    let encerrado = false

    req.on('data', (chunk: Buffer) => {
      if (encerrado) return
      total += chunk.length
      if (total > LIMITE_CORPO_BYTES) {
        encerrado = true
        req.pause()
        reject(new ErroCorpoGrande())
        return
      }
      pedacos.push(chunk)
    })
    req.on('end', () => {
      if (!encerrado) resolve(Buffer.concat(pedacos).toString('utf8'))
    })
    req.on('error', (erro) => {
      if (!encerrado) reject(erro)
    })
  })
}

function validarEntradaRevisao(args: unknown): EntradaPedirRevisao | undefined {
  if (!ehObjeto(args)) return undefined
  const tarefa = args['tarefa']
  const resumo = args['resumo_mudanca']
  if (Object.values(args).some((v) => typeof v === 'string' && v.length > LIMITE_CAMPO_CHARS)) return undefined
  if (typeof tarefa !== 'string' || !tarefa.trim()) return undefined
  if (typeof resumo !== 'string' || !resumo.trim()) return undefined
  const critica = args['tarefa_critica']
  if (critica !== undefined && typeof critica !== 'boolean') return undefined
  const argumentos = args['argumentos_construtor']
  if (argumentos !== undefined && typeof argumentos !== 'string') return undefined
  return {
    tarefa: tarefa.trim(),
    resumo_mudanca: resumo.trim(),
    ...(critica !== undefined ? { tarefa_critica: critica } : {}),
    ...(argumentos !== undefined ? { argumentos_construtor: argumentos } : {})
  }
}

/**
 * Servidor MCP local (Streamable HTTP em `127.0.0.1`) que permite ao Construtor
 * chamar `pedir_revisao`. A espera pelo Veredito começa após a leitura do corpo.
 */
export async function iniciarServidorMcpLocal(opcoes: OpcoesServidorMcp): Promise<ServidorMcpLocal> {
  const nomeServidor = opcoes.nomeServidor ?? 'cockpit'
  const token = randomBytes(32).toString('hex')
  const tokenBuffer = Buffer.from(token, 'utf8')
  // A conexão pode cair durante a Rodada ou o Impasse; `resultado_revisao` devolve o que se perdeu.
  let ultimaRevisao: Promise<string> | undefined
  let revisando = false

  const pedirRevisao = (entrada: EntradaPedirRevisao): Promise<string> => {
    const pedido = opcoes.aoPedirRevisao(entrada)
    // Um pedido repetido durante a Rodada é recusado e não pode apagar o resultado dela.
    if (revisando) return pedido
    revisando = true
    ultimaRevisao = pedido
    const liberar = (): void => void (revisando = false)
    pedido.then(liberar, liberar)
    return pedido
  }

  const responderFerramenta = async (res: ServerResponse, id: unknown, nome: string, acao: () => Promise<string>): Promise<void> => {
    let result: Record<string, unknown>
    try {
      result = { content: [{ type: 'text', text: await acao() }] }
    } catch (erro) {
      const motivo = sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto
      result = { isError: true, content: [{ type: 'text', text: `Falha ao executar ${nome}: ${motivo}` }] }
    }
    if (res.destroyed || res.writableEnded) return
    responderJson(res, 200, { jsonrpc: '2.0', id, result })
  }

  const processarMensagem = async (msg: unknown, res: ServerResponse): Promise<void> => {
    if (!ehObjeto(msg) || msg['jsonrpc'] !== '2.0' || typeof msg['method'] !== 'string') {
      responderJson(res, 400, erroJsonRpc(null, -32600, 'Requisição JSON-RPC inválida.'))
      return
    }

    const temId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg['id'] !== undefined
    const id = msg['id']
    const metodo = msg['method']

    if (!temId) {
      res.writeHead(202)
      res.end()
      return
    }

    if (typeof id !== 'string' && typeof id !== 'number' && id !== null) {
      responderJson(res, 400, erroJsonRpc(null, -32600, 'ID JSON-RPC inválido.'))
      return
    }

    if (metodo === 'initialize') {
      responderJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negociarVersaoProtocolo(msg['params']),
          capabilities: { tools: {} },
          serverInfo: { name: nomeServidor, version: '0.1.0' }
        }
      })
      return
    }

    if (metodo === 'ping') {
      responderJson(res, 200, { jsonrpc: '2.0', id, result: {} })
      return
    }

    if (metodo === 'tools/list') {
      const tools = [
        {
          name: 'pedir_revisao',
          description:
            opcoes.descricaoPedirRevisao ??
            'Envia um pedido de revisão ao Cockpit para a tarefa atual (o diff real é calculado pelo Cockpit quando os Revisores estão ativos).',
          inputSchema: SCHEMA_PEDIR_REVISAO
        },
        {
          name: 'resultado_revisao',
          description:
            'Devolve o resultado do último `pedir_revisao` desta sessão, esperando se a Rodada ou o Impasse ainda não terminou. Use se a chamada caiu ou expirou antes da resposta. Não inicia outra Rodada.',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false }
        },
        ...(opcoes.aoVerificarCommit
          ? [
              {
                name: 'verificar_commit',
                description:
                  'Confirma se o índice e as alterações locais continuam idênticos ao conteúdo revisado no último Acordo. Não intercepta commits externos (ADR 0002).',
                inputSchema: { type: 'object', properties: {}, additionalProperties: false }
              }
            ]
          : [])
      ]
      responderJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: { tools }
      })
      return
    }

    if (metodo === 'tools/call') {
      const params = msg['params']
      if (!ehObjeto(params) || typeof params['name'] !== 'string') {
        responderJson(res, 200, erroJsonRpc(id, -32602, 'Parâmetros inválidos para tools/call.'))
        return
      }
      if (params['name'] === 'verificar_commit' && opcoes.aoVerificarCommit) {
        await responderFerramenta(res, id, 'verificar_commit', opcoes.aoVerificarCommit)
        return
      }
      if (params['name'] === 'resultado_revisao') {
        await responderFerramenta(res, id, 'resultado_revisao', async () => ultimaRevisao ?? 'Nenhuma revisão foi pedida nesta sessão.')
        return
      }
      if (params['name'] !== 'pedir_revisao') {
        responderJson(res, 200, erroJsonRpc(id, -32602, `Ferramenta desconhecida: ${params['name']}`))
        return
      }
      const entrada = validarEntradaRevisao(params['arguments'])
      if (!entrada) {
        responderJson(
          res,
          200,
          erroJsonRpc(id, -32602, 'Informe `tarefa` e `resumo_mudanca` como strings não vazias.')
        )
        return
      }
      await responderFerramenta(res, id, 'pedir_revisao', () => pedirRevisao(entrada))
      return
    }

    responderJson(res, 200, erroJsonRpc(id, -32601, `Método não encontrado: ${metodo}`))
  }

  const servidor = createServer((req, res) => {
    const url = req.url?.split('?')[0]
    if (url !== '/mcp') {
      responderJson(res, 404, { error: 'Não encontrado.' })
      return
    }
    if (req.method !== 'POST') {
      responderJson(res, 405, { error: 'Método não permitido.' })
      return
    }
    // Uma página no navegador (DNS rebinding) manda `Origin` ou outro `Host`; o Claude Code não.
    const porta = req.socket.localPort
    if (req.headers.origin !== undefined || req.headers.host !== `127.0.0.1:${porta}`) {
      responderJson(res, 403, { error: 'Origem não permitida.' })
      return
    }
    if (!tokenValido(req.headers['authorization'], tokenBuffer)) {
      responderJson(res, 401, { error: 'Não autorizado.' })
      return
    }

    void (async () => {
      let bruto: string
      try {
        bruto = await lerCorpo(req)
      } catch (erro) {
        if (res.destroyed || res.writableEnded) return
        if (erro instanceof ErroCorpoGrande) {
          responderJson(res, 413, erroJsonRpc(null, -32600, erro.message), true)
        } else {
          responderJson(res, 400, erroJsonRpc(null, -32700, 'Falha ao ler requisição.'))
        }
        return
      }

      let mensagem: unknown
      try {
        mensagem = JSON.parse(bruto)
      } catch {
        responderJson(res, 400, erroJsonRpc(null, -32700, 'JSON inválido.'))
        return
      }

      await processarMensagem(mensagem, res)
    })().catch(() => {
      if (!res.destroyed && !res.headersSent) {
        responderJson(res, 500, erroJsonRpc(null, -32603, 'Falha interna no Cockpit.'), true)
      }
    })
  })

  // Os limites valem para receber a requisição e reutilizar conexões ociosas.
  // Após a leitura, o Veredito humano pode levar vários minutos.
  servidor.headersTimeout = 15_000
  servidor.requestTimeout = 30_000
  servidor.keepAliveTimeout = 5_000
  servidor.timeout = 0

  await new Promise<void>((resolve, reject) => {
    servidor.once('error', reject)
    servidor.listen(0, '127.0.0.1', () => {
      servidor.off('error', reject)
      resolve()
    })
  })

  const endereco = servidor.address()
  if (!endereco || typeof endereco === 'string') {
    await new Promise<void>((resolve) => servidor.close(() => resolve()))
    throw new Error('Não foi possível obter a porta do servidor MCP local.')
  }

  const url = `http://127.0.0.1:${endereco.port}/mcp`
  let pastaTemp: string | undefined
  let caminhoConfig: string
  try {
    pastaTemp = mkdtempSync(join(tmpdir(), 'cockpit-mcp-'))
    caminhoConfig = join(pastaTemp, 'mcp-config.json')
    writeFileSync(
      caminhoConfig,
      JSON.stringify(
        {
          mcpServers: {
            [nomeServidor]: {
              type: 'http',
              url,
              headers: { Authorization: `Bearer ${token}` },
              // A resposta só sai no fim da Rodada ou depois do Veredito; o padrão do Claude é 60 s.
              timeout: ESPERA_MAXIMA_MS
            }
          }
        },
        null,
        2
      ),
      { encoding: 'utf8', mode: 0o600 }
    )
  } catch (erro) {
    servidor.closeAllConnections?.()
    await new Promise<void>((resolve) => servidor.close(() => resolve()))
    if (pastaTemp) {
      try {
        rmSync(pastaTemp, { recursive: true, force: true })
      } catch {
        // Melhor esforço ao limpar pasta temporária.
      }
    }
    throw erro
  }

  let encerrado = false
  const encerrar = async (): Promise<void> => {
    if (encerrado) return
    encerrado = true
    servidor.closeAllConnections?.()
    await new Promise<void>((resolve) => servidor.close(() => resolve()))
    if (pastaTemp) {
      try {
        rmSync(pastaTemp, { recursive: true, force: true })
      } catch {
        // Melhor esforço ao limpar pasta temporária.
      }
    }
  }

  return { url, porta: endereco.port, token, caminhoConfig, encerrar }
}
