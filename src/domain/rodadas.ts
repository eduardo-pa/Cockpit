import { MOTIVO_DADOS_SENSIVEIS, type Achado, type NomeRevisor, type ParecerRevisor, type RevisorPort } from './revisor'
import { sanitizarTexto } from './protecao-credenciais'

export type EstadoTarefa = 'em_andamento' | 'em_revisao' | 'acordo' | 'impasse' | 'erro_revisor' | 'encerrada'
export type StatusRodada = 'em_andamento' | 'concluida' | 'falhou' | 'invalidada'

export interface FalhaRevisor {
  revisor: NomeRevisor | 'cockpit'
  mensagem: string
  /** Preenchido só quando a reserva emitiu o Parecer no lugar; a causa original permanece. */
  substituidaPor?: NomeRevisor
}

/** Falhas sem cobertura da reserva: qualquer uma impede o Acordo. */
function falhasPendentes(rodada: Rodada): FalhaRevisor[] {
  return rodada.falhas.filter((f) => !f.substituidaPor)
}

function respostaEncerrada(tarefa: Tarefa): RespostaRevisao {
  return { tarefa: clonarTarefa(tarefa), textoConstrutor: 'O humano encerrou a Tarefa. Sem Acordo: não faça commit.' }
}

function detalharFalhas(falhas: FalhaRevisor[]): string {
  return falhas
    .map((f) => `- ${f.revisor}: ${f.mensagem}${f.substituidaPor ? ` (substituído pela reserva ${f.substituidaPor})` : ''}`)
    .join('\n')
}

export interface ExecucaoRevisor {
  revisor: NomeRevisor
  iniciadaEm: string
  finalizadaEm?: string
  estado: 'revisando' | 'concluida' | 'falhou'
}

/** Só `aprovar` libera o commit do código revisado; `mudar` devolve a Tarefa ao Construtor (ADR 0009). */
export type TipoVeredito = 'aprovar' | 'mudar'

export interface Veredito {
  /** Ausente no histórico anterior ao ADR 0009. */
  tipo?: TipoVeredito
  decisao: string
  emitidoEm: string
}

export interface Rodada {
  numero: number
  status: StatusRodada
  resumoMudanca: string
  /** Título deste pedido, quando difere do da Tarefa que segue aberta. */
  tituloPedido?: string
  argumentosConstrutor?: string
  arquivosDiff: string[]
  identificacao: string
  diffRevisado: string
  diffIncompleto: boolean
  motivosIncompleto: string[]
  pareceres: ParecerRevisor[]
  falhas: FalhaRevisor[]
  /** Ausente no histórico anterior ao progresso em tempo real. */
  execucoes?: ExecucaoRevisor[]
  /** Veredito que encerrou o Impasse desta Rodada. */
  veredito?: Veredito
  identificacaoCodigo?: string
  /** A única pendência é o diff incompleto: o humano pode aceitá-lo (ADR 0010). */
  aceitavel?: boolean
  /** Aceite do humano para o diff incompleto desta Rodada. */
  aceite?: { emitidoEm: string }
  criadaEm: string
}

export interface Tarefa {
  id: string
  titulo: string
  critica: boolean
  estado: EstadoTarefa
  identificacaoAcordo?: string
  rodadas: Rodada[]
  veredito?: Veredito
  criadaEm: string
  atualizadaEm: string
}

export interface PedidoRevisao {
  tarefa: string
  resumoMudanca: string
  tarefaCritica?: boolean
  argumentosConstrutor?: string
  /** Pedido do próprio Construtor: sem nada preparado, a Rodada não poderia liberar o commit. */
  exigirIndice?: boolean
}

export interface DiffCalculado {
  texto: string
  vazio: boolean
  incompleto: boolean
  motivosIncompleto: string[]
  arquivos: string[]
  arquivosOmitidos?: string[]
  identificacao: string
  identificacaoCodigo?: string
  impedimentoCommit?: string
  indiceVazio?: boolean
  /** Parte do conteúdo não entrou na identificação: o diff incompleto não pode ser aceito. */
  naoConferivel?: boolean
}

export interface RespostaRevisao {
  tarefa: Tarefa
  textoConstrutor: string
}

export class ErroSessaoEncerrada extends Error {
  constructor(mensagem = 'Sessão encerrada durante a Rodada de revisão.') {
    super(mensagem)
    this.name = 'ErroSessaoEncerrada'
  }
}

