import { describe, expect, it, vi } from 'vitest'
import { PAPEIS_PADRAO } from '../domain/papeis'
import * as local from './revisores/local'
import type { NomeAgente, RevisorPort } from '../domain/revisor'
import { criarOrquestradorSessao } from './orquestrador-sessao'

const diff = async () => ({
  texto: '+linha',
  vazio: false,
  incompleto: false,
  motivosIncompleto: [],
  arquivos: ['a.ts'],
  identificacao: 'h1'
})

function revisor(nome: NomeAgente, chamadas: string[], liberar?: Promise<void>): RevisorPort {
  return {
    nome,
    revisar: async () => {
      chamadas.push(nome)
      await liberar
      return { revisor: nome, semBloqueantes: true, resumo: 'ok', bloqueantes: [], sugestoes: [] }
    }
  }
}

describe('orquestrador-sessao com papéis', () => {
  it('não usa o Agente local só por estar configurado e não troca um Revisor que falhou', async () => {
    const chamadas: string[] = []
    const configurado = { ...PAPEIS_PADRAO, modeloLocal: 'org/codigo' }
    const opcoes = {
      pastaProjeto: 'E:\\x', obterDiff: diff, obterIdentificacao: async () => 'h1',
      revisorSecundario: revisor('agy', chamadas)
    }
    const criar = vi.spyOn(local, 'criarRevisorLocal').mockReturnValue({
      nome: 'local',
      revisar: async () => { throw new Error('Servidor local indisponível.') }
    })
    try {
      const semLocal = criarOrquestradorSessao({ ...opcoes, papeis: configurado })
      expect(criar).not.toHaveBeenCalled()
      semLocal.encerrar()
      const sessao = criarOrquestradorSessao({
        ...opcoes, papeis: { ...configurado, revisorPrincipal: 'local' }
      })
      expect(criar).toHaveBeenCalledWith('org/codigo')
      const texto = await sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R' })
      expect(texto).toContain('Servidor local indisponível')
      expect(sessao.obterTarefaAtiva()?.estado).toBe('erro_revisor')
      expect(chamadas).toEqual([])
      sessao.encerrar()
    } finally {
      criar.mockRestore()
    }
  })

  it('usa a reserva só quando escolhida e com o mesmo nome do Revisor injetado', async () => {
    const semReserva = { ...PAPEIS_PADRAO, modeloLocal: 'org/codigo' }
    const escolhida = { ...semReserva, reserva: 'local' as const }
    const casos = [
      { papeis: escolhida, injetado: 'local', chamadas: ['local'], estado: 'acordo' },
      { papeis: semReserva, injetado: 'local', chamadas: [], estado: 'erro_revisor' },
      { papeis: escolhida, injetado: 'claude', chamadas: [], estado: 'erro_revisor' }
    ] as const
    for (const caso of casos) {
      const chamadas: string[] = []
      const sessao = criarOrquestradorSessao({
        pastaProjeto: 'E:\\x',
        papeis: caso.papeis,
        revisorPrincipal: { nome: 'codex', revisar: async () => { throw new Error('caiu') } },
        revisorSecundario: revisor('agy', chamadas),
        revisorReserva: revisor(caso.injetado, chamadas),
        obterDiff: diff,
        obterIdentificacao: async () => 'h1'
      })
      await sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R' })
      expect(chamadas).toEqual(caso.chamadas)
      expect(sessao.obterTarefaAtiva()?.estado).toBe(caso.estado)
      sessao.encerrar()
    }
  })

  it('cria a reserva a partir da escolha nos Papéis', async () => {
    const chamadas: string[] = []
    const criar = vi.spyOn(local, 'criarRevisorLocal').mockReturnValue(revisor('local', chamadas))
    try {
      const sessao = criarOrquestradorSessao({
        pastaProjeto: 'E:\\x',
        papeis: { ...PAPEIS_PADRAO, modeloLocal: 'org/codigo', reserva: 'local' },
        revisorPrincipal: { nome: 'codex', revisar: async () => { throw new Error('caiu') } },
        revisorSecundario: revisor('agy', chamadas),
        obterDiff: diff,
        obterIdentificacao: async () => 'h1'
      })
      expect(criar).toHaveBeenCalledExactlyOnceWith('org/codigo')
      await sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R' })
      expect(chamadas).toEqual(['local'])
      sessao.encerrar()
    } finally {
      criar.mockRestore()
    }
  })

  it('sempreAmbos chama os dois Revisores mesmo sem tarefa_critica; sem ele só o principal', async () => {
    for (const sempreAmbos of [false, true]) {
      const chamadas: string[] = []
      const sessao = criarOrquestradorSessao({
        pastaProjeto: 'E:\\x',
        papeis: { construtor: 'claude', revisorPrincipal: 'codex', revisorSecundario: 'agy', sempreAmbos },
        revisorPrincipal: revisor('codex', chamadas),
        revisorSecundario: revisor('agy', chamadas),
        obterDiff: diff,
        obterIdentificacao: async () => 'h1'
      })
      await sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R' })
      expect(chamadas.sort()).toEqual(sempreAmbos ? ['agy', 'codex'] : ['codex'])
      sessao.encerrar()
    }
  })

  it('ocupado() fica verdadeiro enquanto o pedido de revisão não termina', async () => {
    let liberar!: () => void
    const trava = new Promise<void>((r) => (liberar = r))
    const sessao = criarOrquestradorSessao({
      pastaProjeto: 'E:\\x',
      revisorPrincipal: revisor('codex', [], trava),
      revisorSecundario: revisor('agy', []),
      obterDiff: diff,
      obterIdentificacao: async () => 'h1'
    })
    expect(sessao.ocupado()).toBe(false)
    const p = sessao.pedirRevisao({ tarefa: 'T', resumo_mudanca: 'R' })
    expect(sessao.ocupado()).toBe(true)
    liberar()
    await p
    expect(sessao.ocupado()).toBe(false)
    sessao.encerrar()
  })
})
