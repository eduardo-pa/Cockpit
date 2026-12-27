import { useEffect, useState } from 'react'
import { ROTULO_PARTICIPANTE, type Papeis } from '../../domain/papeis'
import type { Tarefa, TipoVeredito } from '../../domain/rodadas'
import { AcoesTarefa } from './AcoesTarefa'

interface Props {
  tarefa: Tarefa
  /** Ausente enquanto os Papéis do projeto não são conhecidos. */
  construtor?: Papeis['construtor']
  aoVerRevisoes: () => void
  aoEnviarVeredito: (tarefaId: string, decisao: string, tipo: TipoVeredito) => Promise<{ ok: boolean; motivo?: string }>
}

const ROTULO_REVISOR = ROTULO_PARTICIPANTE

export function QuadroImpasse({ tarefa, construtor, aoVerRevisoes, aoEnviarVeredito }: Props): React.JSX.Element {
  const [decisao, setDecisao] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<string | undefined>()
  const [confirmando, setConfirmando] = useState(false)

  useEffect(() => {
    setDecisao('')
    setAviso(undefined)
    setConfirmando(false)
  }, [tarefa.id])

  const destino = construtor === 'local' ? 'no campo Tarefa'
    : !construtor ? 'no chat ou no terminal' : construtor === 'claude' ? 'no chat' : 'no terminal'

  const ultima = tarefa.rodadas.at(-1)

  if (tarefa.estado === 'erro_revisor') {
    return (
      <div className="quadro-atencao">
        <div className="quadro-topo">
          <strong>Atenção na revisão: {tarefa.titulo}</strong>
          <button className="btn-pequeno" onClick={aoVerRevisoes}>
            Ver detalhes
          </button>
        </div>
        <p>
          {ultima?.falhas
            .map(
              (f) =>
                `${ROTULO_REVISOR[f.revisor]}: ${f.mensagem}${f.substituidaPor ? ` (coberta pela reserva ${ROTULO_REVISOR[f.substituidaPor]})` : ''}`
            )
            .join(' · ') || 'A revisão não pôde ser concluída.'}{' '}
          Oriente o Construtor {destino} após conferir os detalhes (nenhum Acordo foi declarado automaticamente).
        </p>
        <AcoesTarefa key={`${tarefa.id}:${tarefa.rodadas.length}`} tarefa={tarefa} />
      </div>
    )
  }

  if (tarefa.estado !== 'impasse') return <></>

  const enviar = async (tipo: TipoVeredito): Promise<void> => {
    if (!decisao.trim() || enviando) return
    setConfirmando(false)
    setEnviando(true)
    setAviso(undefined)
    try {
      const res = await aoEnviarVeredito(tarefa.id, decisao.trim(), tipo)
      if (!res.ok) {
        setAviso(res.motivo ?? 'Não foi possível registrar o Veredito.')
        return
      }
      setDecisao('')
    } catch {
      setAviso('Falha ao enviar o Veredito.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <section className="quadro-impasse" aria-label="Quadro de Impasse">
      <div className="quadro-topo">
        <div>
          <span className="selo-estado estado-impasse">Impasse</span>
          <strong className="quadro-titulo">{tarefa.titulo}</strong>
        </div>
        <button className="btn-pequeno" onClick={aoVerRevisoes}>
          Abrir revisões e diff
        </button>
      </div>

      {ultima && (
        <div className="impasse-colunas">
          <div className="impasse-lado">
            <div className="rotulo">Posição do Construtor</div>
            <p>{ultima.argumentosConstrutor || ultima.resumoMudanca}</p>
          </div>
          <div className="impasse-lado">
            <div className="rotulo">Bloqueantes dos Revisores</div>
            <ul>
              {ultima.pareceres.flatMap((p, pi) =>
                p.bloqueantes.map((b, bi) => (
                  <li key={`${pi}-${bi}`}>
                    <strong>[{ROTULO_REVISOR[p.revisor]}]</strong> {b.titulo}: {b.detalhe}
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}

      {aviso && <div className="aviso-envio">{aviso}</div>}

      <div className="veredito-form">
        <textarea
          value={decisao}
          aria-label="Veredito"
          onChange={(e) => {
            setDecisao(e.target.value)
            setConfirmando(false)
          }}
          placeholder="Escreva seu Veredito (diretriz incontestável que será gravada em docs/vereditos.md)…"
          rows={2}
        />
        <button
          className="secundario"
          onClick={() => (confirmando ? void enviar('aprovar') : setConfirmando(true))}
          disabled={!decisao.trim() || enviando}
        >
          {confirmando ? 'Confirmar: aprovar com os Bloqueantes' : 'Aprovar o código atual'}
        </button>
        <button className="secundario" onClick={() => void enviar('mudar')} disabled={!decisao.trim() || enviando}>
          Exigir mudanças
        </button>
      </div>
      <AcoesTarefa key={tarefa.id} tarefa={tarefa} />
    </section>
  )
}
