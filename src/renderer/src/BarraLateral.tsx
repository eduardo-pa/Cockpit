import { useCallback, useEffect, useState } from 'react'
import type { Papeis } from '../../domain/papeis'
import type { Tarefa } from '../../domain/rodadas'
import type { EntradaPasta } from '../../main/arquivos-projeto'
import type { NomeAgente } from '../../domain/revisor'
import { DesempenhoRevisores } from './DesempenhoRevisores'
import { Icone, SimboloAgente } from './Identidade'
import { Limites, type EscopoConsumo } from './Limites'

type AbaLateral = 'arquivos' | 'historico' | 'limites'

interface Props {
  /** Escondida em vez de desmontada, para a árvore continuar expandida. */
  oculta?: boolean
  pastaProjeto: string
  ehGit: boolean
  historico: Tarefa[]
  tarefaAtivaId?: string
  tarefaSelecionadaId?: string
  arquivoSelecionado?: string
  atualizacaoArquivos?: number
  papeis?: Papeis
  aoAbrirPapeis: () => void
  aoInicializarGit: () => void
  aoSelecionarArquivo: (caminho: string) => void
  aoSelecionarTarefa: (tarefa: Tarefa) => void
}

export const ROTULO_ESTADO: Record<Tarefa['estado'], string> = {
  em_andamento: 'Em andamento',
  em_revisao: 'Em revisão',
  acordo: 'Acordo',
  impasse: 'Impasse',
  erro_revisor: 'Atenção',
  encerrada: 'Encerrada'
}

const NOME_CURTO: Record<NomeAgente, string> = { claude: 'Claude', codex: 'Codex', agy: 'Gemini', local: 'Local' }

const ABAS = [
  { id: 'arquivos', rotulo: 'Arquivos', icone: 'arquivo' },
  { id: 'historico', rotulo: 'Histórico', icone: 'historico' },
  { id: 'limites', rotulo: 'Limites', icone: 'limites' }
] as const

const EXTENSAO_CODIGO = /\.(tsx?|jsx?|mjs|cjs|css|html|json|ya?ml|py|rs|go|java|cs|sh|ps1)$/i

