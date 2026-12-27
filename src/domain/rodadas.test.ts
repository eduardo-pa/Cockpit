import { describe, expect, it, vi } from 'vitest'
import type { ParecerRevisor, RevisorPort } from './revisor'
import {
  ErroSessaoEncerrada,
  OrquestradorRodadas,
  type DiffCalculado,
  type PortasOrquestrador,
  type Tarefa,
  type TipoVeredito,
  type Veredito
} from './rodadas'

const diffValido: DiffCalculado = {
  texto: 'diff --git a/a.ts b/a.ts\n+ok',
  vazio: false,
  incompleto: false,
  motivosIncompleto: [],
  arquivos: ['a.ts'],
  identificacao: 'hash-1'
}

const parecerOk = (revisor: 'agy' | 'codex', sugestoes: ParecerRevisor['sugestoes'] = []): ParecerRevisor => ({
  revisor,
  semBloqueantes: true,
  resumo: 'Sem problemas impeditivos.',
  bloqueantes: [],
  sugestoes
})

const parecerBloqueante = (revisor: 'agy' | 'codex', titulo: string): ParecerRevisor => ({
  revisor,
  semBloqueantes: false,
  resumo: 'Encontrados Bloqueantes.',
  bloqueantes: [{ titulo, detalhe: 'Detalhe do problema', arquivo: 'a.ts', linha: 10 }],
  sugestoes: []
})

function criarPortas(overrides: Partial<PortasOrquestrador> = {}): {
  portas: PortasOrquestrador
  principal: RevisorPort
  secundario: RevisorPort
} {
  const principal: RevisorPort = { nome: 'agy', revisar: vi.fn(async () => parecerOk('agy')) }
  const secundario: RevisorPort = { nome: 'codex', revisar: vi.fn(async () => parecerOk('codex')) }
  const portas: PortasOrquestrador = {
    revisorPrincipal: principal,
    revisorSecundario: secundario,
    pastaProjeto: 'E:\\GQD',
    obterDiff: vi.fn(async () => diffValido),
    obterIdentificacao: vi.fn(async () => 'hash-1'),
    lerAgentsMd: vi.fn(async () => 'AGENTS'),
    lerVereditos: vi.fn(async () => undefined),
    lerRegistroVereditos: vi.fn(async () => undefined),
    aguardarVeredito: vi.fn(async () => ({ tipo: 'aprovar' as const, decisao: 'Seguir abordagem A', emitidoEm: '2026-12-22T03:00:00Z' })),
    ...overrides
  }
  return { portas, principal, secundario }
}

function adiado<T>() {
  let resolver!: (valor: T) => void
  let rejeitar!: (erro: unknown) => void
  const promessa = new Promise<T>((res, rej) => {
    resolver = res
    rejeitar = rej
  })
  return { promessa, resolver, rejeitar }
}

