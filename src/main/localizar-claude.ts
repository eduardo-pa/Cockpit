import { join } from 'node:path'

export interface ComandoClaude {
  arquivo: string
  args: string[]
}

interface Ambiente {
  env: Record<string, string | undefined>
  existe: (caminho: string) => boolean
}

/**
 * Encontra o executável do Claude Code. O PTY precisa de um .exe de verdade:
 * os atalhos .cmd/.ps1 do npm não rodam direto no ConPTY.
 */
export function localizarClaude({ env, existe }: Ambiente): ComandoClaude {
  const manual = env['COCKPIT_CLAUDE']
  if (manual) return { arquivo: manual, args: [] }

  const candidatos: string[] = []
  if (env['APPDATA']) {
    candidatos.push(join(env['APPDATA'], 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'))
  }
  if (env['USERPROFILE']) {
    candidatos.push(join(env['USERPROFILE'], '.local', 'bin', 'claude.exe'))
  }

  const encontrado = candidatos.find(existe)
  if (encontrado) return { arquivo: encontrado, args: [] }

  // Último recurso: deixa o cmd.exe resolver pelo PATH.
  return { arquivo: env['ComSpec'] ?? 'cmd.exe', args: ['/c', 'claude'] }
}