function NoPasta({
  entrada,
  nivel,
  selecionado,
  aoSelecionarArquivo
}: {
  entrada: EntradaPasta
  nivel: number
  selecionado?: string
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

  const ativo = !entrada.diretorio && entrada.caminho === selecionado

  return (
    <div>
      <button
        className={`arvore-item ${entrada.diretorio ? 'pasta' : 'arquivo'} ${ativo ? 'ativa' : ''}`}
        style={{ paddingLeft: `${8 + nivel * 12}px` }}
        onClick={() => void alternar()}
        title={entrada.caminho}
        aria-expanded={entrada.diretorio ? aberta : undefined}
        aria-current={ativo ? 'true' : undefined}
      >
        <span className="arvore-seta">
          {entrada.diretorio && <Icone nome={aberta ? 'chevronBaixo' : 'chevronDireita'} tamanho={11} />}
        </span>
        <Icone
          nome={entrada.diretorio ? (aberta ? 'pastaAberta' : 'pasta') : EXTENSAO_CODIGO.test(entrada.nome) ? 'codigo' : 'arquivo'}
          tamanho={13}
        />
        <span className="arvore-nome">{entrada.nome}</span>
      </button>
      {erro && (
        <div className="lateral-erro" style={{ paddingLeft: `${22 + nivel * 12}px` }}>
          {erro}
        </div>
      )}
      {aberta &&
        filhos?.map((f) => (
          <NoPasta
            key={f.caminho}
            entrada={f}
            nivel={nivel + 1}
            selecionado={selecionado}
            aoSelecionarArquivo={aoSelecionarArquivo}
          />
        ))}
    </div>
  )
}

export function BarraLateral({
  oculta,
  pastaProjeto,
  ehGit,
  historico,
  tarefaAtivaId,
  tarefaSelecionadaId,
  arquivoSelecionado,
  atualizacaoArquivos,
  papeis,
  aoAbrirPapeis,
  aoInicializarGit,
  aoSelecionarArquivo,
  aoSelecionarTarefa
}: Props): React.JSX.Element {
  const [aba, setAba] = useState<AbaLateral>('arquivos')
  const [escopo, setEscopo] = useState<EscopoConsumo>('projeto')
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
  }, [carregarRaiz, atualizacaoArquivos])

  const agentes = papeis
    ? ([
        [papeis.construtor, 'Construtor'],
        [papeis.revisorPrincipal, 'Revisor 1'],
        [papeis.revisorSecundario, 'Revisor 2']
      ] as const)
    : []

  return (
    <aside className="barra-lateral" aria-label="Explorer" hidden={oculta}>
      <nav className="abas-lateral" role="tablist">
        {ABAS.map((a) => (
          <button key={a.id} role="tab" aria-selected={aba === a.id} onClick={() => setAba(a.id)}>
            <Icone nome={a.icone} tamanho={13} />
            {a.rotulo}
          </button>
        ))}
      </nav>

      {!ehGit && pastaProjeto && (
        <div className="aviso-git">
          <span>Esta pasta não usa Git.</span>
          <button className="btn-pequeno" onClick={aoInicializarGit}>
            Inicializar Git
          </button>
        </div>
      )}

      <div className="lateral-corpo">
        {aba === 'arquivos' && (
          <div className="arvore">
            <div className="arvore-titulo">
              <span className="arvore-pasta" title={pastaProjeto}>
                {pastaProjeto.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Sem projeto'}
              </span>
              <button className="btn-icone" aria-label="Atualizar" title="Atualizar arquivos" onClick={() => void carregarRaiz()}>
                <Icone nome="atualizar" tamanho={12} />
              </button>
            </div>
            {erroRaiz && <div className="lateral-erro">{erroRaiz}</div>}
            {raiz.map((entrada) => (
              <NoPasta
                key={`${pastaProjeto}:${versaoArvore}:${entrada.caminho}`}
                entrada={entrada}
                nivel={0}
                selecionado={arquivoSelecionado}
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
                <span className="item-historico-titulo">{t.titulo}</span>
                <span className="item-historico-topo">
                  <span className={`selo-estado estado-${t.estado}`}>
                    {t.estado === 'em_revisao' && t.id !== tarefaAtivaId ? 'Interrompida' : ROTULO_ESTADO[t.estado]}
                  </span>
                  {t.critica && <span className="selo-critica">Tarefa crítica</span>}
                  <span className="item-historico-rodadas">{t.rodadas.length} Rod.</span>
                </span>
              </button>
            ))}
          </div>
        )}

        {aba === 'limites' && (
          <>
            <DesempenhoRevisores key={`desempenho:${pastaProjeto}`} historico={historico} />
            <Limites
              key={pastaProjeto}
              pasta={pastaProjeto}
              visivel={!oculta}
              escopo={escopo}
              aoMudarEscopo={setEscopo}
            />
          </>
        )}
      </div>

      {papeis && (
        <section className="agentes" aria-label="Agentes">
          <div className="arvore-titulo">
            <span>Agentes</span>
            <button className="btn-icone" aria-label="Configurar papéis" title="Configurar papéis" onClick={aoAbrirPapeis}>
              <Icone nome="ajustes" tamanho={13} />
            </button>
          </div>
          {agentes.map(([agente, funcao]) => (
            <button key={funcao} className="agente" onClick={aoAbrirPapeis}>
              <SimboloAgente agente={agente} tamanho={14} />
              <span className="agente-nome">{NOME_CURTO[agente]}</span>{' '}
              <span className="agente-funcao">{funcao}</span>
            </button>
          ))}
        </section>
      )}
    </aside>
  )
}