describe('progresso dos Revisores em tempo real', () => {
  function preparar(overrides: Partial<PortasOrquestrador> = {}) {
    const agy = adiado<ParecerRevisor>()
    const codex = adiado<ParecerRevisor>()
    const snapshots: Tarefa[] = []
    let segundo = 0
    const criadas = criarPortas({
      agora: () => new Date(Date.UTC(2026, 0, 1, 0, 0, segundo++)),
      aoAtualizar: (t) => {
        snapshots.push(t)
      },
      aoRegistrarParecer: vi.fn(),
      ...overrides
    })
    vi.mocked(criadas.principal.revisar).mockReturnValue(agy.promessa)
    vi.mocked(criadas.secundario.revisar).mockReturnValue(codex.promessa)
    const ultima = () => snapshots.at(-1)?.rodadas.at(-1)
    const estados = () => ultima()?.execucoes?.map((e) => e.estado)
    return { ...criadas, agy, codex, snapshots, ultima, estados }
  }
  const pedido = { tarefa: 'T', resumoMudanca: 'R', tarefaCritica: true }

  it('publica cada Parecer ao finalizar, em ordem determinística e sem Acordo parcial', async () => {
    const c = preparar()
    const promessa = new OrquestradorRodadas(c.portas).pedirRevisao(pedido)

    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'revisando']))
    const inicial = c.snapshots.at(-1)!

    c.codex.resolver(parecerOk('codex'))
    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'concluida']))
    const parcial = c.snapshots.at(-1)!
    expect(parcial.estado).toBe('em_revisao')
    expect(parcial.identificacaoAcordo).toBeUndefined()
    expect(c.ultima()?.pareceres.map((p) => p.revisor)).toEqual(['codex'])
    expect(c.portas.aoRegistrarParecer).toHaveBeenCalledTimes(1)

    c.agy.resolver(parecerOk('agy'))
    const res = await promessa
    const rodada = res.tarefa.rodadas[0]!
    expect(res.tarefa.estado).toBe('acordo')
    expect(rodada.pareceres.map((p) => p.revisor)).toEqual(['agy', 'codex'])
    expect(c.portas.aoRegistrarParecer).toHaveBeenCalledTimes(2)
    const [a, b] = rodada.execucoes!
    expect(a!.finalizadaEm! > b!.finalizadaEm!).toBe(true)
    expect(b!.finalizadaEm! > b!.iniciadaEm).toBe(true)
    // Snapshots antigos não mudam depois.
    expect(inicial.rodadas[0]?.execucoes?.map((e) => e.estado)).toEqual(['revisando', 'revisando'])
    expect(parcial.rodadas[0]?.pareceres).toHaveLength(1)
  })

  it('publica a falha sanitizada sem esperar o outro Revisor', async () => {
    const c = preparar()
    let resolvida = false
    const promessa = new OrquestradorRodadas(c.portas).pedirRevisao(pedido).finally(() => (resolvida = true))

    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'revisando']))
    c.codex.rejeitar(new Error('token=EXAMPLE_ERROR_VALUE'))
    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'falhou']))
    expect(c.ultima()?.falhas[0]?.revisor).toBe('codex')
    expect(JSON.stringify(c.snapshots)).not.toContain('EXAMPLE_ERROR_VALUE')
    expect(resolvida).toBe(false)

    c.agy.resolver(parecerOk('agy'))
    expect((await promessa).tarefa.estado).toBe('erro_revisor')
  })

  it('no cancelamento espera todos e não publica resultados posteriores', async () => {
    const controller = new AbortController()
    const c = preparar({ sinal: controller.signal })
    let resolvida = false
    const promessa = new OrquestradorRodadas(c.portas).pedirRevisao(pedido).finally(() => (resolvida = true))
    const rejeicao = expect(promessa).rejects.toThrow(ErroSessaoEncerrada)

    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'revisando']))
    c.codex.resolver(parecerOk('codex'))
    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'concluida']))
    const publicados = c.snapshots.length
    controller.abort()
    expect(resolvida).toBe(false)
    c.agy.resolver(parecerOk('agy'))

    await rejeicao
    expect(c.snapshots).toHaveLength(publicados)
    expect(c.portas.aoRegistrarParecer).toHaveBeenCalledTimes(1)
  })

  it('publica o progresso do Revisor secundário chamado no Impasse', async () => {
    const c = preparar({ limiteRodadas: 1 })
    const promessa = new OrquestradorRodadas(c.portas).pedirRevisao({ tarefa: 'T', resumoMudanca: 'R' })
    c.agy.resolver(parecerBloqueante('agy', 'P'))

    await vi.waitFor(() => expect(c.estados()).toEqual(['concluida', 'revisando']))
    expect(c.snapshots.at(-1)?.estado).toBe('em_revisao')
    expect(c.portas.aguardarVeredito).not.toHaveBeenCalled()

    c.codex.resolver(parecerBloqueante('codex', 'P2'))
    const res = await promessa
    expect(res.tarefa.rodadas[0]?.execucoes?.map((e) => e.estado)).toEqual(['concluida', 'concluida'])
    expect(c.portas.aoRegistrarParecer).toHaveBeenCalledTimes(2)
  })

  it('não engole falha de callback e ainda registra o outro Revisor', async () => {
    const registrar = vi.fn().mockRejectedValueOnce(new Error('Falha ao gravar consumo'))
    const c = preparar({ aoRegistrarParecer: registrar })
    let resolvida = false
    const promessa = new OrquestradorRodadas(c.portas).pedirRevisao(pedido).finally(() => (resolvida = true))

    await vi.waitFor(() => expect(c.estados()).toEqual(['revisando', 'revisando']))
    c.codex.resolver(parecerOk('codex'))
    await vi.waitFor(() => expect(registrar).toHaveBeenCalledTimes(1))
    expect(resolvida).toBe(false)
    c.agy.resolver(parecerOk('agy'))

    const res = await promessa
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(res.textoConstrutor).toContain('Falha ao gravar consumo')
    expect(res.tarefa.rodadas[0]?.pareceres).toHaveLength(2)
    expect(registrar).toHaveBeenCalledTimes(2)
  })
})

