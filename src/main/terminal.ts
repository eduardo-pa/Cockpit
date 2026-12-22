import { existsSync } from 'node:fs'
import { spawn, type IPty } from '@lydell/node-pty'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { localizarClaude } from './localizar-claude'

export interface ResultadoEnvioChat {
  ok: boolean
  motivo?: string
}

export interface TerminalClaude {
  encerrar(): void
}

interface OpcoesTerminal {
  /** Chamado quando o humano envia `/clear` pela caixa do chat. */
  aoLimparSessao?: () => void
}

// Limite folgado só para barrar valores absurdos vindos do renderer.
const DIMENSAO_MAXIMA = 1000

function dimensaoValida(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= DIMENSAO_MAXIMA
}

/**
 * Terminal interativo do Construtor. Só repassa o que o humano digita;
 * o Cockpit nunca escreve aqui por conta própria (ADR 0002).
 *
 * Os handlers são registrados antes da página carregar, e o PTY só nasce
 * quando o renderer avisa que está pronto, já com o tamanho real do xterm.
 */
export function prepararTerminalClaude(
  web: WebContents,
  pastaProjeto: string,
  argsExtras: string[] = [],
  opcoes: OpcoesTerminal = {}
): TerminalClaude {
  let pty: IPty | undefined
  // node-pty lança ao redimensionar um PTY que já saiu.
  let vivo = false
  const timersPendentes = new Set<ReturnType<typeof setTimeout>>()

  const cancelarTimersEnter = (): void => {
    for (const timer of timersPendentes) clearTimeout(timer)
    timersPendentes.clear()
  }

  const redimensionar = (cols: unknown, rows: unknown): void => {
    if (pty && vivo && dimensaoValida(cols) && dimensaoValida(rows)) pty.resize(cols, rows)
  }

  // Payloads chegam do renderer como `unknown`: validados antes de tocar no PTY.
  // Cada terminal só atende a própria janela, para não receber teclas de outra.
  const aoPronto = (e: IpcMainEvent, cols: unknown, rows: unknown): void => {
    if (e.sender !== web) return
    // Reload do renderer: o Claude continua rodando, só acerta o tamanho.
    if (pty) return redimensionar(cols, rows)

    const { arquivo, args } = localizarClaude({ env: process.env, existe: existsSync })
    try {
      pty = spawn(arquivo, [...args, ...argsExtras], {
        name: 'xterm-256color',
        cols: dimensaoValida(cols) ? cols : 120,
        rows: dimensaoValida(rows) ? rows : 30,
        cwd: pastaProjeto,
        env: { ...process.env, COLORTERM: 'truecolor' } as Record<string, string>
      })
    } catch (erro) {
      web.send('terminal:dados', `\x1b[31mNão foi possível iniciar o Claude Code (${arquivo}):\r\n${String(erro)}\x1b[0m\r\n`)
      return
    }
    vivo = true

    pty.onData((dados) => {
      if (!web.isDestroyed()) web.send('terminal:dados', dados)
    })
    pty.onExit(({ exitCode }) => {
      cancelarTimersEnter()
      vivo = false
      if (!web.isDestroyed()) web.send('terminal:saiu', exitCode)
    })
  }
  const aoDigitar = (e: IpcMainEvent, dados: unknown): void => {
    if (e.sender !== web || !pty || !vivo || typeof dados !== 'string') return
    // Se o humano começou a digitar no terminal, não dispara Enter pendente do chat.
    cancelarTimersEnter()
    pty.write(dados)
  }
  const aoRedimensionar = (e: IpcMainEvent, cols: unknown, rows: unknown): void => {
    if (e.sender === web) redimensionar(cols, rows)
  }
  // Texto que o humano escreveu na caixa do chat. Vai como colagem (bracketed
  // paste) para quebras de linha não enviarem antes da hora; o Enter vem logo
  // depois, separado, para o Claude não tratá-lo como parte da colagem (ADR 0004).
  const aoEnviarDoChat = (e: IpcMainInvokeEvent, texto: unknown): ResultadoEnvioChat => {
    if (e.sender !== web) return { ok: false, motivo: 'Janela não autorizada.' }
    if (typeof texto !== 'string' || !texto.trim()) return { ok: false, motivo: 'Mensagem vazia.' }
    if (!pty || !vivo) {
      return { ok: false, motivo: 'O Claude Code ainda está iniciando ou foi encerrado.' }
    }
    const alvo = pty
    if (/^\/clear(?:\s|$)/.test(texto.trim())) opcoes.aoLimparSessao?.()
    // Impede que texto colado feche ou reabra sequências de bracketed paste.
    const seguro = texto.replaceAll('\x1b[200~', '').replaceAll('\x1b[201~', '')
    alvo.write(`\x1b[200~${seguro}\x1b[201~`)
    const timer = setTimeout(() => {
      timersPendentes.delete(timer)
      if (vivo && pty === alvo) alvo.write('\r')
    }, 80)
    timersPendentes.add(timer)
    return { ok: true }
  }

  ipcMain.on('terminal:pronto', aoPronto)
  ipcMain.on('terminal:digitar', aoDigitar)
  ipcMain.on('terminal:redimensionar', aoRedimensionar)
  ipcMain.removeHandler('chat:enviar')
  ipcMain.handle('chat:enviar', aoEnviarDoChat)

  const encerrar = (): void => {
    cancelarTimersEnter()
    ipcMain.off('terminal:pronto', aoPronto)
    ipcMain.off('terminal:digitar', aoDigitar)
    ipcMain.off('terminal:redimensionar', aoRedimensionar)
    ipcMain.removeHandler('chat:enviar')
    if (pty && vivo) pty.kill()
    vivo = false
  }
  web.once('destroyed', encerrar)

  return { encerrar }
}
