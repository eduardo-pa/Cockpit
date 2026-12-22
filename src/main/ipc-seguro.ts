import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOSTS_DEV_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]'])

export interface FrameMinimo {
  processId: number
  routingId: number
  url: string
}

export interface WebContentsMinimo {
  mainFrame: FrameMinimo
}

export interface EventoIpcMinimo {
  sender: unknown
  senderFrame: FrameMinimo | null
}

/**
 * Aceita `ELECTRON_RENDERER_URL` apenas em desenvolvimento e apenas para
 * `http://` em loopback local (`localhost`, `127.0.0.1`, `[::1]`).
 */
export function urlRendererDev(
  env: Record<string, string | undefined>,
  empacotado: boolean
): string | undefined {
  if (empacotado) return undefined
  const bruto = env['ELECTRON_RENDERER_URL']?.trim()
  if (!bruto) return undefined
  let parsed: URL
  try {
    parsed = new URL(bruto)
  } catch {
    return undefined
  }
  if (parsed.protocol !== 'http:') return undefined
  if (!HOSTS_DEV_LOCAIS.has(parsed.hostname.toLowerCase())) return undefined
  return parsed.toString()
}

export interface OpcoesValidadorRemetente {
  web: WebContentsMinimo
  urlDev?: string | undefined
  arquivoIndex: string
  plataforma?: NodeJS.Platform
}

function normalizarCaminhoArquivo(caminho: string, plataforma: NodeJS.Platform): string {
  const resolvido = resolve(caminho)
  return plataforma === 'win32' ? resolvido.toLowerCase() : resolvido
}

/**
 * Valida que um evento IPC veio exatamente do `WebContents` da janela,
 * do seu frame principal (`mainFrame`) e da origem/documento esperado.
 */
export function criarValidadorRemetente(opcoes: OpcoesValidadorRemetente): (e: EventoIpcMinimo) => boolean {
  const plataforma = opcoes.plataforma ?? process.platform
  const origemDevEsperada = opcoes.urlDev ? new URL(opcoes.urlDev).origin : undefined
  const indexEsperado = normalizarCaminhoArquivo(opcoes.arquivoIndex, plataforma)

  return (e: EventoIpcMinimo): boolean => {
    if (e.sender !== opcoes.web) return false
    const frame = e.senderFrame
    if (!frame) return false

    const principal = opcoes.web.mainFrame
    if (frame.processId !== principal.processId || frame.routingId !== principal.routingId) {
      return false
    }

    let parsed: URL
    try {
      parsed = new URL(frame.url)
    } catch {
      return false
    }

    if (origemDevEsperada) {
      return parsed.origin === origemDevEsperada
    }

    if (parsed.protocol !== 'file:') return false
    parsed.search = ''
    parsed.hash = ''
    try {
      const caminhoFrame = fileURLToPath(parsed)
      return normalizarCaminhoArquivo(caminhoFrame, plataforma) === indexEsperado
    } catch {
      return false
    }
  }
}
