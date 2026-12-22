import type { NomeRevisor, ParecerRevisor, RevisorPort } from './revisor'

export type EstadoTarefa = 'em_andamento' | 'em_revisao' | 'acordo' | 'impasse' | 'erro_revisor'

export interface FalhaRevisor {
  revisor: NomeRevisor
  mensagem: string
}

export interface Veredito {
  decisao: string
  emitidoEm: string
}

export interface Rodada {
  numero: number
  resumoMudanca: string
  argumentosConstrutor?: string
  arquivosDiff: string[]
  diffTruncado: boolean
  pareceres: ParecerRevisor[]
  falhas: FalhaRevisor[]
  criadaEm: string
}

export interface Tarefa {
  id: string
  titulo: string
  critica: boolean
  estado: EstadoTarefa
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
}

export interface DiffCalculado {
  texto: string
  vazio: boolean
  truncado: boolean
  arquivos: string[]
  arquivosOmitidos?: string[]
}

export interface RespostaRevisao {
  tarefa: Tarefa
  textoConstrutor: string
}

export interface PortasOrquestrador {
  revisorPrincipal: RevisorPort
  revisorSecundario: RevisorPort
  pastaProjeto: string
  limiteRodadas?: number
  obterDiff(): Promise<DiffCalculado>
  lerAgentsMd(): Promise<string | undefined>
  lerVereditosMd(): Promise<string | undefined>
  gravarVeredito(tarefa: Tarefa, veredito: Veredito): Promise<void>
  aguardarVeredito(tarefa: Tarefa): Promise<Veredito>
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
      pareceres: r.pareceres.map((p) => ({
        ...p,
        bloqueantes: p.bloqueantes.map((b) => ({ ...b })),
        sugestoes: p.sugestoes.map((s) => ({ ...s })),
        ...(p.uso ? { uso: { ...p.uso } } : {})
      })),
      falhas: r.falhas.map((f) => ({ ...f }))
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

/**
 * Núcleo puro da máquina de estados das Rodadas:
 * Tarefa → Rodada 1 → (Acordo | Rodada 2) → (Acordo | Impasse) → Veredito → Acordo.
 *
 * Nunca declara Acordo em falha de Revisor, diff vazio ou diff truncado.
 */
export class OrquestradorRodadas {
  private readonly limiteRodadas: number
  private readonly gerarId: () => string
  private readonly agora: () => Date
  private tarefaAtiva: Tarefa | undefined
  private revisaoEmCurso = false
  private contadorId = 0

  constructor(private readonly portas: PortasOrquestrador) {
    this.limiteRodadas = portas.limiteRodadas ?? 2
    this.gerarId = portas.gerarId ?? (() => `tarefa-${++this.contadorId}-${Date.now()}`)
    this.agora = portas.agora ?? (() => new Date())
  }

  obterTarefaAtiva(): Tarefa | undefined {
    return this.tarefaAtiva ? clonarTarefa(this.tarefaAtiva) : undefined
  }

  private async notificar(tarefa: Tarefa): Promise<void> {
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
    const entrada = {
      tarefa: tarefa.titulo,
      resumoMudanca: rodada.resumoMudanca,
      diff: diff.texto,
      diffTruncado: diff.truncado,
      ...(agentsMd ? { agentsMd } : {}),
      ...(vereditosMd ? { vereditosMd } : {}),
      ...(rodada.argumentosConstrutor ? { argumentosConstrutor: rodada.argumentosConstrutor } : {}),
      rodada: rodada.numero
    }

    const resultados = await Promise.allSettled(
      revisores.map((r) => r.revisar(entrada, { pastaProjeto: this.portas.pastaProjeto }))
    )

    for (let i = 0; i < resultados.length; i++) {
      const res = resultados[i]!
      const revisor = revisores[i]!
      if (res.status === 'fulfilled') {
        rodada.pareceres.push(res.value)
        await this.portas.aoRegistrarParecer?.(clonarTarefa(tarefa), rodada.numero, res.value)
      } else {
        const msg = res.reason instanceof Error ? res.reason.message : String(res.reason)
        rodada.falhas.push({ revisor: revisor.nome, mensagem: msg })
      }
    }
  }

