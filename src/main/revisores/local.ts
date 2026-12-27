import { request } from 'node:http'
import { modeloLocalValido } from '../../domain/papeis'
import { sanitizarTexto } from '../../domain/protecao-credenciais'
import {
  montarPromptRevisao,
  parsearSaidaLocal,
  PRAZO_REVISAO_MS,
  SCHEMA_PARECER_REVISOR,
  type RevisorPort
} from '../../domain/revisor'

const MAX_RESPOSTA = 1024 * 1024

function motivoDoServidor(corpo: string): string {
  let texto = corpo
  try {
    const json = JSON.parse(corpo) as { error?: unknown }
    const erro = json.error
    if (typeof erro === 'string') texto = erro
    else if (typeof erro === 'object' && erro !== null && 'message' in erro) texto = String(erro.message)
    else return ''
  } catch {
    // Texto simples.
  }
  texto = sanitizarTexto(texto.trim()).texto.slice(0, 300)
  return texto ? ` Motivo informado: ${texto}` : ''
}

/** Conexão direta, sem proxy, redirecionamento ou endereço recebido do projeto. */
export function solicitar(porta: number, sinal: AbortSignal, corpo?: string): Promise<string> {
  const consulta = corpo === undefined
  return new Promise((resolve, reject) => {
    const falha = (): void => reject(new Error(`Confira o servidor local em 127.0.0.1:${porta} e o modelo escolhido.`))
    const req = request({
      hostname: '127.0.0.1',
      port: porta,
      path: consulta ? '/v1/models' : '/v1/chat/completions',
      method: consulta ? 'GET' : 'POST',
      agent: false,
      headers: consulta ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corpo) },
      signal: sinal
    }, (res) => {
      res.on('error', falha)
      if (res.statusCode !== 200) {
        let recusado = false
        const recusa = (detalhe: string): void => {
          if (recusado) return
          recusado = true
          const pedido = corpo === undefined ? '' : ` O pedido tem cerca de ${Math.ceil(corpo.length / 3.5)} tokens.`
          reject(new Error(
            `Servidor local retornou HTTP ${res.statusCode}. Confira o modelo e o tamanho do contexto.${pedido}${detalhe}`
          ))
          res.destroy()
        }
        // Só o começo do corpo: é nele que o LM Studio diz o motivo (ex.: contexto pequeno).
        let erro = ''
        res.setEncoding('utf8')
        res.on('data', (parte: string) => {
          erro += parte
          if (erro.length > 4096) recusa(motivoDoServidor(erro))
        })
        res.on('end', () => recusa(motivoDoServidor(erro)))
        return
      }
      const partes: Buffer[] = []
      let tamanho = 0
      res.on('data', (parte: Buffer) => {
        tamanho += parte.length
        if (tamanho > MAX_RESPOSTA) {
          reject(new Error('Resposta do Agente local excedeu 1 MiB.'))
          res.destroy()
          return
        }
        partes.push(parte)
      })
      res.on('end', () => resolve(Buffer.concat(partes).toString('utf8')))
    })
    req.on('error', falha)
    req.end(corpo)
  })
}

/** Só os identificadores válidos atravessam o preload. A consulta não recebe dados do projeto. */
export async function listarModelosLocais(porta = 1234, sinal?: AbortSignal): Promise<string[]> {
  const prazo = AbortSignal.timeout(5000)
  const bruto = await solicitar(porta, sinal ? AbortSignal.any([sinal, prazo]) : prazo)
  let resposta: unknown
  try {
    resposta = JSON.parse(bruto)
  } catch {
    throw new Error('Lista de modelos inválida.')
  }
  if (typeof resposta !== 'object' || resposta === null || 'error' in resposta ||
      !('data' in resposta) || !Array.isArray(resposta.data)) {
    throw new Error('Lista de modelos inválida.')
  }
  const modelos = new Set<string>()
  for (const item of resposta.data as unknown[]) {
    if (typeof item === 'object' && item !== null && 'id' in item && modeloLocalValido(item.id)) {
      modelos.add(item.id)
    }
  }
  return [...modelos].sort()
}

/** A porta alternativa permite testar com um servidor efêmero. O Cockpit usa sempre a porta 1234. */
export function criarRevisorLocal(modelo: string | undefined, porta = 1234): RevisorPort {
  return {
    nome: 'local',
    async revisar(entrada, opcoes) {
      if (!modeloLocalValido(modelo)) throw new Error('Configure o modelo do Agente local em Papéis.')
      const corpo = JSON.stringify({
        model: modelo,
        stream: false,
        messages: [{ role: 'user', content: montarPromptRevisao(entrada) }],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'parecer', strict: true, schema: SCHEMA_PARECER_REVISOR }
        }
      })
      const prazo = AbortSignal.timeout(opcoes.timeoutMs ?? PRAZO_REVISAO_MS)
      const sinal = opcoes.sinal ? AbortSignal.any([opcoes.sinal, prazo]) : prazo
      try {
        const resposta = await solicitar(porta, sinal, corpo)
        return parsearSaidaLocal(resposta, modelo)
      } catch (erro) {
        if (opcoes.sinal?.aborted) throw new Error('Revisão local cancelada.')
        if (prazo.aborted) throw new Error('Tempo limite da revisão local excedido.')
        throw erro
      }
    }
  }
}
