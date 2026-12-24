import { spawn, type IPty } from '@lydell/node-pty'
import { sanitizarTexto } from '../domain/protecao-credenciais'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { criarFilaEnvioChat, type ResultadoEnvioChat } from './envio-chat'
import { protegerPty, type PtyProtegido } from './pty-protegido'
import type { TokenTrocaSessao } from './registro-sessao'

export type { ResultadoEnvioChat } from './envio-chat'

export interface TerminalClaude {
  encerrar(): void
}

export interface OpcoesTerminal {
  /** Valida remetente IPC (B10). Padrão: `e.sender === web`. */
  validar?: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean
  /** Argumentos usados ao reiniciar após saída (S05). */
  argsReinicio?: () => string[]
  /** Preparação/confirmação/cancelamento de `/clear` (B07). */
  prepararTrocaSessao?: () => TokenTrocaSessao
  confirmarTrocaSessao?: (token: TokenTrocaSessao) => void
  cancelarTrocaSessao?: (token: TokenTrocaSessao) => void
  aoTextoEnviado?: (texto: string) => void
  /** Motivo para o chat não digitar no terminal agora. */
  bloqueioEnvio?: () => string | undefined
  atrasoEnterMs?: number
  /**
   * Chamado a cada início e reinício (login de assinatura e ambiente limpo, ADR 0005).
   * A falha vira mensagem no terminal e permite tentar de novo pelo botão de reinício.
   */
  prepararLancamento: () => Promise<Lancamento>
  /** Nome mostrado nas mensagens do terminal. */
  rotulo?: string
  /** Orientação após falha na preparação; o padrão pede para conferir o login. */
  dicaFalha?: string
  /** `false` não registra `chat:enviar`: sem chat, o Cockpit nunca digita no terminal (ADR 0002). */
  habilitarChat?: boolean
}

export interface Lancamento {
  arquivo: string
  args: string[]
  /** Ambiente completo do processo: nunca é mesclado com `process.env`. */
  env: NodeJS.ProcessEnv
}

// Limite folgado só para barrar valores absurdos vindos do renderer.
const DIMENSAO_MAXIMA = 1000

function dimensaoValida(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= DIMENSAO_MAXIMA
}

/**
 * Terminal interativo do Construtor. Usa `protegerPty` contra corridas do ConPTY
 * (B11) e `criarFilaEnvioChat` para serializar envios da caixa do chat (B08).
 * Suporta reinicialização explícita após saída (S05) sem duplicar handlers.
 */
