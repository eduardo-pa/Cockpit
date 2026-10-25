import { app, BrowserWindow, dialog } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { prepararTerminalClaude, type TerminalClaude } from './terminal'

let terminal: TerminalClaude | undefined

/**
 * Até a etapa 5 (abrir pasta pela interface), o projeto vem do ambiente.
 * Em dev, cai na pasta atual; empacotado, o cwd costuma ser a pasta de
 * instalação ou System32, então COCKPIT_PROJETO é obrigatório.
 */
function pastaDoProjeto(): string | undefined {
  const pasta = process.env['COCKPIT_PROJETO'] ?? (app.isPackaged ? undefined : process.cwd())
  if (!pasta) {
    dialog.showErrorBox('Cockpit', 'Defina a variável COCKPIT_PROJETO com a pasta do projeto.')
    return undefined
  }
  if (!existsSync(pasta)) {
    dialog.showErrorBox('Cockpit', `A pasta do projeto não existe:\n${pasta}`)
    return undefined
  }
  return pasta
}

function criarJanela(): void {
  const pastaProjeto = pastaDoProjeto()
  if (!pastaProjeto) {
    app.quit()
    return
  }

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

  terminal = prepararTerminalClaude(janela.webContents, pastaProjeto)

  if (process.env['ELECTRON_RENDERER_URL']) {
    janela.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    janela.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(criarJanela)

app.on('window-all-closed', () => {
  terminal?.encerrar()
  app.quit()
})
