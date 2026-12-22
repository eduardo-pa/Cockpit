import type { CandidatoSessao } from '../../main/registro-sessao'
import { Icone } from './Identidade'

interface Props {
  candidatos?: CandidatoSessao[]
  expirou?: boolean
  aoEscolher: (id: string) => void
  aoFechar: () => void
}

export function AvisoSessao({ candidatos, expirou, aoEscolher, aoFechar }: Props): React.JSX.Element {
  if (expirou && (!candidatos || candidatos.length === 0)) {
    return (
      <div className="aviso-sessao">
        <span>O tempo para detectar a nova sessão após /clear expirou. O chat permaneceu na sessão anterior.</span>
        <button className="btn-pequeno" onClick={aoFechar}>
          Fechar
        </button>
      </div>
    )
  }

  if (!candidatos || candidatos.length === 0) return <></>

  return (
    <section className="aviso-sessao" aria-label="Escolha de sessão">
      <div className="aviso-sessao-topo">
        <strong>Não foi possível identificar com segurança a nova sessão após /clear. Qual deseja acompanhar?</strong>
        <button className="btn-icone" onClick={aoFechar} aria-label="Fechar aviso">
          <Icone nome="fechar" tamanho={13} />
        </button>
      </div>
      <div className="aviso-sessao-lista">
        {candidatos.map((c) => (
          <button key={c.id} className="btn-pequeno" title={`${c.id} · ${new Date(c.criadoEm).toLocaleString('pt-BR')}`} onClick={() => aoEscolher(c.id)}>
            {c.id.slice(0, 8)} {c.confirmado ? '(repete sua pergunta)' : '(sem confirmação)'} · {new Date(c.criadoEm).toLocaleTimeString('pt-BR')}
          </button>
        ))}
      </div>
    </section>
  )
}
