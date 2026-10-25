import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localizarClaude } from './localizar-claude'

const APPDATA = 'C:\\Users\\x\\AppData\\Roaming'
const USERPROFILE = 'C:\\Users\\x'
const viaNpm = join(APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
const viaInstalador = join(USERPROFILE, '.local', 'bin', 'claude.exe')

describe('localizarClaude', () => {
  it('respeita COCKPIT_CLAUDE acima de tudo', () => {
    const r = localizarClaude({ env: { COCKPIT_CLAUDE: 'D:\\claude.exe', APPDATA }, existe: () => true })
    expect(r).toEqual({ arquivo: 'D:\\claude.exe', args: [] })
  })

  it('prefere a instalação via npm', () => {
    const r = localizarClaude({ env: { APPDATA, USERPROFILE }, existe: () => true })
    expect(r.arquivo).toBe(viaNpm)
  })

  it('usa o instalador nativo quando não há instalação via npm', () => {
    const r = localizarClaude({ env: { APPDATA, USERPROFILE }, existe: (c) => c === viaInstalador })
    expect(r.arquivo).toBe(viaInstalador)
  })

  it('cai no cmd.exe quando não encontra nada', () => {
    const r = localizarClaude({ env: { APPDATA, ComSpec: 'C:\\Windows\\cmd.exe' }, existe: () => false })
    expect(r).toEqual({ arquivo: 'C:\\Windows\\cmd.exe', args: ['/c', 'claude'] })
  })
})
