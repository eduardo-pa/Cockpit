import { useCallback, useEffect, useState } from 'react'
import type { ResumoConsumo } from '../../domain/consumo'
import type { Tarefa } from '../../domain/rodadas'
import type { EntradaPasta } from '../../main/arquivos-projeto'

type AbaLateral = 'arquivos' | 'historico' | 'limites'

interface Props {
  pastaProjeto: string
  ehGit: boolean
  historico: Tarefa[]
  tarefaSelecionadaId?: string
  consumo?: ResumoConsumo
  aoAbrirPasta: () => void
  aoInicializarGit: () => void
  aoSelecionarArquivo: (caminho: string) => void
  aoSelecionarTarefa: (tarefa: Tarefa) => void
}

const ROTULO_ESTADO: Record<Tarefa['estado'], string> = {
  em_andamento: 'Em andamento',
  em_revisao: 'Em revisão',
  acordo: 'Acordo',
  impasse: 'Impasse',
  erro_revisor: 'Atenção'
}

const ROTULO_AGENTE: Record<'claude' | 'agy' | 'codex', string> = {
  claude: 'Claude',
  agy: 'Antigravity',
  codex: 'Codex'
}

const formatarNumero = (n: number): string => n.toLocaleString('pt-BR')

function NoPasta({
  entrada,
  nivel,
  aoSelecionarArquivo
}: {
  entrada: EntradaPasta
  nivel: number
  aoSelecionarArquivo: (caminho: string) => void
}): React.JSX.Element {
  const [aberta, setAberta] = useState(false)
  const [filhos, setFilhos] = useState<EntradaPasta[] | undefined>()
  const [erro, setErro] = useState<string | undefined>()

  const alternar = async (): Promise<void> => {
    if (!entrada.diretorio) {
      aoSelecionarArquivo(entrada.caminho)
      return
    }
    const proximo = !aberta
    setAberta(proximo)
    if (proximo && filhos === undefined) {
      try {
        setErro(undefined)
        setFilhos(await window.cockpit.projeto.listarArquivos(entrada.caminho))
      } catch (e) {
        setErro(e instanceof Error ? e.message : 'Falha ao listar pasta.')
      }
    }
  }

  return (
    <div>
      <button
        className={`arvore-item ${entrada.diretorio ? 'pasta' : 'arquivo'}`}
        style={{ paddingLeft: `${10 + nivel * 14}px` }}
        onClick={() => void alternar()}
        title={entrada.caminho}
      >
        <span className="arvore-icone">{entrada.diretorio ? (aberta ? '▾' : '▸') : '·'}</span>
        <span className="arvore-nome">{entrada.nome}</span>
      </button>
      {erro && (
        <div className="lateral-erro" style={{ paddingLeft: `${22 + nivel * 14}px` }}>
          {erro}
        </div>
      )}
      {aberta &&
        filhos?.map((f) => (
          <NoPasta key={f.caminho} entrada={f} nivel={nivel + 1} aoSelecionarArquivo={aoSelecionarArquivo} />
        ))}
    </div>
  )
}

