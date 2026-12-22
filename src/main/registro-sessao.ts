import { closeSync, existsSync, openSync, readSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

/** Pasta onde o Claude Code grava as sessões de um projeto: `E:\GQD` → `~/.claude/projects/E--GQD`. */
export function pastaDoRegistro(home: string, pastaProjeto: string): string {
  return join(home, '.claude', 'projects', pastaProjeto.replace(/[^a-zA-Z0-9]/g, '-'))
}

/** Separa linhas completas de um pedaço lido, guardando a linha incompleta para a próxima leitura. */
export function separarLinhas(resto: string, pedaco: string): { linhas: string[]; resto: string } {
  const partes = (resto + pedaco).split('\n')
  const ultima = partes.pop() ?? ''
  return { linhas: partes, resto: ultima }
}

export interface Acompanhamento {
  /** Reenvia o arquivo inteiro (ex: depois de recarregar a janela). */
  reenviar(): void
  /** Autoriza adotar um novo arquivo JSONL criado em seguida (ex: após /clear). */
  permitirTrocaSessao(): void
  parar(): void
}

interface Callbacks {
  /** Começou (ou trocou de) arquivo: quem recebe deve zerar o chat. */
  aoReiniciar(): void
  aoReceberLinhas(linhas: string[]): void
}

const TAMANHO_BLOCO = 64 * 1024

/**
 * Acompanha o registro da sessão identificada por `--session-id`.
 * Só troca para outro arquivo `.jsonl` depois de `permitirTrocaSessao()`
 * (ex: quando o humano envia `/clear`), evitando exibir outra sessão da
 * mesma pasta (ADR 0004).
 */
export function acompanharSessao(pasta: string, sessionId: string, cb: Callbacks): Acompanhamento {
  let arquivo = join(pasta, `${sessionId}.jsonl`)
  let posicao = 0
  let resto = ''
  // Uma leitura pode terminar no meio de um caractere UTF-8 (acentos).
  let decodificador = new StringDecoder('utf8')
  let observador: FSWatcher | undefined
  let trocaAutorizadaDesde: number | undefined
  let conhecidosAntesDaTroca = new Set<string>()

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
    decodificador = new StringDecoder('utf8')
    cb.aoReiniciar()
  }

  const ler = (): void => {
    let fd: number | undefined
    try {
      if (!existsSync(arquivo)) return
      const tamanho = statSync(arquivo).size
      if (tamanho < posicao) recomecar()
      if (tamanho === posicao) return
      fd = openSync(arquivo, 'r')
      const buffer = Buffer.allocUnsafe(Math.min(TAMANHO_BLOCO, tamanho - posicao))
      const todasLinhas: string[] = []
      while (posicao < tamanho) {
        const faltam = Math.min(buffer.length, tamanho - posicao)
        const lidos = readSync(fd, buffer, 0, faltam, posicao)
        if (lidos <= 0) break
        posicao += lidos
        const r = separarLinhas(resto, decodificador.write(buffer.subarray(0, lidos)))
        resto = r.resto
        if (r.linhas.length) todasLinhas.push(...r.linhas)
      }
      if (todasLinhas.length) cb.aoReceberLinhas(todasLinhas)
    } catch {
      // ENOENT/EBUSY transitórios no Windows: a próxima varredura tenta novamente.
    } finally {
      if (fd !== undefined) {
        try {
          closeSync(fd)
        } catch {
          // Já fechado ou indisponível.
        }
      }
    }
  }

  const sessaoMaisRecenteAposTroca = (): string | undefined => {
    if (trocaAutorizadaDesde === undefined) return undefined
    const limite = trocaAutorizadaDesde - 2000
    const entradas: { caminho: string; mtimeMs: number }[] = []
    for (const caminho of listarJsonl()) {
      if (caminho === arquivo || conhecidosAntesDaTroca.has(caminho)) continue
      try {
        const st = statSync(caminho)
        if (st.birthtimeMs >= limite) {
          entradas.push({ caminho, mtimeMs: st.mtimeMs })
        }
      } catch {
        // Arquivo pode ter sido removido ou estar ocupado entre readdir e stat.
      }
    }
    return entradas.sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.caminho
  }

  const verificar = (): void => {
    const recente = sessaoMaisRecenteAposTroca()
    if (recente) {
      arquivo = recente
      trocaAutorizadaDesde = undefined
      conhecidosAntesDaTroca = new Set()
      recomecar()
    }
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
          // Ignora falha ao fechar observador já inválido.
        }
        if (observador === novoObservador) observador = undefined
      })
      observador = novoObservador
    } catch {
      // Pasta pode ter sumido ou estar inacessível; a varredura periódica tenta de novo.
    }
  }

  // fs.watch no Windows às vezes perde eventos; a varredura periódica cobre isso
  // e também cria o observador quando a pasta só aparece depois do primeiro uso.
  const varredura = setInterval(() => {
    observar()
    verificar()
  }, 1000)
  observar()

  return {
    reenviar() {
      recomecar()
      ler()
    },
    permitirTrocaSessao() {
      conhecidosAntesDaTroca = new Set(listarJsonl())
      trocaAutorizadaDesde = Date.now()
    },
    parar() {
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
