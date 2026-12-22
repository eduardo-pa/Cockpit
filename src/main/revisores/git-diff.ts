import { execFile } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const LIMITE_UNTRACKED_BYTES = 64 * 1024
const LIMITE_DIFF_TOTAL_BYTES = 256 * 1024

export interface DiffProjeto {
  texto: string
  vazio: boolean
  truncado: boolean
  arquivos: string[]
  arquivosOmitidos: string[]
}

async function rodarGit(cwd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true
    })
    return { ok: true, stdout, stderr }
  } catch (erro) {
    const e = erro as { stdout?: string; stderr?: string; message?: string }
    return { ok: false, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' }
  }
}

export async function ehRepositorioGit(pastaProjeto: string): Promise<boolean> {
  const r = await rodarGit(pastaProjeto, ['rev-parse', '--is-inside-work-tree'])
  return r.ok && r.stdout.trim() === 'true'
}

export async function inicializarGit(pastaProjeto: string): Promise<void> {
  const r = await rodarGit(pastaProjeto, ['init'])
  if (!r.ok) {
    throw new Error(`Falha ao inicializar Git: ${r.stderr.trim() || 'erro desconhecido'}`)
  }
}

function formatarArquivoUntracked(
  pastaProjeto: string,
  relativo: string
): { texto: string; omitido: boolean } {
  const caminho = join(pastaProjeto, relativo)
  try {
    const st = statSync(caminho)
    if (!st.isFile()) return { texto: '', omitido: false }
    const cabeca = `diff --git a/${relativo} b/${relativo}\nnew file mode 100644\n--- /dev/null\n+++ b/${relativo}`
    if (st.size > LIMITE_UNTRACKED_BYTES) {
      return {
        texto: `${cabeca}\n[arquivo novo omitido: ${st.size} bytes]`,
        omitido: true
      }
    }
    const buf = readFileSync(caminho)
    if (buf.includes(0)) {
      return {
        texto: `${cabeca}\n[arquivo binário novo omitido: ${st.size} bytes]`,
        omitido: true
      }
    }
    const linhas = buf.toString('utf8').replace(/\r\n/g, '\n').split('\n')
    if (linhas.at(-1) === '') linhas.pop()
    return {
      texto: `${cabeca}\n@@ -0,0 +1,${linhas.length} @@\n${linhas.map((l) => '+' + l).join('\n')}`,
      omitido: false
    }
  } catch {
    return { texto: '', omitido: true }
  }
}

/**
 * Calcula o diff real do projeto diretamente via `git`, incluindo mudanças
 * staged, unstaged e arquivos novos não rastreados (inclusive dentro de
 * diretórios novos). Propaga falhas de `git diff` e sinaliza omissões/truncamento.
 */
export async function obterDiffProjeto(pastaProjeto: string): Promise<DiffProjeto> {
  if (!(await ehRepositorioGit(pastaProjeto))) {
    throw new Error('A pasta do projeto não é um repositório Git.')
  }

  const statusRes = await rodarGit(pastaProjeto, ['status', '--porcelain=v1', '-z', '-uall'])
  if (!statusRes.ok) {
    throw new Error(`Falha ao consultar git status: ${statusRes.stderr.trim()}`)
  }

  const arquivosSet = new Set<string>()
  const untracked: string[] = []
  const tokens = statusRes.stdout.split('\0').filter(Boolean)
  for (let i = 0; i < tokens.length; i++) {
    const entrada = tokens[i]!
    const codigo = entrada.slice(0, 2)
    const caminho = entrada.slice(3)
    if (caminho) arquivosSet.add(caminho)
    if (codigo === '??' && caminho) untracked.push(caminho)
    // Em renames/cópias (`R`/`C`), o próximo token nulo é o caminho original.
    if ((codigo[0] === 'R' || codigo[0] === 'C') && i + 1 < tokens.length) {
      i++
    }
  }

  const temHead = (await rodarGit(pastaProjeto, ['rev-parse', '--verify', 'HEAD'])).ok
  const partesDiff: string[] = []
  if (temHead) {
    const r = await rodarGit(pastaProjeto, ['diff', 'HEAD', '--no-color'])
    if (!r.ok) {
      throw new Error(`Falha ao calcular git diff HEAD: ${r.stderr.trim() || 'erro desconhecido'}`)
    }
    if (r.stdout.trim()) partesDiff.push(r.stdout.trimEnd())
  } else {
    const staged = await rodarGit(pastaProjeto, ['diff', '--cached', '--no-color'])
    if (!staged.ok) {
      throw new Error(`Falha ao calcular git diff --cached: ${staged.stderr.trim() || 'erro desconhecido'}`)
    }
    if (staged.stdout.trim()) partesDiff.push(staged.stdout.trimEnd())
    const unstaged = await rodarGit(pastaProjeto, ['diff', '--no-color'])
    if (!unstaged.ok) {
      throw new Error(`Falha ao calcular git diff: ${unstaged.stderr.trim() || 'erro desconhecido'}`)
    }
    if (unstaged.stdout.trim()) partesDiff.push(unstaged.stdout.trimEnd())
  }

  const arquivosOmitidos: string[] = []
  for (const rel of untracked) {
    const bloco = formatarArquivoUntracked(pastaProjeto, rel)
    if (bloco.omitido) arquivosOmitidos.push(rel)
    if (bloco.texto) partesDiff.push(bloco.texto)
  }

  const bruto = partesDiff.join('\n\n')
  const vazio = bruto.trim().length === 0
  let texto = bruto
  let truncado = arquivosOmitidos.length > 0
  if (Buffer.byteLength(bruto, 'utf8') > LIMITE_DIFF_TOTAL_BYTES) {
    truncado = true
    texto = bruto.slice(0, LIMITE_DIFF_TOTAL_BYTES) + '\n\n[... diff truncado por tamanho ...]'
  }

  return {
    texto,
    vazio,
    truncado,
    arquivos: [...arquivosSet].sort(),
    arquivosOmitidos: arquivosOmitidos.sort()
  }
}
