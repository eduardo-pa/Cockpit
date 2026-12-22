import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  caminhoSistema,
  ErroCliNaoEncontrado,
  resolverCli,
  resolverNoPath,
  resolverShimNpm,
  type DependenciasResolucao
} from './resolver-executavel'

function criarDeps(
  arquivos: Record<string, string>,
  overrides: Partial<DependenciasResolucao> = {}
): DependenciasResolucao {
  const norm = (c: string): string => resolve(c).toLowerCase()
  const mapa = new Map<string, string>()
  for (const [k, v] of Object.entries(arquivos)) mapa.set(norm(k), v)
  return {
    env: { Path: '' },
    existe: (c) => mapa.has(norm(c)),
    ehArquivo: (c) => mapa.has(norm(c)),
    lerTexto: (c) => mapa.get(norm(c)) ?? '',
    plataforma: 'win32',
    pastasProibidas: ['E:\\Projeto'],
    ...overrides
  }
}

describe('resolver-executavel (B09)', () => {
  it('ignora entradas relativas, ponto e pastas proibidas no PATH mesmo com executável', () => {
    const deps = criarDeps(
      {
        'E:\\Projeto\\claude.exe': '',
        'E:\\Projeto\\sub\\claude.exe': '',
        'C:\\Program Files\\Claude\\claude.exe': ''
      },
      {
        env: { Path: '.;relativo;E:\\Projeto;E:\\Projeto\\sub;C:\\Program Files\\Claude' }
      }
    )
    expect(resolverNoPath('claude', deps)).toBe(resolve('C:\\Program Files\\Claude\\claude.exe'))
  })

  it('retorna undefined se o executável existir apenas em pasta proibida', () => {
    const deps = criarDeps(
      { 'E:\\Projeto\\git.exe': '' },
      { env: { Path: 'E:\\Projeto' } }
    )
    expect(resolverNoPath('git', deps)).toBeUndefined()
  })

  it('converte shim .cmd do npm em node.exe + script.js absoluto', () => {
    const npmDir = 'C:\\Users\\x\\AppData\\Roaming\\npm'
    const cmd = join(npmDir, 'codex.cmd')
    const js = join(npmDir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    const nodeExe = 'C:\\Program Files\\nodejs\\node.exe'
    const deps = criarDeps(
      {
        [cmd]: '"%_prog%" "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n',
        [js]: '// cli',
        [nodeExe]: ''
      },
      { env: { Path: `${npmDir};C:\\Program Files\\nodejs` } }
    )
    expect(resolverShimNpm(cmd, deps)).toEqual({ arquivo: resolve(nodeExe), args: [resolve(js)] })
  })

  it('lança ErroCliNaoEncontrado quando shim não pode ser interpretado', () => {
    const cmd = 'C:\\Tools\\estranho.cmd'
    const deps = criarDeps({ [cmd]: '@echo off\r\necho nao-e-shim-npm\r\n' })
    expect(() => resolverShimNpm(cmd, deps)).toThrow(ErroCliNaoEncontrado)
  })

  it('lança ErroCliNaoEncontrado quando CLI não está instalado', () => {
    const deps = criarDeps({}, { env: { Path: 'C:\\Windows\\System32' } })
    expect(() => resolverCli('codex', [], deps)).toThrow(/codex não encontrado.*COCKPIT_CODEX/)
  })

  it('valida variável manual COCKPIT_* (rejeita relativo, ausente ou extensão inválida)', () => {
    const deps = criarDeps({
      'C:\\Tools\\claude.ps1': '',
      'C:\\Tools\\claude.exe': ''
    })
    expect(() => resolverCli('claude', [], { ...deps, env: { COCKPIT_CLAUDE: 'claude.exe' } })).toThrow(/absoluto/)
    expect(() => resolverCli('claude', [], { ...deps, env: { COCKPIT_CLAUDE: 'C:\\Tools\\nao.exe' } })).toThrow(
      /não aponta/
    )
    expect(() => resolverCli('claude', [], { ...deps, env: { COCKPIT_CLAUDE: 'C:\\Tools\\claude.ps1' } })).toThrow(
      /\.exe ou \.cmd/
    )
    expect(resolverCli('claude', [], { ...deps, env: { COCKPIT_CLAUDE: 'C:\\Tools\\claude.exe' } })).toEqual({
      arquivo: resolve('C:\\Tools\\claude.exe'),
      args: []
    })
  })

  it('monta caminho absoluto de executáveis do sistema', () => {
    expect(caminhoSistema('taskkill.exe', { SystemRoot: 'C:\\Windows' })).toBe(
      join('C:\\Windows', 'System32', 'taskkill.exe')
    )
  })
})
