import { sanitizarTexto } from '../domain/protecao-credenciais'
import { randomUUID } from 'node:crypto'
import { lstatSync, unlinkSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PAPEIS_PADRAO, type Papeis } from '../domain/papeis'
import type { NomeAgente, ParecerRevisor, RevisorPort } from '../domain/revisor'
import { OrquestradorRodadas, type DiffCalculado, type Tarefa, type TipoVeredito, type Veredito } from '../domain/rodadas'
import { acrescentarVeredito } from '../domain/vereditos'
import { lerArquivoProjeto, listarEntradaPasta } from './arquivos-projeto'
import type { EntradaPedirRevisao } from './mcp-servidor'
import { criarRevisorAgy } from './revisores/agy'
import { criarRevisorClaude } from './revisores/claude'
import { criarRevisorCodex } from './revisores/codex'
import { criarRevisorLocal } from './revisores/local'
import { obterDiffProjeto, obterIdentificacaoProjeto } from './revisores/git-diff'

export interface OpcoesOrquestradorSessao {
  pastaProjeto: string
  /** Papéis do projeto (ADR 0005); os Revisores explícitos abaixo têm precedência (testes). */
  papeis?: Papeis
  revisorPrincipal?: RevisorPort
  revisorSecundario?: RevisorPort
  revisorReserva?: RevisorPort
  obterDiff?: (sinal?: AbortSignal) => Promise<DiffCalculado>
  obterIdentificacao?: (sinal?: AbortSignal) => Promise<string>
  limiteRodadas?: number
  /** Vereditos anteriores guardados pelo Cockpit; nunca vêm de um arquivo do projeto (ADR 0009). */
  lerVereditos?: () => string | undefined
  /** Tarefa ativa salva antes de o app ou a sessão reiniciar. */
  tarefaInicial?: Tarefa
  aoAtualizar?: (tarefa: Tarefa) => void
  aoRegistrarParecer?: (tarefa: Tarefa, rodada: number, parecer: ParecerRevisor) => void
}

