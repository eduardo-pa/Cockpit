import { execFile, spawn, type ChildProcess } from 'node:child_process'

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
const LIMITE_BUFFER_PADRAO_BYTES = 8 * 1024 * 1024

function precisaCmdNoWindows(comando: string): boolean {
  if (process.platform !== 'win32') return false
  return !comando.toLowerCase().endsWith('.exe')
}

function escaparArgCmd(arg: string): string {
  // Nunca passa metacaracteres de expansão/injeção para o cmd.exe.
  if (/[%!"^&|<>()\r\n]/.test(arg)) {
    throw new Error(`Argumento contém caractere não permitido ao invocar via cmd.exe: ${arg.slice(0, 40)}`)
  }
  return /\s/.test(arg) ? `"${arg}"` : arg
}

function encerrarArvoreProcesso(filho: ChildProcess): void {
  if (process.platform === 'win32' && filho.pid) {
    execFile('taskkill', ['/PID', String(filho.pid), '/T', '/F'], { windowsHide: true }, () => {
      // Melhor esforço: o processo pode já ter saído.
    })
  }
  try {
    filho.kill()
  } catch {
    // Processo pode já ter encerrado.
  }
}

/**
 * Executa um CLI externo com segurança: stdin via pipe, timeout, AbortSignal,
 * limite de saída e encerramento da árvore de processos no Windows.
 */
export function executarCli(opcoes: OpcoesExecucaoCli): Promise<ResultadoExecucaoCli> {
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_PADRAO_MS
  const limiteBuffer = opcoes.limiteBufferBytes ?? LIMITE_BUFFER_PADRAO_BYTES

  return new Promise((resolve, reject) => {
    if (opcoes.sinal?.aborted) {
      reject(new Error('Execução cancelada antes de iniciar.'))
      return
    }

    const usarCmd = precisaCmdNoWindows(opcoes.comando)
    let arquivo = opcoes.comando
    let args = opcoes.args
    if (usarCmd) {
      try {
        arquivo = process.env['ComSpec'] ?? 'cmd.exe'
        args = ['/d', '/s', '/c', [opcoes.comando, ...opcoes.args].map(escaparArgCmd).join(' ')]
      } catch (erro) {
        reject(erro instanceof Error ? erro : new Error(String(erro)))
        return
      }
    }

    const filho = spawn(arquivo, args, {
      cwd: opcoes.cwd,
      env: opcoes.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      ...(usarCmd ? { windowsVerbatimArguments: true } : {})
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
      reject(erro)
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
      stdoutBytes += chunk.length
      if (stdoutBytes > limiteBuffer) {
        concluirErro(new Error(`Saída stdout de "${opcoes.comando}" excedeu ${limiteBuffer} bytes.`))
        return
      }
      stdoutChunks.push(chunk)
    })

    filho.stderr.on('data', (chunk: Buffer) => {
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