describe('OrquestradorRodadas', () => {
  it('alcança Acordo na 1ª Rodada, grava identificacaoAcordo e preserva Sugestões', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar).mockResolvedValueOnce(
      parecerOk('agy', [{ titulo: 'Clareza', detalhe: 'Simplificar expressão' }])
    )
    const orq = new OrquestradorRodadas(portas)
    const res = await orq.pedirRevisao({ tarefa: 'T1', resumoMudanca: 'Ajuste simples' })

    expect(res.tarefa.estado).toBe('acordo')
    expect(res.tarefa.identificacaoAcordo).toBe('hash-1')
    expect(res.tarefa.rodadas).toHaveLength(1)
    expect(res.tarefa.rodadas[0]?.status).toBe('concluida')
    expect(res.textoConstrutor).toContain('Acordo alcançado na Rodada 1')
    expect(res.textoConstrutor).toContain('verificar_commit')
    expect(res.textoConstrutor).toContain('Clareza')
    expect(secundario.revisar).not.toHaveBeenCalled()
  })

  it('alcança Acordo na 2ª Rodada após correção de Bloqueantes', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar)
      .mockResolvedValueOnce(parecerBloqueante('agy', 'Bug de nulo'))
      .mockResolvedValueOnce(parecerOk('agy'))
    const orq = new OrquestradorRodadas(portas)

    const r1 = await orq.pedirRevisao({ tarefa: 'T2', resumoMudanca: 'Primeira tentativa' })
    expect(r1.tarefa.estado).toBe('em_andamento')
    expect(r1.textoConstrutor).toContain('Bug de nulo')

    const r2 = await orq.pedirRevisao({ tarefa: 'T2', resumoMudanca: 'Corrigiu nulo' })
    expect(r2.tarefa.estado).toBe('acordo')
    expect(r2.tarefa.rodadas).toHaveLength(2)
    expect(secundario.revisar).not.toHaveBeenCalled()
  })

  it('entra em Impasse após limite de Rodadas, chama Codex e aplica Veredito já persistido', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar)
      .mockResolvedValueOnce(parecerBloqueante('agy', 'Problema 1'))
      .mockResolvedValueOnce(parecerBloqueante('agy', 'Problema 2'))
    vi.mocked(secundario.revisar).mockResolvedValueOnce(parecerBloqueante('codex', 'Segunda opinião'))
    const estados: string[] = []
    portas.aoAtualizar = (t) => {
      estados.push(t.estado)
    }

    const orq = new OrquestradorRodadas(portas)
    await orq.pedirRevisao({ tarefa: 'T3', resumoMudanca: 'R1' })
    const r2 = await orq.pedirRevisao({ tarefa: 'T3', resumoMudanca: 'R2' })

    expect(secundario.revisar).toHaveBeenCalledTimes(1)
    expect(estados).toContain('impasse')
    expect(r2.tarefa.estado).toBe('acordo')
    expect(r2.tarefa.veredito?.decisao).toBe('Seguir abordagem A')
    expect(r2.textoConstrutor).toContain('diretriz incontestável')
  })

  it('aciona ambos Revisores em toda Rodada quando a tarefa é Tarefa crítica', async () => {
    const { portas, principal, secundario } = criarPortas()
    const orq = new OrquestradorRodadas(portas)
    const r1 = await orq.pedirRevisao({ tarefa: 'Auth', resumoMudanca: 'Token', tarefaCritica: true })

    expect(r1.tarefa.critica).toBe(true)
    expect(r1.tarefa.estado).toBe('acordo')
    expect(principal.revisar).toHaveBeenCalledTimes(1)
    expect(secundario.revisar).toHaveBeenCalledTimes(1)
  })

  it('invalida Rodada quando o repositório muda durante a revisão (B01)', async () => {
    let hashAtual = 'hash-1'
    const { portas, principal } = criarPortas({
      obterIdentificacao: async () => hashAtual
    })
    vi.mocked(principal.revisar).mockImplementationOnce(async () => {
      hashAtual = 'hash-2'
      return parecerOk('agy')
    })

    const orq = new OrquestradorRodadas(portas)
    const res = await orq.pedirRevisao({ tarefa: 'T-race', resumoMudanca: 'R1' })
    expect(res.tarefa.estado).toBe('em_andamento')
    expect(res.tarefa.identificacaoAcordo).toBeUndefined()
    expect(res.tarefa.rodadas[0]?.status).toBe('invalidada')
    expect(res.textoConstrutor).toContain('mudou durante a revisão')
  })

  it('registra falha explícita ao ler AGENTS.md e não conta Rodada (B05)', async () => {
    const { portas, principal, secundario } = criarPortas({
      lerAgentsMd: vi.fn().mockRejectedValueOnce(Object.assign(new Error('sem permissão'), { code: 'EACCES' })).mockResolvedValue('AGENTS')
    })
    vi.mocked(principal.revisar)
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P1'))
      .mockResolvedValueOnce(parecerOk('agy'))

    const orq = new OrquestradorRodadas(portas)
    const rFalha = await orq.pedirRevisao({ tarefa: 'T-ctx', resumoMudanca: 'R0' })
    expect(rFalha.tarefa.estado).toBe('erro_revisor')
    expect(rFalha.tarefa.rodadas[0]?.status).toBe('falhou')
    expect(rFalha.tarefa.rodadas[0]?.falhas[0]).toMatchObject({ revisor: 'cockpit' })
    expect(principal.revisar).not.toHaveBeenCalled()

    const r1 = await orq.pedirRevisao({ tarefa: 'T-ctx', resumoMudanca: 'R1' })
    expect(r1.tarefa.estado).toBe('em_andamento')
    expect(secundario.revisar).not.toHaveBeenCalled()

    const r2 = await orq.pedirRevisao({ tarefa: 'T-ctx', resumoMudanca: 'R2' })
    expect(r2.tarefa.estado).toBe('acordo')
  })

  it('interrompe tudo quando AbortSignal dispara durante o principal (B06)', async () => {
    const controller = new AbortController()
    let resolvePrincipal: ((v: ParecerRevisor) => void) | undefined
    const estados: string[] = []
    const { portas, principal, secundario } = criarPortas({
      limiteRodadas: 1,
      sinal: controller.signal,
      aoAtualizar: (t) => {
        estados.push(t.estado)
      }
    })
    vi.mocked(principal.revisar).mockImplementationOnce(
      () => new Promise<ParecerRevisor>((r) => (resolvePrincipal = r))
    )

    const orq = new OrquestradorRodadas(portas)
    const promessa = orq.pedirRevisao({ tarefa: 'T-abort', resumoMudanca: 'R1' })
    controller.abort()
    resolvePrincipal?.(parecerBloqueante('agy', 'P1'))

    await expect(promessa).rejects.toThrow(ErroSessaoEncerrada)
    expect(secundario.revisar).not.toHaveBeenCalled()
    expect(estados).not.toContain('impasse')
  })

  it('não declara Acordo quando o diff está incompleto por binário ou vazio (B04/B02)', async () => {
    const vazio = criarPortas({
      obterDiff: vi.fn(async () => ({
        texto: '',
        vazio: true,
        incompleto: false,
        motivosIncompleto: [],
        arquivos: [],
        identificacao: 'v'
      }))
    })
    const rVazio = await new OrquestradorRodadas(vazio.portas).pedirRevisao({ tarefa: 'T5', resumoMudanca: 'R' })
    expect(rVazio.textoConstrutor).toContain('git diff` vazio')
    expect(vazio.principal.revisar).not.toHaveBeenCalled()

    const inc = criarPortas({
      obterDiff: vi.fn(async () => ({
        texto: '+a',
        vazio: false,
        incompleto: true,
        motivosIncompleto: ['1 binário(s) omitido(s): logo.bin'],
        arquivos: ['logo.bin'],
        arquivosOmitidos: ['logo.bin'],
        identificacao: 'hash-1'
      }))
    })
    const rInc = await new OrquestradorRodadas(inc.portas).pedirRevisao({ tarefa: 'T6', resumoMudanca: 'R' })
    expect(rInc.tarefa.estado).toBe('erro_revisor')
    expect(rInc.textoConstrutor).toContain('logo.bin')
  })

  it('mantém a mesma Tarefa ao trocar título enquanto há Bloqueantes pendentes', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar)
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P1'))
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P2'))
    vi.mocked(secundario.revisar).mockResolvedValueOnce(parecerBloqueante('codex', 'P3'))
    const orq = new OrquestradorRodadas(portas)

    const r1 = await orq.pedirRevisao({ tarefa: 'Título original', resumoMudanca: 'R1' })
    const r2 = await orq.pedirRevisao({ tarefa: 'Título alterado', resumoMudanca: 'R2' })

    expect(r2.tarefa.id).toBe(r1.tarefa.id)
    expect(r2.tarefa.titulo).toBe('Título original')
    expect(r2.tarefa.rodadas).toHaveLength(2)
    expect(secundario.revisar).toHaveBeenCalledTimes(1)
    // Os Revisores julgam o pedido atual, sem perder de vista a Tarefa que segue aberta.
    expect(vi.mocked(principal.revisar).mock.calls[0]![0].tarefa).toBe('Título original')
    for (const chamada of [vi.mocked(principal.revisar).mock.calls[1]!, vi.mocked(secundario.revisar).mock.calls[0]!]) {
      expect(chamada[0].tarefa).toBe('Pedido atual: Título alterado\nTarefa aberta, ainda sem Acordo: Título original')
    }
  })

  it('com outro título, avisa que a Tarefa anterior segue aberta só até o Acordo', async () => {
    const { portas, principal } = criarPortas()
    vi.mocked(principal.revisar)
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P1'))
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P2'))
    const orq = new OrquestradorRodadas({ ...portas, limiteRodadas: 3 })
    const r1 = await orq.pedirRevisao({ tarefa: 'Título original', resumoMudanca: 'R1' })
    const r2 = await orq.pedirRevisao({ tarefa: 'Título alterado', resumoMudanca: 'R2' })
    const r3 = await orq.pedirRevisao({ tarefa: 'Título alterado', resumoMudanca: 'R3' })
    expect(r1.textoConstrutor).not.toContain('segue aberta')
    expect(r2.textoConstrutor).toContain('A Tarefa "Título original" segue aberta')
    expect(r3.tarefa.estado).toBe('acordo')
    expect(r3.textoConstrutor).not.toContain('segue aberta')
  })

  it('não conta Rodada com falha de Revisor para o limite de Impasse', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(parecerBloqueante('agy', 'P1'))
      .mockResolvedValueOnce(parecerOk('agy'))
    const orq = new OrquestradorRodadas(portas)

    const falha = await orq.pedirRevisao({ tarefa: 'T-rec', resumoMudanca: 'R0' })
    expect(falha.tarefa.estado).toBe('erro_revisor')

    const c1 = await orq.pedirRevisao({ tarefa: 'T-rec', resumoMudanca: 'R1' })
    expect(c1.tarefa.estado).toBe('em_andamento')
    expect(secundario.revisar).not.toHaveBeenCalled()

    const c2 = await orq.pedirRevisao({ tarefa: 'T-rec', resumoMudanca: 'R2' })
    expect(c2.tarefa.estado).toBe('acordo')
  })

  it('bloqueia segunda chamada concorrente enquanto há Impasse pendente', async () => {
    let resolverVeredito: ((v: Veredito & { tipo: TipoVeredito }) => void) | undefined
    let avisarImpasse: (() => void) | undefined
    const emImpasse = new Promise<void>((resolve) => {
      avisarImpasse = resolve
    })
    const { portas, principal } = criarPortas({
      limiteRodadas: 1,
      aguardarVeredito: () =>
        new Promise<Veredito & { tipo: TipoVeredito }>((resolve) => {
          resolverVeredito = resolve
          avisarImpasse?.()
        })
    })
    vi.mocked(principal.revisar).mockResolvedValueOnce(parecerBloqueante('agy', 'P'))
    const orq = new OrquestradorRodadas(portas)

    const p1 = orq.pedirRevisao({ tarefa: 'T7', resumoMudanca: 'R' })
    await emImpasse
    await expect(orq.pedirRevisao({ tarefa: 'T7', resumoMudanca: 'R2' })).rejects.toThrow(/Já existe uma Rodada/)
    resolverVeredito?.({ tipo: 'aprovar' as const, decisao: 'Ok', emitidoEm: '2026-12-22T03:00:00Z' })
    const r1 = await p1
    expect(r1.tarefa.estado).toBe('acordo')
  })

  it('não conta Rodada incompleta ao decidir o Impasse', async () => {
    const { portas, principal } = criarPortas()
    vi.mocked(principal.revisar).mockResolvedValue(parecerBloqueante('agy', 'X'))
    vi.mocked(portas.obterDiff).mockResolvedValueOnce({ ...diffValido, incompleto: true })
    const orq = new OrquestradorRodadas(portas)
    const pedido = { tarefa: 'T', resumoMudanca: 'R' }
    expect((await orq.pedirRevisao(pedido)).tarefa.rodadas[0]?.status).toBe('falhou')
    expect((await orq.pedirRevisao(pedido)).tarefa.estado).toBe('em_andamento')
    expect(portas.aguardarVeredito).not.toHaveBeenCalled()
  })

  it('registra erro de revalidação e permite nova Rodada', async () => {
    const { portas } = criarPortas()
    vi.mocked(portas.obterIdentificacao).mockRejectedValueOnce(new Error('token=EXAMPLE_ERROR_VALUE'))
    const orq = new OrquestradorRodadas(portas)
    const pedido = { tarefa: 'T', resumoMudanca: 'R' }
    const r = await orq.pedirRevisao(pedido)
    expect(r.tarefa.estado).toBe('erro_revisor')
    expect(r.tarefa.rodadas[0]?.status).toBe('falhou')
    expect(JSON.stringify(r)).not.toContain('EXAMPLE_ERROR_VALUE')
    expect((await orq.pedirRevisao(pedido)).tarefa.estado).toBe('acordo')
  })

  it('protege o contexto, o Parecer e cada versão do histórico antes de notificar', async () => {
    const historico: string[] = []
    const { portas, principal } = criarPortas({
      aoAtualizar: (t) => { historico.push(JSON.stringify(t)) },
      lerAgentsMd: async () => 'token=EXAMPLE_AGENTS_VALUE\nAuthorization: Bearer EXAMPLE_TOKEN_VALUE',
      lerVereditos: async () => 'password: |\n  EXAMPLE_DOC_VALUE\n  EXAMPLE_DOC_SECOND_VALUE'
    })
    vi.mocked(principal.revisar).mockResolvedValueOnce({
      ...parecerBloqueante('agy', 'token=EXAMPLE_FINDING_VALUE'),
      resumo: 'password=EXAMPLE_RESPONSE_VALUE'
    })
    const res = await new OrquestradorRodadas(portas).pedirRevisao({
      tarefa: 'token=EXAMPLE_TITLE_VALUE',
      resumoMudanca: '{"password":"EXAMPLE_JSON_VALUE"}',
      argumentosConstrutor: 'token=EXAMPLE_ARG_VALUE'
    })
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(res.tarefa.rodadas[0]?.diffIncompleto).toBe(true)
    expect(principal.revisar).toHaveBeenCalledOnce()
    expect(JSON.stringify([historico, res, vi.mocked(principal.revisar).mock.calls])).not.toContain('EXAMPLE_')
  })

  it('retira o Acordo se a persistência da Tarefa falhar', async () => {
    const { portas } = criarPortas({
      aoAtualizar: (tarefa) => {
        if (tarefa.estado === 'acordo') throw new Error('Falha ao gravar')
      }
    })
    const orq = new OrquestradorRodadas(portas)
    const resposta = await orq.pedirRevisao({ tarefa: 'T', resumoMudanca: 'R' })
    expect(resposta.tarefa.estado).toBe('erro_revisor')
    expect(orq.obterTarefaAtiva()?.identificacaoAcordo).toBeUndefined()
    expect(resposta.tarefa.rodadas[0]?.status).toBe('falhou')
  })
})

