import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { caminhoSistema } from '../resolver-executavel'

export interface OpcoesExecucaoCli {
  comando: string
  args: string[]
  cwd: string
  stdin?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  limiteBufferBytes?: number
  sinal?: AbortSignal
}

export interface ResultadoExecucaoCli {
  codigo: number
  stdout: string
  stderr: string
}

const TIMEOUT_PADRAO_MS = 180_000
/** Teto da espera pelo fim do processo encerrado, caso o `close` nunca chegue. */
const ESPERA_ENCERRAMENTO_MS = 10_000
const LIMITE_BUFFER_PADRAO_BYTES = 8 * 1024 * 1024

function encerrarArvoreProcesso(filho: ChildProcess): void {
  const encerrarFilho = (): void => {
    try {
      filho.kill()
    } catch {
      // Processo pode já ter encerrado.
    }
  }
  if (process.platform === 'win32' && filho.pid && filho.exitCode === null) {
    // O taskkill precisa encontrar o pai vivo para localizar os descendentes.
    execFile(caminhoSistema('taskkill.exe'), ['/PID', String(filho.pid), '/T', '/F'],
      { windowsHide: true, timeout: 5000 }, (erro) => {
        if (erro && filho.exitCode === null) encerrarFilho()
      })
    return
  }
  encerrarFilho()
}

/**
 * Executa um CLI externo com caminho absoluto confiável (sem passar por `cmd.exe`),
 * stdin via pipe, timeout, AbortSignal, limite de saída e encerramento da árvore
 * de processos no Windows.
 */
export function executarCli(opcoes: OpcoesExecucaoCli): Promise<ResultadoExecucaoCli> {
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_PADRAO_MS
  const limiteBuffer = opcoes.limiteBufferBytes ?? LIMITE_BUFFER_PADRAO_BYTES

  return new Promise((resolve, reject) => {
    if (!isAbsolute(opcoes.comando)) {
      reject(new Error(`Comando precisa ser um caminho absoluto confiável: ${opcoes.comando}`))
      return
    }
    if (opcoes.sinal?.aborted) {
      reject(new Error('Execução cancelada antes de iniciar.'))
      return
    }

    const filho = spawn(opcoes.comando, opcoes.args, {
      cwd: opcoes.cwd,
      env: { ...(opcoes.env ?? process.env), NoDefaultCurrentDirectoryInExePath: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })

    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let finalizado = false

    const concluirErro = (erro: Error): void => {
      if (finalizado) return
      finalizado = true
      clearTimeout(timer)
      opcoes.sinal?.removeEventListener('abort', aoAbortar)
      encerrarArvoreProcesso(filho)
      if (filho.pid === undefined) {
        reject(erro)
        return
      }
      // Enquanto o processo vive, o Windows não deixa quem chamou apagar a pasta em que ele roda.
      const limite = setTimeout(() => reject(erro), ESPERA_ENCERRAMENTO_MS)
      filho.once('close', () => {
        clearTimeout(limite)
        reject(erro)
      })
    }

    const aoAbortar = (): void => {
      concluirErro(new Error(`Execução de "${opcoes.comando}" cancelada.`))
    }

    const timer = setTimeout(() => {
      concluirErro(new Error(`Tempo limite de ${timeoutMs} ms excedido ao executar "${opcoes.comando}".`))
    }, timeoutMs)

    opcoes.sinal?.addEventListener('abort', aoAbortar, { once: true })

    // Evita EPIPE não tratado se o processo filho sair antes de consumir o stdin.
    filho.stdin.on('error', () => {})

    filho.stdout.on('data', (chunk: Buffer) => {
      if (finalizado) return
      stdoutBytes += chunk.length
      if (stdoutBytes > limiteBuffer) {
        concluirErro(new Error(`Saída stdout de "${opcoes.comando}" excedeu ${limiteBuffer} bytes.`))
        return
      }
      stdoutChunks.push(chunk)
    })

    filho.stderr.on('data', (chunk: Buffer) => {
      if (finalizado) return
      stderrBytes += chunk.length
      if (stderrBytes > limiteBuffer) {
        concluirErro(new Error(`Saída stderr de "${opcoes.comando}" excedeu ${limiteBuffer} bytes.`))
        return
      }
      stderrChunks.push(chunk)
    })

    filho.on('error', (erro) => {
      concluirErro(new Error(`Falha ao iniciar "${opcoes.comando}": ${erro.message}`))
    })

    filho.on('close', (code) => {
      if (finalizado) return
      finalizado = true
      clearTimeout(timer)
      opcoes.sinal?.removeEventListener('abort', aoAbortar)
      resolve({
        codigo: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8')
      })
    })

    if (opcoes.stdin !== undefined) {
      filho.stdin.write(opcoes.stdin, 'utf8')
    }
    filho.stdin.end()
  })
}
