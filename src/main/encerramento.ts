/** Acima do FLUSH_DATA_INTERVAL (1000 ms) do worker de ConPTY do node-pty. */
export const ESPERA_CONPTY_MS = 1300

/**
 * Sair logo após matar um ConPTY derruba o processo principal no Windows (0xc0000409).
 * Libera os recursos já e, se houve terminal, só deixa o app sair depois da drenagem.
 */
export function criarEncerramento(app: { quit(): void }, liberar: () => void) {
  let houveTerminal = false
  let aguardando = false
  let drenado = false

  return {
    marcarTerminal(): void {
      houveTerminal = true
    },
    aoAntesDeSair(evento: { preventDefault(): void }): void {
      if (houveTerminal && !drenado) {
        evento.preventDefault()
        if (aguardando) return
        aguardando = true
        // Agendado antes de liberar: uma falha na liberação não pode prender o app aberto.
        setTimeout(() => {
          drenado = true
          app.quit()
        }, ESPERA_CONPTY_MS)
      }
      liberar()
    }
  }
}