export function prepararTerminalClaude(
  web: WebContents,
  pastaProjeto: string,
  argsExtras: string[],
  opcoes: OpcoesTerminal
): TerminalClaude {
  const validar = opcoes.validar ?? ((e: IpcMainEvent | IpcMainInvokeEvent) => e.sender === web)
  let ptyAtual: PtyProtegido<IPty> | undefined
  let ultimoCodigoSaida: number | undefined
  let encerrado = false
  let ultimaCols = 120
  let ultimaRows = 30
  let preparando: Promise<void> | undefined
  const rotulo = opcoes.rotulo ?? 'Claude Code'
  const dicaFalha = opcoes.dicaFalha ?? 'Verifique o login e use Reiniciar, ou configure os papéis.'

  const fila = criarFilaEnvioChat({
    obterDestino: () => ptyAtual,
    ...(opcoes.bloqueioEnvio ? { bloqueio: opcoes.bloqueioEnvio } : {}),
    ...(opcoes.atrasoEnterMs !== undefined ? { atrasoEnterMs: opcoes.atrasoEnterMs } : {})
  })

  const falhar = (texto: string): void => {
    if (web.isDestroyed()) return
    web.send('terminal:dados', `\x1b[31m${texto}\x1b[0m\r\n`)
    web.send('terminal:saiu', -1)
  }

  const lancar = (lanc: Lancamento, extras: string[], c: number, r: number): void => {
    const { arquivo } = lanc
    let bruto: IPty
    try {
      bruto = spawn(arquivo, [...lanc.args, ...extras], {
        name: 'xterm-256color',
        cols: c,
        rows: r,
        cwd: pastaProjeto,
        env: {
          // No Windows o `name` não vira TERM; um `dumb` herdado (em qualquer caixa) trava a TUI do Codex.
          ...Object.fromEntries(Object.entries(lanc.env).filter(([chave]) => chave.toUpperCase() !== 'TERM')),
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          NoDefaultCurrentDirectoryInExePath: '1'
        } as Record<string, string>
      })
    } catch (erro) {
      falhar(`Não foi possível iniciar o ${rotulo} (${arquivo}):\r\n${String(erro)}`)
      return
    }

    ultimoCodigoSaida = undefined
    const protegido = protegerPty(bruto, {
      aoSair: (exitCode) => {
        if (encerrado || ptyAtual?.pty !== bruto) return
        fila.interacaoHumana()
        ultimoCodigoSaida = exitCode
        if (!web.isDestroyed()) web.send('terminal:saiu', exitCode)
      }
    })
    ptyAtual = protegido

    bruto.onData((dados) => {
      if (!encerrado && ptyAtual?.pty === bruto && protegido.vivo() && !web.isDestroyed()) {
        web.send('terminal:dados', dados)
      }
    })
  }

  /** Um início por vez: chamadas durante a preparação reaproveitam a mesma promessa. */
  const iniciarPty = (cols: unknown, rows: unknown, extras: string[]): Promise<void> => {
    ultimaCols = dimensaoValida(cols) ? cols : ultimaCols
    ultimaRows = dimensaoValida(rows) ? rows : ultimaRows

    preparando ??= opcoes
      .prepararLancamento()
      .then(
        (lanc) => {
          if (!encerrado) lancar(lanc, extras, ultimaCols, ultimaRows)
        },
        (erro: unknown) => {
          if (encerrado) return
          const msg = sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto
          falhar(`Não foi possível preparar o ${rotulo}:\r\n${msg}\r\n${dicaFalha}`)
        }
      )
      .finally(() => {
        preparando = undefined
      })
    return preparando
  }

  const redimensionar = (cols: unknown, rows: unknown): void => {
    if (!dimensaoValida(cols) || !dimensaoValida(rows)) return
    ultimaCols = cols
    ultimaRows = rows
    ptyAtual?.redimensionar(cols, rows)
  }

  const aoPronto = (e: IpcMainEvent, cols: unknown, rows: unknown): void => {
    if (!validar(e)) return
    if (ptyAtual) {
      if (ptyAtual.vivo()) {
        redimensionar(cols, rows)
      } else if (!web.isDestroyed()) {
        // Reload após saída: informa que o PTY anterior encerrou (S05).
        web.send('terminal:saiu', ultimoCodigoSaida ?? 0)
      }
      return
    }
    void iniciarPty(cols, rows, argsExtras)
  }

  type ResultadoReinicio = { ok: boolean; motivo?: string }
  const aoReiniciar = async (e: IpcMainInvokeEvent, cols: unknown, rows: unknown): Promise<ResultadoReinicio> => {
    if (!validar(e)) return { ok: false, motivo: 'Remetente não autorizado.' }
    if (ptyAtual?.vivo()) {
      return { ok: false, motivo: 'O terminal já está em execução.' }
    }
    const extras = ptyAtual && opcoes.argsReinicio ? opcoes.argsReinicio() : argsExtras
    await iniciarPty(cols, rows, extras)
    return ptyAtual?.vivo() ? { ok: true } : { ok: false, motivo: `Não foi possível reiniciar o ${rotulo}.` }
  }

  const aoDigitar = (e: IpcMainEvent, dados: unknown): void => {
    if (!validar(e) || typeof dados !== 'string') return
    // Interação humana cancela qualquer Enter pendente do chat (B08).
    fila.interacaoHumana()
    ptyAtual?.escrever(dados)
  }

  const aoRedimensionar = (e: IpcMainEvent, cols: unknown, rows: unknown): void => {
    if (validar(e)) redimensionar(cols, rows)
  }

  const aoEnviarDoChat = async (e: IpcMainInvokeEvent, texto: unknown): Promise<ResultadoEnvioChat> => {
    if (!validar(e)) return { ok: false, motivo: 'Janela não autorizada.' }
    if (typeof texto !== 'string' || !texto.trim()) return { ok: false, motivo: 'Mensagem vazia.' }

    const ehClear = /^\/clear(?:\s|$)/.test(texto.trim())
    const token = ehClear ? opcoes.prepararTrocaSessao?.() : undefined
    const resultado = await fila.enviar(texto)

    if (token) {
      if (resultado.ok) opcoes.confirmarTrocaSessao?.(token)
      else opcoes.cancelarTrocaSessao?.(token)
    }
    if (resultado.ok) {
      opcoes.aoTextoEnviado?.(texto)
    }
    return resultado
  }

  ipcMain.on('terminal:pronto', aoPronto)
  ipcMain.on('terminal:digitar', aoDigitar)
  ipcMain.on('terminal:redimensionar', aoRedimensionar)
  ipcMain.removeHandler('terminal:reiniciar')
  ipcMain.handle('terminal:reiniciar', aoReiniciar)
  ipcMain.removeHandler('chat:enviar')
  if (opcoes.habilitarChat !== false) ipcMain.handle('chat:enviar', aoEnviarDoChat)

  const encerrar = (): void => {
    if (encerrado) return
    encerrado = true
    web.off?.('destroyed', encerrar)
    fila.cancelarTudo()
    ipcMain.off('terminal:pronto', aoPronto)
    ipcMain.off('terminal:digitar', aoDigitar)
    ipcMain.off('terminal:redimensionar', aoRedimensionar)
    ipcMain.removeHandler('terminal:reiniciar')
    ipcMain.removeHandler('chat:enviar')
    const anterior = ptyAtual
    ptyAtual = undefined
    anterior?.encerrar()
  }
  web.once('destroyed', encerrar)

  return { encerrar }
}
