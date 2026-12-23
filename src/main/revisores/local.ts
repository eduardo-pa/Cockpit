import { request } from 'node:http'
import { modeloLocalValido } from '../../domain/papeis'
import {
  montarPromptRevisao,
  parsearSaidaLocal,
  SCHEMA_PARECER_REVISOR,
  type RevisorPort
} from '../../domain/revisor'

const MAX_RESPOSTA = 1024 * 1024

/** Conexão direta, sem proxy, redirecionamento ou endereço recebido do projeto. */
function enviar(corpo: string, porta: number, sinal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const falha = (): void => reject(new Error(`Confira o servidor local em 127.0.0.1:${porta} e o modelo escolhido.`))
    const req = request({
      hostname: '127.0.0.1',
      port: porta,
      path: '/v1/chat/completions',
      method: 'POST',
      agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corpo) },
      signal: sinal
    }, (res) => {
      res.on('error', falha)
      if (res.statusCode !== 200) {
        reject(new Error(`Servidor local retornou HTTP ${res.statusCode}. Confira o modelo e o tamanho do contexto.`))
        res.destroy()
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
      const prazo = AbortSignal.timeout(opcoes.timeoutMs ?? 180_000)
      const sinal = opcoes.sinal ? AbortSignal.any([opcoes.sinal, prazo]) : prazo
      try {
        const resposta = await enviar(corpo, porta, sinal)
        return parsearSaidaLocal(resposta, modelo)
      } catch (erro) {
        if (opcoes.sinal?.aborted) throw new Error('Revisão local cancelada.')
        if (prazo.aborted) throw new Error('Tempo limite da revisão local excedido.')
        throw erro
      }
    }
  }
}