export interface PortasOrquestrador {
  revisorPrincipal: RevisorPort
  revisorSecundario: RevisorPort
  /**
   * Reserva habilitada pelo humano para o projeto: cobre no máximo uma falha por Rodada.
   * Precisa ser um Agente distinto dos Revisores; caso contrário é ignorada.
   */
  revisorReserva?: RevisorPort
  pastaProjeto: string
  limiteRodadas?: number
  sinal?: AbortSignal
  obterDiff(): Promise<DiffCalculado>
  obterIdentificacao(): Promise<string>
  lerAgentsMd(): Promise<string | undefined>
  /** ADRs e glossário do projeto, para os Revisores conferirem. */
  lerDocumentos?(): Promise<string | undefined>
  /** Tarefa que estava ativa antes de o app ou a sessão reiniciar. */
  tarefaInicial?: Tarefa
  /** Diretrizes enviadas aos Revisores: Vereditos anteriores guardados pelo Cockpit (ADR 0009). */
  lerVereditos(): Promise<string | undefined>
  /** Conteúdo atual de `docs/vereditos.md`, só para conferir a gravação do próprio Veredito. */
  lerRegistroVereditos(): Promise<string | undefined>
  /** Deve resolver apenas depois que o Veredito tiver sido persistido com sucesso. */
  aguardarVeredito(
    tarefa: Tarefa
  ): Promise<Veredito & { tipo: TipoVeredito; registroEsperado?: string; registroAnterior?: string }>
  aoAtualizar?: (tarefa: Tarefa) => void | Promise<void>
  aoRegistrarParecer?: (tarefa: Tarefa, rodada: number, parecer: ParecerRevisor) => void | Promise<void>
  gerarId?: () => string
  agora?: () => Date
}

function clonarTarefa(t: Tarefa): Tarefa {
  return {
    ...t,
    rodadas: t.rodadas.map((r) => ({
      ...r,
      arquivosDiff: [...r.arquivosDiff],
      motivosIncompleto: [...r.motivosIncompleto],
      pareceres: r.pareceres.map((p) => ({
        ...p,
        bloqueantes: p.bloqueantes.map((b) => ({ ...b })),
        sugestoes: p.sugestoes.map((s) => ({ ...s })),
        ...(p.uso ? { uso: { ...p.uso } } : {})
      })),
      falhas: r.falhas.map((f) => ({ ...f })),
      ...(r.execucoes ? { execucoes: r.execucoes.map((e) => ({ ...e })) } : {}),
      ...(r.veredito ? { veredito: { ...r.veredito } } : {})
    })),
    ...(t.veredito ? { veredito: { ...t.veredito } } : {})
  }
}

function formatarAchados(pareceres: ParecerRevisor[]): { bloqueantes: string[]; sugestoes: string[] } {
  const bloqueantes: string[] = []
  const sugestoes: string[] = []
  for (const p of pareceres) {
    for (const b of p.bloqueantes) {
      const loc = b.arquivo ? ` (${b.arquivo}${b.linha ? `:${b.linha}` : ''})` : ''
      bloqueantes.push(`[${p.revisor}] ${b.titulo}${loc}: ${b.detalhe}`)
    }
    for (const s of p.sugestoes) {
      const loc = s.arquivo ? ` (${s.arquivo}${s.linha ? `:${s.linha}` : ''})` : ''
      sugestoes.push(`[${p.revisor}] ${s.titulo}${loc}: ${s.detalhe}`)
    }
  }
  return { bloqueantes, sugestoes }
}

function codigoErro(erro: unknown): string {
  const code = (erro as NodeJS.ErrnoException | undefined)?.code
  if (typeof code === 'string' && code) return sanitizarTexto(code).texto
  return sanitizarTexto(erro instanceof Error ? erro.message : String(erro)).texto
}

function protegerParecer(parecer: ParecerRevisor): ParecerRevisor {
  const proteger = (a: Achado): Achado => ({
    ...a,
    titulo: sanitizarTexto(a.titulo).texto,
    detalhe: sanitizarTexto(a.detalhe).texto,
    ...(a.arquivo ? { arquivo: sanitizarTexto(a.arquivo).texto } : {})
  })
  return {
    ...parecer,
    resumo: sanitizarTexto(parecer.resumo).texto,
    bloqueantes: parecer.bloqueantes.map(proteger),
    sugestoes: parecer.sugestoes.map(proteger)
  }
}

/**
 * Núcleo puro da máquina de estados das Rodadas:
 * Tarefa → Rodada 1 → (Acordo | Rodada 2) → (Acordo | Impasse) → Veredito → Acordo.
 *
 * Nunca declara Acordo em falha de Revisor/contexto, diff vazio, diff incompleto
 * ou quando o repositório muda durante a revisão.
 */
export class OrquestradorRodadas {
  private readonly limiteRodadas: number
  private readonly gerarId: () => string
  private readonly agora: () => Date
  private tarefaAtiva: Tarefa | undefined
  private revisaoEmCurso = false
  private contadorId = 0
  private documentos: string | undefined

  constructor(private readonly portas: PortasOrquestrador) {
    this.limiteRodadas = portas.limiteRodadas ?? 2
    this.gerarId = portas.gerarId ?? (() => `tarefa-${++this.contadorId}-${Date.now()}`)
    this.agora = portas.agora ?? (() => new Date())
    if (portas.tarefaInicial && portas.tarefaInicial.estado !== 'encerrada') this.restaurar(portas.tarefaInicial)
  }

