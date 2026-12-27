import { basename } from 'node:path'

export const MARCA_REDIGIDO = '[REDIGIDO]'

const SUFIXOS_ENV_PERMITIDOS = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist'])
const NOMES_SENSIVEIS = new Set([
  '.env',
  '.envrc',
  '.npmrc',
  '.netrc',
  '.pypirc',
  '.git-credentials',
  '.htpasswd',
  '.pgpass',
  '.dockercfg',
  'credentials.json',
  'credentials',
  'auth.json',
  '.yarnrc.yml',
  'wp-config.php',
  'local.settings.json',
  'master.key',
  'terraform.tfstate.backup',
  '.claude.json',
  'application_default_credentials.json'
])
const EXTENSOES_SENSIVEIS = [
  '.env',
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.keystore',
  '.jks',
  '.ppk',
  '.p8',
  '.kdbx',
  '.tfvars',
  '.tfstate'
]

/**
 * Indica se um caminho aponta para arquivo potencialmente sensível (credenciais,
 * chaves privadas, variáveis de ambiente). Compara apenas o nome do arquivo,
 * sem diferenciar maiúsculas/minúsculas.
 */
export function ehCaminhoSensivel(caminho: string): boolean {
  const normalizado = caminho.replaceAll('\\', '/').toLowerCase()
  // O Windows ignora pontos/espaços finais e aceita fluxos alternativos (`.env::$DATA`).
  const nome = basename(normalizado).split(':')[0]!.replace(/[. ]+$/, '')
  if (!nome) return false
  if (SUFIXOS_ENV_PERMITIDOS.has(nome)) return false

  if (/^client_secret.*\.json$|^\.env[-_]|\.env\.(?:local|production)$|\.ovpn$/.test(nome)) return true
  if (NOMES_SENSIVEIS.has(nome) || nome.startsWith('.env.') || nome.startsWith('secrets.')) return true
  if (/^id_(?:rsa|dsa|ed25519|ecdsa)/.test(nome)) return true
  if (/^service[-_]?account.*\.json$/.test(nome)) return true
  if (/^appsettings(?:\.[\w-]+)?\.json$/.test(nome)) return true
  if (/\/\.(?:kube\/config|aws\/config)$/.test(`/${normalizado}`)) return true
  if (/\/\.(?:aws\/credentials|docker\/config\.json)$/.test(`/${normalizado}`)) return true

  return EXTENSOES_SENSIVEIS.some((ext) => nome.endsWith(ext))
}

const PEM =
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g

