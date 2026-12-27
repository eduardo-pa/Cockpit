import { homedir } from 'node:os'
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { atualizarFerramentasPendentes } from '../shared/chat'
import { acompanharSessao, pastaDoRegistro, type TokenTrocaSessao } from './registro-sessao'

export interface ChatSessao {
  prepararTrocaSessao(): TokenTrocaSessao
  confirmarTrocaSessao(token: TokenTrocaSessao): void
  cancelarTrocaSessao(token: TokenTrocaSessao): void
  registrarTextoEnviado(texto: string): void
  sessaoAtual(): string
  /** Há ferramenta sem resultado no registro: pode haver pedido de permissão no terminal. */
  ferramentaPendente(): boolean
  /** O processo anterior morreu: o que ficou sem resultado não volta. */
  esquecerPendentes(): void
  encerrar(): void
}

export interface OpcoesChat {
  aoReceberLinhas?: (linhas: string[]) => void
  validar?: (e: IpcMainEvent | IpcMainInvokeEvent) => boolean
}

/** Liga o registro da sessão do Claude ao chat da janela (ADR 0004). */
export function prepararChat(
  web: WebContents,
  pastaProjeto: string,
  sessionId: string,
  opcoes: OpcoesChat = {}
): ChatSessao {
  const validar = opcoes.validar ?? ((e: IpcMainEvent | IpcMainInvokeEvent) => e.sender === web)

  const enviar = (canal: string, ...dados: unknown[]): void => {
    if (!web.isDestroyed()) web.send(canal, ...dados)
  }

  const pendentes = new Set<string>()
  // Ferramentas de um processo que morreu: reler o registro não pode trazê-las de volta.
  const mortas = new Set<string>()

  const acompanhamento = acompanharSessao(
    pastaDoRegistro(homedir(), pastaProjeto),
    sessionId,
    {
      aoReiniciar: () => {
        pendentes.clear()
        enviar('chat:reiniciar')
      },
      aoReceberLinhas: (linhas) => {
        // S02: entrega ao chat primeiro; falha de consumo nunca interrompe nem perde o chat.
        atualizarFerramentasPendentes(pendentes, linhas)
        enviar('chat:linhas', linhas)
        try {
          opcoes.aoReceberLinhas?.(linhas)
        } catch (erro) {
          console.error('Falha ao processar consumo do registro:', erro)
        }
      },
      aoSessaoAmbigua: (candidatos) => enviar('chat:sessao-ambigua', candidatos),
      aoTrocaExpirada: () => enviar('chat:troca-expirada')
    },
    { pastaProjeto }
  )

  // Renderer (re)carregou: manda o registro inteiro de novo.
  const aoPronto = (e: IpcMainEvent): void => {
    if (validar(e)) acompanhamento.reenviar()
  }
  const aoEscolherSessao = (e: IpcMainInvokeEvent, id: unknown): { ok: boolean; motivo?: string } => {
    if (!validar(e)) return { ok: false, motivo: 'Remetente não autorizado.' }
    if (typeof id !== 'string' || !id.trim()) return { ok: false, motivo: 'Sessão inválida.' }
    const ok = acompanhamento.escolherSessao(id)
    return ok ? { ok: true } : { ok: false, motivo: 'Sessão não está entre os candidatos pendentes.' }
  }

  ipcMain.on('chat:pronto', aoPronto)
  ipcMain.removeHandler('chat:escolher-sessao')
  ipcMain.handle('chat:escolher-sessao', aoEscolherSessao)

  let encerrado = false
  const encerrar = (): void => {
    if (encerrado) return
    encerrado = true
    web.off('destroyed', encerrar)
    ipcMain.off('chat:pronto', aoPronto)
    ipcMain.removeHandler('chat:escolher-sessao')
    acompanhamento.parar()
  }
  web.once('destroyed', encerrar)

  return {
    prepararTrocaSessao: () => acompanhamento.prepararTrocaSessao(),
    confirmarTrocaSessao: (token) => acompanhamento.confirmarTrocaSessao(token),
    cancelarTrocaSessao: (token) => acompanhamento.cancelarTrocaSessao(token),
    registrarTextoEnviado: (texto) => acompanhamento.registrarTextoEnviado(texto),
    sessaoAtual: () => acompanhamento.sessaoAtual(),
    ferramentaPendente: () => [...pendentes].some((id) => !mortas.has(id)),
    esquecerPendentes: () => {
      for (const id of pendentes) mortas.add(id)
      pendentes.clear()
    },
    encerrar
  }
}
