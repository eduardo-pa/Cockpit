import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { COMANDOS_NATIVOS, lerFrontmatter, type Comando } from '../shared/comandos'

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const subpastas = (dir: string, seguirLinks = true): string[] => {
  try {
    if (!existsSync(dir)) return []
    const achadas: string[] = []
    for (const n of readdirSync(dir)) {
      const p = join(dir, n)
      try {
        // No Windows, `lstat` não trata uma junção como pasta.
        if ((seguirLinks ? statSync(p) : lstatSync(p)).isDirectory()) achadas.push(p)
      } catch {
        // Ignora entrada inacessível.
      }
    }
    return achadas
  } catch {
    return []
  }
}

const lerJson = (arquivo: string): Record<string, unknown> | undefined => {
  try {
    const parsed: unknown = JSON.parse(readFileSync(arquivo, 'utf8'))
    return ehObjeto(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Só o frontmatter interessa: um arquivo enorme não pode travar o processo principal. */
function lerInicio(arquivo: string): string {
  const buffer = Buffer.alloc(16 * 1024)
  const fd = openSync(arquivo, 'r')
  try {
    return buffer.toString('utf8', 0, readSync(fd, buffer, 0, buffer.length, 0))
  } finally {
    closeSync(fd)
  }
}

const NOME_VALIDO = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,120}$/u
const limparDescricao = (texto: string): string => texto.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 300)
const PROFUNDIDADE_MAXIMA = 4

/** Skills em `<dir>/<skill>/SKILL.md`, descendo até dois níveis extras (sincronizadas ficam em `synced/<conta>/<skill>`). */
function skillsEm(dir: string, prefixo: string, origem: Comando['origem'], seguirLinks = true, nivel = 0): Comando[] {
  const achados: Comando[] = []
  for (const pasta of subpastas(dir, seguirLinks)) {
    const arquivo = join(pasta, 'SKILL.md')
    if (existsSync(arquivo)) {
      try {
        const fm = lerFrontmatter(lerInicio(arquivo))
        achados.push({ nome: prefixo + (fm.name ?? basename(pasta)), descricao: fm.description ?? '', origem, interativo: false })
      } catch {
        // Ignora SKILL.md ilegível.
      }
    } else if (nivel < 2) {
      achados.push(...skillsEm(pasta, prefixo, origem, seguirLinks, nivel + 1))
    }
  }
  return achados
}

/** Comandos personalizados em `<dir>/**.md`; subpastas viram prefixo `pasta:nome`. */
function comandosEm(dir: string, prefixo: string, origem: Comando['origem'], nivel = 0): Comando[] {
  try {
    if (!existsSync(dir)) return []
    const achados: Comando[] = []
    for (const n of readdirSync(dir)) {
      const caminho = join(dir, n)
      try {
        if (statSync(caminho).isDirectory()) {
          // Limite contra junções que apontam de volta para a própria pasta.
          if (nivel < PROFUNDIDADE_MAXIMA && !lstatSync(caminho).isSymbolicLink()) {
            achados.push(...comandosEm(caminho, `${prefixo}${n}:`, origem, nivel + 1))
          }
        } else if (n.endsWith('.md')) {
          const fm = lerFrontmatter(lerInicio(caminho))
          achados.push({ nome: prefixo + n.slice(0, -3), descricao: fm.description ?? '', origem, interativo: false })
        }
      } catch {
        // Ignora arquivo ou subpasta ilegível.
      }
    }
    return achados
  } catch {
    return []
  }
}

/** Skills e comandos de um plugin instalado, com o prefixo `plugin:`. */
function doPlugin(raiz: string, nome: string): Comando[] {
  return [...skillsEm(join(raiz, 'skills'), `${nome}:`, 'plugin'), ...comandosEm(join(raiz, 'commands'), `${nome}:`, 'plugin')]
}

function plugins(claude: string): Comando[] {
  const achados: Comando[] = []

  // Plugins instalados pelo marketplace e habilitados nas configurações.
  const settings = lerJson(join(claude, 'settings.json'))
  const habilitados = ehObjeto(settings?.['enabledPlugins']) ? settings['enabledPlugins'] : {}
  const registro = lerJson(join(claude, 'plugins', 'installed_plugins.json'))
  const instalados = ehObjeto(registro?.['plugins']) ? registro['plugins'] : {}
  for (const [id, versoes] of Object.entries(instalados)) {
    if (habilitados[id] !== true || !Array.isArray(versoes)) continue
    const primeira = versoes[0]
    const raiz = ehObjeto(primeira) && typeof primeira['installPath'] === 'string' ? primeira['installPath'] : undefined
    if (!raiz) continue
    const manifesto = lerJson(join(raiz, '.claude-plugin', 'plugin.json'))
    const nome = typeof manifesto?.['name'] === 'string' ? manifesto['name'] : (id.split('@')[0] ?? id)
    achados.push(...doPlugin(raiz, nome))
  }

  // Plugins sincronizados da conta claude.ai: synced/<conta>/<plugin>/plugin.json.
  for (const conta of subpastas(join(claude, 'plugins', 'synced'))) {
    for (const raiz of subpastas(conta)) {
      const manifesto = lerJson(join(raiz, 'plugin.json'))
      const nome = typeof manifesto?.['name'] === 'string' ? manifesto['name'] : basename(raiz)
      achados.push(...doPlugin(raiz, nome))
    }
  }
  return achados
}

/**
 * Lista os comandos que o Claude Code deve aceitar nesta pasta. É uma
 * aproximação montada a partir dos arquivos (o Claude Code não expõe a lista
 * na sessão interativa): o humano ainda pode digitar qualquer comando.
 */
export function listarComandos(home: string, pastaProjeto: string): Comando[] {
  const claude = join(home, '.claude')
  const todos = [
    ...COMANDOS_NATIVOS,
    ...comandosEm(join(pastaProjeto, '.claude', 'commands'), '', 'comando'),
    ...comandosEm(join(claude, 'commands'), '', 'comando'),
    // Um link no projeto não pode puxar arquivos de fora; os do usuário são escolha dele.
    ...skillsEm(join(pastaProjeto, '.claude', 'skills'), '', 'skill', false),
    ...skillsEm(join(claude, 'skills'), '', 'skill'),
    ...plugins(claude)
  ]
  // O primeiro vence: projeto antes do usuário, como no Claude Code.
  const vistos = new Set<string>()
  // O nome vai para o terminal quando o humano escolhe o comando: só caracteres simples.
  return todos
    .filter((c) => NOME_VALIDO.test(c.nome) && !vistos.has(c.nome) && vistos.add(c.nome))
    .map((c) => ({ ...c, descricao: limparDescricao(c.descricao) }))
}
