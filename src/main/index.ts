import { sanitizarTexto } from '../domain/protecao-credenciais'
import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { autoUpdater } from 'electron-updater'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { extrairConsumoClaude, inicioDiaHoje, inicioJanelaSeteDias, montarResumoConsumo } from '../domain/consumo'
import { PAPEIS_PADRAO, ROTULO_AGENTE, mesmosPapeis, validarPapeis, type Papeis } from '../domain/papeis'
import { formatarVereditosAnteriores } from '../domain/vereditos'
import { construirPromptConstrutor } from '../domain/prompt-construtor'
import { lerArquivoProjeto, listarEntradaPasta } from './arquivos-projeto'
import { prepararAgente } from './assinaturas'
import { atualizarAoAbrir } from './atualizador'
import { listarComandos } from './catalogo-comandos'
import { prepararChat, type ChatSessao } from './chat'
import { criarConstrutorLocal } from './construtor-local'
import { criarEncerramento } from './encerramento'
import { criarValidadorRemetente, urlRendererDev } from './ipc-seguro'
import { iniciarServidorMcpLocal, type EntradaPedirRevisao, type ServidorMcpLocal } from './mcp-servidor'
import { criarOrquestradorSessao, type OrquestradorSessao } from './orquestrador-sessao'
import { pastaDoRegistro } from './registro-sessao'
import { abrirRepositorioSqlite, registrarConsumoParecer, type RepositorioCockpit } from './repositorio'
import { inicializarGit, obterDiffProjeto, obterInfoProjeto } from './revisores/git-diff'
import { listarModelosLocais } from './revisores/local'
import { abrirTelaAtualizacao, perguntarNovaTentativa } from './tela-atualizacao'
import { prepararTerminalClaude, type TerminalClaude } from './terminal'
import { validarPastaProjeto } from './validar-pasta'

interface SessaoAtiva {
  pastaProjeto: string
  papeis: Papeis
  terminal?: TerminalClaude
  local?: ReturnType<typeof criarConstrutorLocal>
  /** Só existem com o Claude como Construtor (ADR 0005). */
  chatSessao?: ChatSessao
  servidorMcp?: ServidorMcpLocal
  orquestrador: OrquestradorSessao
  pedirRevisao: (entrada: EntradaPedirRevisao) => Promise<string>
}

let repositorio: RepositorioCockpit | undefined
let sessaoAtiva: SessaoAtiva | undefined
let trocandoPapeis = false
let geracaoSessao = 0
/** Falso só enquanto a tela de atualização é a única janela: fechá-la abre o Cockpit na versão atual. */
let sairAoFecharTudo = false
let timerConsumo: ReturnType<typeof setTimeout> | undefined

function cancelarDebounceConsumo(): void {
  if (timerConsumo !== undefined) {
    clearTimeout(timerConsumo)
    timerConsumo = undefined
  }
}

function obterResumoConsumoAtual() {
  if (!repositorio) return montarResumoConsumo([])
  const agora = new Date()
  const periodo = [inicioDiaHoje(agora).toISOString(), inicioJanelaSeteDias(agora).toISOString(), agora.toISOString()] as const
  // A pasta vem só da sessão ativa, nunca do renderer.
  const projeto = sessaoAtiva?.pastaProjeto
  return montarResumoConsumo(
    repositorio.agregarConsumo(...periodo),
    agora,
    projeto === undefined ? undefined : { projeto, linhas: repositorio.agregarConsumo(...periodo, projeto) }
  )
}

function agendarEmissaoConsumo(web: WebContents): void {
  if (timerConsumo !== undefined) return
  timerConsumo = setTimeout(() => {
    timerConsumo = undefined
    if (!repositorio || web.isDestroyed()) return
    web.send('consumo:atualizado', obterResumoConsumoAtual())
  }, 300)
}

function encerrarSessao(): void {
  cancelarDebounceConsumo()
  const atual = sessaoAtiva
  sessaoAtiva = undefined
  if (!atual) return
  atual.orquestrador.encerrar()
  atual.terminal?.encerrar()
  atual.local?.encerrar()
  atual.chatSessao?.encerrar()
  void atual.servidorMcp?.encerrar()
}

