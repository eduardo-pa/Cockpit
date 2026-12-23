import { useEffect, useRef, useState } from 'react'
import { SimboloAgente } from './Identidade'
import {
  ROTULO_AGENTE,
  ROTULO_FUNCAO,
  agenteLivre,
  atribuirPapel,
  mesmosPapeis,
  modeloLocalValido,
  opcoesPapel,
  validarPapeis,
  type FuncaoAgente,
  type Papeis
} from '../../domain/papeis'

const FUNCOES: FuncaoAgente[] = ['construtor', 'revisorPrincipal', 'revisorSecundario']

/** Desmontar ao desmarcar a opção descarta inclusive consultas que ainda estão em andamento. */
function ConsultaModelos({ modelo, aoEscolher, aplicando }: {
  modelo: string
  aoEscolher: (id: string) => void
  aplicando: boolean
}): React.JSX.Element {
  const [consulta, setConsulta] = useState<'inicial' | 'buscando' | 'falhou' | string[]>('inicial')
  const buscar = async (): Promise<void> => {
    setConsulta('buscando')
    try {
      setConsulta(await window.cockpit.papeis.listarModelosLocais())
    } catch {
      setConsulta('falhou')
    }
  }
  return (
    <>
      <div className="papeis-acoes">
        <button className="btn-pequeno" disabled={aplicando || consulta === 'buscando'} onClick={() => void buscar()}>
          {consulta === 'buscando' ? 'Consultando…' : 'Consultar modelos'}
        </button>
        <span className="papeis-aviso">Consulta o LM Studio sem enviar o projeto.</span>
      </div>
      {consulta === 'falhou' && (
        <p role="alert" className="papeis-erro">
          Não foi possível listar os modelos. Confira se o servidor do LM Studio está ativo em 127.0.0.1:1234 e tente de novo.
        </p>
      )}
      {Array.isArray(consulta) && (consulta.length === 0 ? (
        <p role="status" className="papeis-aviso">Nenhum identificador disponível. Carregue um modelo e consulte de novo.</p>
      ) : (
        <label>
          Modelos no LM Studio
          <select
            disabled={aplicando}
            value={consulta.includes(modelo) ? modelo : ''}
            onChange={(e) => aoEscolher(e.target.value)}
          >
            <option value="" disabled>Escolha um modelo para preencher o identificador</option>
            {consulta.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
      ))}
    </>
  )
}

/** Aplicar os Papéis exige confirmação porque reinicia a sessão do projeto. */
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
  const usaLocal = FUNCOES.some((funcao) => rascunho[funcao] === 'local')
  const configurandoLocal = rascunho.modeloLocal !== undefined
  const valido = !!validarPapeis(rascunho)
  /** Aviso de que uma edição desativou a reserva; some quando o humano volta a escolher. */
  const [reservaDesativada, setReservaDesativada] = useState<string | undefined>()
  const candidato = rascunho.reserva ?? agenteLivre(rascunho)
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
    if (ocupado || !valido) return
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
              onChange={(e) => {
                const novo = atribuirPapel(rascunho, funcao, e.target.value as Papeis[FuncaoAgente])
                if (rascunho.reserva && !novo.reserva) {
                  setReservaDesativada(`${ROTULO_AGENTE[rascunho.reserva]} passou a ocupar um Papel`)
                }
                editar(novo)
              }}
            >
              {opcoesPapel(rascunho, funcao).map((a) => (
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
          checked={configurandoLocal}
          disabled={aplicando || usaLocal}
          onChange={(e) => {
            const novo = { ...rascunho }
            if (e.target.checked) novo.modeloLocal = ''
            else {
              delete novo.modeloLocal
              // Sem a configuração não há quarto Agente: a reserva sai junto.
              if (novo.reserva) setReservaDesativada('a configuração do Agente local foi removida')
              delete novo.reserva
            }
            editar(novo)
          }}
        />
        Configurar Agente local (LM Studio)
      </label>
      {rascunho.modeloLocal !== undefined && (
        <div className="papeis-grade">
          <ConsultaModelos
            modelo={rascunho.modeloLocal}
            aoEscolher={(modeloLocal) => editar({ ...rascunho, modeloLocal })}
            aplicando={aplicando}
          />
          <label>
            Identificador do modelo local
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={200}
              value={rascunho.modeloLocal}
              disabled={aplicando}
              aria-describedby="orientacao-local"
              aria-invalid={!modeloLocalValido(rascunho.modeloLocal)}
              onChange={(e) => editar({ ...rascunho, modeloLocal: e.target.value })}
            />
          </label>
          <p id="orientacao-local" className="papeis-aviso">
            {!modeloLocalValido(rascunho.modeloLocal)
              ? 'Escolha um modelo na consulta ou digite o identificador sem espaços ou URL.'
              : usaLocal
                ? 'Para remover a configuração, primeiro escolha outro Agente no lugar do Agente local.'
                : 'Escolha Agente local em um dos Papéis acima, ou habilite-o como reserva abaixo, para usá-lo.'}
            {' '}O servidor em 127.0.0.1:1234 receberá o diff e o contexto quando ele for usado. Os outros Agentes continuam usando seus provedores.
          </p>
        </div>
      )}
      {candidato && (
        <>
          <label className="papeis-ambos">
            <input
              type="checkbox"
              checked={rascunho.reserva !== undefined}
              disabled={aplicando}
              aria-describedby="orientacao-reserva"
              onChange={(e) => {
                const novo = { ...rascunho }
                if (e.target.checked) novo.reserva = candidato
                else delete novo.reserva
                setReservaDesativada(undefined)
                editar(novo)
              }}
            />
            Usar {ROTULO_AGENTE[candidato]} como reserva
          </label>
          <p id="orientacao-reserva" className="papeis-aviso">
            A reserva só cobre a falha de um Revisor se ela for a única, a revisão for completa e o projeto não tiver
            mudado, no máximo uma vez por Rodada. Ela recebe o diff e o contexto da revisão
            {candidato === 'local'
              ? ' no servidor em 127.0.0.1:1234.'
              : ', que são enviados a um provedor remoto e podem gerar custo.'}
          </p>
        </>
      )}
      {reservaDesativada && (
        <p role="status" className="papeis-aviso">
          Reserva desativada: {reservaDesativada}. Para ter uma reserva, habilite-a de novo.
        </p>
      )}
      <label className="papeis-ambos">
        <input
          type="checkbox"
          checked={rascunho.sempreAmbos}
          disabled={aplicando}
          onChange={(e) => editar({ ...rascunho, sempreAmbos: e.target.checked })}
        />
        Sempre chamar os dois Revisores (toda Tarefa vira Tarefa crítica)
      </label>

      {rascunho.construtor === 'local' && (
        <p role="note" className="papeis-aviso">
          Construtor local experimental: requer o Codex CLI instalado e um modelo com suporte a ferramentas. Ele poderá
          escrever nos arquivos do projeto. Revisores remotos podem enviar o diff aos provedores deles.
        </p>
      )}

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
          <button className="btn-acao" disabled={!mudou || !valido || ocupado || aplicando} onClick={() => setConfirmando(true)}>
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
