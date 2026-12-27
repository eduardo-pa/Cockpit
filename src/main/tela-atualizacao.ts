import { BrowserWindow, dialog } from 'electron'
import type { TelaAtualizacao } from './atualizador'

export function abrirTelaAtualizacao(versao: string, cancelar: () => void): TelaAtualizacao {
  const janela = new BrowserWindow({
    width: 440,
    height: 190,
    resizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#101113',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  })
  janela.on('closed', cancelar)
  // `versao` já passou pela validação semver do electron-updater, então não carrega HTML.
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Atualizando o Cockpit</title>
<body style="margin:24px;font:14px 'Segoe UI',sans-serif;background:#101113;color:#e6e6e6">
<label for="p">Baixando a versão ${versao}…</label>
<progress id="p" max="100" value="0" style="width:100%;margin:12px 0"></progress>
<p style="margin:0;color:#a8a8a8">O Cockpit fecha e reabre sozinho ao terminar. Para usar a versão atual, feche esta janela.</p>`
  void janela.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})

  return {
    progresso(porcento) {
      if (janela.isDestroyed()) return
      janela.setProgressBar(porcento / 100)
      void janela.webContents.executeJavaScript(`document.getElementById('p').value = ${Number(porcento)}`).catch(() => {})
    },
    fechar() {
      if (!janela.isDestroyed()) janela.destroy()
    }
  }
}

export async function perguntarNovaTentativa(versao: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    title: 'Cockpit',
    message: `A instalação da versão ${versao} não terminou.`,
    detail: 'Você pode tentar de novo ou continuar na versão atual.',
    buttons: ['Continuar na versão atual', 'Tentar de novo'],
    defaultId: 0,
    cancelId: 0
  })
  return response === 1
}
