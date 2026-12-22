import { closeSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface EntradaPasta {
  nome: string
  caminho: string
  diretorio: boolean
}

export interface ConteudoArquivoProjeto {
  caminho: string
  conteudo: string
  truncado: boolean
  binario: boolean
}

const IGNORADOS = new Set(['.git', 'node_modules'])
export const LIMITE_LEITURA_BYTES = 512 * 1024

function resolverSeguro(pastaProjeto: string, caminhoRelativo: string): string {
  if (isAbsolute(caminhoRelativo)) {
    throw new Error('Caminho absoluto não é permitido.')
  }
  const raizReal = realpathSync(pastaProjeto)
  const alvo = resolve(raizReal, caminhoRelativo)
  const rel = relative(raizReal, alvo)
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Acesso fora da pasta do projeto não é permitido.')
  }
  const alvoReal = realpathSync(alvo)
  const relReal = relative(raizReal, alvoReal)
  if (relReal.startsWith('..') || isAbsolute(relReal)) {
    throw new Error('Link simbólico apontando para fora do projeto não é permitido.')
  }
  return alvoReal
}

/** Lista entradas de uma pasta do projeto, ignorando `.git` e `node_modules`. */
export function listarEntradaPasta(pastaProjeto: string, subpastaRelativa = ''): EntradaPasta[] {
  const dir = subpastaRelativa ? resolverSeguro(pastaProjeto, subpastaRelativa) : realpathSync(pastaProjeto)
  const entradas: EntradaPasta[] = []
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORADOS.has(d.name)) continue
    const caminhoRel = subpastaRelativa ? join(subpastaRelativa, d.name) : d.name
    entradas.push({
      nome: d.name,
      caminho: caminhoRel.split(sep).join('/'),
      diretorio: d.isDirectory()
    })
  }
  return entradas.sort((a, b) => {
    if (a.diretorio !== b.diretorio) return a.diretorio ? -1 : 1
    return a.nome.localeCompare(b.nome, 'pt-BR')
  })
}

/** Lê até 512 KiB de um arquivo texto do projeto, sem carregar o arquivo inteiro na memória. */
export function lerArquivoProjeto(pastaProjeto: string, caminhoRelativo: string): ConteudoArquivoProjeto {
  if (!caminhoRelativo.trim()) throw new Error('Informe o caminho do arquivo.')
  const alvoReal = resolverSeguro(pastaProjeto, caminhoRelativo)
  const st = statSync(alvoReal)
  if (!st.isFile()) throw new Error('O caminho selecionado não é um arquivo.')

  const truncado = st.size > LIMITE_LEITURA_BYTES
  const alvoBytes = Math.min(st.size, LIMITE_LEITURA_BYTES)
  const buffer = Buffer.allocUnsafe(alvoBytes)
  let totalLidos = 0

  const fd = openSync(alvoReal, 'r')
  try {
    while (totalLidos < alvoBytes) {
      const lidos = readSync(fd, buffer, totalLidos, alvoBytes - totalLidos, totalLidos)
      if (lidos <= 0) break
      totalLidos += lidos
    }
  } finally {
    closeSync(fd)
  }

  const fatia = buffer.subarray(0, totalLidos)
  const binario = fatia.includes(0)

  return {
    caminho: caminhoRelativo.replace(/\\/g, '/'),
    conteudo: binario ? '' : fatia.toString('utf8'),
    truncado,
    binario
  }
}
