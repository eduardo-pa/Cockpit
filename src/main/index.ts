import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { construirPromptConstrutor } from '../domain/prompt-construtor'
import { listarComandos } from './catalogo-comandos'
import { prepararChat, type ChatSessao } from './chat'
import { iniciarServidorMcpLocal, type ServidorMcpLocal } from './mcp-servidor'
import { criarOrquestradorSessao, type OrquestradorSessao } from './orquestrador-sessao'
import { prepararTerminalClaude, type TerminalClaude } from './terminal'

let terminal: TerminalClaude | undefined
let chatSessao: ChatSessao | undefined
let servidorMcp: ServidorMcpLocal | undefined
let orquestradorSessao: OrquestradorSessao | undefined

function encerrarSessao(): void {
  orquestradorSessao?.encerrar()
  orquestradorSessao = undefined
  terminal?.encerrar()
  terminal = undefined
  chatSessao?.encerrar()
  chatSessao = undefined
  void servidorMcp?.encerrar()
  servidorMcp = undefined
}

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

async function criarJanela(): Promise<void> {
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

  const web = janela.webContents
  orquestradorSessao = criarOrquestradorSessao({
    pastaProjeto,
    aoAtualizar: (tarefa) => {
      if (!web.isDestroyed()) {
        web.send('revisao:atualizada', tarefa)
      }
    }
  })
  const sessaoOrquestrador = orquestradorSessao

  servidorMcp = await iniciarServidorMcpLocal({
    descricaoPedirRevisao:
      'Submete a mudança atual do repositório (diff calculado pelo Cockpit) para uma Rodada de revisão independente. Em Impasse, aguarda o Veredito do humano.',
    aoPedirRevisao: async (entrada) => {
      if (!web.isDestroyed()) {
        web.send('revisao:chamada', { tarefa: entrada.tarefa, emAndamento: true })
      }
      try {
        return await sessaoOrquestrador.pedirRevisao(entrada)
      } finally {
        if (!web.isDestroyed()) {
          web.send('revisao:chamada', { tarefa: entrada.tarefa, emAndamento: false })
        }
      }
    }
  })

  // Id próprio da sessão, para o chat saber qual registro acompanhar (ADR 0004).
  const sessionId = randomUUID()
  const promptConstrutor = construirPromptConstrutor({ pastaProjeto, modoProvaPonte: false })
  chatSessao = prepararChat(web, pastaProjeto, sessionId)
  terminal = prepararTerminalClaude(
    web,
    pastaProjeto,
    [
      '--session-id',
      sessionId,
      '--mcp-config',
      servidorMcp.caminhoConfig,
      '--append-system-prompt',
      promptConstrutor
    ],
    {
      aoLimparSessao: () => chatSessao?.permitirTrocaSessao()
    }
  )

  // Relido a cada pedido: skills instaladas durante a sessão já aparecem.
  ipcMain.removeHandler('comandos:listar')
  ipcMain.handle('comandos:listar', () => listarComandos(homedir(), pastaProjeto))

  ipcMain.removeHandler('revisao:veredito')
  ipcMain.handle('revisao:veredito', (e, tarefaId: unknown, decisao: unknown) => {
    if (e.sender !== web) return { ok: false, motivo: 'Janela não autorizada.' }
    if (typeof tarefaId !== 'string' || typeof decisao !== 'string') {
      return { ok: false, motivo: 'Parâmetros de Veredito inválidos.' }
    }
    return sessaoOrquestrador.responderVeredito(tarefaId, decisao)
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    await janela.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    await janela.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  void criarJanela().catch((erro) => {
    dialog.showErrorBox('Cockpit', `Falha ao iniciar o Cockpit:\n${erro instanceof Error ? erro.message : String(erro)}`)
    encerrarSessao()
    app.quit()
  })
})

app.on('before-quit', () => {
  encerrarSessao()
})

app.on('window-all-closed', () => {
  encerrarSessao()
  app.quit()
})