  async pedirRevisao(pedido: PedidoRevisao): Promise<RespostaRevisao> {
    if (this.revisaoEmCurso) {
      throw new Error('Já existe uma Rodada de revisão ou Impasse aguardando conclusão.')
    }
    this.revisaoEmCurso = true

    try {
      const diff = await this.portas.obterDiff()
      if (diff.vazio) {
        const existente = this.tarefaAtiva ?? {
          id: this.gerarId(),
          titulo: pedido.tarefa,
          critica: pedido.tarefaCritica === true,
          estado: 'em_andamento' as const,
          rodadas: [],
          criadaEm: this.agora().toISOString(),
          atualizadaEm: this.agora().toISOString()
        }
        return {
          tarefa: clonarTarefa(existente),
          textoConstrutor:
            'Nenhuma mudança encontrada no repositório (`git diff` vazio). Produza a alteração antes de chamar `pedir_revisao`.'
        }
      }

      const agoraIso = this.agora().toISOString()
      // Mantém a mesma Tarefa enquanto não alcançar Acordo: trocar o texto do
      // título não reinicia o contador de Rodadas nem apaga Bloqueantes pendentes.
      const continuaMesma = this.tarefaAtiva && this.tarefaAtiva.estado !== 'acordo'

      const tarefa: Tarefa = continuaMesma
        ? this.tarefaAtiva!
        : {
            id: this.gerarId(),
            titulo: pedido.tarefa,
            critica: pedido.tarefaCritica === true,
            estado: 'em_revisao',
            rodadas: [],
            criadaEm: agoraIso,
            atualizadaEm: agoraIso
          }

      if (pedido.tarefaCritica === true) tarefa.critica = true
      tarefa.estado = 'em_revisao'
      tarefa.atualizadaEm = agoraIso
      this.tarefaAtiva = tarefa

      const rodada: Rodada = {
        numero: tarefa.rodadas.length + 1,
        resumoMudanca: pedido.resumoMudanca,
        ...(pedido.argumentosConstrutor ? { argumentosConstrutor: pedido.argumentosConstrutor } : {}),
        arquivosDiff: [...diff.arquivos],
        diffTruncado: diff.truncado,
        pareceres: [],
        falhas: [],
        criadaEm: agoraIso
      }
      tarefa.rodadas.push(rodada)
      await this.notificar(tarefa)

      const [agentsMd, vereditosMd] = await Promise.all([
        this.portas.lerAgentsMd(),
        this.portas.lerVereditosMd()
      ])

      const revisoresIniciais = tarefa.critica
        ? [this.portas.revisorPrincipal, this.portas.revisorSecundario]
        : [this.portas.revisorPrincipal]

      await this.executarRevisores(revisoresIniciais, tarefa, rodada, diff, agentsMd, vereditosMd)

      if (rodada.falhas.length > 0) {
        tarefa.estado = 'erro_revisor'
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const detalhes = rodada.falhas.map((f) => `- ${f.revisor}: ${f.mensagem}`).join('\n')
        return {
          tarefa: clonarTarefa(tarefa),
          textoConstrutor: [
            `Atenção: não foi possível concluir a Rodada ${rodada.numero} porque um ou mais Revisores falharam:`,
            detalhes,
            'Nunca prossiga nem faça commit ignorando uma falha de Revisor. Pare e peça confirmação explícita do humano no Cockpit.'
          ].join('\n')
        }
      }

      const achados = formatarAchados(rodada.pareceres)
      const temBloqueante = rodada.pareceres.some((p) => !p.semBloqueantes || p.bloqueantes.length > 0)

      // Nunca declara Acordo automático (nem avança para Impasse sem aviso) se o diff foi truncado.
      if (diff.truncado) {
        tarefa.estado = 'erro_revisor'
        tarefa.atualizadaEm = this.agora().toISOString()
        const omitidos = diff.arquivosOmitidos?.length
          ? ` Arquivos omitidos: ${diff.arquivosOmitidos.join(', ')}.`
          : ''
        rodada.falhas.push({
          revisor: this.portas.revisorPrincipal.nome,
          mensagem: `Diff truncado ou incompleto.${omitidos} Confirmação do humano necessária antes do Acordo.`
        })
        await this.notificar(tarefa)
        const extras = temBloqueante
          ? ['', 'Bloqueantes já apontados na parte revisada:', ...achados.bloqueantes.map((b, i) => `${i + 1}. ${b}`)]
          : []
        return {
          tarefa: clonarTarefa(tarefa),
          textoConstrutor: [
            `Atenção: o diff enviado aos Revisores estava truncado ou continha arquivos omitidos.${omitidos}`,
            'O Cockpit não declara Acordo sobre revisão parcial. Pare e peça confirmação explícita do humano antes de prosseguir ou fazer commit.',
            ...extras
          ].join('\n')
        }
      }

      if (!temBloqueante) {
        tarefa.estado = 'acordo'
        tarefa.atualizadaEm = this.agora().toISOString()
        await this.notificar(tarefa)
        const linhas = [`Acordo alcançado na Rodada ${rodada.numero}! Nenhum Revisor apontou Bloqueantes.`]
        if (achados.sugestoes.length > 0) {
          linhas.push('', 'Sugestões (não impedem o Acordo):', ...achados.sugestoes.map((s) => `- ${s}`))
        }
        linhas.push('', 'Você pode seguir para o commit conforme o fluxo do Cockpit.')
        return { tarefa: clonarTarefa(tarefa), textoConstrutor: linhas.join('\n') }
      }

      // Conta apenas Rodadas concluídas sem falhas de Revisor para o limite.
      const rodadasConcluidas = tarefa.rodadas.filter((r) => r.falhas.length === 0).length
      if (rodadasConcluidas < this.limiteRodadas) {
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
      const jaTemSecundario = rodada.pareceres.some((p) => p.revisor === this.portas.revisorSecundario.nome)
      if (!jaTemSecundario) {
        await this.executarRevisores(
          [this.portas.revisorSecundario],
          tarefa,
          rodada,
          diff,
          agentsMd,
          vereditosMd
        )
        if (rodada.falhas.length > 0) {
          tarefa.estado = 'erro_revisor'
          tarefa.atualizadaEm = this.agora().toISOString()
          await this.notificar(tarefa)
          const detalhes = rodada.falhas.map((f) => `- ${f.revisor}: ${f.mensagem}`).join('\n')
          return {
            tarefa: clonarTarefa(tarefa),
            textoConstrutor: [
              `Atenção: a Tarefa chegou ao limite de ${this.limiteRodadas} Rodadas, mas o Revisor secundário falhou ao analisar o Impasse:`,
              detalhes,
              'Pare e peça confirmação explícita do humano no Cockpit.'
            ].join('\n')
          }
        }
      }

      tarefa.estado = 'impasse'
      tarefa.atualizadaEm = this.agora().toISOString()
      // Inicia a espera antes de notificar, evitando corrida se o consumidor responder no próprio callback.
      const promessaVeredito = this.portas.aguardarVeredito(clonarTarefa(tarefa))
      await this.notificar(tarefa)

      const veredito = await promessaVeredito
      await this.portas.gravarVeredito(clonarTarefa(tarefa), veredito)
      tarefa.veredito = veredito
      tarefa.estado = 'acordo'
      tarefa.atualizadaEm = this.agora().toISOString()
      await this.notificar(tarefa)

      return {
        tarefa: clonarTarefa(tarefa),
        textoConstrutor: [
          `Veredito do humano registrado em docs/vereditos.md (diretriz incontestável):`,
          '',
          veredito.decisao,
          '',
          'Siga integralmente este Veredito.'
        ].join('\n')
      }
    } finally {
      this.revisaoEmCurso = false
    }
  }
}
