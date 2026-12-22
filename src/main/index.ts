import { app, BrowserWindow, dialog, ipcMain, shell, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { extrairConsumoClaude, inicioJanelaSeteDias, resumirConsumo } from '../domain/consumo'
import { construirPromptConstrutor } from '../domain/prompt-construtor'
import { lerArquivoProjeto, listarEntradaPasta } from './arquivos-projeto'
import { listarComandos } from './catalogo-comandos'
import { prepararChat, type ChatSessao } from './chat'
import { iniciarServidorMcpLocal, type ServidorMcpLocal } from './mcp-servidor'
import { criarOrquestradorSessao, type OrquestradorSessao } from './orquestrador-sessao'
import { abrirRepositorioSqlite, type RepositorioCockpit } from './repositorio'
import { ehRepositorioGit, inicializarGit, obterDiffProjeto } from './revisores/git-diff'
import { prepararTerminalClaude, type TerminalClaude } from './terminal'

interface SessaoAtiva {
  pastaProjeto: string
  terminal: TerminalClaude
  chatSessao: ChatSessao
  servidorMcp: ServidorMcpLocal
  orquestrador: OrquestradorSessao
}

let repositorio: RepositorioCockpit | undefined
let sessaoAtiva: SessaoAtiva | undefined
let geracaoSessao = 0

function inicioUltimosSeteDiasIso(): string {
  return inicioJanelaSeteDias().toISOString()
}

function emitirConsumo(web: WebContents): void {
  if (!repositorio || web.isDestroyed()) return
  const resumo = resumirConsumo(repositorio.listarConsumos(inicioUltimosSeteDiasIso()))
  web.send('consumo:atualizado', resumo)
}

function encerrarSessao(): void {
  const atual = sessaoAtiva
  sessaoAtiva = undefined
  if (!atual) return
  atual.orquestrador.encerrar()
  atual.terminal.encerrar()
  atual.chatSessao.encerrar()
  void atual.servidorMcp.encerrar()
}

function encerrarTudo(): void {
  encerrarSessao()
  if (repositorio) {
    try {
      repositorio.fechar()
    } catch {
      // Idempotente.
    }
    repositorio = undefined
  }
}

/**
 * Em dev, cai na pasta atual quando COCKPIT_PROJETO não está definida;
 * empacotado, abre o seletor nativo de pasta para a primeira execução.
 */
async function pastaInicialDoProjeto(): Promise<string | undefined> {
  const definida = process.env['COCKPIT_PROJETO']
  if (definida) {
    if (!existsSync(definida)) {
      dialog.showErrorBox('Cockpit', `A pasta do projeto não existe:\n${definida}`)
      return undefined
    }
    return definida
  }
  if (!app.isPackaged) return process.cwd()

  const selecao = await dialog.showOpenDialog({
    title: 'Cockpit — Escolha a pasta do projeto',
    properties: ['openDirectory']
  })
  return selecao.canceled ? undefined : selecao.filePaths[0]
}

async function iniciarSessao(janela: BrowserWindow, pastaProjeto: string): Promise<boolean> {
  const web = janela.webContents
  const repo = repositorio
  if (!repo) throw new Error('Repositório local não inicializado.')

  const geracao = ++geracaoSessao
  encerrarSessao()

  const orquestrador = criarOrquestradorSessao({
    pastaProjeto,
    aoAtualizar: (tarefa) => {
      if (geracao !== geracaoSessao) return
      repo.salvarTarefa(pastaProjeto, tarefa)
      if (!web.isDestroyed()) web.send('revisao:atualizada', tarefa)
    },
    aoRegistrarParecer: (tarefa, rodada, parecer) => {
      if (geracao !== geracaoSessao || !parecer.uso) return
      repo.registrarConsumo({
        id: `${parecer.revisor}:${tarefa.id}:r${rodada}:${randomUUID()}`,
        agente: parecer.revisor,
        projeto: pastaProjeto,
        tokensEntrada: parecer.uso.entrada,
        tokensSaida: parecer.uso.saida,
        tokensTotal: parecer.uso.total,
        estimativa: parecer.uso.estimativa,
        criadoEm: new Date().toISOString()
      })
      emitirConsumo(web)
    }
  })

  const servidorMcp = await iniciarServidorMcpLocal({
    descricaoPedirRevisao:
      'Submete a mudança atual do repositório (diff calculado pelo Cockpit) para uma Rodada de revisão independente. Em Impasse, aguarda o Veredito do humano.',
    aoPedirRevisao: async (entrada) => {
      if (geracao !== geracaoSessao) {
        return 'Sessão anterior encerrada durante troca de projeto.'
      }
      if (!web.isDestroyed()) web.send('revisao:chamada', { tarefa: entrada.tarefa, emAndamento: true })
      try {
        return await orquestrador.pedirRevisao(entrada)
      } finally {
        if (geracao === geracaoSessao && !web.isDestroyed()) {
          web.send('revisao:chamada', { tarefa: entrada.tarefa, emAndamento: false })
        }
      }
    }
  })

  // Se outra troca começou (ou a janela fechou) enquanto o servidor MCP subia, descarta esta sessão.
  if (geracao !== geracaoSessao || web.isDestroyed()) {
    orquestrador.encerrar()
    await servidorMcp.encerrar()
    return false
  }

  let chatSessao: ChatSessao | undefined
  let terminal: TerminalClaude | undefined
  try {
    // Id próprio da sessão, para o chat saber qual registro acompanhar (ADR 0004).
    const sessionId = randomUUID()
    const promptConstrutor = construirPromptConstrutor({ pastaProjeto, modoProvaPonte: false })
    chatSessao = prepararChat(web, pastaProjeto, sessionId, {
      aoReceberLinhas: (linhas) => {
        if (geracao !== geracaoSessao) return
        const consumos = extrairConsumoClaude(linhas, pastaProjeto)
        if (consumos.length === 0) return
        for (const c of consumos) repo.registrarConsumo(c)
        emitirConsumo(web)
      }
    })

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
  } catch (erro) {
    terminal?.encerrar()
    chatSessao?.encerrar()
    orquestrador.encerrar()
    await servidorMcp.encerrar()
    throw erro
  }

  sessaoAtiva = { pastaProjeto, terminal, chatSessao, servidorMcp, orquestrador }
  return true
}

function registrarHandlersIpc(janela: BrowserWindow): void {
  const web = janela.webContents
  const limparERegistrar = (canal: string, fn: Parameters<typeof ipcMain.handle>[1]): void => {
    ipcMain.removeHandler(canal)
    ipcMain.handle(canal, fn)
  }
  const autorizado = (e: Electron.IpcMainInvokeEvent): boolean => e.sender === web

  limparERegistrar('comandos:listar', (e) => {
    if (!autorizado(e) || !sessaoAtiva) return []
    return listarComandos(homedir(), sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('projeto:info', async (e) => {
    if (!autorizado(e) || !sessaoAtiva) throw new Error('Sessão indisponível.')
    return {
      pasta: sessaoAtiva.pastaProjeto,
      ehGit: await ehRepositorioGit(sessaoAtiva.pastaProjeto)
    }
  })

  limparERegistrar('projeto:escolher-pasta', async (e) => {
    if (!autorizado(e)) return { ok: false, motivo: 'Janela não autorizada.' }
    const selecao = await dialog.showOpenDialog(janela, {
      properties: ['openDirectory'],
      ...(sessaoAtiva ? { defaultPath: sessaoAtiva.pastaProjeto } : {})
    })
    if (selecao.canceled || !selecao.filePaths[0]) {
      return { ok: false, cancelado: true }
    }
    const novaPasta = selecao.filePaths[0]
    const trocou = await iniciarSessao(janela, novaPasta)
    if (!trocou) return { ok: false, cancelado: true }
    // Recarrega o renderer para reiniciar estado do terminal e do chat para a nova pasta.
    if (!web.isDestroyed()) web.reload()
    return { ok: true, pasta: novaPasta }
  })

  limparERegistrar('projeto:git-init', async (e) => {
    if (!autorizado(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível.' }
    try {
      await inicializarGit(sessaoAtiva.pastaProjeto)
      return { ok: true, ehGit: true }
    } catch (erro) {
      return { ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }
    }
  })

  limparERegistrar('projeto:listar-arquivos', (e, subpasta: unknown) => {
    if (!autorizado(e) || !sessaoAtiva) throw new Error('Sessão indisponível.')
    if (subpasta !== undefined && typeof subpasta !== 'string') {
      throw new Error('Subpasta inválida.')
    }
    return listarEntradaPasta(sessaoAtiva.pastaProjeto, subpasta ?? '')
  })

  limparERegistrar('projeto:ler-arquivo', (e, caminho: unknown) => {
    if (!autorizado(e) || !sessaoAtiva) throw new Error('Sessão indisponível.')
    if (typeof caminho !== 'string') throw new Error('Caminho inválido.')
    return lerArquivoProjeto(sessaoAtiva.pastaProjeto, caminho)
  })

  limparERegistrar('projeto:diff', async (e) => {
    if (!autorizado(e) || !sessaoAtiva) throw new Error('Sessão indisponível.')
    return obterDiffProjeto(sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('revisao:estado', (e) => {
    if (!autorizado(e) || !sessaoAtiva) return undefined
    return sessaoAtiva.orquestrador.obterTarefaAtiva()
  })

  limparERegistrar('revisao:historico', (e) => {
    if (!autorizado(e) || !sessaoAtiva || !repositorio) return []
    return repositorio.listarTarefas(sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('revisao:veredito', (e, tarefaId: unknown, decisao: unknown) => {
    if (!autorizado(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível.' }
    if (typeof tarefaId !== 'string' || typeof decisao !== 'string') {
      return { ok: false, motivo: 'Parâmetros de Veredito inválidos.' }
    }
    return sessaoAtiva.orquestrador.responderVeredito(tarefaId, decisao)
  })

  limparERegistrar('consumo:resumo', (e) => {
    if (!autorizado(e) || !repositorio) return resumirConsumo([])
    return resumirConsumo(repositorio.listarConsumos(inicioUltimosSeteDiasIso()))
  })
}

async function criarJanela(): Promise<void> {
  const pastaProjeto = await pastaInicialDoProjeto()
  if (!pastaProjeto) {
    app.quit()
    return
  }

  repositorio = abrirRepositorioSqlite(join(app.getPath('userData'), 'cockpit.sqlite'))

  const janela = new BrowserWindow({
    width: 1400,
    height: 860,
    title: 'Cockpit',
    backgroundColor: '#0d0f14',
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

  await iniciarSessao(janela, pastaProjeto)
  registrarHandlersIpc(janela)

  if (process.env['ELECTRON_RENDERER_URL']) {
    await janela.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    await janela.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  void criarJanela().catch((erro) => {
    dialog.showErrorBox('Cockpit', `Falha ao iniciar o Cockpit:\n${erro instanceof Error ? erro.message : String(erro)}`)
    encerrarTudo()
    app.quit()
  })
})

app.on('before-quit', () => {
  encerrarTudo()
})

app.on('window-all-closed', () => {
  encerrarTudo()
  app.quit()
})
