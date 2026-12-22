import { useEffect, useRef } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import '@xterm/xterm/css/xterm.css'

/**
 * Terminal interativo do Claude, sempre montado (mesmo com a gaveta fechada)
 * para não perder o estado. Ver ADR 0002: só repassa o que o humano digita.
 */
export function Terminal({ ativo }: { ativo: boolean }): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)

  useEffect(() => {
    const el = container.current!
    const term = new XTerm({
      fontFamily: "'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: true,
      theme: { background: '#0d0f14' }
    })
    termRef.current = term
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.open(el)

    const copiar = (): void => {
      void navigator.clipboard.writeText(term.getSelection())
      term.clearSelection()
    }
    const colar = (): void => {
      void navigator.clipboard.readText().then((texto) => texto && term.paste(texto))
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
      if (tecla === 'v') {
        e.preventDefault()
        colar()
        return false
      }
      return true
    })
    const aoMenu = (e: MouseEvent): void => {
      e.preventDefault()
      if (term.hasSelection()) copiar()
      else colar()
    }
    el.addEventListener('contextmenu', aoMenu)

    const cancelar = [
      window.cockpit.terminal.aoReceber((dados) => term.write(dados)),
      window.cockpit.terminal.aoSair((codigo) => term.write(`\r\n\x1b[90m[Claude Code encerrou com código ${codigo}]\x1b[0m\r\n`))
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
      term.dispose()
    }
  }, [])

  useEffect(() => {
    if (ativo) termRef.current?.focus()
  }, [ativo])

  return <div className="terminal" ref={container} />
}