  private restaurar(salva: Tarefa): void {
    const tarefa = clonarTarefa(salva)
    const rodada = tarefa.rodadas.at(-1)
    // Os Revisores em curso morreram com o processo anterior.
    if (tarefa.estado === 'em_revisao') {
      tarefa.estado = 'erro_revisor'
      if (rodada) {
        rodada.status = 'falhou'
        rodada.falhas.push({ revisor: 'cockpit', mensagem: 'Revisão interrompida pelo encerramento do Cockpit.' })
      }
    }
    this.tarefaAtiva = tarefa
  }

  /** Volta a esperar o Veredito de um Impasse restaurado. */
  async retomarImpasse(): Promise<RespostaRevisao | undefined> {
    const tarefa = this.tarefaAtiva
    const rodada = tarefa?.rodadas.at(-1)
    if (this.revisaoEmCurso || tarefa?.estado !== 'impasse' || !rodada) return undefined
    this.revisaoEmCurso = true
    try {
      const registro = this.portas.lerRegistroVereditos()
      return await this.esperarVeredito(tarefa, rodada, rodada, registro)
    } catch (erro) {
      return await this.falharRevisao(tarefa, rodada, erro)
    } finally {
      this.revisaoEmCurso = false
    }
  }

  /** Decisão do humano de abandonar a Tarefa: a próxima revisão começa outra, na Rodada 1. */
  async encerrarTarefa(): Promise<boolean> {
    const tarefa = this.tarefaAtiva
    if (!tarefa || (this.revisaoEmCurso && tarefa.estado !== 'impasse')) return false
    tarefa.estado = 'encerrada'
    tarefa.identificacaoAcordo = undefined
    tarefa.atualizadaEm = this.agora().toISOString()
    this.tarefaAtiva = undefined
    await this.notificar(tarefa)
    return true
  }

  /** O humano marca a Tarefa como crítica; vale a partir da próxima Rodada. */
  async marcarCritica(): Promise<boolean> {
    const tarefa = this.tarefaAtiva
    if (!tarefa || tarefa.estado === 'acordo') return false
    tarefa.critica = true
    tarefa.atualizadaEm = this.agora().toISOString()
    await this.notificar(tarefa)
    return true
  }

  /** Acordo por decisão do humano sobre um diff que os Revisores não viram inteiro (ADR 0010). */
  async aceitarDiffIncompleto(): Promise<{ ok: boolean; motivo?: string }> {
    const tarefa = this.tarefaAtiva
    const rodada = tarefa?.rodadas.at(-1)
    if (this.revisaoEmCurso || tarefa?.estado !== 'erro_revisor' || !rodada?.aceitavel) {
      return { ok: false, motivo: 'Não há diff incompleto que possa ser aceito.' }
    }
    this.revisaoEmCurso = true
    try {
      const atual = await this.portas.obterDiff()
      this.verificarAtivo()
      if (atual.identificacao !== rodada.identificacao) {
        return { ok: false, motivo: 'O projeto mudou depois da revisão. Peça uma nova Rodada.' }
      }
      rodada.status = 'concluida'
      rodada.aceite = { emitidoEm: this.agora().toISOString() }
      tarefa.estado = 'acordo'
      tarefa.identificacaoAcordo = atual.identificacao
      tarefa.atualizadaEm = rodada.aceite.emitidoEm
      await this.notificar(tarefa)
      return { ok: true }
    } finally {
      this.revisaoEmCurso = false
    }
  }

  obterTarefaAtiva(): Tarefa | undefined {
    return this.tarefaAtiva ? clonarTarefa(this.tarefaAtiva) : undefined
  }

  private verificarAtivo(): void {
    if (this.portas.sinal?.aborted) {
      throw new ErroSessaoEncerrada()
    }
  }

  private async notificar(tarefa: Tarefa): Promise<void> {
    this.verificarAtivo()
    await this.portas.aoAtualizar?.(clonarTarefa(tarefa))
  }

