import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { resolverCli, type DependenciasResolucao } from './resolver-executavel'

export interface ComandoClaude {
  arquivo: string
  args: string[]
}

interface Ambiente {
  env: Record<string, string | undefined>
  existe: (caminho: string) => boolean
  ehArquivo?: (caminho: string) => boolean
  lerTexto?: (caminho: string) => string
  plataforma?: NodeJS.Platform
  pastasProibidas?: string[]
}

/**
 * Encontra o executável confiável do Claude Code (caminho absoluto, sem cair em
 * `cmd.exe /c claude`). Valida `COCKPIT_CLAUDE` e resolve atalhos `.cmd` do npm
 * para `{ arquivo: node.exe, args: [script.js] }`.
 */
export function localizarClaude(amb: Ambiente): ComandoClaude {
  const { env, existe } = amb
  const candidatos: string[] = []
  if (env['APPDATA']) {
    candidatos.push(join(env['APPDATA'], 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'))
  }
  if (env['USERPROFILE']) {
    candidatos.push(join(env['USERPROFILE'], '.local', 'bin', 'claude.exe'))
  }

  const deps: DependenciasResolucao = {
    env,
    existe,
    ehArquivo:
      amb.ehArquivo ??
      ((c) => {
        try {
          return statSync(c).isFile()
        } catch {
          return false
        }
      }),
    lerTexto: amb.lerTexto ?? ((c) => readFileSync(c, 'utf8')),
    plataforma: amb.plataforma ?? process.platform,
    pastasProibidas: amb.pastasProibidas ?? [process.cwd()]
  }

  return resolverCli('claude', candidatos, deps, 'COCKPIT_CLAUDE')
}

export function localizarClaudeReal(pastaProjeto?: string): ComandoClaude {
  const proibidas = pastaProjeto ? [pastaProjeto, process.cwd()] : [process.cwd()]
  return localizarClaude({
    env: process.env,
    existe: existsSync,
    pastasProibidas: proibidas
  })
}
