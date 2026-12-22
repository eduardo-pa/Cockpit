import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { ResumoConsumo } from '../../domain/consumo'
import type { Tarefa } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto } from '../../main/arquivos-projeto'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import { aplicarLinhas, chatVazio, type EstadoChat } from '../../shared/chat'
import { BarraLateral } from './BarraLateral'
import { CaixaDeTexto } from './CaixaDeTexto'
import { Chat } from './Chat'
import { PreviaLateral, type AbaPrevia } from './PreviaLateral'
import { QuadroImpasse } from './QuadroImpasse'
import { Terminal } from './Terminal'

type Acao = { tipo: 'reiniciar' } | { tipo: 'linhas'; linhas: string[] }

function reduzir(estado: EstadoChat, acao: Acao): EstadoChat {
  return acao.tipo === 'reiniciar' ? chatVazio() : aplicarLinhas(estado, acao.linhas)
}

/** Tempo sem resultado de uma ferramenta até sugerir que o Claude espera o humano no terminal. */
const ESPERA_PERMISSAO_MS = 3000

export function App(): React.JSX.Element {
  const [chat, despachar] = useReducer(reduzir, undefined, chatVazio)
  const [gavetaAberta, setGavetaAberta] = useState(false)
  const [talvezEsperando, setTalvezEsperando] = useState(false)
  const [chamadaRevisao, setChamadaRevisao] = useState<{ tarefa: string; emAndamento: boolean } | undefined>()

  const [lateralAberta, setLateralAberta] = useState(true)
  const [previaAberta, setPreviaAberta] = useState(false)
  const [abaPrevia, setAbaPrevia] = useState<AbaPrevia>('revisoes')

  const [pastaProjeto, setPastaProjeto] = useState('')
  const [ehGit, setEhGit] = useState(true)
  const [tarefaAtiva, setTarefaAtiva] = useState<Tarefa | undefined>()
  const [tarefaPrevia, setTarefaPrevia] = useState<Tarefa | undefined>()
  const [historico, setHistorico] = useState<Tarefa[]>([])
  const [consumo, setConsumo] = useState<ResumoConsumo | undefined>()

  const [diff, setDiff] = useState<DiffProjeto | undefined>()
  const [erroDiff, setErroDiff] = useState<string | undefined>()
  const [arquivo, setArquivo] = useState<ConteudoArquivoProjeto | undefined>()
  const [erroArquivo, setErroArquivo] = useState<string | undefined>()

  const reqArquivoRef = useRef(0)
  const reqDiffRef = useRef(0)
  const versaoProjetoRef = useRef(0)

  const carregarHistorico = useCallback(async () => {
    const versao = versaoProjetoRef.current
    try {
      const lista = await window.cockpit.revisao.historico()
      if (versao === versaoProjetoRef.current) setHistorico(lista)
    } catch {
      // Ignora erro transitório ao atualizar histórico.
    }
  }, [])

  const carregarDiff = useCallback(async () => {
    const reqId = ++reqDiffRef.current
    const versao = versaoProjetoRef.current
    try {
      setErroDiff(undefined)
      const proximo = await window.cockpit.projeto.diff()
      if (reqId === reqDiffRef.current && versao === versaoProjetoRef.current) setDiff(proximo)
    } catch (e) {
      if (reqId !== reqDiffRef.current || versao !== versaoProjetoRef.current) return
      setDiff(undefined)
      setErroDiff(e instanceof Error ? e.message : 'Falha ao obter diff.')
    }
  }, [])

  useEffect(() => {
    void window.cockpit.projeto
      .info()
      .then((info) => {
        setPastaProjeto(info.pasta)
        setEhGit(info.ehGit)
      })
      .catch(() => {})
    void window.cockpit.revisao
      .estado()
      .then((t) => {
        if (t) {
          setTarefaAtiva(t)
          setTarefaPrevia(t)
        }
      })
      .catch(() => {})
    void carregarHistorico()
    void window.cockpit.consumo
      .resumo()
      .then(setConsumo)
      .catch(() => {})

    const cancelar = [
      window.cockpit.chat.aoReiniciar(() => despachar({ tipo: 'reiniciar' })),
      window.cockpit.chat.aoReceberLinhas((linhas) => despachar({ tipo: 'linhas', linhas })),
      window.cockpit.revisao.aoChamar((evento) => setChamadaRevisao(evento)),
      window.cockpit.revisao.aoAtualizar((tarefa) => {
        setTarefaAtiva(tarefa)
        setTarefaPrevia(tarefa)
        void carregarHistorico()
        if (tarefa.estado === 'impasse' || tarefa.estado === 'erro_revisor' || tarefa.estado === 'em_revisao') {
          setPreviaAberta(true)
          setAbaPrevia('revisoes')
        }
      }),
      window.cockpit.consumo.aoAtualizar(setConsumo)
    ]
    window.cockpit.chat.pronto()
    return () => cancelar.forEach((c) => c())
  }, [carregarHistorico])

  // Pedidos de permissão não aparecem no registro: se alguma ferramenta fica
  // sem resultado por um tempo, o Claude provavelmente está esperando no terminal.
  const pendente = chat.itens.findLast((i) => i.tipo === 'ferramenta' && !i.resultado)?.id
  useEffect(() => {
    setTalvezEsperando(false)
    if (!pendente) return
    const t = setTimeout(() => setTalvezEsperando(true), ESPERA_PERMISSAO_MS)
    return () => clearTimeout(t)
  }, [pendente])

  const abrirArquivo = async (caminho: string): Promise<void> => {
    const reqId = ++reqArquivoRef.current
    const versao = versaoProjetoRef.current
    setPreviaAberta(true)
    setAbaPrevia('arquivo')
    try {
      setErroArquivo(undefined)
      const lido = await window.cockpit.projeto.lerArquivo(caminho)
      if (reqId === reqArquivoRef.current && versao === versaoProjetoRef.current) setArquivo(lido)
    } catch (e) {
      if (reqId !== reqArquivoRef.current || versao !== versaoProjetoRef.current) return
      setArquivo(undefined)
      setErroArquivo(e instanceof Error ? e.message : 'Falha ao ler arquivo.')
    }
  }

  const abrirDiff = (): void => {
    setPreviaAberta(true)
    setAbaPrevia('diff')
    void carregarDiff()
  }

  const escolherPasta = async (): Promise<void> => {
    const res = await window.cockpit.projeto.escolherPasta()
    if (!res.ok) return
    versaoProjetoRef.current += 1
    reqArquivoRef.current += 1
    reqDiffRef.current += 1
    setArquivo(undefined)
    setErroArquivo(undefined)
    setDiff(undefined)
    setErroDiff(undefined)
    setTarefaAtiva(undefined)
    setTarefaPrevia(undefined)
    setHistorico([])
    if (res.pasta) setPastaProjeto(res.pasta)
    void window.cockpit.projeto
      .info()
      .then((info) => {
        setPastaProjeto(info.pasta)
        setEhGit(info.ehGit)
      })
      .catch(() => {})
    void carregarHistorico()
    void window.cockpit.consumo
      .resumo()
      .then(setConsumo)
      .catch(() => {})
  }

  const inicializarGit = async (): Promise<void> => {
    const res = await window.cockpit.projeto.gitInit()
    if (res.ok) setEhGit(true)
  }

  return (
    <div className="app">
      <header className="topo">
        <button className="btn-texto" onClick={() => setLateralAberta((a) => !a)} title="Alternar barra lateral">
          ☰
        </button>
        <span className="marca">Cockpit</span>
        <span className="titulo-sessao">{chat.titulo ?? 'Nova sessão'}</span>
        {chamadaRevisao && (
          <span className={`selo-mcp ${chamadaRevisao.emAndamento ? 'ativo' : ''}`}>
            {chamadaRevisao.emAndamento ? `Em revisão: ${chamadaRevisao.tarefa}` : `Revisão concluída: ${chamadaRevisao.tarefa}`}
          </span>
        )}
        <button className="btn-pequeno" onClick={abrirDiff}>
          Diff
        </button>
        <button className="btn-pequeno" onClick={() => setPreviaAberta((a) => !a)}>
          {previaAberta ? 'Ocultar prévia' : 'Prévia'}
        </button>
      </header>

      <div className="corpo">
        {lateralAberta && (
          <BarraLateral
            pastaProjeto={pastaProjeto}
            ehGit={ehGit}
            historico={historico}
            tarefaSelecionadaId={tarefaPrevia?.id}
            consumo={consumo}
            aoAbrirPasta={() => void escolherPasta()}
            aoInicializarGit={() => void inicializarGit()}
            aoSelecionarArquivo={(c) => void abrirArquivo(c)}
            aoSelecionarTarefa={(t) => {
              setTarefaPrevia(t)
              setPreviaAberta(true)
              setAbaPrevia('revisoes')
            }}
          />
        )}

        <div className="coluna-central">
          <main className="centro">
            <Chat itens={chat.itens} />
          </main>

          {tarefaAtiva && (tarefaAtiva.estado === 'impasse' || tarefaAtiva.estado === 'erro_revisor') && (
            <QuadroImpasse
              key={tarefaAtiva.id}
              tarefa={tarefaAtiva}
              aoVerRevisoes={() => {
                setTarefaPrevia(tarefaAtiva)
                setPreviaAberta(true)
                setAbaPrevia('revisoes')
              }}
              aoEnviarVeredito={(id, dec) => window.cockpit.revisao.enviarVeredito(id, dec)}
            />
          )}

          {talvezEsperando && !gavetaAberta && (
            <div className="aviso">
              O Claude pode estar esperando sua resposta no terminal.
              <button onClick={() => setGavetaAberta(true)}>Abrir terminal</button>
            </div>
          )}

          <CaixaDeTexto
            aoEnviar={(texto) => window.cockpit.chat.enviar(texto)}
            aoAbrirTerminal={() => setGavetaAberta(true)}
          />

          <section className={`gaveta ${gavetaAberta ? 'aberta' : ''}`}>
            <button className="puxador" onClick={() => setGavetaAberta((a) => !a)}>
              {gavetaAberta ? '▾' : '▴'} Terminal
            </button>
            <div className="gaveta-conteudo">
              <Terminal ativo={gavetaAberta} />
            </div>
          </section>
        </div>

        {previaAberta && (
          <PreviaLateral
            aba={abaPrevia}
            aoMudarAba={(nova) => {
              setAbaPrevia(nova)
              if (nova === 'diff') void carregarDiff()
            }}
            aoFechar={() => setPreviaAberta(false)}
            tarefa={tarefaPrevia}
            diff={diff}
            erroDiff={erroDiff}
            aoAtualizarDiff={() => void carregarDiff()}
            arquivo={arquivo}
            erroArquivo={erroArquivo}
          />
        )}
      </div>
    </div>
  )
}
