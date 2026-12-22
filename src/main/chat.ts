import { homedir } from 'node:os'
import { ipcMain, type IpcMainEvent, type WebContents } from 'electron'
import { acompanharSessao, pastaDoRegistro } from './registro-sessao'

export interface ChatSessao {
  permitirTrocaSessao(): void
  encerrar(): void
}

export interface OpcoesChat {
  aoReceberLinhas?: (linhas: string[]) => void
}

/** Liga o registro da sessão do Claude ao chat da janela (ADR 0004). */
export function prepararChat(
  web: WebContents,
  pastaProjeto: string,
  sessionId: string,
  opcoes: OpcoesChat = {}
): ChatSessao {
  const enviar = (canal: string, ...dados: unknown[]): void => {
    if (!web.isDestroyed()) web.send(canal, ...dados)
  }

  const acompanhamento = acompanharSessao(pastaDoRegistro(homedir(), pastaProjeto), sessionId, {
    aoReiniciar: () => enviar('chat:reiniciar'),
    aoReceberLinhas: (linhas) => {
      opcoes.aoReceberLinhas?.(linhas)
      enviar('chat:linhas', linhas)
    }
  })

  // Renderer (re)carregou: manda o registro inteiro de novo.
  const aoPronto = (e: IpcMainEvent): void => {
    if (e.sender === web) acompanhamento.reenviar()
  }
  ipcMain.on('chat:pronto', aoPronto)

  const encerrar = (): void => {
    ipcMain.off('chat:pronto', aoPronto)
    acompanhamento.parar()
  }
  web.once('destroyed', encerrar)

  return {
    permitirTrocaSessao: () => acompanhamento.permitirTrocaSessao(),
    encerrar
  }
}
