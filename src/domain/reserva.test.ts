import { describe, expect, it, vi } from 'vitest'
import type { NomeRevisor, ParecerRevisor, RevisorPort } from './revisor'
import {
  ErroSessaoEncerrada,
  OrquestradorRodadas,
  type DiffCalculado,
  type PortasOrquestrador,
  type Tarefa
} from './rodadas'

const diff: DiffCalculado = {
  texto: 'diff --git a/a.ts b/a.ts\n+ok',
  vazio: false,
  incompleto: false,
  motivosIncompleto: [],
  arquivos: ['a.ts'],
  identificacao: 'h1'
}

const parecer = (revisor: NomeRevisor, bloqueia = false): ParecerRevisor => ({
  revisor,
  semBloqueantes: !bloqueia,
  resumo: 'Resumo.',
  bloqueantes: bloqueia ? [{ titulo: 'Bug', detalhe: 'Detalhe' }] : [],
  sugestoes: []
})

const revisor = (nome: NomeRevisor, bloqueia = false) => ({
  nome,
  revisar: vi.fn<RevisorPort['revisar']>(async () => parecer(nome, bloqueia))
})

const falhar = (r: ReturnType<typeof revisor>, mensagem = 'caiu'): void => {
  r.revisar.mockRejectedValue(new Error(mensagem))
}

function preparar(extra: Partial<PortasOrquestrador> = {}, bloqueia = false) {
  const principal = revisor('codex', bloqueia)
  const secundario = revisor('agy')
  const reserva = revisor('claude', bloqueia)
  const snapshots: Tarefa[] = []
  const portas: PortasOrquestrador = {
    revisorPrincipal: principal,
    revisorSecundario: secundario,
    revisorReserva: reserva,
    pastaProjeto: 'E:\\projeto',
    obterDiff: async () => diff,
    obterIdentificacao: async () => 'h1',
    lerAgentsMd: async () => 'AGENTS',
    lerVereditos: async () => undefined,
    lerRegistroVereditos: async () => undefined,
    aguardarVeredito: vi.fn(async () => ({ tipo: 'aprovar' as const, decisao: 'Seguir', emitidoEm: '2026-12-23T00:00:00Z' })),
    aoAtualizar: (t) => {
      snapshots.push(t)
    },
    aoRegistrarParecer: vi.fn(),
    ...extra
  }
  return { portas, principal, secundario, reserva, snapshots, orquestrador: new OrquestradorRodadas(portas) }
}

const pedido = { tarefa: 'T', resumoMudanca: 'R' }
const critico = { ...pedido, tarefaCritica: true }

