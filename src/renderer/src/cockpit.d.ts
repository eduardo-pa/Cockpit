/// <reference types="vite/client" />
import type { ResumoConsumo } from '../../domain/consumo'
import type { Tarefa } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto, EntradaPasta } from '../../main/arquivos-projeto'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import type { Comando } from '../../shared/comandos'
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
      projeto: {
        info(): Promise<{ pasta: string; ehGit: boolean }>
        escolherPasta(): Promise<{ ok: boolean; pasta?: string; cancelado?: boolean; motivo?: string }>
        gitInit(): Promise<{ ok: boolean; ehGit?: boolean; motivo?: string }>
        listarArquivos(subpasta?: string): Promise<EntradaPasta[]>
        lerArquivo(caminho: string): Promise<ConteudoArquivoProjeto>
        diff(): Promise<DiffProjeto>
      }
      revisao: {
        estado(): Promise<Tarefa | undefined>
        historico(): Promise<Tarefa[]>
        aoChamar(cb: (evento: { tarefa: string; emAndamento: boolean }) => void): Cancelar
        aoAtualizar(cb: (tarefa: Tarefa) => void): Cancelar
        enviarVeredito(tarefaId: string, decisao: string): Promise<{ ok: boolean; motivo?: string }>
      }
      consumo: {
        resumo(): Promise<ResumoConsumo>
        aoAtualizar(cb: (resumo: ResumoConsumo) => void): Cancelar
      }
    }
  }
}
