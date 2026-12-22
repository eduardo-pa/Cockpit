import { describe, expect, it, vi } from 'vitest'
import type { ParecerRevisor, RevisorPort } from './revisor'
import { OrquestradorRodadas, type DiffCalculado, type PortasOrquestrador, type Veredito } from './rodadas'

const diffValido: DiffCalculado = {
  texto: 'diff --git a/a.ts b/a.ts\n+ok',
  vazio: false,
  truncado: false,
  arquivos: ['a.ts']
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
  gravarVeredito: ReturnType<typeof vi.fn>
} {
  const principal: RevisorPort = { nome: 'agy', revisar: vi.fn(async () => parecerOk('agy')) }
  const secundario: RevisorPort = { nome: 'codex', revisar: vi.fn(async () => parecerOk('codex')) }
  const gravarVeredito = vi.fn(async () => {})
  const portas: PortasOrquestrador = {
    revisorPrincipal: principal,
    revisorSecundario: secundario,
    pastaProjeto: 'E:\\GQD',
    obterDiff: vi.fn(async () => diffValido),
    lerAgentsMd: vi.fn(async () => 'AGENTS'),
    lerVereditosMd: vi.fn(async () => undefined),
    gravarVeredito,
    aguardarVeredito: vi.fn(async () => ({ decisao: 'Seguir abordagem A', emitidoEm: '2026-12-22T03:00:00Z' })),
    ...overrides
  }
  return { portas, principal, secundario, gravarVeredito }
}

describe('OrquestradorRodadas', () => {
  it('alcança Acordo na 1ª Rodada preservando Sugestões sem acionar o Codex em tarefa comum', async () => {
    const { portas, principal, secundario } = criarPortas()
    vi.mocked(principal.revisar).mockResolvedValueOnce(
      parecerOk('agy', [{ titulo: 'Clareza', detalhe: 'Simplificar expressão' }])
    )
    const orq = new OrquestradorRodadas(portas)
    const res = await orq.pedirRevisao({ tarefa: 'T1', resumoMudanca: 'Ajuste simples' })

    expect(res.tarefa.estado).toBe('acordo')
    expect(res.tarefa.rodadas).toHaveLength(1)
    expect(res.textoConstrutor).toContain('Acordo alcançado na Rodada 1')
    expect(res.textoConstrutor).toContain('Clareza')
    expect(principal.revisar).toHaveBeenCalledTimes(1)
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

  it('entra em Impasse após limite de Rodadas, chama Codex e grava Veredito', async () => {
    const { portas, principal, secundario, gravarVeredito } = criarPortas()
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
    expect(gravarVeredito).toHaveBeenCalledTimes(1)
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

  it('nunca pula falha de Revisor nem declara Acordo', async () => {
    const { portas, principal } = criarPortas()
    vi.mocked(principal.revisar).mockRejectedValueOnce(new Error('timeout'))
    const orq = new OrquestradorRodadas(portas)
    const res = await orq.pedirRevisao({ tarefa: 'T4', resumoMudanca: 'R' })

    expect(res.tarefa.estado).toBe('erro_revisor')
    expect(res.tarefa.rodadas[0]?.falhas).toEqual([{ revisor: 'agy', mensagem: 'timeout' }])
    expect(res.textoConstrutor).toContain('confirmação explícita do humano')
  })

  it('não declara Acordo quando o diff está truncado ou vazio', async () => {
    const vazio = criarPortas({ obterDiff: vi.fn(async () => ({ texto: '', vazio: true, truncado: false, arquivos: [] })) })
    const rVazio = await new OrquestradorRodadas(vazio.portas).pedirRevisao({ tarefa: 'T5', resumoMudanca: 'R' })
    expect(rVazio.textoConstrutor).toContain('git diff` vazio')
    expect(vazio.principal.revisar).not.toHaveBeenCalled()

    const trunc = criarPortas({
      obterDiff: vi.fn(async () => ({
        texto: '+a',
        vazio: false,
        truncado: true,
        arquivos: ['grande.bin'],
        arquivosOmitidos: ['grande.bin']
      }))
    })
    const rTrunc = await new OrquestradorRodadas(trunc.portas).pedirRevisao({ tarefa: 'T6', resumoMudanca: 'R' })
    expect(rTrunc.tarefa.estado).toBe('erro_revisor')
    expect(rTrunc.textoConstrutor).toContain('grande.bin')

    vi.mocked(trunc.principal.revisar).mockResolvedValueOnce(parecerBloqueante('agy', 'Bloqueante parcial'))
    const rTruncBloq = await new OrquestradorRodadas({ ...trunc.portas, limiteRodadas: 1 }).pedirRevisao({
      tarefa: 'T6b',
      resumoMudanca: 'R'
    })
    expect(rTruncBloq.tarefa.estado).toBe('erro_revisor')
    expect(rTruncBloq.textoConstrutor).toContain('Bloqueante parcial')
    expect(rTruncBloq.textoConstrutor).toContain('grande.bin')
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
    let resolverVeredito: ((v: Veredito) => void) | undefined
    let avisarImpasse: (() => void) | undefined
    const emImpasse = new Promise<void>((resolve) => {
      avisarImpasse = resolve
    })
    const { portas, principal } = criarPortas({
      limiteRodadas: 1,
      aguardarVeredito: () =>
        new Promise<Veredito>((resolve) => {
          resolverVeredito = resolve
          avisarImpasse?.()
        })
    })
    vi.mocked(principal.revisar).mockResolvedValueOnce(parecerBloqueante('agy', 'P'))
    const orq = new OrquestradorRodadas(portas)

    const p1 = orq.pedirRevisao({ tarefa: 'T7', resumoMudanca: 'R' })
    await emImpasse
    await expect(orq.pedirRevisao({ tarefa: 'T7', resumoMudanca: 'R2' })).rejects.toThrow(/Já existe uma Rodada/)
    resolverVeredito?.({ decisao: 'Ok', emitidoEm: '2026-12-22T03:00:00Z' })
    const r1 = await p1
    expect(r1.tarefa.estado).toBe('acordo')
  })
})
