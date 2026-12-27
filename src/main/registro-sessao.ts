import { closeSync, existsSync, openSync, readdirSync, readSync, statSync, watch, type FSWatcher } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

/** Pasta onde o Claude Code grava as sessões de um projeto: `E:\GQD` → `~/.claude/projects/E--GQD`. */
export function pastaDoRegistro(home: string, pastaProjeto: string): string {
  return join(home, '.claude', 'projects', pastaProjeto.replace(/(?<!:)[\\/]+$/, '').replace(/[^a-zA-Z0-9]/g, '-'))
}

/** Separa linhas completas de um pedaço lido, guardando a linha incompleta para a próxima leitura. */
export function separarLinhas(resto: string, pedaco: string): { linhas: string[]; resto: string } {
  const partes = (resto + pedaco).split('\n')
  const ultima = partes.pop() ?? ''
  return { linhas: partes, resto: ultima }
}

export interface CandidatoSessao {
  id: string
  criadoEm: string
  confirmado: boolean
}

export interface TokenTrocaSessao {
  readonly id: number
}

export interface Acompanhamento {
  /** Reenvia o arquivo inteiro (ex: depois de recarregar a janela). */
  reenviar(): void
  /** Prepara snapshot dos arquivos existentes antes de enviar `/clear`. */
  prepararTrocaSessao(): TokenTrocaSessao
  /** Confirma que o `/clear` foi efetivamente enviado ao terminal. */
  confirmarTrocaSessao(token: TokenTrocaSessao): void
  /** Cancela a preparação se o envio de `/clear` falhar ou for interrompido. */
  cancelarTrocaSessao(token: TokenTrocaSessao): void
  /** Registra texto enviado pelo chat após `/clear` para confirmar a sessão correta. */
  registrarTextoEnviado(texto: string): void
  /** Escolhe explicitamente um candidato quando houver ambiguidade. */
  escolherSessao(id: string): boolean
  /** ID da sessão acompanhada atualmente. */
  sessaoAtual(): string
  parar(): void
}

export interface OpcoesAcompanhamento {
  pastaProjeto?: string
  intervaloMs?: number
  assentamentoMs?: number
  semConfirmacaoMs?: number
  expiracaoMs?: number
}

interface Callbacks {
  /** Começou (ou trocou de) arquivo: quem recebe deve zerar o chat. */
  aoReiniciar(): void
  aoReceberLinhas(linhas: string[]): void
  aoSessaoAmbigua?(candidatos: CandidatoSessao[]): void
  aoTrocaExpirada?(): void
}

const TAMANHO_BLOCO = 64 * 1024
const LOTE_ENTREGA = 1000
const LIMITE_CABECALHO_CANDIDATO = 64 * 1024

function normalizarPasta(p: string): string {
  return resolve(p).replace(/[\\/]+$/, '').toLowerCase()
}

function extrairTextoUsuario(conteudo: unknown): string {
  if (typeof conteudo === 'string') return conteudo
  if (!Array.isArray(conteudo)) return ''
  return conteudo
    .map((b) => (typeof b === 'object' && b !== null && (b as Record<string, unknown>)['type'] === 'text' ? String((b as Record<string, unknown>)['text'] ?? '') : ''))
    .join('\n')
}

