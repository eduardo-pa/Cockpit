import { useCallback, useEffect, useRef, useState } from 'react'
import type { ResumoAgenteConsumo, ResumoConsumo, TotaisConsumo } from '../../domain/consumo'
import { ROTULO_AGENTE } from '../../domain/papeis'
import { Icone, SimboloAgente } from './Identidade'

export type EscopoConsumo = 'projeto' | 'todos'

const numero = (n: number): string => n.toLocaleString('pt-BR')
const registros = (n: number): string => `${numero(n)} ${n === 1 ? 'registro' : 'registros'}`
const hojeLocal = (): string => new Date().toDateString()

function somar(agentes: ResumoAgenteConsumo[], periodo: 'hoje' | 'semana'): TotaisConsumo {
  return agentes.reduce(
    (s, a) => ({
      entrada: s.entrada + a[periodo].entrada,
      saida: s.saida + a[periodo].saida,
      total: s.total + a[periodo].total,
      chamadas: s.chamadas + a[periodo].chamadas
    }),
    { entrada: 0, saida: 0, total: 0, chamadas: 0 }
  )
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }): React.JSX.Element {
  return (
    <div className="consumo-linha">
      <span>{rotulo}</span>
      <strong>{valor}</strong>
    </div>
  )
}

/** Totais sempre visíveis; entrada, saída e registros abrem pelo cabeçalho. */
function Bloco({
  nome,
  cabecalho,
  hoje,
  semana,
  aberto,
  aoAlternar
}: {
  nome: string
  cabecalho: React.ReactNode
  hoje: TotaisConsumo
  semana: TotaisConsumo
  aberto: boolean
  aoAlternar: () => void
}): React.JSX.Element {
  return (
    <section className={`consumo-bloco ${nome === 'Total' ? 'total' : ''}`} aria-label={nome}>
      <button className="consumo-topo" aria-expanded={aberto} onClick={aoAlternar}>
        {cabecalho}
        <Icone nome={aberto ? 'chevronBaixo' : 'chevronDireita'} tamanho={12} className="consumo-seta" />
      </button>
      <Linha rotulo="Hoje" valor={`${numero(hoje.total)} tokens`} />
      <Linha rotulo="7 dias" valor={`${numero(semana.total)} tokens`} />
      {aberto &&
        (
          [
            ['Detalhes de hoje', hoje],
            ['Detalhes dos últimos 7 dias', semana]
          ] as const
        ).map(([periodo, dados]) => (
          <div key={periodo} className="consumo-detalhes">
            <div className="consumo-periodo">{periodo}</div>
            <Linha rotulo="Entrada" valor={numero(dados.entrada)} />
            <Linha rotulo="Saída" valor={numero(dados.saida)} />
            <div>{registros(dados.chamadas)}</div>
          </div>
        ))}
    </section>
  )
}

/**
 * Tokens observados pelo Cockpit. Montado com `key` da pasta: trocar de projeto
 * descarta os dados e as respostas pendentes do anterior.
 */