  private async executarRevisores(
    revisores: RevisorPort[],
    tarefa: Tarefa,
    rodada: Rodada,
    diff: DiffCalculado,
    agentsMd: string | undefined,
    vereditosMd: string | undefined
  ): Promise<void> {
    this.verificarAtivo()
    const entrada = {
      tarefa: rodada.tituloPedido
        ? `Pedido atual: ${rodada.tituloPedido}\nTarefa aberta, ainda sem Acordo: ${tarefa.titulo}`
        : tarefa.titulo,
      resumoMudanca: rodada.resumoMudanca,
      diff: diff.texto,
      diffIncompleto: diff.incompleto,
      motivosIncompleto: [...diff.motivosIncompleto],
      ...(agentsMd ? { agentsMd } : {}),
      ...(vereditosMd ? { vereditosMd } : {}),
      ...(this.documentos ? { documentosProjeto: this.documentos } : {}),
      ...(rodada.argumentosConstrutor ? { argumentosConstrutor: rodada.argumentosConstrutor } : {}),
      rodada: rodada.numero
    }

    const pareceresAntes = [...rodada.pareceres]
    const falhasAntes = [...rodada.falhas]
    // Posições fixas: a ordem dos resultados segue a dos Revisores, não a de conclusão.
    const pareceres: (ParecerRevisor | undefined)[] = revisores.map(() => undefined)
    const falhas: (FalhaRevisor | undefined)[] = revisores.map(() => undefined)

    // Fila única: cada notificação termina antes da próxima. Uma falha de callback
    // não impede registrar os demais Revisores e é relançada no fim.
    let fila: Promise<void> = Promise.resolve()
    let erroCallback: { causa: unknown } | undefined
    const publicar = (passo: () => Promise<void>): void => {
      fila = fila.then(passo).catch((causa: unknown) => {
        erroCallback ??= { causa }
      })
    }

    const chamadas = revisores.map((revisor, i) => {
      const execucao: ExecucaoRevisor = {
        revisor: revisor.nome,
        iniciadaEm: this.agora().toISOString(),
        estado: 'revisando'
      }
      ;(rodada.execucoes ??= []).push(execucao)

      const finalizar = (resultado: { parecer: ParecerRevisor } | { erro: unknown }): void => {
        const finalizadaEm = this.agora().toISOString()
        // O estado só muda dentro da fila, para o snapshot nunca adiantar um resultado.
        publicar(async () => {
          // Sessão encerrada: descarta o resultado.
          if (this.portas.sinal?.aborted) return
          execucao.finalizadaEm = finalizadaEm
          tarefa.atualizadaEm = finalizadaEm
          if ('parecer' in resultado) {
            execucao.estado = 'concluida'
            pareceres[i] = resultado.parecer
            rodada.pareceres = [...pareceresAntes, ...pareceres.filter((p) => p !== undefined)]
            await this.portas.aoRegistrarParecer?.(clonarTarefa(tarefa), rodada.numero, resultado.parecer)
          } else {
            execucao.estado = 'falhou'
            falhas[i] = { revisor: revisor.nome, mensagem: codigoErro(resultado.erro) }
            rodada.falhas = [...falhasAntes, ...falhas.filter((f) => f !== undefined)]
          }
          await this.notificar(tarefa)
        })
      }

      const chamar = async (): Promise<ParecerRevisor> =>
        protegerParecer(
          await revisor.revisar(entrada, {
            pastaProjeto: this.portas.pastaProjeto,
            ...(this.portas.sinal ? { sinal: this.portas.sinal } : {})
          })
        )
      return chamar().then(
        (parecer) => finalizar({ parecer }),
        (erro: unknown) => finalizar({ erro })
      )
    })
    publicar(() => this.notificar(tarefa))

    await Promise.all(chamadas)
    await fila

    // Se a sessão foi encerrada enquanto os Revisores rodavam, descarta tudo.
    this.verificarAtivo()
    if (erroCallback) throw erroCallback.causa
  }

  /**
   * Chamada depois que todos os Revisores obrigatórios do passo terminaram. Só age com
   * exatamente uma falha pendente e se a reserva ainda não foi usada nesta Rodada.
   * Sem chance de Acordo (diff incompleto ou projeto alterado), a reserva não é chamada.
   * Devolve `true` quando o projeto mudou e a Rodada deve ser invalidada.
   */
  private async cobrirComReserva(
    tarefa: Tarefa,
    rodada: Rodada,
    diff: DiffCalculado,
    agentsMd: string | undefined,
    vereditosMd: string | undefined
  ): Promise<boolean> {
    const { revisorReserva: reserva, revisorPrincipal, revisorSecundario } = this.portas
    if (!reserva || reserva.nome === revisorPrincipal.nome || reserva.nome === revisorSecundario.nome) return false
    if (rodada.execucoes?.some((e) => e.revisor === reserva.nome)) return false
    const [falha, outra] = falhasPendentes(rodada)
    if (!falha || outra || falha.revisor === 'cockpit') return false
    if (diff.incompleto) return false
    const idAtual = await this.portas.obterIdentificacao()
    this.verificarAtivo()
    if (idAtual !== rodada.identificacao) return true

    await this.executarRevisores([reserva], tarefa, rodada, diff, agentsMd, vereditosMd)
    if (rodada.execucoes?.some((e) => e.revisor === reserva.nome && e.estado === 'concluida')) {
      falha.substituidaPor = reserva.nome
      tarefa.atualizadaEm = this.agora().toISOString()
      await this.notificar(tarefa)
    }
    return false
  }

