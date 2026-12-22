/// <reference types="vite/client" />
import type { Comando } from '../../shared/comandos'
import type { Tarefa } from '../../domain/rodadas'
export {}

type Cancelar = () => void

declare global {
  interface Window {
    cockpit: {
      terminal: {
        pronto(cols: number, rows: number): void
        digitar(dados: string): void
        redimensionar(cols: number, rows: number): void
        aoReceber(cb: (dados: string) => void): Cancelar
        aoSair(cb: (codigo: number) => void): Cancelar
      }
      comandos: {
        listar(): Promise<Comando[]>
      }
      chat: {
        pronto(): void
        enviar(texto: string): Promise<{ ok: boolean; motivo?: string }>
        aoReiniciar(cb: () => void): Cancelar
        aoReceberLinhas(cb: (linhas: string[]) => void): Cancelar
      }
      revisao: {
        aoChamar(cb: (evento: { tarefa: string; emAndamento: boolean }) => void): Cancelar
        aoAtualizar(cb: (tarefa: Tarefa) => void): Cancelar
        enviarVeredito(tarefaId: string, decisao: string): Promise<{ ok: boolean; motivo?: string }>
      }
    }
  }
}
