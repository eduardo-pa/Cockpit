import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { criarValidadorRemetente, urlRendererDev } from './ipc-seguro'

describe('urlRendererDev (B10)', () => {
  it('aceita apenas http:// em localhost, 127.0.0.1 ou [::1] fora de produção', () => {
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://localhost:5173' }, false)).toBe('http://localhost:5173/')
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://127.0.0.1:5173/' }, false)).toBe('http://127.0.0.1:5173/')
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://[::1]:5173' }, false)).toBe('http://[::1]:5173/')
  })

  it('rejeita URL remota, https, empacotado e host enganoso', () => {
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://localhost:5173' }, true)).toBeUndefined()
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'https://localhost:5173' }, false)).toBeUndefined()
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://evil.example:5173' }, false)).toBeUndefined()
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'http://localhost.evil.com:5173' }, false)).toBeUndefined()
    expect(urlRendererDev({ ELECTRON_RENDERER_URL: 'nao-e-url' }, false)).toBeUndefined()
  })
})

describe('criarValidadorRemetente (B10)', () => {
  const arquivoIndex = join('E:', 'GQD', 'out', 'renderer', 'index.html')
  const urlArquivo = pathToFileURL(arquivoIndex).toString()

  it('valida em modo arquivo (empacotado) e bloqueia outro sender, subframe, nulo e outro arquivo', () => {
    const principal = { processId: 1, routingId: 2, url: urlArquivo }
    const web = { mainFrame: principal }
    const validar = criarValidadorRemetente({ web, arquivoIndex, plataforma: 'win32' })

    expect(validar({ sender: web, senderFrame: principal })).toBe(true)
    expect(validar({ sender: web, senderFrame: { ...principal, url: `${urlArquivo}?x=1#y` } })).toBe(true)
    expect(validar({ sender: {}, senderFrame: principal })).toBe(false)
    expect(validar({ sender: web, senderFrame: null })).toBe(false)
    expect(validar({ sender: web, senderFrame: { ...principal, routingId: 99 } })).toBe(false)
    expect(validar({ sender: web, senderFrame: { ...principal, url: 'https://evil.example' } })).toBe(false)
    expect(
      validar({
        sender: web,
        senderFrame: { ...principal, url: pathToFileURL(join('E:', 'Outro', 'index.html')).toString() }
      })
    ).toBe(false)
  })

  it('valida origem exata em modo dev', () => {
    const principal = { processId: 1, routingId: 2, url: 'http://127.0.0.1:5173/index.html' }
    const web = { mainFrame: principal }
    const validar = criarValidadorRemetente({
      web,
      urlDev: 'http://127.0.0.1:5173/',
      arquivoIndex,
      plataforma: 'win32'
    })

    expect(validar({ sender: web, senderFrame: principal })).toBe(true)
    expect(validar({ sender: web, senderFrame: { ...principal, url: 'http://localhost:5173/index.html' } })).toBe(false)
    expect(validar({ sender: web, senderFrame: { ...principal, url: 'http://127.0.0.1:9999/' } })).toBe(false)
  })
})
