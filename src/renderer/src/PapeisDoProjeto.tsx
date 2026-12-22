import { useEffect, useRef, useState } from 'react'
import { SimboloAgente } from './Identidade'
import {
  AGENTES,
  ROTULO_AGENTE,
  ROTULO_FUNCAO,
  atribuirPapel,
  mesmosPapeis,
  type FuncaoAgente,
  type Papeis
} from '../../domain/papeis'

const FUNCOES: FuncaoAgente[] = ['construtor', 'revisorPrincipal', 'revisorSecundario']

/**
 * Escolha das 6 permutações de Agentes por projeto (ADR 0005). Trocar um papel troca com quem o tinha,
 * então o rascunho é sempre uma permutação válida. Aplicar exige confirmação porque reinicia a sessão.
 */
export function PapeisDoProjeto({
  papeis,
  ocupado,
  aoAplicar,
  aoFechar
}: {
  papeis: Papeis
  /** Rodada ou Impasse em andamento: a troca fica bloqueada (e uma confirmação pendente é cancelada). */
  ocupado: boolean
  aoAplicar: (papeis: Papeis) => Promise<{ ok: boolean; motivo?: string }>
  aoFechar: () => void
}): React.JSX.Element {
  const [rascunho, setRascunho] = useState(papeis)
  const [confirmando, setConfirmando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [erro, setErro] = useState<string | undefined>()
  const mudou = !mesmosPapeis(rascunho, papeis)
  const dialogo = useRef<HTMLElement>(null)

  // Foco entra no diálogo e volta para quem o abriu.
  useEffect(() => {
    const anterior = document.activeElement
    dialogo.current?.querySelector('select')?.focus()
    return () => {
      if (anterior instanceof HTMLElement) anterior.focus()
    }
  }, [])

  const prenderFoco = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab') return
    const focaveis = dialogo.current!.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)')
    const borda = e.shiftKey ? focaveis[0] : focaveis[focaveis.length - 1]
    if (document.activeElement !== borda) return
    e.preventDefault()
    ;(e.shiftKey ? focaveis[focaveis.length - 1] : focaveis[0])?.focus()
  }

  useEffect(() => {
    if (ocupado) setConfirmando(false)
  }, [ocupado])

  const editar = (novo: Papeis): void => {
    setRascunho(novo)
    setConfirmando(false)
    setErro(undefined)
  }

  const aplicar = async (): Promise<void> => {
    if (ocupado) return
    setAplicando(true)
    setErro(undefined)
    try {
      const res = await aoAplicar(rascunho)
      if (!res.ok) setErro(res.motivo ?? 'Não foi possível trocar os papéis.')
    } catch {
      // A página recarrega quando a troca dá certo; aqui só chega falha real.
      setErro('Falha ao trocar os papéis.')
    } finally {
      setAplicando(false)
      setConfirmando(false)
    }
  }

  return (
    <div className="modal-fundo" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
    <section
      className="papeis-projeto"
      role="dialog"
      aria-modal="true"
      aria-label="Papéis dos Agentes"
      ref={dialogo}
      onKeyDown={prenderFoco}
    >
      <div className="quadro-topo">
        <strong>Papéis dos Agentes neste projeto</strong>
        <button className="btn-pequeno" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <div className="papeis-grade">
        {FUNCOES.map((funcao) => (
          <label key={funcao}>
            <span className="papeis-funcao">
              <SimboloAgente agente={rascunho[funcao]} tamanho={14} />
              {ROTULO_FUNCAO[funcao]}
            </span>
            <select
              value={rascunho[funcao]}
              disabled={aplicando}
              onChange={(e) => editar(atribuirPapel(rascunho, funcao, e.target.value as Papeis[FuncaoAgente]))}
            >
              {AGENTES.map((a) => (
                <option key={a} value={a}>
                  {ROTULO_AGENTE[a]}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label className="papeis-ambos">
        <input
          type="checkbox"
          checked={rascunho.sempreAmbos}
          disabled={aplicando}
          onChange={(e) => editar({ ...rascunho, sempreAmbos: e.target.checked })}
        />
        Sempre chamar os dois Revisores (toda Tarefa vira Tarefa crítica)
      </label>

      {ocupado && (
        <p className="papeis-aviso">Há Rodada ou Impasse em andamento: conclua ou dê o Veredito antes de trocar os papéis.</p>
      )}
      {mudou && !ocupado && (
        <p className="papeis-aviso">
          Aplicar reinicia a sessão do projeto: o terminal{papeis.construtor === 'claude' ? ' e o chat' : ''} atuais são
          encerrados. O histórico de Tarefas e Vereditos permanece.
        </p>
      )}
      {erro && <p className="papeis-erro">{erro}</p>}

      <div className="papeis-acoes">
        {/* `|| ocupado` troca o botão já neste render; o effect só limpa o estado depois. */}
        {!confirmando || ocupado ? (
          <button className="btn-acao" disabled={!mudou || ocupado || aplicando} onClick={() => setConfirmando(true)}>
            Aplicar papéis…
          </button>
        ) : (
          <>
            <button className="btn-acao" disabled={aplicando || ocupado} onClick={() => void aplicar()}>
              Confirmar e reiniciar a sessão
            </button>
            <button disabled={aplicando} onClick={() => setConfirmando(false)}>
              Voltar
            </button>
          </>
        )}
      </div>
    </section>
    </div>
  )
}
