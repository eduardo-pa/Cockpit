import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

export interface ComandoResolvido {
  arquivo: string
  args: string[]
}

export interface DependenciasResolucao {
  env: Record<string, string | undefined>
  existe: (caminho: string) => boolean
  ehArquivo: (caminho: string) => boolean
  lerTexto: (caminho: string) => string
  plataforma: NodeJS.Platform
  pastasProibidas: string[]
}

export class ErroCliNaoEncontrado extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroCliNaoEncontrado'
  }
}

export function depsReaisResolucao(pastasProibidas: string[] = []): DependenciasResolucao {
  const proibidas = new Set<string>()
  for (const p of [...pastasProibidas, process.cwd()]) {
    if (p) proibidas.add(resolve(p))
  }
  return {
    env: process.env,
    existe: existsSync,
    ehArquivo: (c) => {
      try {
        return statSync(c).isFile()
      } catch {
        return false
      }
    },
    lerTexto: (c) => readFileSync(c, 'utf8'),
    plataforma: process.platform,
    pastasProibidas: [...proibidas]
  }
}

function dentroDePastaProibida(candidato: string, proibidas: string[], plataforma: NodeJS.Platform): boolean {
  // Junções e nomes curtos do Windows não podem esconder um caminho dentro do projeto.
  const real = (s: string): string => {
    try {
      return realpathSync.native(s)
    } catch {
      return resolve(s)
    }
  }
  const norm = (s: string): string => (plataforma === 'win32' ? real(s).toLowerCase() : real(s))
  const c = norm(candidato)
  for (const p of proibidas) {
    const base = norm(p)
    const rel = relative(base, c)
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return true
  }
  return false
}

function extensoesBusca(plataforma: NodeJS.Platform): string[] {
  return plataforma === 'win32' ? ['.exe', '.cmd'] : ['']
}

function lerPath(env: Record<string, string | undefined>): string {
  for (const chave of Object.keys(env)) {
    if (chave.toLowerCase() === 'path' && env[chave]) return env[chave]!
  }
  return ''
}

/**
 * Resolve um executável pelo PATH ignorando entradas vazias, relativas (`.`)
 * ou localizadas dentro de `pastasProibidas` (pasta do projeto e `cwd`).
 */
export function resolverNoPath(nome: string, deps: DependenciasResolucao): string | undefined {
  const separador = deps.plataforma === 'win32' ? ';' : ':'
  const exts = extensoesBusca(deps.plataforma)
  const bruto = lerPath(deps.env)

  for (const entradaRaw of bruto.split(separador)) {
    const entrada = entradaRaw.trim().replace(/^"(.*)"$/, '$1')
    if (!entrada || entrada === '.' || !isAbsolute(entrada)) continue
    if (dentroDePastaProibida(entrada, deps.pastasProibidas, deps.plataforma)) continue

    for (const ext of exts) {
      const alvo = nome.toLowerCase().endsWith(ext) && ext !== '' ? join(entrada, nome) : join(entrada, nome + ext)
      if (!deps.existe(alvo) || !deps.ehArquivo(alvo)) continue
      if (dentroDePastaProibida(alvo, deps.pastasProibidas, deps.plataforma)) continue
      return resolve(alvo)
    }
  }
  return undefined
}

/**
 * Interpreta um atalho `.cmd` do npm e devolve `{ arquivo: node.exe, args: [script.js] }`,
 * evitando invocar `cmd.exe`. Lança erro se não conseguir interpretar com segurança.
 */
export function resolverShimNpm(caminhoCmd: string, deps: DependenciasResolucao): ComandoResolvido {
  if (!isAbsolute(caminhoCmd) || !deps.existe(caminhoCmd) || !deps.ehArquivo(caminhoCmd)) {
    throw new ErroCliNaoEncontrado(`Atalho npm inválido ou ausente: ${caminhoCmd}`)
  }
  const conteudo = deps.lerTexto(caminhoCmd)
  const match = conteudo.match(/"%(?:dp0|~dp0)%\\?([^"\r\n]+?\.js)"/i)
  if (!match?.[1]) {
    throw new ErroCliNaoEncontrado(`Não foi possível interpretar o atalho npm: ${caminhoCmd}`)
  }

  const dir = dirname(caminhoCmd)
  const scriptJs = resolve(dir, match[1].replaceAll('\\', '/'))
  if (!deps.existe(scriptJs) || !deps.ehArquivo(scriptJs)) {
    throw new ErroCliNaoEncontrado(`Script referenciado pelo atalho npm não existe: ${scriptJs}`)
  }

  const nodeLocal = join(dir, deps.plataforma === 'win32' ? 'node.exe' : 'node')
  let nodeExe: string | undefined
  if (deps.existe(nodeLocal) && deps.ehArquivo(nodeLocal)) {
    nodeExe = resolve(nodeLocal)
  } else {
    const encontrado = resolverNoPath('node', deps)
    if (encontrado && (deps.plataforma !== 'win32' || encontrado.toLowerCase().endsWith('.exe'))) {
      nodeExe = encontrado
    }
  }

  if (!nodeExe) {
    throw new ErroCliNaoEncontrado(`node.exe não encontrado para executar o atalho npm: ${caminhoCmd}`)
  }

  return { arquivo: nodeExe, args: [scriptJs] }
}

export function validarCaminhoManual(
  variavel: string,
  caminho: string,
  deps: DependenciasResolucao
): ComandoResolvido {
  if (!isAbsolute(caminho)) {
    throw new ErroCliNaoEncontrado(`${variavel} precisa ser um caminho absoluto: ${caminho}`)
  }
  if (!deps.existe(caminho) || !deps.ehArquivo(caminho)) {
    throw new ErroCliNaoEncontrado(`${variavel} não aponta para um arquivo existente: ${caminho}`)
  }
  const lower = caminho.toLowerCase()
  if (deps.plataforma === 'win32') {
    if (lower.endsWith('.exe')) return { arquivo: resolve(caminho), args: [] }
    if (lower.endsWith('.cmd')) return resolverShimNpm(caminho, deps)
    throw new ErroCliNaoEncontrado(`${variavel} precisa apontar para um .exe ou .cmd válido: ${caminho}`)
  }
  return { arquivo: resolve(caminho), args: [] }
}

export function resolverCli(
  nome: string,
  preferidos: string[],
  deps: DependenciasResolucao,
  variavelManual?: string
): ComandoResolvido {
  const varEnv = variavelManual ?? `COCKPIT_${nome.toUpperCase()}`
  const manual = deps.env[varEnv]
  if (manual) return validarCaminhoManual(varEnv, manual, deps)

  for (const candidato of preferidos) {
    if (!isAbsolute(candidato) || !deps.existe(candidato) || !deps.ehArquivo(candidato)) continue
    if (deps.plataforma === 'win32' && candidato.toLowerCase().endsWith('.cmd')) {
      return resolverShimNpm(candidato, deps)
    }
    return { arquivo: resolve(candidato), args: [] }
  }

  const encontrado = resolverNoPath(nome, deps)
  if (encontrado) {
    if (deps.plataforma === 'win32' && encontrado.toLowerCase().endsWith('.cmd')) {
      return resolverShimNpm(encontrado, deps)
    }
    return { arquivo: encontrado, args: [] }
  }

  throw new ErroCliNaoEncontrado(`${nome} não encontrado; instale ou defina ${varEnv}`)
}

export function caminhoSistema(exe: string, env: Record<string, string | undefined> = process.env): string {
  const root = env['SystemRoot'] ?? env['WINDIR'] ?? 'C:\\Windows'
  return join(root, 'System32', exe)
}
