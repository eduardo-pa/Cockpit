import { existsSync } from 'node:fs'
import { spawn, type IPty } from '@lydell/node-pty'
import { ipcMain, type WebContents } from 'electron'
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

  ipcMain.on('terminal:pronto', (_e, cols: number, rows: number) => {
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
  })

  ipcMain.on('terminal:digitar', (_e, dados: string) => {
    if (pty && vivo) pty.write(dados)
  })
  ipcMain.on('terminal:redimensionar', (_e, cols: number, rows: number) => redimensionar(cols, rows))

  return {
    encerrar: () => {
      if (pty && vivo) pty.kill()
    }
  }
}
