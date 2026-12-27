/// <reference types="vite/client" />
import type { ResumoConsumo } from '../../domain/consumo'
import type { PropostaLocal } from '../../domain/construtor-local'
import type { Papeis } from '../../domain/papeis'
import type { Tarefa, TipoVeredito } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto, EntradaPasta } from '../../main/arquivos-projeto'
import type { ResultadoEnvioChat } from '../../main/envio-chat'
import type { CandidatoSessao } from '../../main/registro-sessao'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import type { Comando } from '../../shared/comandos'
export {}

type Cancelar = () => void

declare global {
  interface Window {
    cockpit: {
      local: {
        gerar(tarefa: string, caminho: string): Promise<PropostaLocal>
        aplicar(id: string): Promise<void>
        cancelar(): Promise<void>
      }
      terminal: {
        pronto(cols: number, rows: number): void
        reiniciar(cols: number, rows: number): Promise<{ ok: boolean; motivo?: string }>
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
        enviar(texto: string): Promise<ResultadoEnvioChat>
        escolherSessao(id: string): Promise<{ ok: boolean; motivo?: string }>
        aoReiniciar(cb: () => void): Cancelar
        aoReceberLinhas(cb: (linhas: string[]) => void): Cancelar
        aoSessaoAmbigua(cb: (candidatos: CandidatoSessao[]) => void): Cancelar
        aoTrocaExpirada(cb: () => void): Cancelar
      }
      projeto: {
        info(): Promise<{ pasta: string; ehGit: boolean; ramo?: string }>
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
        enviarVeredito(tarefaId: string, decisao: string, tipo: TipoVeredito): Promise<{ ok: boolean; motivo?: string }>
        verificarCommit(tarefaId: string): Promise<string>
        encerrar(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
        marcarCritica(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
        aceitarIncompleto(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
        manual(titulo: string, resumo: string): Promise<{ ok: boolean; texto?: string; motivo?: string }>
      }
      papeis: {
        listarModelosLocais(): Promise<string[]>
        obter(): Promise<{ papeis: Papeis; ocupado: boolean } | undefined>
        salvar(papeis: Papeis, confirmarReinicio: boolean): Promise<{ ok: boolean; motivo?: string }>
      }
      consumo: {
        resumo(): Promise<ResumoConsumo>
        aoAtualizar(cb: (resumo: ResumoConsumo) => void): Cancelar
      }
    }
  }
}
