import { existsSync } from 'node:fs'
import { spawn, type IPty } from '@lydell/node-pty'
import { ipcMain, type IpcMainEvent, type WebContents } from 'electron'
import { localizarClaude } from './localizar-claude'

export interface TerminalClaude {
  encerrar(): void
}

/**
 * Terminal interativo do Construtor. Só repassa o que o humano digita;
 * o Cockpit nunca escreve aqui por conta própria (ADR 0002).
 *
 * Os handlers são registrados antes da página carregar, e o PTY só nasce
 * quando o renderer avisa que está pronto, já com o tamanho real do xterm.
 */
export function prepararTerminalClaude(web: WebContents, pastaProjeto: string): TerminalClaude {
  let pty: IPty | undefined
  // node-pty lança ao redimensionar um PTY que já saiu.
  let vivo = false

  const redimensionar = (cols: number, rows: number): void => {
    if (pty && vivo && cols > 0 && rows > 0) pty.resize(cols, rows)
  }

  // Cada terminal só atende a própria janela, para não receber teclas de outra.
  const aoPronto = (e: IpcMainEvent, cols: number, rows: number): void => {
    if (e.sender !== web) return
    // Reload do renderer: o Claude continua rodando, só acerta o tamanho.
    if (pty) return redimensionar(cols, rows)

    const { arquivo, args } = localizarClaude({ env: process.env, existe: existsSync })
    pty = spawn(arquivo, args, {
      name: 'xterm-256color',
      cols: cols > 0 ? cols : 120,
      rows: rows > 0 ? rows : 30,
      cwd: pastaProjeto,
      env: { ...process.env, COLORTERM: 'truecolor' } as Record<string, string>
    })
    vivo = true

    pty.onData((dados) => {
      if (!web.isDestroyed()) web.send('terminal:dados', dados)
    })
    pty.onExit(({ exitCode }) => {
      vivo = false
      if (!web.isDestroyed()) web.send('terminal:saiu', exitCode)
    })
  }
  const aoDigitar = (e: IpcMainEvent, dados: string): void => {
    if (e.sender === web && pty && vivo) pty.write(dados)
  }
  const aoRedimensionar = (e: IpcMainEvent, cols: number, rows: number): void => {
    if (e.sender === web) redimensionar(cols, rows)
  }

  ipcMain.on('terminal:pronto', aoPronto)
  ipcMain.on('terminal:digitar', aoDigitar)
  ipcMain.on('terminal:redimensionar', aoRedimensionar)

  const encerrar = (): void => {
    ipcMain.off('terminal:pronto', aoPronto)
    ipcMain.off('terminal:digitar', aoDigitar)
    ipcMain.off('terminal:redimensionar', aoRedimensionar)
    if (pty && vivo) pty.kill()
    vivo = false
  }
  web.once('destroyed', encerrar)

  return { encerrar }
}
