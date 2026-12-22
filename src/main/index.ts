import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { listarComandos } from './catalogo-comandos'
import { prepararChat } from './chat'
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

  // Links do chat abrem no navegador do sistema, nunca dentro do Cockpit.
  const abrirFora = (url: string): void => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  }
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirFora(url)
    return { action: 'deny' }
  })
  janela.webContents.on('will-navigate', (e, url) => {
    if (url === janela.webContents.getURL()) return
    e.preventDefault()
    abrirFora(url)
  })

  // Id próprio da sessão, para o chat saber qual registro acompanhar (ADR 0004).
  const sessionId = randomUUID()
  const chatSessao = prepararChat(janela.webContents, pastaProjeto, sessionId)
  terminal = prepararTerminalClaude(janela.webContents, pastaProjeto, ['--session-id', sessionId], {
    aoLimparSessao: () => chatSessao.permitirTrocaSessao()
  })

  // Relido a cada pedido: skills instaladas durante a sessão já aparecem.
  ipcMain.removeHandler('comandos:listar')
  ipcMain.handle('comandos:listar', () => listarComandos(homedir(), pastaProjeto))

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
