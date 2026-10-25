/// <reference types="vite/client" />
export {}

declare global {
  interface Window {
    cockpit: {
      terminal: {
        digitar(dados: string): void
        redimensionar(cols: number, rows: number): void
        aoReceber(cb: (dados: string) => void): void
        aoSair(cb: (codigo: number) => void): void
      }
    }
  }
}