  /** Erro inesperado: sem Acordo, mas a Tarefa aceita uma nova Rodada. */
  private async falharRevisao(tarefa: Tarefa, rodada: Rodada, erro: unknown): Promise<RespostaRevisao> {
    this.verificarAtivo()
    if (tarefa.estado === 'encerrada') return respostaEncerrada(tarefa)
    rodada.status = 'falhou'
    const mensagem = `Falha ao concluir a revisão: ${codigoErro(erro)}`
    rodada.falhas.push({ revisor: 'cockpit', mensagem })
    tarefa.estado = 'erro_revisor'
    tarefa.identificacaoAcordo = undefined
    tarefa.atualizadaEm = this.agora().toISOString()
    await this.notificar(tarefa)
    return { tarefa: clonarTarefa(tarefa), textoConstrutor: mensagem + '. Sem Acordo. Consulte o humano.' }
  }

  private async invalidarRodada(tarefa: Tarefa, rodada: Rodada): Promise<RespostaRevisao> {
    rodada.status = 'invalidada'
    tarefa.estado = 'em_andamento'
    tarefa.identificacaoAcordo = undefined
    tarefa.atualizadaEm = this.agora().toISOString()
    await this.notificar(tarefa)
    return {
      tarefa: clonarTarefa(tarefa),
      textoConstrutor: 'O repositório mudou durante a revisão; nada foi aprovado. Chame `pedir_revisao` de novo.'
    }
  }

  private async esperarVeredito(
    tarefa: Tarefa,
    rodada: Rodada,
    base: { identificacao: string; identificacaoCodigo?: string },
    leituraRegistro: Promise<string | undefined>
  ): Promise<RespostaRevisao> {
    // Inicia a espera antes de notificar, evitando corrida se o consumidor responder no próprio callback.
    const promessaVeredito = this.portas.aguardarVeredito(clonarTarefa(tarefa))
    const [resolucao, , registroNoInicio] = await Promise.all([promessaVeredito, this.notificar(tarefa), leituraRegistro.then((t) => t ?? '')])
    const { registroEsperado, registroAnterior, ...veredito } = resolucao
    this.verificarAtivo()
    // O humano pode encerrar a Tarefa enquanto ela ainda está em Impasse.
    if ((tarefa.estado as EstadoTarefa) === 'encerrada') return respostaEncerrada(tarefa)
    tarefa.veredito = veredito
    rodada.veredito = veredito
    if (veredito.tipo !== 'aprovar') {
      tarefa.estado = 'em_andamento'
      tarefa.atualizadaEm = this.agora().toISOString()
      await this.notificar(tarefa)
      return {
        tarefa: clonarTarefa(tarefa),
        textoConstrutor: [
          'Veredito do humano (diretriz incontestável): EXIGE MUDANÇAS. O código atual NÃO está aprovado.',
          '',
          veredito.decisao,
          '',
          'Faça as mudanças, rode os testes e chame `pedir_revisao` de novo. Não faça commit antes de um Acordo.'
        ].join('\n')
      }
    }
    // Só a escrita local do próprio Veredito pode diferir da captura inicial.
    const depois = await this.portas.obterDiff()
    const mesmoCodigo = base.identificacaoCodigo !== undefined
      ? depois.identificacaoCodigo === base.identificacaoCodigo
      : depois.identificacao === base.identificacao
    const registroConfere = (registroAnterior === undefined || registroAnterior === registroNoInicio) &&
      (registroEsperado === undefined || await this.portas.lerRegistroVereditos() === registroEsperado)
    this.verificarAtivo()
    if ((tarefa.estado as EstadoTarefa) === 'encerrada') return respostaEncerrada(tarefa)
    if (!mesmoCodigo || depois.incompleto || !registroConfere) {
      const resposta = await this.invalidarRodada(tarefa, rodada)
      resposta.textoConstrutor = `Veredito registrado: ${veredito.decisao}\n${resposta.textoConstrutor}`
      return resposta
    }
    tarefa.identificacaoAcordo = depois.identificacao
    tarefa.estado = 'acordo'
    tarefa.atualizadaEm = this.agora().toISOString()
    await this.notificar(tarefa)

    return {
      tarefa: clonarTarefa(tarefa),
      textoConstrutor: [
        'Veredito do humano registrado em docs/vereditos.md (diretriz incontestável): APROVA O CÓDIGO ATUAL.',
        '',
        veredito.decisao,
        '',
        'Siga integralmente este Veredito.'
      ].join('\n')
    }
  }

