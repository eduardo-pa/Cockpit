import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('cockpit', {
  terminal: {
    pronto: (cols: number, rows: number) => ipcRenderer.send('terminal:pronto', cols, rows),
    digitar: (dados: string) => ipcRenderer.send('terminal:digitar', dados),
    redimensionar: (cols: number, rows: number) => ipcRenderer.send('terminal:redimensionar', cols, rows),
    aoReceber: (cb: (dados: string) => void) => {
      ipcRenderer.on('terminal:dados', (_e, dados: string) => cb(dados))
    },
    aoSair: (cb: (codigo: number) => void) => {
      ipcRenderer.on('terminal:saiu', (_e, codigo: number) => cb(codigo))
    }
  }
})
