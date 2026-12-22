import { useEffect, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import '@xterm/xterm/css/xterm.css'

/**
 * Terminal interativo do Claude, sempre montado (mesmo com a gaveta fechada)
 * para não perder o estado. Ver ADR 0002: só repassa o que o humano digita.
 * Oferece reinicialização explícita quando o processo encerra (S05).
 */
export interface EstadoTerminal {
  encerrado: boolean
  codigo?: number
  reiniciando: boolean
  erroReinicio?: string
  /** Só pede ao processo principal para subir o processo de novo; não envia teclas. */
  reiniciar: () => void
}

export function Terminal({
  ativo,
  aoMudarEstado,
  nome = 'Claude Code',
  aoConfigurarPapeis
}: {
  ativo: boolean
  /** Agente que roda no terminal (ADR 0005). */
  nome?: string
  /** Oferece sair de uma falha (ex.: login) trocando os papéis. */
  aoConfigurarPapeis?: () => void
  /** Permite ao pai mostrar a falha mesmo com a gaveta fechada. */
  aoMudarEstado?: (estado: EstadoTerminal) => void
}): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const [encerrado, setEncerrado] = useState(false)
  const [codigo, setCodigo] = useState<number | undefined>()
  const [reiniciando, setReiniciando] = useState(false)
  const [erroReinicio, setErroReinicio] = useState<string | undefined>()
  const reiniciandoRef = useRef(false)
  const reiniciarRef = useRef<() => Promise<void>>(async () => {})
  const aoMudarRef = useRef(aoMudarEstado)
  aoMudarRef.current = aoMudarEstado
  const nomeRef = useRef(nome)
  nomeRef.current = nome

  useEffect(() => {
    const el = container.current!
    const term = new XTerm({
      fontFamily: "'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: true,
      theme: { background: '#0b0c0e', cursor: '#67e8be' }
    })
    termRef.current = term
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.open(el)

    const copiar = (): void => {
      const selecao = term.getSelection()
      void navigator.clipboard.writeText(selecao).then(() => {
        if (termRef.current === term && term.getSelection() === selecao) term.clearSelection()
      }).catch(() => {
        if (termRef.current === term) term.write('\r\n[Não foi possível copiar a seleção.]\r\n')
      })
    }
    const colar = (): void => {
      void navigator.clipboard.readText().then((texto) => {
        if (termRef.current === term && texto) term.paste(texto)
      }).catch(() => {
        if (termRef.current === term) term.write('\r\n[Use Ctrl+V para colar.]\r\n')
      })
    }

    // Ctrl+C copia se houver seleção (sem seleção segue como interrupção);
    // Ctrl+V e Ctrl+Shift+V colam.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true
      const tecla = e.key.toLowerCase()
      if (tecla === 'c' && (e.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) copiar()
        return false
      }
      // O evento paste nativo do xterm dispensa permissão para ler a área de transferência.
      if (tecla === 'v') return false
      return true
    })
    const aoMenu = (e: MouseEvent): void => {
      e.preventDefault()
      if (term.hasSelection()) copiar()
      else colar()
    }
    el.addEventListener('contextmenu', aoMenu)

    const cancelar = [
      window.cockpit.terminal.aoReceber((dados) => {
        setEncerrado(false)
        term.write(dados)
      }),
      window.cockpit.terminal.aoSair((cod) => {
        setEncerrado(true)
        setCodigo(cod)
        term.write(`\r\n\x1b[90m[${nomeRef.current} encerrou com código ${cod}]\x1b[0m\r\n`)
      })
    ]
    const dDigitar = term.onData((dados) => window.cockpit.terminal.digitar(dados))

    // O PTY só nasce depois deste aviso, já no tamanho que o xterm ocupa.
    fit.fit()
    window.cockpit.terminal.pronto(term.cols, term.rows)

    const observador = new ResizeObserver(() => {
      fit.fit()
      window.cockpit.terminal.redimensionar(term.cols, term.rows)
    })
    observador.observe(el)

    return () => {
      observador.disconnect()
      cancelar.forEach((c) => c())
      dDigitar.dispose()
      el.removeEventListener('contextmenu', aoMenu)
      termRef.current = null
      term.dispose()
    }
  }, [])

  useEffect(() => {
    if (ativo) termRef.current?.focus()
  }, [ativo])

  const reiniciar = async (): Promise<void> => {
    const term = termRef.current
    if (!term || reiniciandoRef.current) return
    reiniciandoRef.current = true // evita duplo clique antes do re-render
    setReiniciando(true)
    setErroReinicio(undefined)
    try {
      const res = await window.cockpit.terminal.reiniciar(term.cols, term.rows)
      if (res.ok) {
        setEncerrado(false)
        term.focus()
      } else {
        setErroReinicio(res.motivo ?? 'Não foi possível reiniciar o terminal.')
      }
    } catch {
      setErroReinicio('Falha ao solicitar reinicialização do terminal.')
    } finally {
      reiniciandoRef.current = false
      setReiniciando(false)
    }
  }
  reiniciarRef.current = reiniciar

  useEffect(() => {
    aoMudarRef.current?.({ encerrado, codigo, reiniciando, erroReinicio, reiniciar: () => void reiniciarRef.current() })
  }, [encerrado, codigo, reiniciando, erroReinicio])

  return (
    <div className="terminal-wrap">
      {encerrado && (
        <div className="terminal-barra-reinicio">
          <span>Sessão encerrada.{erroReinicio ? ` ${erroReinicio}` : ''}</span>
          <span className="aviso-falha-acoes">
            <button className="btn-pequeno" disabled={reiniciando} onClick={() => void reiniciar()}>
              Reiniciar {nome}
            </button>
            {aoConfigurarPapeis && (
              <button className="btn-pequeno" onClick={aoConfigurarPapeis}>
                Configurar papéis
              </button>
            )}
          </span>
        </div>
      )}
      <div className="terminal" ref={container} />
    </div>
  )
}