  async pedirRevisao(pedido: PedidoRevisao): Promise<RespostaRevisao> {
    const anteriores = new Set(this.tarefaAtiva?.rodadas)
    const resposta = await this.conduzirRevisao(pedido)
    const rodada = this.tarefaAtiva?.rodadas.at(-1)
    if (!rodada || anteriores.has(rodada)) return resposta

    // Toda resposta ao Construtor declara a substituição, qualquer que seja o desfecho.
    const avisos = rodada.falhas
      .filter((f) => f.substituidaPor)
      .map(
        (f) =>
          `Substituição de Revisor na Rodada ${rodada.numero}: ${f.revisor} falhou (${f.mensagem}) e a reserva ${f.substituidaPor}, habilitada pelo humano, emitiu o Parecer no lugar.`
      )
    if (rodada.tituloPedido && this.tarefaAtiva!.estado !== 'acordo') {
      avisos.push(
        `A Tarefa "${this.tarefaAtiva!.titulo}" segue aberta, sem Acordo, e esta foi a Rodada ${rodada.numero} dela. Se o pedido novo for outra Tarefa, peça ao humano para encerrar a anterior no Cockpit.`
      )
    }
    if (avisos.length === 0) return resposta
    return { ...resposta, textoConstrutor: [resposta.textoConstrutor, '', ...avisos].join('\n') }
  }