function inspecionarCandidato(
  caminho: string,
  pastaProjetoNorm: string | undefined,
  textosRegistrados: Set<string>
): { pertenceAoProjeto: boolean; confirmado: boolean; nasceuDeClear?: boolean } {
  let fd: number | undefined
  try {
    const st = statSync(caminho)
    const lerBytes = Math.min(st.size, LIMITE_CABECALHO_CANDIDATO)
    if (lerBytes <= 0) return { pertenceAoProjeto: false, confirmado: false }
    const buf = Buffer.allocUnsafe(lerBytes)
    fd = openSync(caminho, 'r')
    let total = 0
    while (total < lerBytes) {
      const lidos = readSync(fd, buf, total, lerBytes - total, total)
      if (lidos <= 0) break
      total += lidos
    }
    const texto = buf.subarray(0, total).toString('utf8')
    let viuCwd = false
    let cwdOk = !pastaProjetoNorm
    let confirmado = false
    let nasceuDeClear = false

    for (const linha of texto.split('\n')) {
      if (!linha.trim()) continue
      let obj: unknown
      try {
        obj = JSON.parse(linha)
      } catch {
        continue
      }
      if (typeof obj !== 'object' || obj === null) continue
      const r = obj as Record<string, unknown>

      if (pastaProjetoNorm && typeof r['cwd'] === 'string') {
        viuCwd = true
        if (normalizarPasta(r['cwd']) === pastaProjetoNorm) cwdOk = true
      }

      if (r['type'] === 'user' && typeof r['message'] === 'object' && r['message'] !== null) {
        const msg = r['message'] as Record<string, unknown>
        // O marcador `/clear` é genérico (qualquer sessão paralela o tem): não prova identidade.
        // Só o eco inequívoco do texto que o humano enviou confirma a sessão.
        const aparado = extrairTextoUsuario(msg['content']).trim()
        if (aparado.includes('<command-name>/clear</command-name>')) nasceuDeClear = true
        if (aparado && textosRegistrados.has(aparado)) {
          confirmado = true
        }
      }
    }

    return { pertenceAoProjeto: !pastaProjetoNorm || (viuCwd && cwdOk), confirmado, nasceuDeClear }
  } catch {
    return { pertenceAoProjeto: false, confirmado: false }
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // Já fechado.
      }
    }
  }
}

interface TrocaPendente {
  tokenId: number
  confirmada: boolean
  conhecidos: Set<string>
  inicio: number
  primeiroConfirmadoEm?: number
  primeiroCandidatoEm?: number
  idConfirmado?: string
  candidatosNotificados?: CandidatoSessao[]
  exigeEscolha?: boolean
  textosEnviados: Set<string>
  candidatosAtuais: Map<string, string> // id -> caminho
}

/**
 * Acompanha o registro da sessão identificada por `--session-id`.
 * - S02: retém linhas pendentes em memória se o callback lançar, reentregando
 *   na próxima varredura sem reler do disco nem duplicar.
 * - B07: após `/clear` confirmado, só troca automaticamente quando houver um
 *   único arquivo novo confirmado pelo eco do texto enviado;
 *   em ambiguidade, avisa via `aoSessaoAmbigua` para decisão do humano.
 */