const PADROES_SEGREDO: RegExp[] = [
  PEM,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bhf_[A-Za-z0-9]{30,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  // Cabeçalho limitado: sem isso o custo seria quadrático em linhas longas.
  /\beyJ[A-Za-z0-9_-]{8,2048}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g
]

const PADRAO_BEARER = /\b(Bearer|Basic)(\s+)([A-Za-z0-9._~+/=-]+)/gi
// Janela curta antes do esquema: `Authorization: `, `"Authorization": "`, `authorization=`.
const CABECALHO_AUTORIZACAO = /authorization["'`]?\s*[:=]\s*["'`]?$/i
// `Authorization: token …` / `ApiKey …`: esquemas além de Bearer e Basic.
const PADRAO_ESQUEMA_AUTORIZACAO =
  /(authorization["'`]?\s*[:=]\s*["'`]?(?:token|apikey|api-key|key)\s+)([A-Za-z0-9._~+/=-]{8,})/gi
// Lado direito sem aspas de uma declaração é sempre código: o literal precisaria de aspas.
// Só o trecho anterior à chave interessa: reler a linha toda a cada chave teria custo quadrático.
const JANELA_DECLARACAO = 256
const DECLARACAO = /(?:^|[^\w$])(?:const|let|var)\s+[\w$]*$/
const IDENTIFICADOR = /^[A-Za-z_$][\w$]*(?:(?:\?\.|\.)[A-Za-z_$][\w$]*|\[[^\]]*\]?)*!?$/
// Esquema limitado pelo mesmo motivo do prefixo de PADRAO_CHAVE: custo quadrático em linhas longas.
const PADRAO_URL = /(\b[a-z][a-z\d+.-]{0,31}:\/\/[^\s:/@'"]+:)([^\s@/'"]+)(@)/gi
const PADRAO_FLAG = /(--(?:password|passwd|pwd|token|secret|api-?key|senha)[ \t]+)(["']?)([^\s"'-][^\s"']*)\2/gi

// Chave sensível (com prefixo, aspas/negrito de Markdown, `\"` de JSON escapado) + separador.
// O prefixo é limitado a 64 caracteres para evitar custo quadrático em linhas longas.
const PADRAO_CHAVE =
  /(?<!\w)[\w.-]{0,64}(?:api[_-]?key|access[_-]?key|account[_-]?key|client[_-]?key|auth[_-]?key|signing[_-]?key|encryption[_-]?key|master[_-]?key|secret[_-]?key[_-]?base|(?<=[_-])pass|secret(?:[_-]?key)?|token|passw(?:or)?d|passphrase|pwd|senha|private[_-]?key|credential)(?:\\?["'`]|\*\*|__)*\??\s*(:=|=>|[:=](?!=)|\|)(?:\*\*|`)*[ \t]*/gi

const TIPO = /^(?:string|number|boolean|bool|any|unknown|null|undefined|void|never|true|false|none|nil|str|int|bytes|object|secretstr)(?:\?|\[\])*$/i
const RAIZES_CODIGO =
  /^(?:process|this|self|env|os|options|opts|config|cfg|settings|args|params|props|state|req|request|ctx|input|user|data|secrets|vars|window|import|deno|bun|system|environ|vault|form|body|payload|session)(?:\.|\?\.|\[|::)/i
const PLACEHOLDER = /^(?:\[REDIGIDO\]|\$\{\{.*\}\}|\$\{?[A-Za-z_][\w:.-]*\}?|%\w+%|\{\{.*\}\}|<[^>]*>|[*•]{3,}|x{4,})$/i
const CHAMADA = /^(?:(?:await|new)\s+)?[A-Za-z_$][\w$.:]*\s*\(/

interface Trecho {
  ini: number
  fim: number
  bloco?: true
}

const normalizar = (s: string): string => s.replace(/[^a-z0-9]/gi, '').toLowerCase()

function ignoravelEntreAspas(valor: string): boolean {
  return !valor || PLACEHOLDER.test(valor)
}

// Valor sem aspas que é código (tipo, chamada, referência a variável/propriedade), não segredo literal.
function pareceCodigo(valor: string, contexto: string, nomeChave: string, inline: boolean): boolean {
  const v = valor.replace(/[;,]+$/, '')
  if (!v) return true
  if (v.split(/\s*[|&]\s*/).every((p) => TIPO.test(p))) return true
  if (CHAMADA.test(contexto) || /^(?:await|new|async|function|typeof)\b|=>|^[{[]/.test(contexto)) return true
  if (RAIZES_CODIGO.test(v)) return true
  if (/^[\w.-]+$/.test(v) && normalizar(v) === nomeChave) return true
  // Nome de tipo (`token: Token`) só em código inline; em linha de configuração é valor.
  return inline && /^[A-Z][a-z]+(?:[A-Z][a-z]+)*(?:<.*>)?(?:\[\])?\??$/.test(v)
}

function localizarValor(linha: string, inicio: number, modoLinha: boolean, exigeAspas: boolean, nomeChave: string): Trecho | null {
  for (;;) {
    const resto = linha.slice(inicio)
    const q = /^(\\?)(["'`])/.exec(resto)
    if (q) {
      const abre = q[0]
      const ini = inicio + abre.length
      let j = ini
      while (j < linha.length && !linha.startsWith(abre, j)) j += !q[1] && linha[j] === '\\' ? 2 : 1
      // Sem aspa de fechamento: redige até o fim da linha (falha fechado).
      const fim = j < linha.length ? j : Math.max(ini, linha.trimEnd().length)
      return ignoravelEntreAspas(linha.slice(ini, fim)) ? null : { ini, fim }
    }
    if (exigeAspas) return null

    // Anotação de tipo seguida de valor: `password: string = "x"`.
    const tipado = /^([\w.<>?|[\]]+)\s*=(?!=)\s*/.exec(resto)
    if (tipado && TIPO.test(tipado[1]!)) {
      inicio += tipado[0].length
      continue
    }

    let fim: number
    if (modoLinha) {
      const comentario = /\s#/.exec(resto)
      fim = comentario ? inicio + comentario.index : linha.length
    } else {
      const t = /^(?:\[REDIGIDO\]|[^\s,;&)}\]'"`]+)/.exec(resto)
      if (!t) return null
      fim = inicio + t[0].length
    }
    const bruto = linha.slice(inicio, fim)
    // Antes do aparo: ele removeria a `|` de `chave: |` (bloco YAML).
    if (modoLinha && /^[|>][+-]?\d*\s*$/.test(bruto)) return { ini: inicio, fim, bloco: true }
    // Aparo manual (um regex `(...)+$` seria quadrático em linhas longas com muitos espaços).
    let e = bruto.length
    while (e > 0) {
      const c = bruto[e - 1]!
      if (/[\s,;|`]/.test(c)) e -= 1
      else if (c === '*' && bruto[e - 2] === '*') e -= 2
      else break
    }
    const valor = bruto.slice(0, e)
    if (!valor) return null
    fim = inicio + valor.length
    if ((valor.length < 4 && !modoLinha && !/^\d+$/.test(valor)) || PLACEHOLDER.test(valor) || pareceCodigo(valor, resto, nomeChave, !modoLinha)) return null
    return { ini: inicio, fim }
  }
}

// `process.env.X || "valor"`: o literal de fallback é credencial embutida.
function literalDeFallback(linha: string, inicio: number): Trecho | null {
  const m = /(?:\|\||\?\?)\s*(["'`])((?:(?!\1).){4,})\1/.exec(linha.slice(inicio))
  if (!m || ignoravelEntreAspas(m[2]!)) return null
  const ini = inicio + m.index + m[0].indexOf(m[1]!) + 1
  return { ini, fim: ini + m[2]!.length }
}

interface ResultadoLinha {
  texto: string
  redigida: boolean
  abreBloco: boolean
}

function redigirLinhaInterna(linha: string): ResultadoLinha {
  let redigida = false
  let atual = linha

  for (const padrao of PADROES_SEGREDO) {
    atual = atual.replace(padrao, () => {
      redigida = true
      return MARCA_REDIGIDO
    })
  }
  atual = atual.replace(PADRAO_BEARER, (tudo, esquema: string, espaco: string, token: string, pos: number, inteira: string) => {
    // Sem cabeçalho `Authorization`, "Bearer authentication" é prosa.
    if (token.length < 20 && (token.length < 8 || !/[\d_=-]/.test(token)) && !CABECALHO_AUTORIZACAO.test(inteira.slice(Math.max(0, pos - 40), pos))) {
      return tudo
    }
    redigida = true
    return `${esquema}${espaco}${MARCA_REDIGIDO}`
  })
  atual = atual.replace(PADRAO_ESQUEMA_AUTORIZACAO, (tudo, prefixo: string, valor: string) => {
    if (PLACEHOLDER.test(valor)) return tudo
    redigida = true
    return `${prefixo}${MARCA_REDIGIDO}`
  })
  atual = atual.replace(PADRAO_URL, (tudo, prefixo: string, senha: string, arroba: string) => {
    if (PLACEHOLDER.test(senha)) return tudo
    redigida = true
    return `${prefixo}${MARCA_REDIGIDO}${arroba}`
  })
  atual = atual.replace(PADRAO_FLAG, (tudo, prefixo: string, aspa: string, valor: string) => {
    if (PLACEHOLDER.test(valor)) return tudo
    redigida = true
    return `${prefixo}${aspa}${MARCA_REDIGIDO}${aspa}`
  })

  let saida = ''
  let cursor = 0
  let abreBloco = false
  PADRAO_CHAVE.lastIndex = 0
  for (let m = PADRAO_CHAVE.exec(atual); m; m = PADRAO_CHAVE.exec(atual)) {
    const sep = m[1]!
    if (sep === '|' && !/^[\s+-]*\|/.test(atual)) continue // `|` só separa células de tabela Markdown
    const inicioValor = m.index + m[0].length
    const modoLinha = /^[\s+\-*>|#`]*(?:export\s+|set\s+)?$/.test(atual.slice(0, m.index))
    const nomeChave = normalizar(/[\w.-]+/.exec(m[0])![0])
    const declaracao = sep === '=' && DECLARACAO.test(atual.slice(Math.max(0, m.index - JANELA_DECLARACAO), m.index) + m[0].slice(0, m[0].search(/\s*[:=]/)))
    const trecho =
      declaracao && IDENTIFICADOR.test(/^[^\s;,)}]*/.exec(atual.slice(inicioValor))![0])
        ? literalDeFallback(atual, inicioValor)
        : localizarValor(atual, inicioValor, modoLinha, sep === '=>', nomeChave) ?? literalDeFallback(atual, inicioValor)
    if (!trecho) continue
    if (trecho.bloco) {
      if (sep !== '|') abreBloco = true // `| chave | |` é linha de tabela, não bloco
      continue
    }
    saida += atual.slice(cursor, trecho.ini) + MARCA_REDIGIDO
    cursor = trecho.fim
    redigida = true
    PADRAO_CHAVE.lastIndex = Math.max(trecho.fim, PADRAO_CHAVE.lastIndex)
  }
  saida += atual.slice(cursor)

  return { texto: saida, redigida, abreBloco }
}

export interface ResultadoRedacaoLinha {
  texto: string
  redigida: boolean
}

// YAML `chave: |`: as linhas mais indentadas que a chave também são segredo.
interface BlocoYaml {
  indent: number // indentação da chave que abriu o bloco; -1 = sem bloco aberto
}

const indentDe = (s: string): number => s.length - s.trimStart().length

/** True se `conteudo` pertence ao bloco aberto; uma linha menos indentada fecha o bloco. Linhas em branco não fecham. */
function conteudoDeBloco(bloco: BlocoYaml, conteudo: string): boolean {
  if (bloco.indent < 0 || !conteudo.trim()) return false
  if (indentDe(conteudo) > bloco.indent) return true
  bloco.indent = -1
  return false
}

export function redigirLinha(linha: string): ResultadoRedacaoLinha {
  const { texto, redigida } = redigirLinhaInterna(linha)
  return { texto, redigida }
}

export interface ResultadoSanitizacaoTexto {
  texto: string
  redigido: boolean
}

/**
 * Redige credenciais em texto geral multilinha (tarefa, resumo, AGENTS.md, pareceres…),
 * sem interpretar cabeçalhos Git. Idempotente: reaplicar não altera o resultado nem
 * volta a marcar `redigido`.
 */
export function sanitizarTexto(texto: string): ResultadoSanitizacaoTexto {
  let redigido = false
  const semPem = texto.replace(PEM, () => {
    redigido = true
    return MARCA_REDIGIDO
  })

  const bloco: BlocoYaml = { indent: -1 }
  const linhas = semPem.split('\n').map((linha) => {
    if (conteudoDeBloco(bloco, linha)) {
      if (linha.trim() === MARCA_REDIGIDO) return linha
      redigido = true
      return `${linha.slice(0, indentDe(linha))}${MARCA_REDIGIDO}${linha.endsWith('\r') ? '\r' : ''}`
    }
    const r = redigirLinhaInterna(linha)
    if (r.redigida) redigido = true
    if (r.abreBloco) bloco.indent = indentDe(linha)
    return r.texto
  })

  return { texto: linhas.join('\n'), redigido }
}

export interface ResultadoSanitizacaoDiff {
  texto: string
  arquivosOmitidos: string[]
  linhasRedigidas: number
}

function extrairCaminhosCabecalho(cabecalho: string): string[] {
  const m = cabecalho.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/)
  // Cabeçalho irreconhecível: testa o texto inteiro em vez de deixar passar (falha fechado).
  if (!m) return [cabecalho.slice('diff --git '.length).replace(/"$/, '')]
  const a = m[1]
  const b = m[2]
  if (!a || !b) return []
  return a === b ? [a] : [a, b]
}

const prefixoDiff = (linha: string): string => (/^[ +-]/.test(linha) ? linha[0]! : '')

/**
 * Remove conteúdo de arquivos sensíveis e redige padrões de credenciais em
 * todas as linhas do diff (adicionadas, removidas e de contexto).
 */
export function sanitizarDiff(bruto: string): ResultadoSanitizacaoDiff {
  if (!bruto.trim()) {
    return { texto: '', arquivosOmitidos: [], linhasRedigidas: 0 }
  }

  const linhas = bruto.split('\n')
  const saida: string[] = []
  const omitidosSet = new Set<string>()
  let linhasRedigidas = 0
  let omitindoBloco = false
  let dentroBlocoChavePrivada = false
  // `---`/`+++` e `index` só são metadados antes do primeiro hunk; depois são linhas
  // removidas/adicionadas (ex.: `-- senha: x` removida aparece como `--- senha: x`).
  let emCabecalho = false
  // Blocos YAML por lado: remoções (`-`) e contexto seguem o lado antigo; adições (`+`) e contexto, o novo.
  const blocoAntigo: BlocoYaml = { indent: -1 }
  const blocoNovo: BlocoYaml = { indent: -1 }

  for (const linha of linhas) {
    if (linha.startsWith('diff --git ')) {
      dentroBlocoChavePrivada = false
      emCabecalho = true
      blocoAntigo.indent = blocoNovo.indent = -1
      const caminhos = extrairCaminhosCabecalho(linha)
      const sensiveis = caminhos.filter(ehCaminhoSensivel)
      if (sensiveis.length > 0) {
        omitindoBloco = true
        for (const c of sensiveis) omitidosSet.add(c)
        saida.push(linha)
        saida.push('[conteúdo omitido: arquivo sensível]')
        continue
      }
      omitindoBloco = false
      saida.push(linha)
      continue
    }

    if (omitindoBloco) continue

    // O trecho após `@@ … @@` é código de contexto da função e pode conter segredo.
    const hunk = /^(@@ [^@]*@@)(.*)$/.exec(linha)
    if (hunk) {
      dentroBlocoChavePrivada = false
      emCabecalho = false
      blocoAntigo.indent = blocoNovo.indent = -1
      const r = redigirLinha(hunk[2]!)
      if (r.redigida) linhasRedigidas += 1
      saida.push(`${hunk[1]}${r.texto}`)
      continue
    }

    // Trata blocos PEM de chave privada espalhados em múltiplas linhas do diff.
    if (/^[ +-]?-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/.test(linha)) {
      saida.push(`${prefixoDiff(linha)}${MARCA_REDIGIDO}`)
      linhasRedigidas += 1
      dentroBlocoChavePrivada = !/-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/.test(linha)
      continue
    }
    if (dentroBlocoChavePrivada) {
      if (/-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/.test(linha)) dentroBlocoChavePrivada = false
      saida.push(`${prefixoDiff(linha)}${MARCA_REDIGIDO}`)
      linhasRedigidas += 1
      continue
    }

    if (
      emCabecalho &&
      (linha.startsWith('index ') ||
        linha.startsWith('new file mode ') ||
        linha.startsWith('deleted file mode ') ||
        linha.startsWith('old mode ') ||
        linha.startsWith('new mode ') ||
        linha.startsWith('--- ') ||
        linha.startsWith('+++ '))
    ) {
      saida.push(linha)
      continue
    }

    const p = prefixoDiff(linha)
    const conteudo = p ? linha.slice(1) : linha
    const lados = p === '+' ? [blocoNovo] : p === '-' ? [blocoAntigo] : p === ' ' ? [blocoAntigo, blocoNovo] : []
    // `map` antes de `some`: todos os lados avançam, mesmo que o primeiro já tenha decidido.
    if (lados.map((l) => conteudoDeBloco(l, conteudo)).some(Boolean)) {
      if (conteudo.trim() === MARCA_REDIGIDO) {
        saida.push(linha)
      } else {
        linhasRedigidas += 1
        saida.push(`${p}${conteudo.slice(0, indentDe(conteudo))}${MARCA_REDIGIDO}${linha.endsWith('\r') ? '\r' : ''}`)
      }
      continue
    }

    const r = redigirLinhaInterna(linha)
    if (r.redigida) linhasRedigidas += 1
    if (r.abreBloco) for (const l of lados) l.indent = indentDe(conteudo)
    saida.push(r.texto)
  }

  return {
    texto: saida.join('\n'),
    arquivosOmitidos: [...omitidosSet].sort(),
    linhasRedigidas
  }
}
