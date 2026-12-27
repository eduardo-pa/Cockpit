export interface ResultadoEnvioChat {
  ok: boolean
  colado?: boolean
  motivo?: string
}

export interface DestinoPty {
  vivo(): boolean
  escrever(dados: string): boolean
}

export interface OpcoesFilaEnvioChat {
  obterDestino: () => DestinoPty | undefined
  /** Motivo para não digitar agora; conferido antes de colar e antes do Enter. */
  bloqueio?: () => string | undefined
  atrasoEnterMs?: number
  agendar?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  cancelarAgendamento?: (id: ReturnType<typeof setTimeout>) => void
}

export interface FilaEnvioChat {
  enviar(texto: string): Promise<ResultadoEnvioChat>
  interacaoHumana(): void
  cancelarTudo(): void
}

/**
 * Serializa os envios da caixa do chat para o PTY (ADR 0004):
 * nunca mistura duas colagens nem dispara Enter depois que o humano
 * digitou no terminal durante o intervalo de espera.
 */
export function criarFilaEnvioChat(opcoes: OpcoesFilaEnvioChat): FilaEnvioChat {
  const atraso = opcoes.atrasoEnterMs ?? 80
  const agendar = opcoes.agendar ?? ((fn, ms) => setTimeout(fn, ms))
  const cancelarAgendamento = opcoes.cancelarAgendamento ?? ((id) => clearTimeout(id))

  let cadeia: Promise<void> = Promise.resolve()
  let versaoInteracao = 0
  let cancelado = false
  let timerAtual: ReturnType<typeof setTimeout> | undefined
  let resolverEsperaAtual: ((interrompido: boolean) => void) | undefined

  const executarUm = async (texto: string): Promise<ResultadoEnvioChat> => {
    if (cancelado) return { ok: false, motivo: 'Sessão encerrada.' }
    if (!texto.trim()) return { ok: false, motivo: 'Mensagem vazia.' }

    const alvo = opcoes.obterDestino()
    if (!alvo || !alvo.vivo()) {
      return { ok: false, motivo: 'O Claude Code ainda está iniciando ou foi encerrado.' }
    }

    const impedimento = opcoes.bloqueio?.()
    if (impedimento) return { ok: false, motivo: impedimento }

    const versaoAntes = versaoInteracao
    // Sem caracteres de controle (ESC, CSI de 8 bits…) o texto não fecha a colagem. Trocar só os
    // marcadores não bastava: remover um de dentro de outro remontava o de fora.
    const seguro = texto
      .replaceAll('\x1b[200~', '')
      .replaceAll('\x1b[201~', '')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    const colou = alvo.escrever(`\x1b[200~${seguro}\x1b[201~`)
    if (!colou) {
      return { ok: false, motivo: 'O terminal do Claude Code não está mais disponível.' }
    }

    const interrompido = await new Promise<boolean>((resolve) => {
      resolverEsperaAtual = resolve
      timerAtual = agendar(() => {
        timerAtual = undefined
        resolverEsperaAtual = undefined
        resolve(false)
      }, atraso)
    })

    if (cancelado) return { ok: false, colado: true, motivo: 'Sessão encerrada.' }
    if (interrompido || versaoInteracao !== versaoAntes) {
      return {
        ok: false,
        colado: true,
        motivo:
          'Você digitou no terminal durante o envio: o texto foi colado, mas o Enter não foi enviado. Confira o terminal antes de reenviar.'
      }
    }

    const atual = opcoes.obterDestino()
    if (!atual || atual !== alvo || !atual.vivo()) {
      return { ok: false, colado: true, motivo: 'O Claude Code encerrou antes de concluir o envio.' }
    }

    const impedimentoEnter = opcoes.bloqueio?.()
    if (impedimentoEnter) {
      return { ok: false, colado: true, motivo: `${impedimentoEnter} O texto foi colado sem Enter: confira o terminal.` }
    }

    if (!alvo.escrever('\r')) {
      return { ok: false, colado: true, motivo: 'Não foi possível enviar Enter ao terminal.' }
    }
    return { ok: true }
  }

  return {
    enviar(texto: string): Promise<ResultadoEnvioChat> {
      const versao = versaoInteracao
      const destino = opcoes.obterDestino()
      const promessa = cadeia.then(() => {
        if (versao !== versaoInteracao || destino !== opcoes.obterDestino()) {
          return { ok: false, motivo: 'Envio cancelado porque o terminal mudou ou recebeu uma tecla.' }
        }
        return executarUm(texto)
      })
      cadeia = promessa.then(
        () => undefined,
        () => undefined
      )
      return promessa
    },
    interacaoHumana(): void {
      versaoInteracao += 1
      if (timerAtual !== undefined) {
        cancelarAgendamento(timerAtual)
        timerAtual = undefined
      }
      if (resolverEsperaAtual) {
        const resolver = resolverEsperaAtual
        resolverEsperaAtual = undefined
        resolver(true)
      }
    },
    cancelarTudo(): void {
      cancelado = true
      if (timerAtual !== undefined) {
        cancelarAgendamento(timerAtual)
        timerAtual = undefined
      }
      if (resolverEsperaAtual) {
        const resolver = resolverEsperaAtual
        resolverEsperaAtual = undefined
        resolver(true)
      }
    }
  }
}
