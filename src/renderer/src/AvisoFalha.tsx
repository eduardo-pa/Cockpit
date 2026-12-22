import { Icone } from './Identidade'

export interface AcaoAviso {
  rotulo: string
  aoClicar: () => void
  desabilitada?: boolean
}

interface Props {
  mensagem: string
  acoes?: AcaoAviso[]
  aoFechar?: () => void
}

/** Aviso de falha visível ao humano (terminal que não inicia, pasta/Git/sessão que falham). */
export function AvisoFalha({ mensagem, acoes = [], aoFechar }: Props): React.JSX.Element {
  return (
    <div className="aviso-falha" role="alert">
      <span>{mensagem}</span>
      <span className="aviso-falha-acoes">
        {acoes.map((a) => (
          <button key={a.rotulo} className="btn-pequeno" disabled={a.desabilitada} onClick={a.aoClicar}>
            {a.rotulo}
          </button>
        ))}
        {aoFechar && (
          <button className="btn-icone" onClick={aoFechar} aria-label="Fechar aviso">
            <Icone nome="fechar" tamanho={13} />
          </button>
        )}
      </span>
    </div>
  )
}
