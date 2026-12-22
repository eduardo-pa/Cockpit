import { useEffect, useRef, useState } from 'react'
import type { ResultadoEnvioChat } from '../../main/envio-chat'
import { filtrarComandos, type Comando } from '../../shared/comandos'
import { Icone, SimboloAgente } from './Identidade'

const MAX_SUGESTOES = 8

interface Props {
  aoEnviar: (texto: string) => Promise<ResultadoEnvioChat>
  /** Chamado ao enviar um comando que abre menu no terminal. */
  aoAbrirTerminal: () => void
  /** Rascunho sugerido: cada objeto novo é acrescentado, sem apagar nem enviar. */
  pedido?: { texto: string }
  /** Ações extras no rodapé da caixa. */
  acoes?: React.ReactNode
}

/**
 * Enter envia o texto digitado, Shift+Enter quebra linha. Com `/` no início,
 * mostra os comandos: ↑/↓ seleciona explicitamente uma sugestão (Enter então
 * envia a selecionada), Tab completa para acrescentar argumentos, Esc fecha.
 * Só envia o que o humano escreveu (ADR 0004).
 */
export function CaixaDeTexto({ aoEnviar, aoAbrirTerminal, pedido, acoes }: Props): React.JSX.Element {
  const [texto, setTexto] = useState('')
  const [comandos, setComandos] = useState<Comando[]>([])
  const [selecionado, setSelecionado] = useState(0)
  const [navegouMenu, setNavegouMenu] = useState(false)
  const [menuFechado, setMenuFechado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [avisoEnvio, setAvisoEnvio] = useState<string | undefined>()
  const campo = useRef<HTMLTextAreaElement>(null)

  const termo = texto.match(/^\/(\S*)$/)?.[1]
  const sugestoes = termo === undefined || menuFechado ? [] : filtrarComandos(comandos, termo).slice(0, MAX_SUGESTOES)

  // Carrega na montagem (para reconhecer comandos colados) e recarrega quando
  // o menu abre, para skills novas aparecerem sem reiniciar.
  const abrindoMenu = texto === '/'
  useEffect(() => {
    void window.cockpit.comandos
      .listar()
      .then(setComandos)
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (abrindoMenu) {
      void window.cockpit.comandos
        .listar()
        .then(setComandos)
        .catch(() => {})
    }
  }, [abrindoMenu])

  useEffect(() => {
    setSelecionado(0)
    setNavegouMenu(false)
  }, [termo])

  useEffect(() => {
    if (!pedido) return
    setTexto((atual) => (atual.trim() ? `${atual.trimEnd()}\n${pedido.texto}` : pedido.texto))
    campo.current?.focus()
  }, [pedido])

  const enviar = async (conteudo: string): Promise<void> => {
    if (!conteudo.trim() || enviando) return
    setEnviando(true)
    setAvisoEnvio(undefined)
    try {
      const resultado = await aoEnviar(conteudo)
      if (!resultado.ok) {
        setAvisoEnvio(resultado.motivo ?? 'Não foi possível enviar a mensagem.')
        return
      }
      const nome = conteudo.match(/^\/(\S+)/)?.[1]
      if (nome && comandos.find((c) => c.nome === nome)?.interativo) aoAbrirTerminal()
      // O usuário pode já estar escrevendo enquanto o PTY confirma o Enter.
      setTexto((atual) => atual === texto ? '' : atual)
      setMenuFechado(false)
      setNavegouMenu(false)
    } catch {
      setAvisoEnvio('Falha ao comunicar com o terminal do Claude.')
    } finally {
      setEnviando(false)
    }
  }

  const aoTeclar = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.nativeEvent.isComposing) return
    const escolhido = sugestoes[selecionado]
    if (escolhido) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const passo = e.key === 'ArrowDown' ? 1 : -1
        setSelecionado((s) => (s + passo + sugestoes.length) % sugestoes.length)
        setNavegouMenu(true)
        return
      }
      if (e.key === 'Tab') {
        e.preventDefault()
        setTexto(`/${escolhido.nome} `)
        setNavegouMenu(false)
        return
      }
      if (e.key === 'Enter' && !e.shiftKey && navegouMenu) {
        e.preventDefault()
        void enviar(`/${escolhido.nome}`)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault() // o Esc é do menu, não fecha painéis
        setMenuFechado(true)
        setNavegouMenu(false)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void enviar(texto)
    }
  }

  return (
    <div className="caixa-area">
      {avisoEnvio && <div className="aviso-envio">{avisoEnvio}</div>}
      {sugestoes.length > 0 && (
        <ul className="menu-comandos" role="listbox">
          {sugestoes.map((c, i) => (
            <li
              key={c.nome}
              role="option"
              aria-selected={i === selecionado && navegouMenu}
              className={i === selecionado && navegouMenu ? 'ativo' : ''}
              onMouseEnter={() => {
                setSelecionado(i)
                setNavegouMenu(true)
              }}
              onMouseDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                void enviar(`/${c.nome}`)
              }}
            >
              <span className="cmd-nome">/{c.nome}</span>
              <span className="cmd-descricao">{c.descricao}</span>
              {c.interativo && <span className="cmd-etiqueta">terminal</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="caixa">
        <textarea
          ref={campo}
          value={texto}
          aria-label="Mensagem para o Claude"
          placeholder="Descreva uma tarefa ou use / para comandos…"
          rows={Math.max(2, Math.min(8, texto.split('\n').length))}
          onChange={(e) => {
            setTexto(e.target.value)
            setAvisoEnvio(undefined)
            if (!e.target.value.startsWith('/')) {
              setMenuFechado(false)
              setNavegouMenu(false)
            }
          }}
          onKeyDown={aoTeclar}
          autoFocus
        />
        <div className="caixa-rodape">
          <span className="caixa-agente">
            <SimboloAgente agente="claude" tamanho={13} />
            Claude Code
          </span>
          <button
            className="acao-caixa"
            disabled={texto !== ''}
            title="Comandos com /"
            onClick={() => {
              setTexto('/')
              setMenuFechado(false)
              campo.current?.focus()
            }}
          >
            <span className="mono">/</span> Comandos
          </button>
          {acoes}
          <span className="espaco" />
          <button
            className="enviar"
            aria-label="Enviar"
            title="Enviar (Enter)"
            onClick={() => void enviar(texto)}
            disabled={!texto.trim() || enviando}
          >
            <Icone nome="enviar" tamanho={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
