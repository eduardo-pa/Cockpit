export interface PtyMinimo {
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
  onExit(listener: (e: { exitCode: number }) => void): void
}

export interface PtyProtegido<T extends PtyMinimo = PtyMinimo> {
  readonly pty: T
  vivo(): boolean
  escrever(dados: string): boolean
  redimensionar(cols: number, rows: number): boolean
  encerrar(): void
}

/**
 * Protege operações concorrentes no PTY (no Windows ConPTY, `resize` ou `write`
 * podem lançar antes mesmo do evento `onExit` chegar). Garante que `aoSair`
 * seja invocado no máximo uma vez.
 */
export function protegerPty<T extends PtyMinimo>(
  pty: T,
  opcoes: { aoSair: (codigo: number) => void }
): PtyProtegido<T> {
  let vivo = true
  let notificado = false

  const marcarMorto = (codigo: number): void => {
    vivo = false
    if (!notificado) {
      notificado = true
      opcoes.aoSair(codigo)
    }
  }

  pty.onExit(({ exitCode }) => {
    marcarMorto(exitCode)
  })

  return {
    pty,
    vivo: () => vivo,
    escrever(dados: string): boolean {
      if (!vivo) return false
      try {
        pty.write(dados)
        return true
      } catch {
        vivo = false
        return false
      }
    },
    redimensionar(cols: number, rows: number): boolean {
      if (!vivo) return false
      try {
        pty.resize(cols, rows)
        return true
      } catch {
        vivo = false
        return false
      }
    },
    encerrar(): void {
      if (!vivo) return
      vivo = false
      try {
        pty.kill()
      } catch {
        // Já encerrou entre a checagem e a chamada.
      }
    }
  }
}