describe('índice vazio', () => {
  it('recusa o pedido do Construtor sem gastar Rodada, mas deixa o humano revisar', async () => {
    const { portas, principal } = criarPortas()
    const diff = await portas.obterDiff()
    portas.obterDiff = async () => ({ ...diff, indiceVazio: true })
    const orq = new OrquestradorRodadas(portas)
    const recusa = await orq.pedirRevisao({ tarefa: 'T', resumoMudanca: 'R', exigirIndice: true })
    expect(recusa.textoConstrutor).toContain('Nenhuma Rodada foi iniciada')
    expect(principal.revisar).not.toHaveBeenCalled()
    expect(orq.obterTarefaAtiva()).toBeUndefined()
    expect((await orq.pedirRevisao({ tarefa: 'T', resumoMudanca: 'R' })).tarefa.estado).toBe('acordo')
  })
})

describe('Veredito que exige mudanças', () => {
  it('recomeça a contagem: um Bloqueante novo não vira Impasse na primeira Rodada seguinte', async () => {
    const { portas, principal } = criarPortas({
      aguardarVeredito: vi.fn(async () => ({ tipo: 'mudar' as const, decisao: 'Trate o erro', emitidoEm: '2026-12-24T00:00:00Z' }))
    })
    vi.mocked(principal.revisar).mockResolvedValue(parecerBloqueante('agy', 'P'))
    const orq = new OrquestradorRodadas(portas)
    const pedido = { tarefa: 'T', resumoMudanca: 'R' }
    const chamadas = async (): Promise<number> => {
      await orq.pedirRevisao(pedido)
      return vi.mocked(portas.aguardarVeredito).mock.calls.length
    }
    expect([await chamadas(), await chamadas(), await chamadas(), await chamadas()]).toEqual([0, 1, 1, 2])
  })

  it('não libera o código, guarda o Veredito na Rodada e volta ao Impasse se os Bloqueantes persistirem', async () => {
    const { portas, principal } = criarPortas({
      limiteRodadas: 1,
      aguardarVeredito: vi.fn(async () => ({ tipo: 'mudar' as const, decisao: 'Trate o erro', emitidoEm: '2026-12-24T00:00:00Z' }))
    })
    vi.mocked(principal.revisar).mockResolvedValue(parecerBloqueante('agy', 'P'))
    const orq = new OrquestradorRodadas(portas)
    const pedido = { tarefa: 'T', resumoMudanca: 'R' }

    const r1 = await orq.pedirRevisao(pedido)
    expect(r1.tarefa.estado).toBe('em_andamento')
    expect(r1.tarefa.identificacaoAcordo).toBeUndefined()
    expect(r1.tarefa.rodadas[0]?.veredito?.tipo).toBe('mudar')
    expect(r1.textoConstrutor).toContain('EXIGE MUDANÇAS')

    const r2 = await orq.pedirRevisao(pedido)
    expect(r2.tarefa.rodadas).toHaveLength(2)
    expect(portas.aguardarVeredito).toHaveBeenCalledTimes(2)
  })
})
