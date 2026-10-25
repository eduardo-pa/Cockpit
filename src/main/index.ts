import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import type { IPty } from '@lydell/node-pty'
import { iniciarTerminalClaude } from './terminal'

let terminal: IPty | undefined

function criarJanela(): void {
  const janela = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Cockpit',
    backgroundColor: '#1e1e1e',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Até a etapa 5 (abrir pasta pela interface), o projeto vem do ambiente.
  const pastaProjeto = process.env['COCKPIT_PROJETO'] ?? process.cwd()

  janela.webContents.once('did-finish-load', () => {
    terminal = iniciarTerminalClaude(janela.webContents, pastaProjeto)
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    janela.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    janela.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(criarJanela)

app.on('window-all-closed', () => {
  terminal?.kill()
  app.quit()
})