export function Limites({
  pasta,
  visivel,
  escopo,
  aoMudarEscopo
}: {
  pasta: string
  /** Falso com a barra lateral escondida. */
  visivel: boolean
  escopo: EscopoConsumo
  aoMudarEscopo: (escopo: EscopoConsumo) => void
}): React.JSX.Element {
  const [consumo, setConsumo] = useState<ResumoConsumo | undefined>()
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState(false)
  const [dia, setDia] = useState(hojeLocal)
  const pedido = useRef(0)
  const [abertos, setAbertos] = useState<string[]>([])
  const expansao = (id: string): { aberto: boolean; aoAlternar: () => void } => ({
    aberto: abertos.includes(id),
    aoAlternar: () => setAbertos((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))
  })

  const aceitar = useCallback(
    (novo: ResumoConsumo | undefined) => {
      // IPC atrasado: de outra pasta, ou mais antigo que o já exibido.
      if (!novo || (pasta && novo.projeto && novo.projeto !== pasta)) return
      setConsumo((atual) => (atual && atual.atualizadoEm > novo.atualizadoEm ? atual : novo))
    },
    [pasta]
  )

  const carregar = useCallback(async () => {
    const id = ++pedido.current
    setCarregando(true)
    try {
      const novo = await window.cockpit.consumo.resumo()
      if (id !== pedido.current) return
      aceitar(novo)
      setErro(false)
    } catch {
      if (id === pedido.current) setErro(true)
    } finally {
      if (id === pedido.current) setCarregando(false)
    }
  }, [aceitar])

  useEffect(() => window.cockpit.consumo.aoAtualizar(aceitar), [aceitar])

  useEffect(() => {
    if (visivel) void carregar()
  }, [visivel, dia, carregar])

  useEffect(() => {
    if (!visivel) return
    const aoVoltar = (): void => {
      if (document.visibilityState !== 'visible') return
      setDia(hojeLocal()) // o computador pode ter dormido e atrasado o timer
      void carregar()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('focus', aoVoltar)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('focus', aoVoltar)
    }
  }, [visivel, carregar])

  // Um único timer até a próxima meia-noite local, sem polling.
  useEffect(() => {
    const agora = new Date()
    const meiaNoite = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1)
    const t = setTimeout(() => setDia(hojeLocal()), meiaNoite.getTime() - agora.getTime() + 1000)
    return () => clearTimeout(t)
  }, [dia])

  // Um resumo de ontem não pode aparecer como "Hoje".
  const doDia = consumo && new Date(consumo.atualizadoEm).toDateString() === hojeLocal() ? consumo : undefined
  const agentes =
    escopo === 'todos' ? doDia?.porAgente : doDia && pasta && doDia.projeto === pasta ? doDia.porAgenteProjeto : undefined

  return (
    <div className="consumo">
      <div className="consumo-controles">
        <select
          aria-label="Escopo do consumo"
          value={escopo}
          onChange={(e) => aoMudarEscopo(e.target.value as EscopoConsumo)}
        >
          <option value="projeto">Este projeto</option>
          <option value="todos">Todos</option>
        </select>
        <button
          className="btn-icone"
          aria-label="Atualizar consumo"
          title="Atualizar consumo"
          disabled={carregando}
          onClick={() => void carregar()}
        >
          <Icone nome="atualizar" tamanho={13} />
        </button>
      </div>
      <p className="consumo-nota">Tokens registrados pelo Cockpit. Consulte o saldo no provedor.</p>

      {erro && (
        <div className="lateral-erro" role="alert">
          Não foi possível atualizar o consumo. Use o botão atualizar para tentar de novo.
        </div>
      )}

      {!agentes ? (
        !erro && (
          <div className="lateral-vazio" role="status">
            {carregando
              ? 'Carregando consumo…'
              : escopo === 'projeto'
                ? 'Consumo deste projeto indisponível.'
                : 'Consumo indisponível.'}
          </div>
        )
      ) : somar(agentes, 'semana').chamadas === 0 ? (
        <div className="lateral-vazio">Nenhum consumo observado nos últimos 7 dias.</div>
      ) : (
        <>
          <Bloco
            nome="Total"
            cabecalho="Total"
            hoje={somar(agentes, 'hoje')}
            semana={somar(agentes, 'semana')}
            {...expansao('total')}
          />
          {agentes.map((a) => (
            <Bloco
              key={a.agente}
              nome={ROTULO_AGENTE[a.agente]}
              cabecalho={
                <>
                  <SimboloAgente agente={a.agente} tamanho={13} />
                  <span className="agente-nome">{ROTULO_AGENTE[a.agente]}</span>
                  {a.estimativa && <span className="selo-estimativa">estimativa</span>}
                </>
              }
              hoje={a.hoje}
              semana={a.semana}
              {...expansao(a.agente)}
            />
          ))}
        </>
      )}

      {doDia && (
        <div className="consumo-horario">
          Atualizado às {new Date(doDia.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
      <p className="consumo-nota">
        O terminal interativo do Codex, do Gemini ou do Agente local como Construtor não informa tokens ao Cockpit.
      </p>
    </div>
  )
}
