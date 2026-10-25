# Electron + TypeScript em vez de Python

O Cockpit é feito em Electron + TypeScript (xterm.js + node-pty para o terminal embutido), e os adaptadores dos Agentes e o servidor MCP também são em TypeScript, numa linguagem só. O handoff v1 e a rodada 3 previam Python (CustomTkinter, adaptadores em Python), mas o requisito mais difícil do Cockpit é um terminal interativo de verdade para o Claude Code, e Electron + node-pty é o caminho mais testado para isso (é o que o VS Code usa). O humano preferia Python por hábito, não por requisito.

## Opções consideradas

- **Python + pywebview + pywinpty**: mantinha o Python, mas a ponte do terminal é menos madura.
- **Tauri**: mais leve, mas acrescentaria Rust como terceira linguagem.
- **CustomTkinter**: não tem um bom componente de terminal.
