import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { ROTULO_AGENTE, type Papeis } from '../../domain/papeis'
import type { Tarefa } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto } from '../../main/arquivos-projeto'
import type { CandidatoSessao } from '../../main/registro-sessao'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import { aplicarLinhas, chatVazio, type EstadoChat } from '../../shared/chat'
import { AvisoFalha } from './AvisoFalha'
import { AvisoSessao } from './AvisoSessao'
import { BarraLateral, ROTULO_ESTADO } from './BarraLateral'
import { CaixaDeTexto } from './CaixaDeTexto'
import { Chat } from './Chat'
import { ConstrutorLocal } from './ConstrutorLocal'
import { Icone, IlustracaoInicio, MarcaCockpit, SimboloAgente } from './Identidade'
import { PapeisDoProjeto } from './PapeisDoProjeto'
import { PreviaLateral, type AbaPrevia } from './PreviaLateral'
import { QuadroImpasse } from './QuadroImpasse'
import { RevisaoManual } from './RevisaoManual'
import { Terminal, type EstadoTerminal } from './Terminal'

type Acao = { tipo: 'reiniciar' } | { tipo: 'linhas'; linhas: string[] }

function reduzir(estado: EstadoChat, acao: Acao): EstadoChat {
  return acao.tipo === 'reiniciar' ? chatVazio() : aplicarLinhas(estado, acao.linhas)
}

/** Tempo sem resultado de uma ferramenta até sugerir que o Claude espera o humano no terminal. */
const ESPERA_PERMISSAO_MS = 3000

/** Abaixo disto só uma lateral fica aberta por vez, para não comprimir o centro. */
const LARGURA_ESTREITA = 1120
const estaEstreita = (): boolean => window.innerWidth < LARGURA_ESTREITA
/** Eventos de fim de revisão e de resposta chegam juntos: um só recálculo do diff. */
const AGRUPAR_EVENTOS_MS = 300
const LARGURA_LATERAL = 235
/** 420px livres para o centro mais os 5px da divisória. */
const RESERVA_CENTRO = 425

const SUGESTOES = [
  { icone: 'explorar', rotulo: 'Explorar projeto', rascunho: 'Explore este projeto e me explique ' },
  { icone: 'criar', rotulo: 'Criar recurso', rascunho: 'Quero criar um recurso que ' },
  { icone: 'bug', rotulo: 'Corrigir bug', rascunho: 'Corrija este bug: ' }
] as const

