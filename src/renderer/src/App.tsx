import { useEffect, useReducer, useState } from 'react'
import { aplicarLinhas, chatVazio, type EstadoChat } from '../../shared/chat'
import { Chat } from './Chat'
import { CaixaDeTexto } from './CaixaDeTexto'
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

  useEffect(() => {
    const cancelar = [
      window.cockpit.chat.aoReiniciar(() => despachar({ tipo: 'reiniciar' })),
      window.cockpit.chat.aoReceberLinhas((linhas) => despachar({ tipo: 'linhas', linhas })),
      window.cockpit.revisao.aoChamar((evento) => setChamadaRevisao(evento))
    ]
    window.cockpit.chat.pronto()
    return () => cancelar.forEach((c) => c())
  }, [])

  // Pedidos de permissão não aparecem no registro: se alguma ferramenta fica
  // sem resultado por um tempo, o Claude provavelmente está esperando no terminal.
  const pendente = chat.itens.findLast((i) => i.tipo === 'ferramenta' && !i.resultado)?.id
  useEffect(() => {
    setTalvezEsperando(false)
    if (!pendente) return
    const t = setTimeout(() => setTalvezEsperando(true), ESPERA_PERMISSAO_MS)
    return () => clearTimeout(t)
  }, [pendente])

  return (
    <div className="app">
      <header className="topo">
        <span className="marca">Cockpit</span>
        <span className="titulo-sessao">{chat.titulo ?? 'Nova sessão'}</span>
        {chamadaRevisao && (
          <span className={`selo-mcp ${chamadaRevisao.emAndamento ? 'ativo' : ''}`}>
            {chamadaRevisao.emAndamento ? `Revisão solicitada: ${chamadaRevisao.tarefa}` : `Revisão registrada: ${chamadaRevisao.tarefa}`}
          </span>
        )}
      </header>

      <main className="centro">
        <Chat itens={chat.itens} />
      </main>

      {talvezEsperando && !gavetaAberta && (
        <div className="aviso">
          O Claude pode estar esperando sua resposta no terminal.
          <button onClick={() => setGavetaAberta(true)}>Abrir terminal</button>
        </div>
      )}

      <CaixaDeTexto aoEnviar={(texto) => window.cockpit.chat.enviar(texto)} aoAbrirTerminal={() => setGavetaAberta(true)} />

      <section className={`gaveta ${gavetaAberta ? 'aberta' : ''}`}>
        <button className="puxador" onClick={() => setGavetaAberta((a) => !a)}>
          {gavetaAberta ? '▾' : '▴'} Terminal
        </button>
        <div className="gaveta-conteudo">
          <Terminal ativo={gavetaAberta} />
        </div>
      </section>
    </div>
  )
}