export function acompanharSessao(
  pasta: string,
  sessionId: string,
  cb: Callbacks,
  opcoes: OpcoesAcompanhamento = {}
): Acompanhamento {
  const intervaloMs = opcoes.intervaloMs ?? 1000
  const assentamentoMs = opcoes.assentamentoMs ?? 2500
  const semConfirmacaoMs = opcoes.semConfirmacaoMs ?? 15_000
  const expiracaoMs = opcoes.expiracaoMs ?? 600_000
  const pastaProjetoNorm = opcoes.pastaProjeto ? normalizarPasta(opcoes.pastaProjeto) : undefined

  let arquivo = join(pasta, `${sessionId}.jsonl`)
  let idAtual = sessionId
  let posicao = 0
  let resto = ''
  let pendentes: string[] = []
  let decodificador = new StringDecoder('utf8')
  let parado = false
  let observador: FSWatcher | undefined
  let contadorToken = 0
  let troca: TrocaPendente | undefined
  /** Conversas abertas por `/clear` no terminal, oferecidas ao humano. */
  const avulsas = new Map<string, string>() // id -> caminho
  let conhecidos: Set<string> | undefined

  const listarJsonl = (): string[] => {
    try {
      if (!existsSync(pasta)) return []
      return readdirSync(pasta)
        .filter((n) => n.endsWith('.jsonl'))
        .map((n) => join(pasta, n))
    } catch {
      return []
    }
  }

  const recomecar = (): void => {
    posicao = 0
    resto = ''
    pendentes = []
    decodificador = new StringDecoder('utf8')
    cb.aoReiniciar()
  }

  // Entrega em lotes: um histórico enorme não pode virar um único array/spread no consumidor.
  const entregarPendentes = (): void => {
    let entregues = 0
    try {
      while (entregues < pendentes.length) {
        const lote = pendentes.slice(entregues, entregues + LOTE_ENTREGA)
        cb.aoReceberLinhas(lote)
        entregues += lote.length
      }
    } catch {
      // S02: mantém o que falta em `pendentes` para reentrega na próxima varredura sem duplicar.
    }
    pendentes = pendentes.slice(entregues)
  }

  const ler = (): void => {
    // Primeiro tenta entregar o que já foi lido e falhou antes.
    if (pendentes.length > 0) {
      entregarPendentes()
      if (pendentes.length > 0) return
    }

    let fd: number | undefined
    try {
      if (!existsSync(arquivo)) return
      const tamanho = statSync(arquivo).size
      if (tamanho < posicao) recomecar()
      if (tamanho === posicao) return
      fd = openSync(arquivo, 'r')
      const buffer = Buffer.allocUnsafe(Math.min(TAMANHO_BLOCO, tamanho - posicao))
      while (posicao < tamanho) {
        const faltam = Math.min(buffer.length, tamanho - posicao)
        const lidos = readSync(fd, buffer, 0, faltam, posicao)
        if (lidos <= 0) break
        posicao += lidos
        const r = separarLinhas(resto, decodificador.write(buffer.subarray(0, lidos)))
        resto = r.resto
        // Entrega blocos limitados sem estourar a pilha em registros longos.
        // A posição só avança até o lote que pode ser reenviado em caso de erro.
        if (r.linhas.length) {
          pendentes = r.linhas
          entregarPendentes()
          if (pendentes.length > 0 || parado) return
        }
      }
    } catch {
      // ENOENT/EBUSY transitórios no Windows: a próxima varredura tenta novamente.
    } finally {
      if (fd !== undefined) {
        try {
          closeSync(fd)
        } catch {
          // Já fechado.
        }
      }
    }
  }

  const adotarArquivo = (caminho: string): void => {
    arquivo = caminho
    idAtual = basename(caminho, '.jsonl')
    troca = undefined
    avulsas.clear()
    recomecar()
  }

  const avaliarTroca = (): void => {
    if (!troca || !troca.confirmada) return
    const agora = Date.now()
    if (agora - troca.inicio > expiracaoMs) {
      troca = undefined
      cb.aoTrocaExpirada?.()
      return
    }

    const candidatos: CandidatoSessao[] = []
    troca.candidatosAtuais.clear()

    for (const caminho of listarJsonl()) {
      if (caminho === arquivo || troca.conhecidos.has(caminho)) continue
      const inspecao = inspecionarCandidato(caminho, pastaProjetoNorm, troca.textosEnviados)
      if (!inspecao.pertenceAoProjeto) continue
      const id = basename(caminho, '.jsonl')
      let criadoEm = new Date(agora).toISOString()
      try {
        criadoEm = new Date(statSync(caminho).birthtimeMs).toISOString()
      } catch {
        // Ignora erro ao ler data de criação.
      }
      troca.candidatosAtuais.set(id, caminho)
      candidatos.push({ id, criadoEm, confirmado: inspecao.confirmado })
    }

    if (candidatos.length && troca.primeiroCandidatoEm === undefined) troca.primeiroCandidatoEm = agora
    const confirmados = candidatos.filter((c) => c.confirmado)
    if (confirmados.length > 1) troca.exigeEscolha = true
    const id = confirmados.length === 1 ? confirmados[0]!.id : undefined
    if (id !== troca.idConfirmado) {
      troca.idConfirmado = id
      troca.primeiroConfirmadoEm = agora
    }
    if (id && !troca.exigeEscolha && agora - (troca.primeiroConfirmadoEm ?? agora) >= assentamentoMs) {
      adotarArquivo(troca.candidatosAtuais.get(id)!)
      return
    }

    const semEco = !id && agora - (troca.primeiroCandidatoEm ?? agora) >= semConfirmacaoMs
    if (troca.exigeEscolha || (candidatos.length > 1 && !id) || semEco || troca.candidatosNotificados) {
      const anteriores = troca.candidatosNotificados
      if (!anteriores || anteriores.length !== candidatos.length ||
          candidatos.some((c, i) => anteriores[i]?.id !== c.id || anteriores[i]?.confirmado !== c.confirmado)) {
        troca.candidatosNotificados = candidatos
        cb.aoSessaoAmbigua?.(candidatos)
      }
    }
  }

  // O Cockpit não vê o que é digitado no terminal; o registro novo começa com o comando.
  const procurarClearNoTerminal = (): void => {
    const atuais = listarJsonl()
    if (!conhecidos) {
      conhecidos = new Set(atuais)
      return
    }
    if (troca) return
    let mudou = false
    for (const caminho of atuais) {
      if (conhecidos.has(caminho) || caminho === arquivo) continue
      const inspecao = inspecionarCandidato(caminho, pastaProjetoNorm, new Set())
      // Arquivo ainda sem cabeçalho completo: olha de novo na próxima varredura.
      if (!inspecao.pertenceAoProjeto || !inspecao.nasceuDeClear) continue
      conhecidos.add(caminho)
      avulsas.set(basename(caminho, '.jsonl'), caminho)
      mudou = true
    }
    if (mudou) cb.aoSessaoAmbigua?.(candidatosAvulsos())
  }

  const candidatosAvulsos = (): CandidatoSessao[] =>
    [...avulsas.keys()].map((id) => ({ id, criadoEm: new Date().toISOString(), confirmado: false }))

  const verificar = (): void => {
    if (parado) return
    procurarClearNoTerminal()
    avaliarTroca()
    ler()
  }

  const observar = (): void => {
    if (observador || !existsSync(pasta)) return
    try {
      const novoObservador = watch(pasta, verificar)
      novoObservador.on('error', () => {
        try {
          novoObservador.close()
        } catch {
          // Ignora falha ao fechar observador inválido.
        }
        if (observador === novoObservador) observador = undefined
      })
      observador = novoObservador
    } catch {
      // Pasta ainda pode não existir.
    }
  }

  const varredura = setInterval(() => {
    observar()
    verificar()
  }, intervaloMs)
  observar()
  procurarClearNoTerminal()

  return {
    reenviar() {
      recomecar()
      ler()
      if (troca?.candidatosNotificados) cb.aoSessaoAmbigua?.(troca.candidatosNotificados)
      else if (avulsas.size > 0) cb.aoSessaoAmbigua?.(candidatosAvulsos())
    },
    prepararTrocaSessao(): TokenTrocaSessao {
      const tokenId = ++contadorToken
      troca = {
        tokenId,
        confirmada: false,
        conhecidos: new Set(listarJsonl()),
        inicio: Date.now(),
        textosEnviados: new Set(),
        candidatosAtuais: new Map()
      }
      return { id: tokenId }
    },
    confirmarTrocaSessao(token: TokenTrocaSessao): void {
      if (troca && troca.tokenId === token.id) {
        troca.confirmada = true
      }
    },
    cancelarTrocaSessao(token: TokenTrocaSessao): void {
      if (troca && troca.tokenId === token.id) {
        troca = undefined
      }
    },
    registrarTextoEnviado(texto: string): void {
      const aparado = texto.trim()
      if (troca && troca.confirmada && aparado && !/^\/clear(?:\s|$)/.test(aparado)) {
        troca.textosEnviados.add(aparado)
      }
    },
    escolherSessao(id: string): boolean {
      const caminho = troca?.candidatosAtuais.get(id) ?? avulsas.get(id)
      if (!caminho) return false
      adotarArquivo(caminho)
      ler()
      return true
    },
    sessaoAtual: () => idAtual,
    parar() {
      parado = true
      clearInterval(varredura)
      const atual = observador
      observador = undefined
      if (atual) {
        try {
          atual.close()
        } catch {
          // Idempotente.
        }
      }
    }
  }
}
