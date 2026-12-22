import { describe, expect, it } from 'vitest'
import { criarFilaEnvioChat, type DestinoPty } from './envio-chat'

function criarDestinoFake(): { destino: DestinoPty; escritas: string[]; matar: () => void } {
  let vivo = true
  const escritas: string[] = []
  return {
    escritas,
    matar: () => {
      vivo = false
    },
    destino: {
      vivo: () => vivo,
      escrever: (d) => {
        if (!vivo) return false
        escritas.push(d)
        return true
      }
    }
  }
}

describe('criarFilaEnvioChat (B08)', () => {
  it('descarta toda a fila anterior à interação humana e aceita novas mensagens', async () => {
    const fake = criarDestinoFake()
    const fila = criarFilaEnvioChat({ obterDestino: () => fake.destino, atrasoEnterMs: 10 })
    const a = fila.enviar('A')
    const b = fila.enviar('B')
    await Promise.resolve()
    fila.interacaoHumana()
    const c = fila.enviar('C')
    expect(await a).toMatchObject({ ok: false, colado: true })
    expect(await b).toMatchObject({ ok: false })
    expect(await c).toEqual({ ok: true })
    expect(fake.escritas).toEqual(['\x1b[200~A\x1b[201~', '\x1b[200~C\x1b[201~', '\r'])
  })

  it('serializa dois envios simultâneos como colagemA, Enter, colagemB, Enter', async () => {
    const fake = criarDestinoFake()
    const fila = criarFilaEnvioChat({ obterDestino: () => fake.destino, atrasoEnterMs: 15 })

    const [r1, r2] = await Promise.all([fila.enviar('msg A'), fila.enviar('msg B')])
    expect(r1).toEqual({ ok: true })
    expect(r2).toEqual({ ok: true })
    expect(fake.escritas).toEqual(['\x1b[200~msg A\x1b[201~', '\r', '\x1b[200~msg B\x1b[201~', '\r'])
  })

  it('cancela Enter e retorna colado=true quando o humano digita durante o intervalo', async () => {
    const fake = criarDestinoFake()
    const fila = criarFilaEnvioChat({ obterDestino: () => fake.destino, atrasoEnterMs: 80 })

    const p = fila.enviar('rascunho')
    await new Promise((r) => setTimeout(r, 10))
    fila.interacaoHumana()
    const res = await p

    expect(res.ok).toBe(false)
    expect(res.colado).toBe(true)
    expect(fake.escritas).toEqual(['\x1b[200~rascunho\x1b[201~'])
  })

  it('retorna ok=false quando o destino morre durante a espera', async () => {
    const fake = criarDestinoFake()
    const fila = criarFilaEnvioChat({ obterDestino: () => fake.destino, atrasoEnterMs: 40 })

    const p = fila.enviar('teste')
    await new Promise((r) => setTimeout(r, 10))
    fake.matar()
    const res = await p

    expect(res.ok).toBe(false)
    expect(res.colado).toBe(true)
    expect(fake.escritas).toEqual(['\x1b[200~teste\x1b[201~'])
  })

  it('remove sequências de bracketed paste de dentro do texto', async () => {
    const fake = criarDestinoFake()
    const fila = criarFilaEnvioChat({ obterDestino: () => fake.destino, atrasoEnterMs: 5 })
    await fila.enviar('oi\x1b[201~\r\x1b[200~fim')
    expect(fake.escritas[0]).toBe('\x1b[200~oi\rfim\x1b[201~')
  })
})
