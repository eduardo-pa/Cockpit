import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

/** Registra um ouvinte e devolve a função que cancela a inscrição. */
function ouvir<T extends unknown[]>(canal: string, cb: (...dados: T) => void): () => void {
  const ouvinte = (_e: IpcRendererEvent, ...dados: unknown[]): void => cb(...(dados as T))
  ipcRenderer.on(canal, ouvinte)
  return () => ipcRenderer.removeListener(canal, ouvinte)
}

contextBridge.exposeInMainWorld('cockpit', {
  local: {
    gerar: (tarefa: string, caminho: string) => ipcRenderer.invoke('local:gerar', tarefa, caminho),
    aplicar: (id: string) => ipcRenderer.invoke('local:aplicar', id),
    cancelar: () => ipcRenderer.invoke('local:cancelar')
  },
  terminal: {
    pronto: (cols: number, rows: number) => ipcRenderer.send('terminal:pronto', cols, rows),
    reiniciar: (cols: number, rows: number) => ipcRenderer.invoke('terminal:reiniciar', cols, rows),
    digitar: (dados: string) => ipcRenderer.send('terminal:digitar', dados),
    redimensionar: (cols: number, rows: number) => ipcRenderer.send('terminal:redimensionar', cols, rows),
    aoReceber: (cb: (dados: string) => void) => ouvir('terminal:dados', cb),
    aoSair: (cb: (codigo: number) => void) => ouvir('terminal:saiu', cb)
  },
  comandos: {
    listar: () => ipcRenderer.invoke('comandos:listar')
  },
  chat: {
    pronto: () => ipcRenderer.send('chat:pronto'),
    enviar: (texto: string) => ipcRenderer.invoke('chat:enviar', texto),
    escolherSessao: (id: string) => ipcRenderer.invoke('chat:escolher-sessao', id),
    aoReiniciar: (cb: () => void) => ouvir('chat:reiniciar', cb),
    aoReceberLinhas: (cb: (linhas: string[]) => void) => ouvir('chat:linhas', cb),
    aoSessaoAmbigua: (cb: (candidatos: unknown) => void) => ouvir('chat:sessao-ambigua', cb),
    aoTrocaExpirada: (cb: () => void) => ouvir('chat:troca-expirada', cb)
  },
  projeto: {
    info: () => ipcRenderer.invoke('projeto:info'),
    escolherPasta: () => ipcRenderer.invoke('projeto:escolher-pasta'),
    gitInit: () => ipcRenderer.invoke('projeto:git-init'),
    listarArquivos: (subpasta?: string) => ipcRenderer.invoke('projeto:listar-arquivos', subpasta),
    lerArquivo: (caminho: string) => ipcRenderer.invoke('projeto:ler-arquivo', caminho),
    diff: () => ipcRenderer.invoke('projeto:diff')
  },
  revisao: {
    estado: () => ipcRenderer.invoke('revisao:estado'),
    historico: () => ipcRenderer.invoke('revisao:historico'),
    aoChamar: (cb: (evento: { tarefa: string; emAndamento: boolean }) => void) => ouvir('revisao:chamada', cb),
    aoAtualizar: (cb: (tarefa: unknown) => void) => ouvir('revisao:atualizada', cb),
    enviarVeredito: (tarefaId: string, decisao: string, tipo: 'aprovar' | 'mudar') =>
      ipcRenderer.invoke('revisao:veredito', tarefaId, decisao, tipo),
    encerrar: (tarefaId: string) => ipcRenderer.invoke('revisao:encerrar', tarefaId),
    marcarCritica: (tarefaId: string) => ipcRenderer.invoke('revisao:marcar-critica', tarefaId),
    aceitarIncompleto: (tarefaId: string) => ipcRenderer.invoke('revisao:aceitar-incompleto', tarefaId),
    verificarCommit: (tarefaId: string) => ipcRenderer.invoke('revisao:verificar-commit', tarefaId),
    manual: (titulo: string, resumo: string) => ipcRenderer.invoke('revisao:manual', titulo, resumo)
  },
  papeis: {
    obter: () => ipcRenderer.invoke('papeis:obter'),
    listarModelosLocais: () => ipcRenderer.invoke('papeis:listar-modelos-locais'),
    salvar: (papeis: unknown, confirmarReinicio: boolean) => ipcRenderer.invoke('papeis:salvar', papeis, confirmarReinicio)
  },
  consumo: {
    resumo: () => ipcRenderer.invoke('consumo:resumo'),
    aoAtualizar: (cb: (resumo: unknown) => void) => ouvir('consumo:atualizado', cb)
  }
})