describe('reserva explícita de Revisor', () => {
  it('cobre uma falha com o mesmo contexto e preserva a causa e as execuções', async () => {
    const c = preparar()
    falhar(c.principal, 'tempo esgotado')
    const res = await c.orquestrador.pedirRevisao(pedido)
    const rodada = res.tarefa.rodadas[0]!

    expect(res.tarefa.estado).toBe('acordo')
    expect(c.principal.revisar).toHaveBeenCalledTimes(1)
    expect(c.reserva.revisar).toHaveBeenCalledTimes(1)
    expect(c.reserva.revisar.mock.calls[0]![0]).toEqual(c.principal.revisar.mock.calls[0]![0])
    expect(rodada.falhas).toEqual([{ revisor: 'codex', mensagem: 'tempo esgotado', substituidaPor: 'claude' }])
    expect(rodada.execucoes?.map((e) => [e.revisor, e.estado])).toEqual([
      ['codex', 'falhou'],
      ['claude', 'concluida']
    ])
    expect(c.portas.aoRegistrarParecer).toHaveBeenCalledTimes(1)
    expect(res.textoConstrutor).toContain('codex falhou (tempo esgotado)')
    expect(res.textoConstrutor).toContain('reserva claude')
    // O snapshot anterior à substituição não é alterado depois.
    const antes = c.snapshots.find((t) => t.rodadas[0]?.falhas.length === 1)!
    expect(antes.rodadas[0]!.falhas[0]!.substituidaPor).toBeUndefined()
  })

  it('aguarda o outro Revisor obrigatório antes de chamar a reserva', async () => {
    let liberar!: (p: ParecerRevisor) => void
    const c = preparar()
    falhar(c.principal)
    c.secundario.revisar.mockReturnValue(new Promise((resolve) => (liberar = resolve)))
    const promessa = c.orquestrador.pedirRevisao(critico)

    await vi.waitFor(() => expect(c.snapshots.at(-1)?.rodadas[0]?.falhas).toHaveLength(1))
    expect(c.reserva.revisar).not.toHaveBeenCalled()

    liberar(parecer('agy'))
    const res = await promessa
    expect(res.tarefa.estado).toBe('acordo')
    expect(res.tarefa.rodadas[0]!.pareceres.map((p) => p.revisor)).toEqual(['agy', 'claude'])
  })

  it('fica sem Acordo sem reserva', async () => {
    const semReserva = preparar()
    delete semReserva.portas.revisorReserva
    falhar(semReserva.principal)
    const res = await semReserva.orquestrador.pedirRevisao(pedido)
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(semReserva.reserva.revisar).not.toHaveBeenCalled()
  })

  it('não chama a reserva em falha dupla', async () => {
    const c = preparar()
    falhar(c.principal)
    falhar(c.secundario)
    const res = await c.orquestrador.pedirRevisao(critico)
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(c.reserva.revisar).not.toHaveBeenCalled()
  })

  it('mantém as duas causas quando a reserva também falha', async () => {
    const c = preparar()
    falhar(c.principal, 'um')
    falhar(c.reserva, 'dois')
    const res = await c.orquestrador.pedirRevisao(pedido)
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(res.tarefa.rodadas[0]!.falhas).toEqual([
      { revisor: 'codex', mensagem: 'um' },
      { revisor: 'claude', mensagem: 'dois' }
    ])
    expect(c.reserva.revisar).toHaveBeenCalledTimes(1)
  })

  it('não substitui Parecer com Bloqueantes', async () => {
    const c = preparar({}, true)
    await c.orquestrador.pedirRevisao(pedido)
    expect(c.reserva.revisar).not.toHaveBeenCalled()
  })

  it('não chama a reserva em erro de contexto nem após cancelamento', async () => {
    const contexto = preparar({ lerAgentsMd: async () => Promise.reject(new Error('x')) })
    await contexto.orquestrador.pedirRevisao(pedido)
    expect(contexto.reserva.revisar).not.toHaveBeenCalled()

    const controlador = new AbortController()
    const c = preparar({ sinal: controlador.signal })
    c.principal.revisar.mockImplementation(async () => {
      controlador.abort()
      throw new Error('cancelado')
    })
    await expect(c.orquestrador.pedirRevisao(pedido)).rejects.toThrow(ErroSessaoEncerrada)
    expect(c.reserva.revisar).not.toHaveBeenCalled()
  })

  it.each<[string, Partial<PortasOrquestrador>]>([
    ['diff incompleto', { obterDiff: async () => ({ ...diff, incompleto: true, motivosIncompleto: ['binário'] }) }],
    ['diff redigido', { obterDiff: async () => ({ ...diff, texto: '+password=EXAMPLE_DIFF_VALUE' }) }],
    ['contexto redigido', { lerAgentsMd: async () => 'password=EXAMPLE_DOC_VALUE' }]
  ])('não gasta a reserva sem chance de Acordo: %s', async (_caso, extra) => {
    const c = preparar(extra)
    falhar(c.principal)
    const res = await c.orquestrador.pedirRevisao(pedido)
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(c.reserva.revisar).not.toHaveBeenCalled()
  })

  it('não chama a reserva se o projeto mudou antes dela e invalida a Rodada', async () => {
    const c = preparar({ obterIdentificacao: async () => 'h2' })
    falhar(c.principal)
    const res = await c.orquestrador.pedirRevisao(pedido)
    expect(c.reserva.revisar).not.toHaveBeenCalled()
    expect(res.tarefa.estado).toBe('em_andamento')
    expect(res.tarefa.rodadas[0]!.status).toBe('invalidada')
  })

  it('no Impasse, não chama a reserva se o projeto mudou antes dela', async () => {
    let id = 'h1'
    const c = preparar({ obterIdentificacao: async () => id }, true)
    await c.orquestrador.pedirRevisao(pedido)
    c.secundario.revisar.mockImplementation(async () => {
      id = 'h2'
      throw new Error('caiu')
    })
    // A primeira consulta, após o principal, ainda confere; a mudança ocorre no secundário.
    const res = await c.orquestrador.pedirRevisao(pedido)
    expect(c.reserva.revisar).not.toHaveBeenCalled()
    expect(c.portas.aguardarVeredito).not.toHaveBeenCalled()
    expect(res.tarefa.rodadas[1]!.status).toBe('invalidada')
  })

  it('ignora reserva que coincide com um Revisor', async () => {
    const igual = revisor('agy')
    const c = preparar({ revisorReserva: igual })
    falhar(c.principal)
    const res = await c.orquestrador.pedirRevisao(pedido)
    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(igual.revisar).not.toHaveBeenCalled()
  })

  it('no Impasse, não repete o secundário substituído em Tarefa crítica', async () => {
    const c = preparar({}, true)
    falhar(c.secundario)
    await c.orquestrador.pedirRevisao(critico)
    const res = await c.orquestrador.pedirRevisao(critico)

    expect(c.portas.aguardarVeredito).toHaveBeenCalledTimes(1)
    // Uma chamada por Rodada: o Impasse não repete o secundário.
    expect(c.secundario.revisar).toHaveBeenCalledTimes(2)
    expect(c.reserva.revisar).toHaveBeenCalledTimes(2)
    expect(res.tarefa.estado).toBe('acordo')
    expect(res.textoConstrutor).toContain('Substituição de Revisor na Rodada 2')
  })

  it('cobre a falha do secundário chamado apenas no Impasse', async () => {
    const c = preparar({}, true)
    c.reserva.revisar.mockResolvedValue(parecer('claude'))
    falhar(c.secundario)
    await c.orquestrador.pedirRevisao(pedido)
    const res = await c.orquestrador.pedirRevisao(pedido)

    expect(c.secundario.revisar).toHaveBeenCalledTimes(1)
    expect(c.reserva.revisar).toHaveBeenCalledTimes(1)
    expect(c.portas.aguardarVeredito).toHaveBeenCalledTimes(1)
    expect(res.tarefa.estado).toBe('acordo')
  })

  it('não usa a reserva duas vezes na mesma Rodada', async () => {
    const c = preparar({}, true)
    await c.orquestrador.pedirRevisao(pedido)
    falhar(c.principal)
    falhar(c.secundario)
    const res = await c.orquestrador.pedirRevisao(pedido)

    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(c.reserva.revisar).toHaveBeenCalledTimes(1)
    expect(c.portas.aguardarVeredito).not.toHaveBeenCalled()
    expect(res.textoConstrutor).toContain('substituído pela reserva claude')
  })
})
