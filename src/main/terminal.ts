import { existsSync } from 'node:fs'
import { spawn, type IPty } from '@lydell/node-pty'
import { ipcMain, type WebContents } from 'electron'
import { localizarClaude } from './localizar-claude'

/**
 * Terminal interativo do Construtor. Só repassa o que o humano digita;
 * o Cockpit nunca escreve aqui por conta própria (ADR 0002).
 */
export function iniciarTerminalClaude(web: WebContents, pastaProjeto: string): IPty {
  const { arquivo, args } = localizarClaude({ env: process.env, existe: existsSync })

  const pty = spawn(arquivo, args, {
    name: 'xterm-256color',
    cols: 120,
    rows: 30,
    cwd: pastaProjeto,
    env: { ...process.env, COLORTERM: 'truecolor' } as Record<string, string>
  })

  pty.onData((dados) => {
    if (!web.isDestroyed()) web.send('terminal:dados', dados)
  })
  pty.onExit(({ exitCode }) => {
    if (!web.isDestroyed()) web.send('terminal:saiu', exitCode)
  })

  ipcMain.on('terminal:digitar', (_e, dados: string) => pty.write(dados))
  ipcMain.on('terminal:redimensionar', (_e, cols: number, rows: number) => {
    if (cols > 0 && rows > 0) pty.resize(cols, rows)
  })

  return pty
}
