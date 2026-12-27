import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CancellationToken } from 'electron-updater'
import { atualizarAoAbrir, ESPERA_CONSULTA_MS } from './atualizador'

describe('atualizarAoAbrir', () => {
  let pasta: string
  let marcador: string

  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'cockpit-atualizador-'))
    marcador = join(pasta, 'atualizacao')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    rmSync(pasta, { recursive: true, force: true })
  })

  function montar(disponivel = true) {
    const tela = { progresso: vi.fn(), fechar: vi.fn() }
    let cancelar = (): void => {}
    const atualizador = {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      disableDifferentialDownload: false,
      checkForUpdates: vi.fn(async (): Promise<any> => ({ isUpdateAvailable: disponivel, updateInfo: { version: '9.0.0' } })), // any: só estes campos são lidos
      downloadUpdate: vi.fn(async (_token?: CancellationToken) => ['instalador.exe']),
      quitAndInstall: vi.fn(),
      on: vi.fn()
    }
    const tentarDeNovo = vi.fn(async () => false)
    const abrirTela = vi.fn((_versao: string, aoFechar: () => void) => {
      cancelar = aoFechar
      return tela
    })
    const rodar = () => atualizarAoAbrir({ atualizador, marcador, abrirTela, tentarDeNovo })
    return { atualizador, tela, abrirTela, tentarDeNovo, rodar, fecharJanela: () => cancelar() }
  }

  it('baixa, registra a tentativa e instala em silêncio reabrindo o app', async () => {
    const t = montar()
    expect(await t.rodar()).toBe(true)
    expect(t.atualizador).toMatchObject({ autoDownload: false, autoInstallOnAppQuit: false })
    expect(t.atualizador.quitAndInstall).toHaveBeenCalledWith(true, true)
    expect(readFileSync(marcador, 'utf8')).toBe('9.0.0')
  })

  it('sem versão nova, abre direto', async () => {
    const t = montar(false)
    expect(await t.rodar()).toBe(false)
    expect(t.abrirTela).not.toHaveBeenCalled()
  })

  it('sem rede ou com consulta lenta, abre na versão atual', async () => {
    const semRede = montar()
    semRede.atualizador.checkForUpdates.mockRejectedValue(new Error('ENOTFOUND'))
    expect(await semRede.rodar()).toBe(false)

    vi.useFakeTimers()
    const lenta = montar()
    lenta.atualizador.checkForUpdates.mockReturnValue(new Promise(() => {}))
    const resultado = lenta.rodar()
    await vi.advanceTimersByTimeAsync(ESPERA_CONSULTA_MS)
    expect(await resultado).toBe(false)
  })

  it('se o download falha, fecha a tela e não instala', async () => {
    const t = montar()
    t.atualizador.downloadUpdate.mockRejectedValue(new Error('sha512 não confere'))
    expect(await t.rodar()).toBe(false)
    expect(t.tela.fechar).toHaveBeenCalled()
    expect(t.atualizador.quitAndInstall).not.toHaveBeenCalled()
    expect(existsSync(marcador)).toBe(false)
  })

  it('fechar a janela cancela o download, mesmo no último instante', async () => {
    const t = montar()
    t.atualizador.downloadUpdate.mockImplementation(async (token) => {
      t.fecharJanela()
      expect(token?.cancelled).toBe(true)
      return ['instalador.exe']
    })
    expect(await t.rodar()).toBe(false)
    expect(t.atualizador.quitAndInstall).not.toHaveBeenCalled()
  })

  it('não repete sozinho uma versão cuja instalação já falhou', async () => {
    writeFileSync(marcador, '9.0.0')
    const t = montar()
    expect(await t.rodar()).toBe(false)
    expect(t.atualizador.downloadUpdate).not.toHaveBeenCalled()

    t.tentarDeNovo.mockResolvedValue(true)
    expect(await t.rodar()).toBe(true)
  })
})