  private async conduzirRevisao(pedido: PedidoRevisao): Promise<RespostaRevisao> {
    this.verificarAtivo()
    if (this.revisaoEmCurso) {
      throw new Error('Já existe uma Rodada de revisão ou Impasse aguardando conclusão.')
    }
    this.revisaoEmCurso = true
    let emCurso: { tarefa: Tarefa; rodada: Rodada } | undefined

    try {
      const captura = await this.portas.obterDiff()
      const diff = { ...captura, motivosIncompleto: [...captura.motivosIncompleto] }
      const proteger = (valor: string): string => {
        const seguro = sanitizarTexto(valor)
        if (seguro.redigido) {
          diff.incompleto = true
          if (!diff.motivosIncompleto.includes(MOTIVO_DADOS_SENSIVEIS)) {
            diff.motivosIncompleto.push(MOTIVO_DADOS_SENSIVEIS)
          }
        }
        return seguro.texto
      }
      diff.texto = proteger(diff.texto)
      diff.arquivos = diff.arquivos.map(proteger)
      diff.motivosIncompleto = diff.motivosIncompleto.map(proteger)
      const titulo = proteger(pedido.tarefa)
      this.verificarAtivo()

      const recusa = diff.vazio
        ? 'Nenhuma mudança encontrada no repositório (`git diff` vazio). Produza a alteração antes de chamar `pedir_revisao`.'
        : pedido.exigirIndice && diff.indiceVazio
          ? 'Nenhuma Rodada foi iniciada: o índice está vazio e o commit seria recusado mesmo com Acordo. Prepare com `git add` os arquivos desta Tarefa e chame `pedir_revisao` de novo.'
          : undefined
      if (recusa) {
        const existente = this.tarefaAtiva ?? {
          id: this.gerarId(),
          titulo,
          critica: pedido.tarefaCritica === true,
          estado: 'em_andamento' as const,
          rodadas: [],
          criadaEm: this.agora().toISOString(),
          atualizadaEm: this.agora().toISOString()
        }
        return { tarefa: clonarTarefa(existente), textoConstrutor: recusa }
      }

      const agoraIso = this.agora().toISOString()
      // Mantém a mesma Tarefa enquanto não alcançar Acordo: trocar o texto do
      // título não reinicia o contador de Rodadas nem apaga Bloqueantes pendentes.
      const continuaMesma = this.tarefaAtiva && this.tarefaAtiva.estado !== 'acordo'

      const tarefa: Tarefa = continuaMesma
        ? this.tarefaAtiva!
        : {
            id: this.gerarId(),
            titulo,
            critica: pedido.tarefaCritica === true,
            estado: 'em_revisao',
            rodadas: [],
            criadaEm: agoraIso,
            atualizadaEm: agoraIso
          }

      if (pedido.tarefaCritica === true) tarefa.critica = true
      tarefa.estado = 'em_revisao'
      tarefa.identificacaoAcordo = undefined
      tarefa.atualizadaEm = agoraIso
      this.tarefaAtiva = tarefa

      const rodada: Rodada = {
        numero: tarefa.rodadas.length + 1,
        status: 'em_andamento',
        resumoMudanca: proteger(pedido.resumoMudanca),
        ...(titulo !== tarefa.titulo ? { tituloPedido: titulo } : {}),
        ...(pedido.argumentosConstrutor ? { argumentosConstrutor: proteger(pedido.argumentosConstrutor) } : {}),
        arquivosDiff: [...diff.arquivos],
        identificacao: diff.identificacao,
        ...(diff.identificacaoCodigo !== undefined ? { identificacaoCodigo: diff.identificacaoCodigo } : {}),
        diffRevisado: diff.texto,
        diffIncompleto: diff.incompleto,
        motivosIncompleto: [...diff.motivosIncompleto],
        pareceres: [],
        falhas: [],
        criadaEm: agoraIso
      }
      emCurso = { tarefa, rodada }
      tarefa.rodadas.push(rodada)
      await this.notificar(tarefa)

      let agentsMd: string | undefined
      let vereditosMd: string | undefined
      let registroNoInicio = ''
      try {
        agentsMd = proteger((await this.portas.lerAgentsMd()) ?? '')
      } catch (erro) {
        this.verificarAtivo()
        rodada.falhas.push({ revisor: 'cockpit', mensagem: `Falha ao ler AGENTS.md: ${codigoErro(erro)}` })
      }
      try {
        vereditosMd = proteger((await this.portas.lerVereditos()) ?? '')
      } catch (erro) {
        this.verificarAtivo()
        rodada.falhas.push({ revisor: 'cockpit', mensagem: `Falha ao ler os Vereditos anteriores: ${codigoErro(erro)}` })
      }
      try {
        this.documentos = proteger((await this.portas.lerDocumentos?.()) ?? '')
      } catch (erro) {
        this.verificarAtivo()
        rodada.falhas.push({ revisor: 'cockpit', mensagem: `Falha ao ler ADRs e GLOSSARY: ${codigoErro(erro)}` })
      }
      try {
        registroNoInicio = (await this.portas.lerRegistroVereditos()) ?? ''
      } catch (erro) {
        this.verificarAtivo()
        rodada.falhas.push({ revisor: 'cockpit', mensagem: `Falha ao ler docs/vereditos.md: ${codigoErro(erro)}` })
      }
      this.verificarAtivo()

      rodada.diffIncompleto = diff.incompleto
      rodada.motivosIncompleto = [...diff.motivosIncompleto]
      if (rodada.falhas.length > 0) {
        rodada.status = 'falhou'
        tarefa.estado = 'erro_revisor'
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const detalhes = rodada.falhas.map((f) => `- ${f.revisor}: ${f.mensagem}`).join('\n')
        return {
          tarefa: clonarTarefa(tarefa),
          textoConstrutor: [
            `Atenção: não foi possível iniciar a Rodada ${rodada.numero} por falha de leitura do contexto:`,
            detalhes,
            'Pare e peça confirmação explícita do humano no Cockpit antes de prosseguir.'
          ].join('\n')
        }
      }

      const revisoresIniciais = tarefa.critica
        ? [this.portas.revisorPrincipal, this.portas.revisorSecundario]
        : [this.portas.revisorPrincipal]

      await this.executarRevisores(revisoresIniciais, tarefa, rodada, diff, agentsMd, vereditosMd)
      this.verificarAtivo()
      if (await this.cobrirComReserva(tarefa, rodada, diff, agentsMd, vereditosMd)) {
        return this.invalidarRodada(tarefa, rodada)
      }
      this.verificarAtivo()

      if (falhasPendentes(rodada).length > 0) {
        rodada.status = 'falhou'
        tarefa.estado = 'erro_revisor'
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const detalhes = detalharFalhas(rodada.falhas)
        return {
          tarefa: clonarTarefa(tarefa),
          textoConstrutor: [
            `Atenção: não foi possível concluir a Rodada ${rodada.numero} porque um ou mais Revisores falharam:`,
            detalhes,
            'Nunca prossiga nem faça commit ignorando uma falha de Revisor. Pare e peça confirmação explícita do humano no Cockpit.'
          ].join('\n')
        }
      }

      // Revalidação antes de Acordo, nova Rodada ou Impasse.
      const idAtual = await this.portas.obterIdentificacao()
      this.verificarAtivo()
      if (idAtual !== rodada.identificacao) {
        return this.invalidarRodada(tarefa, rodada)
      }

      const achados = formatarAchados(rodada.pareceres)
      const temBloqueante = rodada.pareceres.some((p) => !p.semBloqueantes || p.bloqueantes.length > 0)

      // Nunca declara Acordo automático (nem avança para Impasse sem aviso) se o diff está incompleto.
      if (diff.incompleto) {
        rodada.status = 'falhou'
        tarefa.estado = 'erro_revisor'
        tarefa.atualizadaEm = this.agora().toISOString()
        const motivos = diff.motivosIncompleto.join('; ') || 'conteúdo omitido ou truncado'
        rodada.aceitavel = !temBloqueante && !diff.naoConferivel
        rodada.falhas.push({
          revisor: 'cockpit',
          mensagem: `Diff incompleto (${motivos}). Confirmação do humano necessária antes do Acordo.`
        })
        await this.notificar(tarefa)
        const extras = temBloqueante
          ? ['', 'Bloqueantes já apontados na parte revisada:', ...achados.bloqueantes.map((b, i) => `${i + 1}. ${b}`)]
          : []
        return {
          tarefa: clonarTarefa(tarefa),
          textoConstrutor: [
            `Atenção: o diff enviado aos Revisores está incompleto (${motivos}).`,
            'O Cockpit não declara Acordo sobre revisão parcial. Pare e peça confirmação explícita do humano antes de prosseguir ou fazer commit.',
            ...(rodada.aceitavel ? ['O humano pode aceitar o diff incompleto no Cockpit; só então `verificar_commit` responde OK.'] : []),
            ...extras
          ].join('\n')
        }
      }

      if (!temBloqueante) {
        rodada.status = 'concluida'
        tarefa.estado = 'acordo'
        tarefa.identificacaoAcordo = rodada.identificacao
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const linhas = [`Acordo alcançado na Rodada ${rodada.numero}! Nenhum Revisor apontou Bloqueantes.`]
        if (achados.sugestoes.length > 0) {
          linhas.push('', 'Sugestões (não impedem o Acordo):', ...achados.sugestoes.map((s) => `- ${s}`))
        }
        linhas.push(
          '',
          'Antes de fazer commit, chame `verificar_commit` para confirmar que o repositório não mudou após o Acordo (o Cockpit não intercepta commits feitos fora deste fluxo — ADR 0002).'
        )
        return { tarefa: clonarTarefa(tarefa), textoConstrutor: linhas.join('\n') }
      }

      // Conta apenas Rodadas concluídas (todos os pareceres obrigatórios e sem falhas) depois do último Veredito.
      const inicioContagem = tarefa.rodadas.findLastIndex((r) => r.veredito) + 1
      const rodadasConcluidas = 1 + tarefa.rodadas.slice(inicioContagem).filter(
        (r) => r.status === 'concluida' && !r.diffIncompleto && falhasPendentes(r).length === 0
      ).length

      if (rodadasConcluidas < this.limiteRodadas) {
        rodada.status = 'concluida'
        tarefa.estado = 'em_andamento'
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const linhas = [
          `Rodada ${rodada.numero} concluída sem Acordo (${rodadasConcluidas}/${this.limiteRodadas} concluídas). Corrija os Bloqueantes abaixo, rode os testes e chame \`pedir_revisao\` para a próxima Rodada:`,
          '',
          'Bloqueantes:',
          ...achados.bloqueantes.map((b, i) => `${i + 1}. ${b}`)
        ]
        if (achados.sugestoes.length > 0) {
          linhas.push('', 'Sugestões (não impedem o Acordo):', ...achados.sugestoes.map((s) => `- ${s}`))
        }
        return { tarefa: clonarTarefa(tarefa), textoConstrutor: linhas.join('\n') }
      }

      // Impasse: garante participação do segundo Revisor (Codex) se ainda não atuou nesta Rodada.
      // Se ele já falhou e foi coberto pela reserva, não é chamado de novo.
      const nomeSecundario = this.portas.revisorSecundario.nome
      const jaTemSecundario =
        rodada.pareceres.some((p) => p.revisor === nomeSecundario) ||
        rodada.falhas.some((f) => f.revisor === nomeSecundario && f.substituidaPor)
      if (!jaTemSecundario) {
        this.verificarAtivo()
        await this.executarRevisores(
          [this.portas.revisorSecundario],
          tarefa,
          rodada,
          diff,
          agentsMd,
          vereditosMd
        )
        this.verificarAtivo()
        if (await this.cobrirComReserva(tarefa, rodada, diff, agentsMd, vereditosMd)) {
          return this.invalidarRodada(tarefa, rodada)
        }
        this.verificarAtivo()
        if (falhasPendentes(rodada).length > 0) {
          rodada.status = 'falhou'
          tarefa.estado = 'erro_revisor'
          tarefa.atualizadaEm = this.agora().toISOString()
          await this.notificar(tarefa)
          const detalhes = detalharFalhas(rodada.falhas)
          return {
            tarefa: clonarTarefa(tarefa),
            textoConstrutor: [
              `Atenção: a Tarefa chegou ao limite de ${this.limiteRodadas} Rodadas, mas o Revisor secundário falhou ao analisar o Impasse:`,
              detalhes,
              'Pare e peça confirmação explícita do humano no Cockpit.'
            ].join('\n')
          }
        }
        const idAposSec = await this.portas.obterIdentificacao()
        this.verificarAtivo()
        if (idAposSec !== rodada.identificacao) {
          return this.invalidarRodada(tarefa, rodada)
        }
      }

      rodada.status = 'concluida'
      tarefa.estado = 'impasse'
      tarefa.atualizadaEm = this.agora().toISOString()
      return await this.esperarVeredito(tarefa, rodada, diff, Promise.resolve(registroNoInicio))
    } catch (erro) {
      this.verificarAtivo()
      if (!emCurso) throw erro
      return await this.falharRevisao(emCurso.tarefa, emCurso.rodada, erro)
    } finally {
      this.revisaoEmCurso = false
    }
  }
}