function encerrarTudo(): void {
  // Descarta um início de sessão ainda em voo, para não abrir terminal durante a saída.
  geracaoSessao++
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

const encerramento = criarEncerramento(app, encerrarTudo)

/**
 * Em dev, cai na pasta atual quando COCKPIT_PROJETO não está definida;
 * empacotado, abre o seletor nativo de pasta para a primeira execução.
 * Valida `isDirectory` e erros de acesso (S06).
 */
async function pastaInicialDoProjeto(): Promise<string | undefined> {
  const definida = process.env['COCKPIT_PROJETO']
  if (definida) {
    const validada = validarPastaProjeto(definida)
    if (!validada.ok) {
      dialog.showErrorBox('Cockpit', validada.motivo)
      return undefined
    }
    return validada.caminho
  }
  if (!app.isPackaged) {
    const validada = validarPastaProjeto(process.cwd())
    if (!validada.ok) {
      dialog.showErrorBox('Cockpit', validada.motivo)
      return undefined
    }
    return validada.caminho
  }

  const selecao = await dialog.showOpenDialog({
    title: 'Cockpit — Escolha a pasta do projeto',
    properties: ['openDirectory']
  })
  if (selecao.canceled || !selecao.filePaths[0]) return undefined
  const validada = validarPastaProjeto(selecao.filePaths[0])
  if (!validada.ok) {
    dialog.showErrorBox('Cockpit', validada.motivo)
    return undefined
  }
  return validada.caminho
}

async function iniciarSessao(
  janela: BrowserWindow,
  pastaProjeto: string,
  validar: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean,
  papeisEscolhidos?: Papeis
): Promise<boolean> {
  const web = janela.webContents
  const repo = repositorio
  if (!repo) throw new Error('Repositório local não inicializado.')
  let papeis = papeisEscolhidos ?? repo.lerPapeis(pastaProjeto)
  if (!papeis) {
    const resposta = dialog.showMessageBoxSync(janela, {
      type: 'warning',
      message: 'Os Papéis salvos para este projeto são inválidos.',
      detail: `${pastaProjeto}\n\nRestaurar o padrão usa Claude Code como Construtor e Codex e Gemini como Revisores. As revisões enviam o diff e o contexto a esses provedores.`,
      buttons: ['Cancelar', 'Restaurar Papéis padrão'],
      defaultId: 0,
      cancelId: 0
    })
    if (resposta !== 1 || sessaoAtiva?.orquestrador.ocupado()) return false
    papeis = PAPEIS_PADRAO
    repo.salvarPapeis(pastaProjeto, papeis)
  }

  const geracao = ++geracaoSessao
  encerrarSessao()

  const tarefaSalva = repo.listarTarefas(pastaProjeto)[0]
  const orquestrador = criarOrquestradorSessao({
    pastaProjeto,
    papeis,
    ...(tarefaSalva ? { tarefaInicial: tarefaSalva } : {}),
    lerVereditos: () => formatarVereditosAnteriores(repo.listarTarefas(pastaProjeto)),
    aoAtualizar: (tarefa) => {
      if (geracao !== geracaoSessao) return
      repo.salvarTarefa(pastaProjeto, tarefa)
      if (!web.isDestroyed()) web.send('revisao:atualizada', tarefa)
    },
    aoRegistrarParecer: (tarefa, rodada, parecer) => {
      if (geracao !== geracaoSessao) return
      if (registrarConsumoParecer(repo, pastaProjeto, tarefa.id, rodada, parecer)) agendarEmissaoConsumo(web)
    }
  })

  // Caminho único para o MCP (Claude) e para a revisão manual (qualquer Construtor).
  const pedirRevisao = async (entrada: EntradaPedirRevisao, exigirIndice = false): Promise<string> => {
    if (geracao !== geracaoSessao) {
      return 'Sessão anterior encerrada durante troca de projeto.'
    }
    const tarefa = sanitizarTexto(entrada.tarefa).texto
    if (!web.isDestroyed()) web.send('revisao:chamada', { tarefa, emAndamento: true })
    try {
      return await orquestrador.pedirRevisao(entrada, exigirIndice)
    } finally {
      if (geracao === geracaoSessao && !web.isDestroyed()) web.send('revisao:chamada', { tarefa, emAndamento: false })
    }
  }

  // Só o Claude tem MCP e chat (ADR 0004); os demais usam revisão manual.
  const ehClaude = papeis.construtor === 'claude'
  const servidorMcp = ehClaude
    ? await iniciarServidorMcpLocal({
        descricaoPedirRevisao:
          'Submete a mudança atual do repositório (diff calculado pelo Cockpit: índice, alterações locais e arquivos novos) para uma Rodada de revisão independente. Em Impasse, aguarda o Veredito do humano.',
        aoPedirRevisao: (entrada) => pedirRevisao(entrada, true),
        aoVerificarCommit: async () => {
          if (geracao !== geracaoSessao) {
            return 'Sessão anterior encerrada durante troca de projeto.'
          }
          return orquestrador.verificarCommit()
        }
      })
    : undefined

  // Se outra troca começou (ou a janela fechou) enquanto o servidor MCP subia, descarta esta sessão.
  if (geracao !== geracaoSessao || web.isDestroyed()) {
    orquestrador.encerrar()
    await servidorMcp?.encerrar()
    return false
  }

  let chatSessao: ChatSessao | undefined
  let terminal: TerminalClaude | undefined
  const { construtor, modeloLocal } = papeis
  let local: SessaoAtiva['local']
  try {
    if (construtor === 'local') {
      local = criarConstrutorLocal(pastaProjeto, modeloLocal, (uso) => {
        if (geracao !== geracaoSessao) return
        repo.registrarConsumo({
          id: randomUUID(), agente: 'local', projeto: pastaProjeto, criadoEm: new Date().toISOString(),
          tokensEntrada: uso.entrada, tokensSaida: uso.saida, tokensTotal: uso.total, estimativa: uso.estimativa
        })
        agendarEmissaoConsumo(web)
      })
    } else if (servidorMcp) {
      // Id próprio da sessão, para o chat saber qual registro acompanhar (ADR 0004).
      const sessionId = randomUUID()
      const promptConstrutor = construirPromptConstrutor({ pastaProjeto })
      chatSessao = prepararChat(web, pastaProjeto, sessionId, {
        validar,
        aoReceberLinhas: (linhas) => {
          if (geracao !== geracaoSessao) return
          const consumos = extrairConsumoClaude(linhas, pastaProjeto)
          if (consumos.length === 0) return
          repo.registrarConsumos(consumos)
          agendarEmissaoConsumo(web)
        }
      })

      const argsComuns = ['--mcp-config', servidorMcp.caminhoConfig, '--append-system-prompt', promptConstrutor]
      terminal = prepararTerminalClaude(
        web,
        pastaProjeto,
        ['--session-id', sessionId, ...argsComuns],
        {
          validar,
          prepararLancamento: () => prepararAgente(construtor, pastaProjeto),
          argsReinicio: () => {
            chatSessao!.esquecerPendentes()
            const id = chatSessao!.sessaoAtual()
            const registro = join(pastaDoRegistro(homedir(), pastaProjeto), `${id}.jsonl`)
            // Se o CLI saiu antes de criar o registro, ainda não existe sessão para retomar.
            return [existsSync(registro) ? '--resume' : '--session-id', id, ...argsComuns]
          },
          prepararTrocaSessao: () => chatSessao!.prepararTrocaSessao(),
          confirmarTrocaSessao: (token) => chatSessao!.confirmarTrocaSessao(token),
          cancelarTrocaSessao: (token) => chatSessao!.cancelarTrocaSessao(token),
          aoTextoEnviado: (texto) => chatSessao!.registrarTextoEnviado(texto),
          bloqueioEnvio: () =>
            chatSessao!.ferramentaPendente()
              ? 'O Claude tem uma ferramenta em andamento e pode estar pedindo permissão. Responda no terminal ou aguarde.'
              : undefined
        }
      )
    } else {
      terminal = prepararTerminalClaude(web, pastaProjeto, [], {
        validar,
        rotulo: ROTULO_AGENTE[papeis.construtor],
        habilitarChat: false,
        prepararLancamento: () => prepararAgente(construtor, pastaProjeto)
      })
    }
  } catch (erro) {
    terminal?.encerrar()
    local?.encerrar()
    chatSessao?.encerrar()
    orquestrador.encerrar()
    await servidorMcp?.encerrar()
    throw erro
  }

  if (terminal) encerramento.marcarTerminal()
  sessaoAtiva = {
    pastaProjeto,
    papeis,
    terminal,
    local,
    ...(chatSessao ? { chatSessao } : {}),
    ...(servidorMcp ? { servidorMcp } : {}),
    orquestrador,
    pedirRevisao
  }
  return true
}

function registrarHandlersIpc(
  janela: BrowserWindow,
  validar: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean
): void {
  const web = janela.webContents
  const limparERegistrar = (canal: string, fn: Parameters<typeof ipcMain.handle>[1]): void => {
    ipcMain.removeHandler(canal)
    ipcMain.handle(canal, fn)
  }

  function construtorLocal(e: IpcMainInvokeEvent) {
    if (!validar(e) || !sessaoAtiva?.local) throw new Error('Construtor local indisponível.')
    return sessaoAtiva.local
  }

  limparERegistrar('local:gerar', (e, tarefa: unknown, caminho: unknown) =>
    construtorLocal(e).gerar(tarefa, caminho))
  limparERegistrar('local:cancelar', (e) => construtorLocal(e).cancelar())
  limparERegistrar('local:aplicar', (e, id: unknown) => {
    const local = construtorLocal(e)
    if (sessaoAtiva?.orquestrador.ocupado()) throw new Error('Conclua a Rodada ou o Impasse antes de aplicar.')
    local.aplicar(id)
  })

  limparERegistrar('comandos:listar', (e) => {
    if (!validar(e) || !sessaoAtiva) return []
    return listarComandos(homedir(), sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('projeto:info', async (e) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    return obterInfoProjeto(sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('projeto:escolher-pasta', async (e) => {
    if (!validar(e)) return { ok: false, motivo: 'Remetente não autorizado.' }
    // Trocar de pasta encerra a sessão e perderia o Veredito pendente.
    const recusaOcupado = { ok: false, motivo: 'Há Rodada ou Impasse em andamento. Conclua (ou dê o Veredito) antes de trocar de pasta.' }
    if (sessaoAtiva?.orquestrador.ocupado()) return recusaOcupado
    const selecao = await dialog.showOpenDialog(janela, {
      properties: ['openDirectory'],
      ...(sessaoAtiva ? { defaultPath: sessaoAtiva.pastaProjeto } : {})
    })
    if (selecao.canceled || !selecao.filePaths[0]) {
      return { ok: false, cancelado: true }
    }
    const validada = validarPastaProjeto(selecao.filePaths[0])
    if (!validada.ok) {
      return { ok: false, motivo: validada.motivo }
    }
    // Uma Rodada pode ter começado com o diálogo aberto.
    if (sessaoAtiva?.orquestrador.ocupado()) return recusaOcupado
    if (trocandoPapeis) return { ok: false, motivo: 'Há uma troca de sessão em andamento.' }
    trocandoPapeis = true
    const anterior = sessaoAtiva
    let trocou: boolean
    try {
      trocou = await iniciarSessao(janela, validada.caminho, validar)
    } catch (erro) {
      // Sem isto a janela ficaria sem sessão.
      if (anterior) await iniciarSessao(janela, anterior.pastaProjeto, validar, anterior.papeis).catch(() => false)
      if (!web.isDestroyed()) web.reload()
      return { ok: false, motivo: sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto }
    } finally {
      trocandoPapeis = false
    }
    if (!trocou) return { ok: false, cancelado: true }
    if (!web.isDestroyed()) web.reload()
    return { ok: true, pasta: validada.caminho }
  })

  limparERegistrar('projeto:git-init', async (e) => {
    if (!validar(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível ou não autorizada.' }
    try {
      await inicializarGit(sessaoAtiva.pastaProjeto)
      return { ok: true, ehGit: true }
    } catch (erro) {
      return { ok: false, motivo: erro instanceof Error ? erro.message : String(erro) }
    }
  })

  limparERegistrar('projeto:listar-arquivos', (e, subpasta: unknown) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    if (subpasta !== undefined && typeof subpasta !== 'string') {
      throw new Error('Subpasta inválida.')
    }
    return listarEntradaPasta(sessaoAtiva.pastaProjeto, subpasta ?? '')
  })

  limparERegistrar('projeto:ler-arquivo', (e, caminho: unknown) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    if (typeof caminho !== 'string') throw new Error('Caminho inválido.')
    return lerArquivoProjeto(sessaoAtiva.pastaProjeto, caminho)
  })

  limparERegistrar('projeto:diff', async (e) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    return obterDiffProjeto(sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('revisao:estado', (e) => {
    if (!validar(e) || !sessaoAtiva) return undefined
    return sessaoAtiva.orquestrador.obterTarefaAtiva()
  })

  limparERegistrar('revisao:historico', (e) => {
    if (!validar(e) || !sessaoAtiva || !repositorio) return []
    return repositorio.listarTarefas(sessaoAtiva.pastaProjeto)
  })

  limparERegistrar('revisao:veredito', async (e, tarefaId: unknown, decisao: unknown, tipo: unknown) => {
    if (!validar(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível ou não autorizada.' }
    if (typeof tarefaId !== 'string' || typeof decisao !== 'string' || (tipo !== 'aprovar' && tipo !== 'mudar')) {
      return { ok: false, motivo: 'Parâmetros de Veredito inválidos.' }
    }
    return sessaoAtiva.orquestrador.responderVeredito(tarefaId, decisao, tipo)
  })

  const acoesDaTarefa = {
    'revisao:encerrar': 'encerrarTarefa',
    'revisao:marcar-critica': 'marcarCritica',
    'revisao:aceitar-incompleto': 'aceitarDiffIncompleto'
  } as const
  for (const [canal, acao] of Object.entries(acoesDaTarefa)) {
    limparERegistrar(canal, async (e, tarefaId: unknown) => {
      if (!validar(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível ou não autorizada.' }
      if (typeof tarefaId !== 'string' || !tarefaId) return { ok: false, motivo: 'Tarefa inválida.' }
      return sessaoAtiva.orquestrador[acao](tarefaId)
    })
  }

  limparERegistrar('revisao:verificar-commit', async (e, tarefaId: unknown) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    if (typeof tarefaId !== 'string' || !tarefaId) throw new Error('Tarefa inválida.')
    return sessaoAtiva.orquestrador.verificarCommit(tarefaId)
  })

  limparERegistrar('papeis:obter', (e) => {
    if (!validar(e) || !sessaoAtiva) return undefined
    return { papeis: sessaoAtiva.papeis, ocupado: sessaoAtiva.orquestrador.ocupado() }
  })

  limparERegistrar('papeis:listar-modelos-locais', async (e) => {
    if (!validar(e) || !sessaoAtiva) throw new Error('Sessão indisponível ou não autorizada.')
    return listarModelosLocais()
  })

  limparERegistrar('papeis:salvar', async (e, bruto: unknown, confirmarReinicio: unknown) => {
    if (!validar(e) || !sessaoAtiva || !repositorio) return { ok: false, motivo: 'Sessão indisponível ou não autorizada.' }
    const novos = validarPapeis(bruto)
    if (!novos) return { ok: false, motivo: 'Papéis inválidos: escolha um Agente diferente para cada função.' }
    const atual = sessaoAtiva
    if (mesmosPapeis(atual.papeis, novos)) return { ok: true }
    if (confirmarReinicio !== true) {
      return { ok: false, motivo: 'Confirme o reinício da sessão para aplicar os papéis.' }
    }
    if (trocandoPapeis) return { ok: false, motivo: 'Troca de papéis já em andamento.' }
    if (atual.orquestrador.ocupado()) {
      return { ok: false, motivo: 'Há Rodada ou Impasse em andamento. Conclua (ou dê o Veredito) antes de trocar os papéis.' }
    }
    trocandoPapeis = true
    try {
      if (!(await iniciarSessao(janela, atual.pastaProjeto, validar, novos))) {
        return { ok: false, motivo: 'A sessão foi substituída durante a troca.' }
      }
      repositorio.salvarPapeis(atual.pastaProjeto, novos)
      if (!web.isDestroyed()) web.reload()
      return { ok: true }
    } catch (erro) {
      // Tenta devolver o projeto aos papéis anteriores para não deixar a janela sem sessão.
      await iniciarSessao(janela, atual.pastaProjeto, validar, atual.papeis).catch(() => false)
      if (!web.isDestroyed()) web.reload()
      return { ok: false, motivo: sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto }
    } finally {
      trocandoPapeis = false
    }
  })

  limparERegistrar('revisao:manual', async (e, titulo: unknown, resumo: unknown) => {
    if (!validar(e) || !sessaoAtiva) return { ok: false, motivo: 'Sessão indisponível ou não autorizada.' }
    if (typeof titulo !== 'string' || typeof resumo !== 'string') return { ok: false, motivo: 'Parâmetros inválidos.' }
    const t = titulo.trim()
    const r = resumo.trim()
    if (!t || !r) return { ok: false, motivo: 'Informe o título e o resumo da mudança.' }
    if (t.length > 200 || r.length > 8000) return { ok: false, motivo: 'Título (até 200) ou resumo (até 8000 caracteres) grande demais.' }
    const alvo = sessaoAtiva
    try {
      const texto = await alvo.pedirRevisao({ tarefa: t, resumo_mudanca: r })
      return { ok: true, texto: sanitizarTexto(texto).texto }
    } catch (erro) {
      return { ok: false, motivo: sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto }
    }
  })

  limparERegistrar('consumo:resumo', (e) => {
    if (!validar(e)) return montarResumoConsumo([])
    return obterResumoConsumoAtual()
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
    minWidth: 960,
    minHeight: 600,
    title: 'Cockpit',
    autoHideMenuBar: true,
    backgroundColor: '#101113',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  sairAoFecharTudo = true

  const web = janela.webContents
  const arquivoIndex = join(__dirname, '../renderer/index.html')
  const urlDev = urlRendererDev(process.env, app.isPackaged)
  const validar = criarValidadorRemetente({ web, urlDev, arquivoIndex })

  // Bloqueia webviews e permissões não solicitadas (B10).
  web.on('will-attach-webview', (e) => e.preventDefault())
  // Só a área de transferência da própria janela (botão direito do terminal).
  web.session.setPermissionRequestHandler((wc, permissao, callback) =>
    callback(wc === web && (permissao === 'clipboard-read' || permissao === 'clipboard-sanitized-write')))

  // Links do chat abrem no navegador do sistema, nunca dentro do Cockpit.
  const abrirFora = (url: string): void => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  }
  web.setWindowOpenHandler(({ url }) => {
    abrirFora(url)
    return { action: 'deny' }
  })
  web.on('will-navigate', (e, url) => {
    if (url === web.getURL()) return
    e.preventDefault()
    abrirFora(url)
  })

  if (!(await iniciarSessao(janela, pastaProjeto, validar))) {
    janela.close()
    return
  }
  registrarHandlersIpc(janela, validar)

  if (urlDev) {
    await janela.loadURL(urlDev)
  } else {
    await janela.loadFile(arquivoIndex)
  }
}

// O código em teste não grava no histórico real nem disputa a instância única com o app instalado.
if (!app.isPackaged) app.setPath('userData', join(app.getPath('appData'), 'cockpit-dev'))

// Duas janelas disputariam o mesmo banco e sobrescreveriam as Tarefas uma da outra.
const instanciaUnica = app.requestSingleInstanceLock()
app.on('second-instance', () => {
  const [janela] = BrowserWindow.getAllWindows()
  if (janela?.isMinimized()) janela.restore()
  janela?.focus()
})

app.whenReady().then(async () => {
  if (!instanciaUnica) {
    app.quit()
    return
  }
  // O menu padrão fecha (Ctrl+W) e recarrega (Ctrl+R) a janela por acidente. Em desenvolvimento ele fica.
  if (app.isPackaged) Menu.setApplicationMenu(null)
  if (app.isPackaged) {
    const instalando = await atualizarAoAbrir({
      atualizador: autoUpdater,
      marcador: join(app.getPath('userData'), 'atualizacao-tentada.txt'),
      abrirTela: abrirTelaAtualizacao,
      tentarDeNovo: perguntarNovaTentativa
    })
    if (instalando) {
      sairAoFecharTudo = true
      return
    }
  }
  void criarJanela().catch((erro) => {
    dialog.showErrorBox('Cockpit', `Falha ao iniciar o Cockpit:\n${erro instanceof Error ? erro.message : String(erro)}`)
    encerrarTudo()
    app.quit()
  })
})

app.on('before-quit', encerramento.aoAntesDeSair)

// A liberação acontece no before-quit, disparado por este quit.
app.on('window-all-closed', () => {
  if (sairAoFecharTudo) app.quit()
})