export function BarraLateral({
  pastaProjeto,
  ehGit,
  historico,
  tarefaSelecionadaId,
  consumo,
  aoAbrirPasta,
  aoInicializarGit,
  aoSelecionarArquivo,
  aoSelecionarTarefa
}: Props): React.JSX.Element {
  const [aba, setAba] = useState<AbaLateral>('arquivos')
  const [raiz, setRaiz] = useState<EntradaPasta[]>([])
  const [erroRaiz, setErroRaiz] = useState<string | undefined>()
  const [versaoArvore, setVersaoArvore] = useState(0)

  const carregarRaiz = useCallback(async () => {
    if (!pastaProjeto) {
      setRaiz([])
      return
    }
    try {
      setErroRaiz(undefined)
      setRaiz(await window.cockpit.projeto.listarArquivos(''))
      setVersaoArvore((v) => v + 1)
    } catch (e) {
      setErroRaiz(e instanceof Error ? e.message : 'Falha ao listar arquivos.')
    }
  }, [pastaProjeto])

  useEffect(() => {
    void carregarRaiz()
  }, [carregarRaiz])

  const nomePasta = pastaProjeto.split(/[\\/]/).filter(Boolean).at(-1) ?? pastaProjeto

  return (
    <aside className="barra-lateral">
      <div className="projeto-topo">
        <div className="projeto-info" title={pastaProjeto}>
          <span className="projeto-nome">{nomePasta || 'Sem projeto'}</span>
          <span className="projeto-caminho">{pastaProjeto}</span>
        </div>
        <button className="btn-pequeno" onClick={aoAbrirPasta}>
          Abrir pasta
        </button>
      </div>

      {!ehGit && pastaProjeto && (
        <div className="aviso-git">
          <span>Esta pasta não usa Git.</span>
          <button className="btn-pequeno" onClick={aoInicializarGit}>
            Inicializar Git
          </button>
        </div>
      )}

      <nav className="abas-lateral" role="tablist">
        <button className={aba === 'arquivos' ? 'ativa' : ''} onClick={() => setAba('arquivos')}>
          Arquivos
        </button>
        <button className={aba === 'historico' ? 'ativa' : ''} onClick={() => setAba('historico')}>
          Histórico
        </button>
        <button className={aba === 'limites' ? 'ativa' : ''} onClick={() => setAba('limites')}>
          Limites
        </button>
      </nav>

      <div className="lateral-corpo">
        {aba === 'arquivos' && (
          <div className="arvore">
            <div className="arvore-acoes">
              <button className="btn-texto" onClick={() => void carregarRaiz()}>
                Atualizar
              </button>
            </div>
            {erroRaiz && <div className="lateral-erro">{erroRaiz}</div>}
            {raiz.map((entrada) => (
              <NoPasta
                key={`${pastaProjeto}:${versaoArvore}:${entrada.caminho}`}
                entrada={entrada}
                nivel={0}
                aoSelecionarArquivo={aoSelecionarArquivo}
              />
            ))}
          </div>
        )}

        {aba === 'historico' && (
          <div className="lista-historico">
            {historico.length === 0 && <div className="lateral-vazio">Nenhuma Tarefa revisada ainda.</div>}
            {historico.map((t) => (
              <button
                key={t.id}
                className={`item-historico ${t.id === tarefaSelecionadaId ? 'ativa' : ''}`}
                onClick={() => aoSelecionarTarefa(t)}
              >
                <div className="item-historico-topo">
                  <span className={`selo-estado estado-${t.estado}`}>{ROTULO_ESTADO[t.estado]}</span>
                  {t.critica && <span className="selo-critica">Tarefa crítica</span>}
                  <span className="item-historico-rodadas">{t.rodadas.length} Rod.</span>
                </div>
                <div className="item-historico-titulo">{t.titulo}</div>
              </button>
            ))}
          </div>
        )}

        {aba === 'limites' && (
          <div className="lista-limites">
            {(consumo?.porAgente ?? []).map((a) => (
              <div key={a.agente} className="cartao-limite">
                <div className="cartao-limite-topo">
                  <span className="agente-nome">{ROTULO_AGENTE[a.agente]}</span>
                  {a.estimativa && <span className="selo-estimativa">estimativa</span>}
                </div>
                <div className="limite-linha">
                  <span>Hoje</span>
                  <strong>{formatarNumero(a.hoje.total)} tokens</strong>
                </div>
                <div className="limite-detalhe">
                  {formatarNumero(a.hoje.entrada)} entr. · {formatarNumero(a.hoje.saida)} saíd.
                </div>
                <div className="limite-linha">
                  <span>7 dias</span>
                  <strong>{formatarNumero(a.semana.total)} tokens</strong>
                </div>
                <div className="limite-detalhe">
                  {formatarNumero(a.semana.entrada)} entr. · {formatarNumero(a.semana.saida)} saíd.
                </div>
              </div>
            ))}
            {!consumo && <div className="lateral-vazio">Carregando consumo...</div>}
          </div>
        )}
      </div>
    </aside>
  )
}