export interface OrquestradorSessao {
  pedirRevisao(entrada: EntradaPedirRevisao, exigirIndice?: boolean): Promise<string>
  verificarCommit(tarefaId?: string): Promise<string>
  obterTarefaAtiva(): Tarefa | undefined
  responderVeredito(tarefaId: string, decisao: string, tipo: TipoVeredito): Promise<{ ok: boolean; motivo?: string }>
  encerrarTarefa(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
  marcarCritica(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
  aceitarDiffIncompleto(tarefaId: string): Promise<{ ok: boolean; motivo?: string }>
  /** Há pedido de revisão em andamento (inclui Impasse aguardando Veredito). */
  ocupado(): boolean
  encerrar(): void
}

function criarRevisor(nome: NomeAgente, papeis: Papeis): RevisorPort {
  switch (nome) {
    case 'local': return criarRevisorLocal(papeis.modeloLocal)
    case 'claude': return criarRevisorClaude()
    case 'agy': return criarRevisorAgy()
    case 'codex': return criarRevisorCodex()
  }
}

/**
 * Só há reserva se o humano a escolheu e ela está livre dos três Papéis. Um Revisor
 * injetado (testes) precisa ser o Agente escolhido; caso contrário não há reserva.
 */
function criarReserva(papeis: Papeis, injetado?: RevisorPort): RevisorPort | undefined {
  const { reserva, construtor, revisorPrincipal, revisorSecundario } = papeis
  if (!reserva || [construtor, revisorPrincipal, revisorSecundario].includes(reserva)) return undefined
  if (injetado) return injetado.nome === reserva ? injetado : undefined
  return criarRevisor(reserva, papeis)
}

const LIMITE_GARANTIA_COMMIT = 'O Cockpit não intercepta commits feitos fora deste fluxo (ADR 0002).'

function lerOpcional(pastaProjeto: string, relativo: string): string | undefined {
  try {
    const arquivo = lerArquivoProjeto(pastaProjeto, relativo)
    if (arquivo.truncado || arquivo.binario) throw new Error('Arquivo de contexto grande demais ou binário.')
    return arquivo.conteudo
  } catch (erro) {
    const codigo = (erro as NodeJS.ErrnoException).code
    if (codigo === 'ENOENT') return undefined
    throw erro
  }
}

/** Cabe no contexto do Agente local junto com o diff. */
const LIMITE_DOCUMENTOS_CHARS = 16_000

function lerDocumentos(pastaProjeto: string): string | undefined {
  let adrs: string[] = []
  try {
    adrs = listarEntradaPasta(pastaProjeto, 'docs/adr')
      .filter((e) => !e.diretorio && e.nome.endsWith('.md'))
      .map((e) => e.caminho)
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== 'ENOENT') throw erro
  }
  const partes: string[] = []
  const fora: string[] = []
  let saldo = LIMITE_DOCUMENTOS_CHARS
  // Do mais novo ao mais antigo: se não couberem todos, valem as decisões mais recentes.
  for (const caminho of ['GLOSSARY.md', ...adrs.sort().reverse()]) {
    const conteudo = lerOpcional(pastaProjeto, caminho)
    if (conteudo === undefined) continue
    const parte = `### ${caminho}\n${conteudo.trim()}`
    if (parte.length > saldo) {
      fora.push(caminho)
      continue
    }
    saldo -= parte.length
    partes.push(parte)
  }
  if (fora.length > 0) partes.push(`Não incluídos por tamanho: ${fora.join(', ')}.`)
  return partes.length > 0 ? partes.join('\n\n') : undefined
}

type Registro = { registroEsperado: string; registroAnterior: string }
type VereditoEmitido = Veredito & { tipo: TipoVeredito }

function gravarVereditoAtomico(pastaProjeto: string, tarefa: Tarefa, veredito: Veredito): Registro {
  const dirDocs = join(pastaProjeto, 'docs')
  mkdirSync(dirDocs, { recursive: true })
  if (!lstatSync(dirDocs).isDirectory()) throw new Error('Pasta docs inválida.')
  const caminho = join(dirDocs, 'vereditos.md')
  const tmp = join(dirDocs, `vereditos.md.${randomUUID()}.tmp`)
  const atual = lerOpcional(pastaProjeto, 'docs/vereditos.md') ?? ''
  const idVeredito = `${tarefa.id}:r${tarefa.rodadas.length}`
  const novo = acrescentarVeredito(atual, {
    tarefa: tarefa.titulo,
    rodadas: tarefa.rodadas.length,
    critica: tarefa.critica,
    decisao: veredito.decisao,
    criadoEm: veredito.emitidoEm,
    ...(veredito.tipo ? { tipo: veredito.tipo } : {}),
    idVeredito
  })
  writeFileSync(tmp, novo, { encoding: 'utf8', flag: 'wx' })
  try {
    renameSync(tmp, caminho)
  } catch (erro) {
    unlinkSync(tmp)
    throw erro
  }
  return { registroEsperado: novo, registroAnterior: atual }
}

function codigoErro(erro: unknown): string {
  const code = (erro as NodeJS.ErrnoException | undefined)?.code
  if (typeof code === 'string' && code) return code
  return erro instanceof Error ? erro.message : String(erro)
}

/**
 * Conecta o `OrquestradorRodadas` aos arquivos reais do projeto (`AGENTS.md`,
 * `docs/vereditos.md`, `git diff`) e à resolução atômica de Veredito via Cockpit.
 */
export function criarOrquestradorSessao(opcoes: OpcoesOrquestradorSessao): OrquestradorSessao {
  const controlador = new AbortController()
  const papeis = opcoes.papeis ?? PAPEIS_PADRAO
  let pedidosEmCurso = 0
  let gravandoVeredito = false
  let esperaVeredito:
    | { tarefa: Tarefa; resolver: (v: VereditoEmitido & Registro) => void; rejeitar: (e: Error) => void }
    | undefined

  const obterDiff = opcoes.obterDiff ?? ((sinal?: AbortSignal) => obterDiffProjeto(opcoes.pastaProjeto, sinal))
  const obterIdentificacao =
    opcoes.obterIdentificacao ?? ((sinal?: AbortSignal) => obterIdentificacaoProjeto(opcoes.pastaProjeto, sinal))

  const revisorReserva = criarReserva(papeis, opcoes.revisorReserva)

  const orquestrador = new OrquestradorRodadas({
    ...(revisorReserva ? { revisorReserva } : {}),
    revisorPrincipal: opcoes.revisorPrincipal ?? criarRevisor(papeis.revisorPrincipal, papeis),
    revisorSecundario: opcoes.revisorSecundario ?? criarRevisor(papeis.revisorSecundario, papeis),
    pastaProjeto: opcoes.pastaProjeto,
    sinal: controlador.signal,
    ...(opcoes.limiteRodadas !== undefined ? { limiteRodadas: opcoes.limiteRodadas } : {}),
    obterDiff: () => obterDiff(controlador.signal),
    obterIdentificacao: () => obterIdentificacao(controlador.signal),
    lerAgentsMd: async () => lerOpcional(opcoes.pastaProjeto, 'AGENTS.md'),
    lerVereditos: async () => opcoes.lerVereditos?.(),
    lerDocumentos: async () => lerDocumentos(opcoes.pastaProjeto),
    ...(opcoes.tarefaInicial ? { tarefaInicial: opcoes.tarefaInicial } : {}),
    lerRegistroVereditos: async () => lerOpcional(opcoes.pastaProjeto, 'docs/vereditos.md'),
    aguardarVeredito: (tarefa) =>
      new Promise<VereditoEmitido & Registro>((resolve, reject) => {
        if (controlador.signal.aborted) {
          reject(new Error('Sessão encerrada antes do Veredito.'))
          return
        }
        esperaVeredito = { tarefa, resolver: resolve, rejeitar: reject }
      }),
    aoAtualizar: (tarefa) => {
      if (esperaVeredito?.tarefa.id === tarefa.id && tarefa.estado !== 'impasse') {
        const espera = esperaVeredito
        esperaVeredito = undefined
        espera.rejeitar(new Error('Impasse encerrado antes do Veredito.'))
      }
      if (!controlador.signal.aborted) opcoes.aoAtualizar?.(tarefa)
    },
    aoRegistrarParecer: (tarefa, rodada, parecer) => {
      if (!controlador.signal.aborted) opcoes.aoRegistrarParecer?.(tarefa, rodada, parecer)
    }
  })

  if (orquestrador.obterTarefaAtiva()?.estado === 'impasse') {
    pedidosEmCurso++
    void orquestrador
      .retomarImpasse()
      .catch(() => {
        // Sessão encerrada antes do Veredito: o Impasse continua salvo.
      })
      .finally(() => {
        pedidosEmCurso--
      })
  }

  const daTarefaAtiva = async (
    tarefaId: string,
    acao: () => Promise<{ ok: boolean; motivo?: string } | boolean>
  ): Promise<{ ok: boolean; motivo?: string }> => {
    if (orquestrador.obterTarefaAtiva()?.id !== tarefaId) return { ok: false, motivo: 'Esta Tarefa não está ativa.' }
    const res = await acao()
    if (typeof res !== 'boolean') return res
    return res ? { ok: true } : { ok: false, motivo: 'Não é possível agora: há uma Rodada em andamento ou a Tarefa já terminou.' }
  }

  return {
    encerrarTarefa: (id) => daTarefaAtiva(id, () => orquestrador.encerrarTarefa()),
    marcarCritica: (id) => daTarefaAtiva(id, () => orquestrador.marcarCritica()),
    aceitarDiffIncompleto: (id) => daTarefaAtiva(id, () => orquestrador.aceitarDiffIncompleto()),
    async pedirRevisao(entrada, exigirIndice = false) {
      const critica = papeis.sempreAmbos ? true : entrada.tarefa_critica
      pedidosEmCurso++
      try {
        const res = await orquestrador.pedirRevisao({
          tarefa: entrada.tarefa,
          resumoMudanca: entrada.resumo_mudanca,
          exigirIndice,
          ...(critica !== undefined ? { tarefaCritica: critica } : {}),
          ...(entrada.argumentos_construtor !== undefined ? { argumentosConstrutor: entrada.argumentos_construtor } : {})
        })
        return res.textoConstrutor
      } finally {
        pedidosEmCurso--
      }
    },
    ocupado: () => pedidosEmCurso > 0,
    async verificarCommit(tarefaId) {
      const tarefa = orquestrador.obterTarefaAtiva()
      if (!tarefa || (tarefaId !== undefined && tarefaId !== tarefa.id) || tarefa.estado !== 'acordo' || !tarefa.identificacaoAcordo) {
        return `Sem Acordo vigente. ${LIMITE_GARANTIA_COMMIT}`
      }
      const captura = await obterDiff(controlador.signal)
      const ativa = orquestrador.obterTarefaAtiva()
      if (controlador.signal.aborted || ativa?.id !== tarefa.id || ativa.estado !== 'acordo' ||
          ativa.identificacaoAcordo !== tarefa.identificacaoAcordo) {
        return `Sem Acordo vigente. ${LIMITE_GARANTIA_COMMIT}`
      }
      const aceito = !!tarefa.rodadas.at(-1)?.aceite && !captura.naoConferivel
      if (captura.impedimentoCommit || (captura.incompleto && !aceito) || captura.vazio) {
        return `DIVERGENTE: ${captura.impedimentoCommit ?? 'Revisão incompleta ou vazia.'} ${LIMITE_GARANTIA_COMMIT}`
      }
      const ultimaRodada = tarefa.rodadas.at(-1)?.numero ?? tarefa.rodadas.length
      if (captura.identificacao === tarefa.identificacaoAcordo) {
        return `OK: índice e alterações locais conferem com o Acordo da Rodada ${ultimaRodada}. ${LIMITE_GARANTIA_COMMIT}`
      }
      return `DIVERGENTE: houve mudança após o Acordo; chame pedir_revisao antes do commit. ${LIMITE_GARANTIA_COMMIT}`
    },
    obterTarefaAtiva: () => orquestrador.obterTarefaAtiva(),
    async responderVeredito(tarefaId, decisao, tipo) {
      if (!esperaVeredito || esperaVeredito.tarefa.id !== tarefaId) {
        return { ok: false, motivo: 'Não há Impasse pendente para esta tarefa.' }
      }
      const texto = decisao.trim()
      if (!texto) {
        return { ok: false, motivo: 'Informe a decisão do Veredito.' }
      }
      if (sanitizarTexto(texto).redigido) {
        return { ok: false, motivo: 'Remova dados sensíveis do Veredito antes de enviar.' }
      }
      if (gravandoVeredito) {
        return { ok: false, motivo: 'Gravação em andamento.' }
      }

      gravandoVeredito = true
      const alvo = esperaVeredito
      const veredito: VereditoEmitido = { tipo, decisao: texto, emitidoEm: new Date().toISOString() }
      let registro: Registro
      try {
        registro = gravarVereditoAtomico(opcoes.pastaProjeto, alvo.tarefa, veredito)
      } catch (erro) {
        return { ok: false, motivo: `Falha ao gravar docs/vereditos.md: ${sanitizarTexto(codigoErro(erro)).texto}` }
      } finally {
        gravandoVeredito = false
      }

      if (esperaVeredito !== alvo) {
        return { ok: false, motivo: 'A sessão foi encerrada durante a gravação do Veredito.' }
      }
      esperaVeredito = undefined
      alvo.resolver({ ...veredito, ...registro })
      return { ok: true }
    },
    encerrar() {
      controlador.abort()
      if (esperaVeredito) {
        const atual = esperaVeredito
        esperaVeredito = undefined
        atual.rejeitar(new Error('Sessão encerrada antes do Veredito.'))
      }
    }
  }
}