export function App(): React.JSX.Element {
  const [chat, despachar] = useReducer(reduzir, undefined, chatVazio)
  const [gavetaAberta, setGavetaAberta] = useState(false)
  const [talvezEsperando, setTalvezEsperando] = useState(false)
  const [chamadaRevisao, setChamadaRevisao] = useState<{ tarefa: string; emAndamento: boolean } | undefined>()
  const [candidatosSessao, setCandidatosSessao] = useState<CandidatoSessao[] | undefined>()
  const [trocaExpirada, setTrocaExpirada] = useState(false)
  const [pedidoRascunho, setPedidoRascunho] = useState<{ texto: string } | undefined>()

  const [papeisInfo, setPapeisInfo] = useState<{ papeis: Papeis; ocupado: boolean } | undefined>()
  const [papeisAbertos, setPapeisAbertos] = useState(false)
  // Sem escolha explícita, a revisão manual abre sozinha só com Construtor externo.
  const [revisaoManualAberta, setRevisaoManualAberta] = useState<boolean | undefined>()
  const reqPapeisRef = useRef(0)
  // Após trocar de pasta os papéis antigos não valem até a nova leitura.
  const [papeisPendentes, setPapeisPendentes] = useState(false)
  const [erroPapeis, setErroPapeis] = useState(false)

  const [larguraJanela, setLarguraJanela] = useState(window.innerWidth)
  const estreita = larguraJanela < LARGURA_ESTREITA
  const [lateralAberta, setLateralAberta] = useState(true)
  const [previaAberta, setPreviaAberta] = useState(() => !estaEstreita())
  const [abaPrevia, setAbaPrevia] = useState<AbaPrevia>('diff')
  const [larguraPrevia, setLarguraPrevia] = useState<number | undefined>()

  const [pastaProjeto, setPastaProjeto] = useState('')
  const [ehGit, setEhGit] = useState(true)
  const [ramo, setRamo] = useState<string | undefined>()
  const [tarefaAtiva, setTarefaAtiva] = useState<Tarefa | undefined>()
  const ultimaTarefaRef = useRef<Tarefa | undefined>(undefined)
  const [tarefaPrevia, setTarefaPrevia] = useState<Tarefa | undefined>()
  const [historico, setHistorico] = useState<Tarefa[]>([])

  const [diff, setDiff] = useState<DiffProjeto | undefined>()
  const [erroDiff, setErroDiff] = useState<string | undefined>()
  const [atualizacaoArquivos, setAtualizacaoArquivos] = useState(0)
  const [caminhoArquivo, setCaminhoArquivo] = useState<string | undefined>()
  const [arquivo, setArquivo] = useState<ConteudoArquivoProjeto | undefined>()
  const [erroArquivo, setErroArquivo] = useState<string | undefined>()

  const [erroProjeto, setErroProjeto] = useState<string | undefined>()
  const [estadoTerminal, setEstadoTerminal] = useState<EstadoTerminal | undefined>()
  const ocupadoRef = useRef({ pasta: false, git: false, sessao: false })

  const reqArquivoRef = useRef(0)
  const reqDiffRef = useRef(0)
  const versaoProjetoRef = useRef(0)
  const reqProjetoRef = useRef(0)
  const agendaProjetoRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const carregarHistorico = useCallback(async () => {
    const versao = versaoProjetoRef.current
    try {
      const lista = await window.cockpit.revisao.historico()
      if (versao !== versaoProjetoRef.current) return
      const atual = ultimaTarefaRef.current
      setHistorico(atual ? [atual, ...lista.filter((t) => t.id !== atual.id)] : lista)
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

  /** Pasta, ramo e diff: chamado em eventos e no atualizar manual, sem polling. */
  const carregarProjeto = useCallback(async () => {
    const reqId = ++reqProjetoRef.current
    try {
      const info = await window.cockpit.projeto.info()
      if (reqId !== reqProjetoRef.current) return
      setPastaProjeto(info.pasta)
      setEhGit(info.ehGit)
      setRamo(info.ramo)
      if (info.ehGit) void carregarDiff()
      else {
        reqDiffRef.current += 1
        setDiff(undefined)
        setErroDiff(undefined)
      }
    } catch {
      // Mantém o que já está na tela.
    }
  }, [carregarDiff])

  const agendarProjeto = useCallback(() => {
    clearTimeout(agendaProjetoRef.current)
    agendaProjetoRef.current = setTimeout(() => void carregarProjeto(), AGRUPAR_EVENTOS_MS)
  }, [carregarProjeto])
  useEffect(() => () => clearTimeout(agendaProjetoRef.current), [])

  const carregarPapeis = useCallback(async () => {
    const reqId = ++reqPapeisRef.current // respostas antigas não sobrescrevem `ocupado` mais novo
    setErroPapeis(false)
    try {
      const info = await window.cockpit.papeis.obter()
      if (reqId !== reqPapeisRef.current) return
      if (!info) return setErroPapeis(true)
      setPapeisInfo(info)
      setPapeisPendentes(false)
    } catch {
      // Só bloqueia a tela se ainda não soubermos o papel.
      if (reqId === reqPapeisRef.current) setErroPapeis(true)
    }
  }, [])

  const mostrarPrevia = useCallback((aba: AbaPrevia) => {
    setAbaPrevia(aba)
    setPreviaAberta(true)
    if (estaEstreita()) setLateralAberta(false)
  }, [])

  const abrirPapeis = (): void => {
    void carregarPapeis() // atualiza `ocupado` antes de decidir se dá para trocar
    setPapeisAbertos(true)
  }

  useEffect(() => {
    void carregarPapeis()
    void carregarProjeto()
    const versao = versaoProjetoRef.current
    void window.cockpit.revisao
      .estado()
      .then((t) => {
        if (t && versao === versaoProjetoRef.current && !ultimaTarefaRef.current) {
          ultimaTarefaRef.current = t
          setTarefaAtiva(t)
          setTarefaPrevia(t)
        }
      })
      .catch(() => {})
    void carregarHistorico()

    const cancelar = [
      window.cockpit.chat.aoReiniciar(() => {
        despachar({ tipo: 'reiniciar' })
        setCandidatosSessao(undefined)
        setTrocaExpirada(false)
      }),
      window.cockpit.chat.aoReceberLinhas((linhas) => despachar({ tipo: 'linhas', linhas })),
      window.cockpit.chat.aoSessaoAmbigua((cands) => {
        setCandidatosSessao(cands)
        setTrocaExpirada(false)
      }),
      window.cockpit.chat.aoTrocaExpirada(() => {
        setCandidatosSessao(undefined)
        setTrocaExpirada(true)
      }),
      window.cockpit.revisao.aoChamar((evento) => {
        setChamadaRevisao(evento)
        void carregarPapeis() // início/fim de revisão muda `ocupado`
        if (!evento.emAndamento) agendarProjeto()
      }),
      window.cockpit.revisao.aoAtualizar((tarefa) => {
        const anterior = ultimaTarefaRef.current
        const novaRodada = anterior?.id !== tarefa.id || anterior.rodadas.length !== tarefa.rodadas.length
        ultimaTarefaRef.current = tarefa
        setTarefaAtiva(tarefa)
        // O evento já traz a Tarefa inteira. Evita reler todos os diffs a cada parecer.
        setHistorico((lista) => [tarefa, ...lista.filter((t) => t.id !== tarefa.id)])
        if (tarefa.estado !== 'em_revisao') {
          void carregarPapeis()
          agendarProjeto()
        }
        const exigeHumano = tarefa.estado === 'impasse' || tarefa.estado === 'erro_revisor'
        const abrir = exigeHumano || (novaRodada && tarefa.estado === 'em_revisao')
        setTarefaPrevia((atual) => (abrir || !atual || atual.id === tarefa.id ? tarefa : atual))
        if (exigeHumano) {
          // O quadro não pode ficar escondido sob diálogo ou painel flutuante.
          setPapeisAbertos(false)
          setRevisaoManualAberta(false)
        }
        if (abrir) mostrarPrevia('revisoes')
      })
    ]
    window.cockpit.chat.pronto()
    return () => cancelar.forEach((c) => c())
  }, [carregarHistorico, carregarPapeis, carregarProjeto, agendarProjeto, mostrarPrevia])

  const ultimaResposta = chat.itens.findLast((i) => i.tipo === 'fim-resposta')?.id
  useEffect(() => {
    if (ultimaResposta) agendarProjeto()
  }, [ultimaResposta, agendarProjeto])

  useEffect(() => {
    const aoRedimensionar = (): void => setLarguraJanela(window.innerWidth)
    window.addEventListener('resize', aoRedimensionar)
    return () => window.removeEventListener('resize', aoRedimensionar)
  }, [])
  useEffect(() => {
    if (estreita && lateralAberta) setPreviaAberta(false)
    // Só ao cruzar o limite; a exclusão nas ações do humano é feita nelas.
  }, [estreita])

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
    setCaminhoArquivo(caminho)
    mostrarPrevia('arquivo')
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
    mostrarPrevia('diff')
    void carregarProjeto()
  }

  const escolherPasta = async (): Promise<void> => {
    if (ocupadoRef.current.pasta) return
    ocupadoRef.current.pasta = true
    setErroProjeto(undefined)
    let res: Awaited<ReturnType<typeof window.cockpit.projeto.escolherPasta>>
    try {
      res = await window.cockpit.projeto.escolherPasta()
    } catch (e) {
      setErroProjeto(`Não foi possível abrir a pasta: ${e instanceof Error ? e.message : 'falha inesperada.'}`)
      return
    } finally {
      ocupadoRef.current.pasta = false
    }
    if (!res.ok) {
      // Cancelar o seletor é silencioso; só falhas reais aparecem.
      if (!res.cancelado) setErroProjeto(res.motivo ?? 'Não foi possível abrir a pasta.')
      return
    }
    versaoProjetoRef.current += 1
    reqArquivoRef.current += 1
    reqDiffRef.current += 1
    setCaminhoArquivo(undefined)
    setArquivo(undefined)
    setErroArquivo(undefined)
    setDiff(undefined)
    setErroDiff(undefined)
    setRamo(undefined)
    ultimaTarefaRef.current = undefined
    setChamadaRevisao(undefined)
    setTarefaAtiva(undefined)
    setTarefaPrevia(undefined)
    setHistorico([])
    if (res.pasta) setPastaProjeto(res.pasta)
    setPapeisPendentes(true)
    void carregarProjeto()
    void carregarHistorico()
    void carregarPapeis()
  }

  const inicializarGit = async (): Promise<void> => {
    if (ocupadoRef.current.git) return
    ocupadoRef.current.git = true
    setErroProjeto(undefined)
    try {
      const res = await window.cockpit.projeto.gitInit()
      if (res.ok) {
        setEhGit(true)
        void carregarProjeto()
      } else setErroProjeto(res.motivo ?? 'Não foi possível inicializar o Git.')
    } catch (e) {
      setErroProjeto(`Não foi possível inicializar o Git: ${e instanceof Error ? e.message : 'falha inesperada.'}`)
    } finally {
      ocupadoRef.current.git = false
    }
  }

  const escolherSessao = async (id: string): Promise<void> => {
    if (ocupadoRef.current.sessao) return
    ocupadoRef.current.sessao = true
    setErroProjeto(undefined)
    try {
      const res = await window.cockpit.chat.escolherSessao(id)
      if (res.ok) {
        setCandidatosSessao(undefined)
        setTrocaExpirada(false)
      } else {
        setErroProjeto(res.motivo ?? 'Não foi possível escolher a sessão.')
      }
    } catch (e) {
      setErroProjeto(`Não foi possível escolher a sessão: ${e instanceof Error ? e.message : 'falha inesperada.'}`)
    } finally {
      ocupadoRef.current.sessao = false
    }
  }

  // ADR 0005: com Codex/agy como Construtor não há chat nem MCP; o terminal fica em destaque.
  const construtor = papeisInfo?.papeis.construtor ?? 'claude'
  const local = construtor === 'local'
  const externo = construtor === 'codex' || construtor === 'agy'
  const nomeConstrutor = ROTULO_AGENTE[construtor]
  const terminalVisivel = !local && (externo || gavetaAberta)
  const manualAberta = revisaoManualAberta ?? externo
  // Sem saber o papel, nada de chat nem envio: o padrão poderia mandar texto ao Agente errado.
  const papelConhecido = papeisInfo !== undefined && !papeisPendentes
  const esperandoPrimeiraMensagem = papelConhecido && !externo && !local && chat.itens.length === 0 && !gavetaAberta
  const larguraMaxima = larguraJanela - (lateralAberta ? LARGURA_LATERAL : 0) - RESERVA_CENTRO
  const limitarPrevia = (largura: number): number => Math.round(Math.min(Math.max(largura, 300), larguraMaxima))
  // Limitada a cada render: reabrir a lateral ou encolher a janela recalcula o máximo.
  const larguraEfetiva = larguraPrevia === undefined ? undefined : limitarPrevia(larguraPrevia)
  // Sem escolha do humano, a largura é a do CSS da prévia: clamp(340px, 35vw, 660px).
  const larguraAtual = larguraEfetiva ?? limitarPrevia(Math.min(660, Math.max(340, larguraJanela * 0.35)))
  const nomePasta = pastaProjeto.split(/[\\/]/).filter(Boolean).at(-1) ?? pastaProjeto
  const rodada = tarefaAtiva?.rodadas.at(-1)
  const execucoes = tarefaAtiva?.estado === 'em_revisao' ? rodada?.execucoes : undefined
  const abrirRodada = (): void => {
    if (tarefaAtiva) setTarefaPrevia(tarefaAtiva)
    mostrarPrevia('revisoes')
  }
  const atividade = chamadaRevisao
    ? chamadaRevisao.emAndamento
      ? `Em revisão: ${chamadaRevisao.tarefa}`
      : `Revisão concluída: ${chamadaRevisao.tarefa}`
    : pendente
      ? 'Executando ferramenta'
      : undefined

  const alternarLateral = (): void => {
    if (!lateralAberta && estreita) setPreviaAberta(false)
    setLateralAberta(!lateralAberta)
  }
  const alternarPrevia = (): void => {
    if (previaAberta) setPreviaAberta(false)
    else mostrarPrevia(abaPrevia)
  }
  const redimensionarPrevia = (largura: number): void => setLarguraPrevia(limitarPrevia(largura))

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return
      // Dentro do xterm as teclas pertencem ao processo (Ctrl+B, Ctrl+J, Esc…).
      if (e.target instanceof Element && e.target.closest('.gaveta-conteudo')) return
      if (papeisAbertos) {
        if (e.key === 'Escape') setPapeisAbertos(false)
        return
      }
      if (e.key === 'Escape') {
        if (manualAberta && !externo) setRevisaoManualAberta(false)
        else if (gavetaAberta && !externo) setGavetaAberta(false)
        else if (previaAberta) setPreviaAberta(false)
        return
      }
      if (!e.ctrlKey || e.altKey || e.metaKey) return
      const tecla = e.key.toLowerCase()
      if (tecla === 'b' && !e.shiftKey) alternarLateral()
      else if (tecla === 'j' && !local && !e.shiftKey) setGavetaAberta((a) => !a)
      else if (tecla === 'd' && e.shiftKey) abrirDiff()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  })

  const revisaoManual = (
    <RevisaoManual
      aberta={manualAberta}
      aoAlternar={() => setRevisaoManualAberta(!manualAberta)}
      aoPedir={(titulo, resumo) => window.cockpit.revisao.manual(titulo, resumo)}
    />
  )

  return (
    <div className="app">
      <header className="topo">
        <button
          className="btn-icone"
          onClick={alternarLateral}
          aria-label="Alternar barra lateral"
          aria-pressed={lateralAberta}
          title="Barra lateral (Ctrl+B)"
        >
          <Icone nome="lateral" />
        </button>
        <span className="marca">
          <MarcaCockpit tamanho={18} />
          Cockpit
        </span>
        <button className="projeto" aria-label="Abrir pasta" title={pastaProjeto} onClick={() => void escolherPasta()}>
          <Icone nome="pasta" tamanho={14} />
          <span>{nomePasta || 'Sem projeto'}</span>
          <Icone nome="chevronBaixo" tamanho={12} />
        </button>
        <span className="espaco" />
        <button className="btn-topo" aria-pressed={previaAberta && abaPrevia === 'diff'} onClick={abrirDiff} title="Diff (Ctrl+Shift+D)">
          <Icone nome="diff" tamanho={15} />
          Diff
        </button>
        <button className="btn-topo" aria-pressed={previaAberta && abaPrevia === 'revisoes'} onClick={abrirRodada}>
          <Icone nome="revisoes" tamanho={15} />
          Revisões
        </button>
        {!local && <button
          className="btn-topo"
          aria-pressed={terminalVisivel}
          disabled={externo}
          onClick={() => setGavetaAberta((a) => !a)}
          title="Terminal (Ctrl+J)"
        >
          <Icone nome="terminal" tamanho={15} />
          Terminal
        </button>}
        <button
          className="btn-icone espelhado"
          onClick={alternarPrevia}
          aria-label="Alternar prévia"
          aria-pressed={previaAberta}
        >
          <Icone nome="lateral" />
        </button>
      </header>

      <div className="corpo">
        <BarraLateral
          oculta={!lateralAberta}
          pastaProjeto={pastaProjeto}
          ehGit={ehGit}
          historico={historico}
          tarefaAtivaId={tarefaAtiva?.id}
          tarefaSelecionadaId={tarefaPrevia?.id}
          arquivoSelecionado={caminhoArquivo}
          atualizacaoArquivos={atualizacaoArquivos}
          papeis={papeisInfo?.papeis}
          aoAbrirPapeis={abrirPapeis}
          aoInicializarGit={() => void inicializarGit()}
          aoSelecionarArquivo={(c) => void abrirArquivo(c)}
          aoSelecionarTarefa={(t) => {
            setTarefaPrevia(tarefaAtiva?.id === t.id ? tarefaAtiva : t)
            mostrarPrevia('revisoes')
          }}
        />

        <div className="coluna-central">
          <div className="centro-cabeca">
            {papelConhecido && (
              <>
                <SimboloAgente agente={construtor} tamanho={15} />
                <strong>{nomeConstrutor}</strong>
              </>
            )}
            <span className="titulo-sessao">
              {!papelConhecido ? 'Projeto' : local ? papeisInfo?.papeis.modeloLocal : externo ? 'Terminal interativo' : (chat.titulo ?? 'Nova sessão')}
            </span>
            {atividade && (
              <span className={`selo-mcp ${chamadaRevisao?.emAndamento || pendente ? 'ativo' : ''}`}>{atividade}</span>
            )}
          </div>

          {tarefaAtiva && (tarefaAtiva.estado === 'impasse' || tarefaAtiva.estado === 'erro_revisor') && (
            <QuadroImpasse
              key={tarefaAtiva.id}
              tarefa={tarefaAtiva}
              construtor={papelConhecido ? construtor : undefined}
              aoVerRevisoes={abrirRodada}
              aoEnviarVeredito={(id, dec, tipo) => window.cockpit.revisao.enviarVeredito(id, dec, tipo)}
            />
          )}

          {!papelConhecido && (
            <main className="centro aguardando" role={erroPapeis ? 'alert' : 'status'}>
              {erroPapeis ? (
                <>
                  Não foi possível identificar o Construtor deste projeto.
                  <button onClick={() => void carregarPapeis()}>Tentar de novo</button>
                </>
              ) : (
                'Carregando o projeto…'
              )}
            </main>
          )}

          {papelConhecido && local && (
            <ConstrutorLocal
              key={`${pastaProjeto}:${papeisInfo?.papeis.modeloLocal ?? ''}`}
              selecionado={caminhoArquivo}
              ocupado={!!papeisInfo?.ocupado || !!chamadaRevisao?.emAndamento}
              aoAplicar={(caminho) => {
                setAtualizacaoArquivos((n) => n + 1)
                void carregarProjeto()
                void abrirArquivo(caminho)
              }}
            />
          )}

          {papelConhecido && !externo && !local && (
            <main className="centro">
              <Chat
                itens={chat.itens}
                vazio={
                  <div className="inicio">
                    <IlustracaoInicio tamanho={235} />
                    <h1>O que vamos construir?</h1>
                    <p>Descreva a tarefa e acompanhe a revisão do código.</p>
                    <div className="sugestoes">
                      {SUGESTOES.map((s) => (
                        <button key={s.rotulo} onClick={() => setPedidoRascunho({ texto: s.rascunho })}>
                          <Icone nome={s.icone} tamanho={14} />
                          {s.rotulo}
                        </button>
                      ))}
                    </div>
                  </div>
                }
              />
            </main>
          )}

          <div className="avisos">
            {talvezEsperando && !gavetaAberta && (
              <div className="aviso">
                O Claude pode estar esperando sua resposta no terminal.
                <button className="btn-link" onClick={() => setGavetaAberta(true)}>
                  Abrir terminal
                </button>
              </div>
            )}

            <AvisoSessao
              candidatos={candidatosSessao}
              expirou={trocaExpirada}
              aoEscolher={(id) => void escolherSessao(id)}
              aoFechar={() => {
                setCandidatosSessao(undefined)
                setTrocaExpirada(false)
              }}
            />

            {erroProjeto && <AvisoFalha mensagem={erroProjeto} aoFechar={() => setErroProjeto(undefined)} />}

            {estadoTerminal?.encerrado && !terminalVisivel && (
              <AvisoFalha
                mensagem={`O terminal do ${nomeConstrutor} encerrou${estadoTerminal.codigo === undefined ? '' : ` (código ${estadoTerminal.codigo})`}.${estadoTerminal.erroReinicio ? ` ${estadoTerminal.erroReinicio}` : ''}`}
                acoes={[
                  { rotulo: 'Abrir terminal', aoClicar: () => setGavetaAberta(true) },
                  { rotulo: 'Tentar de novo', aoClicar: estadoTerminal.reiniciar, desabilitada: estadoTerminal.reiniciando }
                ]}
              />
            )}
          </div>

          {papelConhecido && (externo || local) && <div className="manual-externo">{revisaoManual}</div>}
          {papeisInfo && !externo && !local && (
            // Escondida (não desmontada) durante a troca de pasta, para não perder o rascunho.
            <div className="composer" hidden={!papelConhecido}>
              <CaixaDeTexto
                pedido={pedidoRascunho}
                acoes={revisaoManual}
                aoEnviar={(texto) => window.cockpit.chat.enviar(texto)}
                aoAbrirTerminal={() => setGavetaAberta(true)}
              />
            </div>
          )}

          {esperandoPrimeiraMensagem && (
            <div className="primeiro-acesso">
              Primeiro acesso? Confira as permissões no terminal.
              <button className="btn-link" onClick={() => setGavetaAberta(true)}>
                Conferir no terminal
              </button>
            </div>
          )}

          {/* Um só <Terminal> na árvore: virar destaque só muda as classes, sem perder o buffer. */}
          {papelConhecido && !local && <section className={`gaveta ${terminalVisivel ? 'aberta' : ''} ${externo ? 'destaque' : ''}`} aria-label="Terminal">
            {!externo && gavetaAberta && (
              <div className="gaveta-cabeca">
                <span>Terminal</span>
                <button className="btn-icone" aria-label="Fechar terminal" onClick={() => setGavetaAberta(false)}>
                  <Icone nome="fechar" tamanho={13} />
                </button>
              </div>
            )}
            <div className="gaveta-conteudo">
              <Terminal
                ativo={terminalVisivel}
                aoMudarEstado={setEstadoTerminal}
                nome={nomeConstrutor}
                aoConfigurarPapeis={abrirPapeis}
              />
            </div>
          </section>}
        </div>

        {previaAberta && (
          <>
            <div
              className="divisoria"
              role="separator"
              aria-orientation="vertical"
              aria-label="Largura da prévia"
              aria-valuemin={300}
              aria-valuemax={larguraMaxima}
              aria-valuenow={larguraAtual}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                redimensionarPrevia(larguraAtual + (e.key === 'ArrowLeft' ? 24 : -24))
              }}
              onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) redimensionarPrevia(window.innerWidth - e.clientX)
              }}
            />
            <PreviaLateral
              key={tarefaPrevia?.id}
              ehGit={ehGit}
              largura={larguraEfetiva}
              aba={abaPrevia}
              aoMudarAba={(nova) => {
                setAbaPrevia(nova)
                if (nova === 'diff') void carregarProjeto()
              }}
              aoFechar={() => setPreviaAberta(false)}
              tarefa={tarefaPrevia}
              aoVivo={tarefaAtiva?.estado === 'em_revisao' && tarefaAtiva.id === tarefaPrevia?.id}
              ativa={!!tarefaPrevia && tarefaAtiva?.id === tarefaPrevia.id}
              diff={diff}
              erroDiff={erroDiff}
              aoAtualizarDiff={() => void carregarProjeto()}
              aoVerificarCommit={
                tarefaAtiva?.estado === 'acordo' && tarefaAtiva.identificacaoAcordo && tarefaPrevia?.id === tarefaAtiva.id
                  ? () => window.cockpit.revisao.verificarCommit(tarefaAtiva.id)
                  : undefined
              }
              arquivo={arquivo}
              erroArquivo={erroArquivo}
            />
          </>
        )}
      </div>

      <footer className="status">
        <span className="status-item mono">
          <Icone nome="git" tamanho={12} />
          {ehGit ? (ramo ?? 'Git') : 'sem Git'}
        </span>
        {ehGit && diff && (
          <button className="status-item" onClick={abrirDiff}>
            <span className="mono">{diff.arquivos.length}</span> {diff.arquivos.length === 1 ? 'alteração' : 'alterações'}
          </button>
        )}
        <button className="status-item" onClick={abrirRodada}>
          {tarefaAtiva && rodada ? `Rodada ${rodada.numero} · ${ROTULO_ESTADO[tarefaAtiva.estado]}` : 'Sem Rodada'}
          {!!execucoes?.length && ` · ${execucoes.filter((e) => e.estado !== 'revisando').length}/${execucoes.length}`}
        </button>
        <span className="espaco" />
        {papeisInfo && (
          <button className="status-item" aria-label={`Papéis: ${nomeConstrutor} constrói`} onClick={abrirPapeis}>
            <SimboloAgente agente={construtor} tamanho={11} />
            {nomeConstrutor}
          </button>
        )}
        {!local && <button
          className="status-item"
          aria-label="Alternar terminal"
          aria-pressed={terminalVisivel}
          disabled={externo}
          onClick={() => setGavetaAberta((a) => !a)}
        >
          <Icone nome="terminal" tamanho={12} />
          Terminal
        </button>}
      </footer>

      {papeisAbertos && papeisInfo && (
        <PapeisDoProjeto
          papeis={papeisInfo.papeis}
          ocupado={papeisInfo.ocupado}
          aoAplicar={async (novos) => {
            const res = await window.cockpit.papeis.salvar(novos, true)
            if (!res.ok) void carregarPapeis() // a recusa pode ter sido por `ocupado`
            return res
          }}
          aoFechar={() => setPapeisAbertos(false)}
        />
      )}
    </div>
  )
}
