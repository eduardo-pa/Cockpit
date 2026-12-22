import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localizarClaude } from './localizar-claude'
import { ErroCliNaoEncontrado } from './resolver-executavel'

const APPDATA = 'C:\\Users\\x\\AppData\\Roaming'
const USERPROFILE = 'C:\\Users\\x'
const viaNpm = join(APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
const viaInstalador = join(USERPROFILE, '.local', 'bin', 'claude.exe')

describe('localizarClaude', () => {
  it('respeita COCKPIT_CLAUDE válido e rejeita relativo/ausente/extensão inválida (B09)', () => {
    const r = localizarClaude({
      env: { COCKPIT_CLAUDE: 'D:\\tools\\claude.exe', APPDATA },
      existe: () => true,
      ehArquivo: () => true,
      plataforma: 'win32'
    })
    expect(r).toEqual({ arquivo: resolve('D:\\tools\\claude.exe'), args: [] })

    expect(() =>
      localizarClaude({
        env: { COCKPIT_CLAUDE: 'claude.exe' },
        existe: () => true,
        ehArquivo: () => true,
        plataforma: 'win32'
      })
    ).toThrow(ErroCliNaoEncontrado)

    expect(() =>
      localizarClaude({
        env: { COCKPIT_CLAUDE: 'D:\\tools\\claude.ps1' },
        existe: () => true,
        ehArquivo: () => true,
        plataforma: 'win32'
      })
    ).toThrow(ErroCliNaoEncontrado)
  })

  it('prefere a instalação via npm', () => {
    const r = localizarClaude({
      env: { APPDATA, USERPROFILE },
      existe: () => true,
      ehArquivo: () => true,
      plataforma: 'win32'
    })
    expect(r.arquivo).toBe(resolve(viaNpm))
  })

  it('usa o instalador nativo quando não há instalação via npm', () => {
    const r = localizarClaude({
      env: { APPDATA, USERPROFILE },
      existe: (c) => c === viaInstalador,
      ehArquivo: (c) => c === viaInstalador,
      plataforma: 'win32'
    })
    expect(r.arquivo).toBe(resolve(viaInstalador))
  })

  it('lança ErroCliNaoEncontrado sem fallback para cmd.exe e ignora PATH do projeto (B09)', () => {
    expect(() =>
      localizarClaude({
        env: { APPDATA, Path: 'E:\\MeuProjeto', ComSpec: 'C:\\Windows\\cmd.exe' },
        existe: (c) => c.toLowerCase().includes('meuprojeto'),
        ehArquivo: (c) => c.toLowerCase().includes('meuprojeto'),
        plataforma: 'win32',
        pastasProibidas: ['E:\\MeuProjeto']
      })
    ).toThrow(/claude não encontrado/)
  })

  it('resolve shim .cmd do npm para node.exe + script.js (B09)', () => {
    const npmDir = join(APPDATA, 'npm')
    const cmd = join(npmDir, 'claude.cmd')
    const js = join(npmDir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js')
    const nodeExe = 'C:\\Program Files\\nodejs\\node.exe'
    const presentes = new Set([cmd, js, nodeExe].map((c) => resolve(c).toLowerCase()))

    const r = localizarClaude({
      env: { APPDATA, Path: `${npmDir};C:\\Program Files\\nodejs` },
      existe: (c) => presentes.has(resolve(c).toLowerCase()),
      ehArquivo: (c) => presentes.has(resolve(c).toLowerCase()),
      lerTexto: () => '"%_prog%" "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n',
      plataforma: 'win32',
      pastasProibidas: ['E:\\Projeto']
    })
    expect(r).toEqual({ arquivo: resolve(nodeExe), args: [resolve(js)] })
  })
})
