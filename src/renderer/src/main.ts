import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import '@xterm/xterm/css/xterm.css'

const container = document.getElementById('terminal')!

const term = new Terminal({
  fontFamily: "'Cascadia Mono', Consolas, monospace",
  fontSize: 14,
  cursorBlink: true,
  allowProposedApi: true,
  theme: { background: '#1e1e1e' }
})
const fit = new FitAddon()
term.loadAddon(fit)
term.loadAddon(new Unicode11Addon())
term.unicode.activeVersion = '11'
term.open(container)

term.onData((dados) => window.cockpit.terminal.digitar(dados))
window.cockpit.terminal.aoReceber((dados) => term.write(dados))
window.cockpit.terminal.aoSair((codigo) => {
  term.write(`\r\n\x1b[90m[Claude Code encerrou com código ${codigo}]\x1b[0m\r\n`)
})

// O PTY só nasce depois deste aviso, já no tamanho que o xterm ocupa.
fit.fit()
window.cockpit.terminal.pronto(term.cols, term.rows)

new ResizeObserver(() => {
  fit.fit()
  window.cockpit.terminal.redimensionar(term.cols, term.rows)
}).observe(container)

term.focus()
