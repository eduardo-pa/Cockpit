import { readFileSync, writeFileSync } from 'node:fs'
import { CancellationToken, type AppUpdater } from 'electron-updater'

export const ESPERA_CONSULTA_MS = 5000

export interface TelaAtualizacao {
  progresso(porcento: number): void
  fechar(): void
}

interface Opcoes {
  atualizador: Pick<
    AppUpdater,
    'autoDownload' | 'autoInstallOnAppQuit' | 'disableDifferentialDownload' | 'checkForUpdates' | 'downloadUpdate' | 'quitAndInstall'
  > & { on(evento: 'download-progress', cb: (info: { percent: number }) => void): unknown }
  /** Arquivo que guarda a última versão cuja instalação foi disparada. */
  marcador: string
  /** `cancelar` é chamado quando o humano fecha a janela. */
  abrirTela(versao: string, cancelar: () => void): TelaAtualizacao
  /** A versão já foi tentada e o Cockpit continua na antiga. */
  tentarDeNovo(versao: string): Promise<boolean>
}

function lerMarcador(caminho: string): string | undefined {
  try {
    return readFileSync(caminho, 'utf8')
  } catch {
    return undefined
  }
}

/**
 * Procura, baixa e instala a versão nova antes de abrir a sessão (ADR 0011).
 * Devolve `true` se o app vai fechar para instalar. Qualquer falha devolve `false`: o Cockpit abre na versão atual.
 */
export async function atualizarAoAbrir({ atualizador, marcador, abrirTela, tentarDeNovo }: Opcoes): Promise<boolean> {
  let tela: TelaAtualizacao | undefined
  let relogio: ReturnType<typeof setTimeout> | undefined
  try {
    atualizador.autoDownload = false
    atualizador.autoInstallOnAppQuit = false
    // O instalador sai sem blockmap (`differentialPackage: false`).
    atualizador.disableDifferentialDownload = true

    const limite = new Promise<null>((resolver) => {
      relogio = setTimeout(() => resolver(null), ESPERA_CONSULTA_MS)
    })
    const consulta = await Promise.race([atualizador.checkForUpdates(), limite])
    if (!consulta?.isUpdateAvailable) return false

    const { version } = consulta.updateInfo
    // Sem isto, uma instalação que sempre falha fecharia o Cockpit a cada abertura.
    if (lerMarcador(marcador) === version && !(await tentarDeNovo(version))) return false

    const cancelamento = new CancellationToken()
    tela = abrirTela(version, () => cancelamento.cancel())
    atualizador.on('download-progress', ({ percent }) => tela?.progresso(percent))
    await atualizador.downloadUpdate(cancelamento)
    if (cancelamento.cancelled) return false

    writeFileSync(marcador, version)
    atualizador.quitAndInstall(true, true)
    return true
  } catch (erro) {
    console.error('Atualização não concluída:', erro)
    tela?.fechar()
    return false
  } finally {
    clearTimeout(relogio)
  }
}
