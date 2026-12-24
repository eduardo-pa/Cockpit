interface Operacao {
  tipo: 'ctx' | 'del' | 'add'
  texto: string
  antigo: number
  novo: number
}

const LIMITE_CELULAS_LCS = 400_000

function dividirLinhas(texto: string): string[] {
  const norm = texto.replace(/\r\n/g, '\n')
  if (!norm) return []
  const linhas = norm.split('\n')
  if (linhas.at(-1) === '') linhas.pop()
  return linhas
}

function calcularOperacoes(antigas: string[], novas: string[]): Operacao[] {
  const n = antigas.length
  const m = novas.length

  if (n * m > LIMITE_CELULAS_LCS) {
    const ops: Operacao[] = []
    for (let i = 0; i < n; i++) ops.push({ tipo: 'del', texto: antigas[i]!, antigo: i + 1, novo: 1 })
    for (let j = 0; j < m; j++) ops.push({ tipo: 'add', texto: novas[j]!, antigo: n + 1, novo: j + 1 })
    return ops
  }

  // Tabela LCS em Uint32Array para baixo uso de memória.
  const largura = m + 1
  const dp = new Uint32Array((n + 1) * largura)
  for (let i = n - 1; i >= 0; i--) {
    const linhaAtual = i * largura
    const linhaBaixo = (i + 1) * largura
    for (let j = m - 1; j >= 0; j--) {
      if (antigas[i] === novas[j]) {
        dp[linhaAtual + j] = dp[linhaBaixo + j + 1]! + 1
      } else {
        const baixo = dp[linhaBaixo + j]!
        const direita = dp[linhaAtual + j + 1]!
        dp[linhaAtual + j] = baixo >= direita ? baixo : direita
      }
    }
  }

  const ops: Operacao[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (antigas[i] === novas[j]) {
      ops.push({ tipo: 'ctx', texto: antigas[i]!, antigo: i + 1, novo: j + 1 })
      i++
      j++
    } else if (dp[(i + 1) * largura + j]! >= dp[i * largura + (j + 1)]!) {
      ops.push({ tipo: 'del', texto: antigas[i]!, antigo: i + 1, novo: j + 1 })
      i++
    } else {
      ops.push({ tipo: 'add', texto: novas[j]!, antigo: i + 1, novo: j + 1 })
      j++
    }
  }
  while (i < n) {
    ops.push({ tipo: 'del', texto: antigas[i]!, antigo: i + 1, novo: j + 1 })
    i++
  }
  while (j < m) {
    ops.push({ tipo: 'add', texto: novas[j]!, antigo: i + 1, novo: j + 1 })
    j++
  }
  return ops
}

/**
 * Gera um diff unificado compatível com `lerDiff` para conferir edições
 * propostas pelo Construtor local. Retorna string vazia se forem iguais.
 */
export function gerarDiffUnificado(caminho: string, anterior: string, novo: string, contexto = 3): string {
  const antigas = dividirLinhas(anterior)
  const novas = dividirLinhas(novo)

  if (antigas.length === novas.length && antigas.every((l, idx) => l === novas[idx])) {
    return ''
  }

  const ops = calcularOperacoes(antigas, novas)
  const indicesAlterados: number[] = []
  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx]!.tipo !== 'ctx') indicesAlterados.push(idx)
  }
  if (indicesAlterados.length === 0) return ''

  const intervalos: [number, number][] = []
  for (const idx of indicesAlterados) {
    const ini = Math.max(0, idx - contexto)
    const fim = Math.min(ops.length - 1, idx + contexto)
    const ultimo = intervalos.at(-1)
    if (ultimo && ini <= ultimo[1] + 1) {
      ultimo[1] = Math.max(ultimo[1], fim)
    } else {
      intervalos.push([ini, fim])
    }
  }

  const saida = [`diff --git a/${caminho} b/${caminho}`, `--- a/${caminho}`, `+++ b/${caminho}`]

  for (const [ini, fim] of intervalos) {
    const fatia = ops.slice(ini, fim + 1)
    const qtdAntigo = fatia.filter((o) => o.tipo !== 'add').length
    const qtdNovo = fatia.filter((o) => o.tipo !== 'del').length
    const primeira = fatia[0]!
    const inicioAntigo = qtdAntigo === 0 ? Math.max(0, primeira.antigo - 1) : primeira.antigo
    const inicioNovo = qtdNovo === 0 ? Math.max(0, primeira.novo - 1) : primeira.novo

    saida.push(`@@ -${inicioAntigo},${qtdAntigo} +${inicioNovo},${qtdNovo} @@`)
    for (const op of fatia) {
      const prefixo = op.tipo === 'add' ? '+' : op.tipo === 'del' ? '-' : ' '
      saida.push(`${prefixo}${op.texto}`)
    }
  }

  return saida.join('\n')
}
