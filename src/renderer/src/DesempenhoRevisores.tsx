import { compararRevisores } from '../../domain/desempenho'
import { ROTULO_AGENTE } from '../../domain/papeis'
import type { Tarefa } from '../../domain/rodadas'
import { SimboloAgente } from './Identidade'
import './desempenho.css'

const numero = (n: number): string => n.toLocaleString('pt-BR')

function duracao(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`
  const segundos = Math.round(ms / 1000)
  return `${Math.floor(segundos / 60)} min ${segundos % 60} s`
}

function Medida({ rotulo, valor, base }: { rotulo: string; valor?: string; base?: string }): React.JSX.Element {
  return (
    <div className="desempenho-medida">
      <dt>{rotulo}</dt>
      <dd>
        {valor === undefined ? <span className="desempenho-ausente">Sem dados</span> : <strong>{valor}</strong>}
        {base && <small>{base}</small>}
      </dd>
    </div>
  )
}

/**
 * Comparação dos Revisores pelo Histórico do projeto atual. Montar com `key` da
 * pasta, para a seção não continuar aberta em outro projeto.
 */
export function DesempenhoRevisores({ historico }: { historico: Tarefa[] }): React.JSX.Element {
  const revisores = compararRevisores(historico)

  return (
    <details className="desempenho">
      <summary>Desempenho dos Revisores</summary>
      <p className="consumo-nota">Todo o Histórico deste projeto. Não é uma pontuação.</p>
      {revisores.length === 0 ? (
        <div className="lateral-vazio">Nenhuma chamada a Revisor no Histórico carregado.</div>
      ) : (
        revisores.map((r) => (
          <section key={r.agente} className="desempenho-agente" aria-label={`Desempenho de ${ROTULO_AGENTE[r.agente]}`}>
            <h3>
              <SimboloAgente agente={r.agente} tamanho={13} />
              {ROTULO_AGENTE[r.agente]}
            </h3>
            <dl>
              <Medida rotulo="Concluídas" valor={numero(r.concluidas)} />
              <Medida rotulo="Falhas" valor={numero(r.falhas)} />
              {r.semDesfecho > 0 && <Medida rotulo="Sem desfecho" valor={numero(r.semDesfecho)} />}
              <Medida
                rotulo="Tempo médio"
                valor={r.tempo && duracao(r.tempo.mediaMs)}
                base={r.tempo && `em ${r.tempo.chamadas} de ${r.concluidas} concluídas`}
              />
              <Medida
                rotulo="Tokens"
                valor={r.tokens && numero(r.tokens.total)}
                base={
                  r.tokens &&
                  `em ${r.tokens.chamadas} de ${r.concluidas} concluídas${r.tokens.estimativa ? ', com estimativa' : ''}`
                }
              />
              <Medida
                rotulo="Bloqueantes"
                valor={r.bloqueantes && numero(r.bloqueantes.total)}
                base={r.bloqueantes && `apontados em ${r.bloqueantes.pareceres} ${r.bloqueantes.pareceres === 1 ? 'parecer' : 'pareceres'}`}
              />
            </dl>
          </section>
        ))
      )}
    </details>
  )
}
