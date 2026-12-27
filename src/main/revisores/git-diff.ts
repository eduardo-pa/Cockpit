import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readSync, lstatSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { ehCaminhoSensivel, sanitizarDiff, sanitizarTexto } from '../../domain/protecao-credenciais'
import { cortarUtf8 } from '../../shared/texto'
import { depsReaisResolucao, ErroCliNaoEncontrado, resolverNoPath } from '../resolver-executavel'

const LIMITE_UNTRACKED_BYTES = 64 * 1024
const LIMITE_DIFF_TOTAL_BYTES = 256 * 1024
const LIMITE_SECAO_BYTES = 512 * 1024

const FLAGS_GIT_BASE = [
  '-c',
  'core.quotepath=false',
  '-c',
  'diff.noprefix=false',
  '-c',
  'diff.mnemonicPrefix=false',
  // O `.git/config` da pasta aberta não pode escolher um programa para o Git executar.
  '-c',
  'core.fsmonitor=false',
  // Nem os hooks dela: atualizar o índice durante o diff dispara `post-index-change`.
  '-c',
  'core.hooksPath=/dev/null'
]
const FLAGS_DIFF = ['--ignore-submodules=none', '--full-index', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames']

export interface ArquivosPorSecao {
  indice: string[]
  local: string[]
  novos: string[]
}

export interface DiffProjeto {
  texto: string
  vazio: boolean
  incompleto: boolean
  motivosIncompleto: string[]
  truncado: boolean
  arquivos: string[]
  arquivosOmitidos: string[]
  arquivosPorSecao: ArquivosPorSecao
  identificacao: string
  identificacaoCodigo: string
  impedimentoCommit?: string
  indiceVazio: boolean
  naoConferivel?: boolean
  topo: string
  prefixo: string
}

function resolverGit(pastaProjeto: string): string {
  const git = resolverNoPath('git', depsReaisResolucao([pastaProjeto]))
  if (!git) {
    throw new ErroCliNaoEncontrado('git não encontrado no PATH; instale o Git para usar o Cockpit.')
  }
  return git
}

function envSeguro(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NoDefaultCurrentDirectoryInExePath: '1',
    // Num "partial clone" o diff busca o objeto que falta, e o `.git/config` da pasta escolhe o
    // programa que faz a busca. Nada de busca nem de protocolo remoto: o Cockpit só lê o que está aqui.
    GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: 'none'
  }
}

interface ResultadoGitLimitado {
  codigo: number
  stdout: string
  stderr: string
  excedeu: boolean
}

function rodarGitLimitado(
  gitExe: string,
  cwd: string,
  args: string[],
  limiteBytes: number,
  sinal?: AbortSignal
): Promise<ResultadoGitLimitado> {
  return new Promise((resolve, reject) => {
    if (sinal?.aborted) {
      reject(new Error('Execução do Git cancelada.'))
      return
    }
    const filho = spawn(gitExe, [...FLAGS_GIT_BASE, ...args], {
      cwd,
      env: envSeguro(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })

    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    let outBytes = 0
    let errBytes = 0
    let excedeu = false
    let finalizado = false

    const aoAbortar = (): void => {
      if (finalizado) return
      finalizado = true
      try {
        filho.kill()
      } catch {
        // Processo pode já ter saído.
      }
      clearTimeout(tempo)
      sinal?.removeEventListener('abort', aoAbortar)
      reject(new Error('Execução do Git cancelada ou prazo excedido.'))
    }
    const tempo = setTimeout(aoAbortar, 30_000)
    sinal?.addEventListener('abort', aoAbortar, { once: true })

    filho.stdout.on('data', (chunk: Buffer) => {
      if (excedeu) return
      if (outBytes + chunk.length > limiteBytes) {
        const restante = Math.max(0, limiteBytes - outBytes)
        if (restante > 0) outChunks.push(chunk.subarray(0, restante))
        outBytes = limiteBytes
        excedeu = true
        try {
          filho.kill()
        } catch {
          // Processo pode já ter saído.
        }
        return
      }
      outChunks.push(chunk)
      outBytes += chunk.length
    })

    filho.stderr.on('data', (chunk: Buffer) => {
      if (errBytes >= 64 * 1024) return
      const restante = 64 * 1024 - errBytes
      errChunks.push(chunk.subarray(0, restante))
      errBytes += Math.min(chunk.length, restante)
    })

    filho.on('error', (erro) => {
      if (finalizado) return
      finalizado = true
      clearTimeout(tempo)
      sinal?.removeEventListener('abort', aoAbortar)
      reject(erro)
    })

    filho.on('close', (code) => {
      if (finalizado) return
      finalizado = true
      clearTimeout(tempo)
      sinal?.removeEventListener('abort', aoAbortar)
      resolve({
        codigo: excedeu ? 0 : (code ?? 1),
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        excedeu
      })
    })
  })
}

async function obterEscopoGit(
  gitExe: string,
  pastaProjeto: string,
  sinal?: AbortSignal
): Promise<{ topo: string; prefixo: string; escopo: string }> {
  const rTopo = await rodarGitLimitado(gitExe, pastaProjeto, ['rev-parse', '--show-toplevel'], 64 * 1024, sinal)
  if (rTopo.codigo !== 0 || !rTopo.stdout.trim()) {
    throw new Error('A pasta do projeto não é um repositório Git.')
  }
  const rPref = await rodarGitLimitado(gitExe, pastaProjeto, ['rev-parse', '--show-prefix'], 64 * 1024, sinal)
  if (rPref.codigo !== 0) {
    throw new Error(`Falha ao consultar prefixo Git: ${rPref.stderr.trim()}`)
  }
  const topo = rTopo.stdout.trim()
  const prefixo = rPref.stdout.replace(/\r?\n$/, '').replaceAll('\\', '/')
  const escopo = prefixo ? `:(top,literal)${prefixo.slice(0, -1)}` : '.'
  return { topo, prefixo, escopo }
}

/**
 * `git diff` executa os filtros `clean`/`process`. Os da configuração do usuário (ex.: Git LFS)
 * valem; os definidos dentro da pasta aberta, inclusive em submódulos, impedem o diff.
 */
async function recusarFiltrosLocais(
  gitExe: string,
  pasta: string,
  sinal?: AbortSignal,
  visitadas = new Set<string>()
): Promise<void> {
  // Um submódulo que aponta de volta (junção ou link) não pode recursar para sempre.
  const real = realpathSync.native(pasta).toLowerCase()
  if (visitadas.has(real)) return
  visitadas.add(real)
  const config = await rodarGitLimitado(
    gitExe,
    pasta,
    ['config', '--show-scope', '--name-only', '-z', '--get-regexp', '^filter\\..*\\.(clean|process)$'],
    64 * 1024,
    sinal
  )
  // Código 1: nenhuma chave encontrada.
  if (config.excedeu || (config.codigo !== 0 && config.codigo !== 1)) {
    throw new Error('Não foi possível conferir os filtros da configuração do Git.')
  }
  const campos = config.stdout.split('\0')
  for (let i = 0; i + 1 < campos.length; i += 2) {
    if (campos[i] === 'local' || campos[i] === 'worktree') {
      throw new Error(
        `A configuração Git desta pasta define um programa que o diff executaria (${campos[i + 1]}). ` +
          'O Cockpit não calcula o diff. Confira o arquivo .git/config e remova o filtro, ou mova-o para a sua configuração global se confiar nele.'
      )
    }
  }

  const indice = await rodarGitLimitado(gitExe, pasta, ['ls-files', '--stage', '-z'], 32 * 1024 * 1024, sinal)
  if (indice.codigo !== 0 || indice.excedeu) {
    throw new Error('Não foi possível conferir os submódulos do repositório.')
  }
  for (const entrada of indice.stdout.split('\0')) {
    if (!entrada.startsWith('160000 ')) continue
    const submodulo = join(pasta, entrada.slice(entrada.indexOf('\t') + 1))
    if (existsSync(join(submodulo, '.git'))) await recusarFiltrosLocais(gitExe, submodulo, sinal, visitadas)
  }
}

function extrairArquivosNumstat(numstat: string): { arquivos: string[]; binarios: string[] } {
  const arquivos: string[] = []
  const binarios: string[] = []
  const tokens = numstat.split('\0').filter(Boolean)
  for (const token of tokens) {
    const tab1 = token.indexOf('\t')
    const tab2 = tab1 >= 0 ? token.indexOf('\t', tab1 + 1) : -1
    if (tab1 < 0 || tab2 < 0) continue
    const add = token.slice(0, tab1)
    const del = token.slice(tab1 + 1, tab2)
    const caminho = token.slice(tab2 + 1)
    if (!caminho) continue
    arquivos.push(caminho)
    if (add === '-' && del === '-') binarios.push(caminho)
  }
  return { arquivos, binarios }
}

const LIMITE_COPIA_ARQUIVO = 2 * 1024 * 1024
/** Linha maior que isto é conteúdo gerado; redigi-la poderia travar o app. */
const LIMITE_COPIA_LINHA = 32 * 1024
const LIMITE_COPIA_TOTAL = 64 * 1024 * 1024
/** Configuração e instruções de agentes da própria pasta: o CLI do Revisor as obedeceria. O `AGENTS.md` já vai citado no prompt. */
const ARQUIVOS_DE_AGENTE =
  /(^|\/)\.(claude|codex|agents?|gemini|antigravity)(\/|$)|(^|\/)(\.mcp\.json|agents(\.override)?\.md|claude(\.local)?\.md|gemini\.md)$/i

/**
 * Copia para `destino` só o que o Git não ignora, sem arquivos sensíveis, links nem configuração
 * de agentes, e redige as credenciais dos demais. É o que Codex e Gemini enxergam: um `.env`
 * ignorado não vai junto.
 * Sem repositório Git, nada é copiado.
 */
export async function copiarArquivosRevisaveis(pasta: string, destino: string, sinal?: AbortSignal): Promise<void> {
  mkdirSync(destino, { recursive: true })
  const gitExe = resolverGit(pasta)
  const r = await rodarGitLimitado(
    gitExe,
    pasta,
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    4 * 1024 * 1024,
    sinal
  )
  if (r.codigo !== 0 || r.excedeu) return
  const raiz = realpathSync.native(pasta)
  let total = 0
  for (const relativo of new Set(r.stdout.split('\0').filter(Boolean))) {
    // O registro de Vereditos fica de fora: os Revisores recebem os do banco (ADR 0009).
    if (ARQUIVOS_DE_AGENTE.test(relativo) || /(^|\/)docs\/vereditos\.md$/i.test(relativo)) continue
    // O caminho inteiro também conta: `.docker/config.json` só é sensível pela pasta.
    if ([relativo, ...relativo.split('/')].some(ehCaminhoSensivel)) continue
    try {
      const origem = join(pasta, relativo)
      const st = lstatSync(origem)
      if (!st.isFile() || st.size > LIMITE_COPIA_ARQUIVO || total + st.size > LIMITE_COPIA_TOTAL) continue
      // Uma junção no caminho poderia trazer arquivos de fora do projeto.
      const desdeARaiz = relative(raiz, realpathSync.native(origem))
      if (desdeARaiz === '..' || desdeARaiz.startsWith('..' + sep) || isAbsolute(desdeARaiz)) continue
      const conteudo = await readFile(origem)
      // Sem os bytes nulos, o texto em UTF-16 também é reconhecido.
      const texto = conteudo.toString('utf8').replaceAll('\0', '')
      if (texto.split('\n').some((linha) => linha.length > LIMITE_COPIA_LINHA)) continue
      const seguro = sanitizarTexto(texto)
      const alvo = join(destino, relativo)
      mkdirSync(dirname(alvo), { recursive: true })
      await writeFile(alvo, seguro.redigido ? seguro.texto : conteudo)
      total += st.size
    } catch {
      // Arquivo apagado ou ilegível: fica de fora da cópia.
    }
  }
}

export async function ehRepositorioGit(pastaProjeto: string): Promise<boolean> {
  try {
    const gitExe = resolverGit(pastaProjeto)
    const r = await rodarGitLimitado(gitExe, pastaProjeto, ['rev-parse', '--is-inside-work-tree'], 1024)
    return r.codigo === 0 && r.stdout.trim() === 'true'
  } catch {
    return false
  }
}

/** Branch atual (vale antes do primeiro commit) ou HEAD curto se detached; `undefined` em qualquer falha. */
async function obterRamo(pastaProjeto: string): Promise<string | undefined> {
  try {
    const gitExe = resolverGit(pastaProjeto)
    for (const args of [['symbolic-ref', '--short', 'HEAD'], ['rev-parse', '--short', 'HEAD']]) {
      const r = await rodarGitLimitado(gitExe, pastaProjeto, args, 4 * 1024)
      // Saída cortada não é um nome confiável.
      if (r.codigo === 0 && !r.excedeu && r.stdout.trim()) return r.stdout.trim()
    }
  } catch {
    // Sem Git ou erro de execução: sem ramo.
  }
  return undefined
}

/** Todos os campos vêm da mesma pasta, mesmo que a sessão troque durante a consulta. */
export async function obterInfoProjeto(pastaProjeto: string): Promise<{ pasta: string; ehGit: boolean; ramo?: string }> {
  const ehGit = await ehRepositorioGit(pastaProjeto)
  const ramo = ehGit ? await obterRamo(pastaProjeto) : undefined
  return { pasta: pastaProjeto, ehGit, ...(ramo ? { ramo } : {}) }
}

export async function inicializarGit(pastaProjeto: string): Promise<void> {
  const gitExe = resolverGit(pastaProjeto)
  const r = await rodarGitLimitado(gitExe, pastaProjeto, ['init'], 64 * 1024)
  if (r.codigo !== 0) {
    throw new Error(`Falha ao inicializar Git: ${r.stderr.trim() || 'erro desconhecido'}`)
  }
}

export async function obterIdentificacaoProjeto(pastaProjeto: string, sinal?: AbortSignal): Promise<string> {
  return (await obterDiffProjeto(pastaProjeto, sinal)).identificacao
}

/** Conteúdo omitido do Parecer ainda entra na identificação: mudar o arquivo invalida o Acordo. */
function incluirNoHash(caminho: string, hash: ReturnType<typeof createHash>): boolean {
  try {
    if (!lstatSync(caminho).isFile()) return true
    const parcial = createHash('sha256')
    const bloco = Buffer.allocUnsafe(64 * 1024)
    const fd = openSync(caminho, 'r')
    try {
      for (let lidos = readSync(fd, bloco); lidos > 0; lidos = readSync(fd, bloco)) parcial.update(bloco.subarray(0, lidos))
    } finally {
      closeSync(fd)
    }
    hash.update(parcial.digest())
    return true
  } catch {
    hash.update('ilegível')
    return false
  }
}

function formatarArquivoNovo(
  topo: string,
  relativo: string,
  hash: ReturnType<typeof createHash>
): { texto: string; omitido: boolean; motivo?: 'sensivel' | 'binario' | 'grande' | 'erro'; ilegivel?: boolean } {
  const cabeca = `diff --git a/${relativo} b/${relativo}\nnew file mode 100644\n--- /dev/null\n+++ b/${relativo}`
  if (ehCaminhoSensivel(relativo)) {
    const lido = incluirNoHash(join(topo, relativo), hash)
    return {
      ilegivel: !lido,
      texto: `${cabeca}\n[conteúdo omitido: arquivo sensível]`,
      omitido: true,
      motivo: 'sensivel'
    }
  }

  const caminho = join(topo, relativo)
  try {
    const st = lstatSync(caminho)
    if (!st.isFile()) return { texto: '', omitido: true, motivo: 'erro' }
    if (st.size > LIMITE_UNTRACKED_BYTES) {
      const lido = incluirNoHash(caminho, hash)
      return {
        ilegivel: !lido,
        texto: `${cabeca}\n[arquivo novo omitido: ${st.size} bytes]`,
        omitido: true,
        motivo: 'grande'
      }
    }

    const buf = Buffer.allocUnsafe(st.size)
    const fd = openSync(caminho, 'r')
    let total = 0
    try {
      while (total < st.size) {
        const lidos = readSync(fd, buf, total, st.size - total, total)
        if (lidos <= 0) break
        total += lidos
      }
    } finally {
      closeSync(fd)
    }
    if (total !== st.size) return { texto: '', omitido: true, motivo: 'erro' }
    const fatia = buf.subarray(0, total)
    hash.update(createHash('sha256').update(fatia).digest())
    if (fatia.includes(0)) {
      return {
        texto: `${cabeca}\n[arquivo binário novo omitido: ${st.size} bytes]`,
        omitido: true,
        motivo: 'binario'
      }
    }
    const linhas = fatia.toString('utf8').replace(/\r\n/g, '\n').split('\n')
    if (linhas.at(-1) === '') linhas.pop()
    return {
      texto: `${cabeca}\n@@ -0,0 +1,${linhas.length} @@\n${linhas.map((l) => '+' + l).join('\n')}`,
      omitido: false
    }
  } catch {
    return {
      texto: `${cabeca}\n[arquivo novo ilegível]`,
      omitido: true,
      motivo: 'erro'
    }
  }
}

/**
 * Calcula o diff real do projeto respeitando o escopo (`--show-toplevel` + `--show-prefix`),
 * separado em três seções (índice, alterações locais e arquivos novos), sanitizado contra
 * credenciais, com detecção de binários, identificação SHA-256 e corte seguro por bytes UTF-8.
 */
export async function obterDiffProjeto(pastaProjeto: string, sinal?: AbortSignal): Promise<DiffProjeto> {
  const gitExe = resolverGit(pastaProjeto)
  const { topo, prefixo, escopo } = await obterEscopoGit(gitExe, pastaProjeto, sinal)
  await recusarFiltrosLocais(gitExe, topo, sinal)

  const registro = prefixo + 'docs/vereditos.md'
  // Apenas o registro local pode mudar no Veredito. O índice sempre entra na íntegra.
  const [head, indiceGlobal, numIndice, numLocal, diffIndice, diffLocal, diffRegistro, rNovos] = await Promise.all([
    rodarGitLimitado(gitExe, topo, ['rev-parse', '--verify', 'HEAD'], 1024, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', '--cached', ...FLAGS_DIFF, '--name-only', '-z'], 4 * 1024 * 1024, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', '--cached', ...FLAGS_DIFF, '--numstat', '-z', '--', escopo], 4 * 1024 * 1024, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', ...FLAGS_DIFF, '--numstat', '-z', '--', escopo], 4 * 1024 * 1024, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', '--cached', ...FLAGS_DIFF, '--', escopo], LIMITE_SECAO_BYTES, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', ...FLAGS_DIFF, '--', escopo, ':(top,literal,exclude)' + registro], LIMITE_SECAO_BYTES, sinal),
    rodarGitLimitado(gitExe, topo, ['diff', ...FLAGS_DIFF, '--', ':(top,literal)' + registro], LIMITE_SECAO_BYTES, sinal),
    rodarGitLimitado(gitExe, topo, ['ls-files', '--others', '--exclude-standard', '-z', '--', escopo], 4 * 1024 * 1024, sinal)
  ])

  if (indiceGlobal.codigo || indiceGlobal.excedeu || numIndice.excedeu || numLocal.excedeu || diffRegistro.codigo) {
    throw new Error('Não foi possível conferir o índice completo e as alterações locais.')
  }
  const preparados = indiceGlobal.stdout.split('\0').filter(Boolean)
  const impedimentoCommit = preparados.length === 0
    ? 'Índice vazio. Prepare os arquivos desejados e peça nova revisão antes do commit.'
    : preparados.some((nome) => !nome.startsWith(prefixo))
      ? 'O índice contém alterações fora da pasta revisada. Confira o índice completo antes do commit.'
      : undefined
  if (numIndice.codigo !== 0) throw new Error(`Falha ao consultar numstat do índice: ${numIndice.stderr.trim()}`)
  if (numLocal.codigo !== 0) throw new Error(`Falha ao consultar numstat local: ${numLocal.stderr.trim()}`)
  if (diffIndice.codigo !== 0) throw new Error(`Falha ao calcular diff do índice: ${diffIndice.stderr.trim()}`)
  if (diffLocal.codigo !== 0) throw new Error(`Falha ao calcular diff local: ${diffLocal.stderr.trim()}`)
  if (rNovos.codigo !== 0 || rNovos.excedeu) {
    throw new Error(`Falha ao listar arquivos novos: ${rNovos.stderr.trim() || 'limite excedido'}`)
  }

  const statIndice = extrairArquivosNumstat(numIndice.stdout)
  const statLocal = extrairArquivosNumstat(numLocal.stdout)
  const novos = rNovos.stdout.split('\0').filter(Boolean).sort()

  // A identificação usa exatamente os dados coletados para o Parecer. Não há
  // uma segunda leitura do índice entre a captura do diff e o cálculo da identidade.
  const codigo = createHash('sha256')
  const documento = createHash('sha256').update(diffRegistro.stdout)
  codigo.update(JSON.stringify([head.codigo === 0 ? head.stdout : null, prefixo, preparados,
    diffIndice.stdout, diffLocal.stdout]))

  const sensiveisOmitidos = new Set<string>()
  const binariosOmitidos = new Set<string>()
  const grandesOmitidos = new Set<string>()
  const errosOmitidos = new Set<string>()
  let linhasRedigidas = 0
  let truncado = diffIndice.excedeu || diffLocal.excedeu || diffRegistro.excedeu

  for (const b of [...statIndice.binarios, ...statLocal.binarios]) binariosOmitidos.add(b)

  const sanIndice = sanitizarDiff(diffIndice.stdout.replace(/\n$/, ''))
  const sanLocal = sanitizarDiff((diffLocal.stdout + diffRegistro.stdout).replace(/\n$/, ''))
  for (const s of [...sanIndice.arquivosOmitidos, ...sanLocal.arquivosOmitidos]) sensiveisOmitidos.add(s)
  linhasRedigidas += sanIndice.linhasRedigidas + sanLocal.linhasRedigidas

  const blocosNovos: string[] = []
  let saldo = LIMITE_DIFF_TOTAL_BYTES - Buffer.byteLength(sanIndice.texto) - Buffer.byteLength(sanLocal.texto)
  for (const rel of novos) {
    if (saldo <= 0) {
      truncado = true
      break
    }
    const hash = rel === registro ? documento : codigo
    hash.update(JSON.stringify(rel))
    const f = formatarArquivoNovo(topo, rel, hash)
    saldo -= Buffer.byteLength(f.texto) + 2
    if (f.motivo === 'sensivel') sensiveisOmitidos.add(rel)
    if (f.motivo === 'binario') binariosOmitidos.add(rel)
    if (f.motivo === 'grande') grandesOmitidos.add(rel)
    if (f.motivo === 'erro' || f.ilegivel) errosOmitidos.add(rel)
    if (f.texto) {
      if (f.motivo === 'sensivel') {
        blocosNovos.push(f.texto)
      } else {
        const san = sanitizarDiff(f.texto)
        for (const s of san.arquivosOmitidos) sensiveisOmitidos.add(s)
        linhasRedigidas += san.linhasRedigidas
        saldo -= Math.max(0, Buffer.byteLength(san.texto) - Buffer.byteLength(f.texto))
        blocosNovos.push(san.texto)
      }
    }
  }

  const secoes: string[] = []
  if (sanIndice.texto.trim()) {
    secoes.push('### Alterações preparadas (índice — é o que entra no próximo commit)', sanIndice.texto)
  }
  if (sanLocal.texto.trim()) {
    secoes.push('### Alterações locais não preparadas', sanLocal.texto)
  }
  if (blocosNovos.length > 0) {
    secoes.push('### Arquivos novos não rastreados', blocosNovos.join('\n\n'))
  }

  const bruto = secoes.join('\n\n')
  const arquivosSet = new Set<string>([...statIndice.arquivos, ...statLocal.arquivos, ...novos])
  const vazio = arquivosSet.size === 0 && bruto.trim().length === 0

  const avisoTruncamento = '\n\n[... diff truncado em 256 KiB ...]'
  const corte = cortarUtf8(bruto, LIMITE_DIFF_TOTAL_BYTES - Buffer.byteLength(avisoTruncamento))
  let texto = corte.texto
  if (corte.truncado || truncado) {
    truncado = true
    texto = `${corte.texto}${avisoTruncamento}`
  }

  const motivosIncompleto: string[] = []
  if (sensiveisOmitidos.size > 0) {
    const lista = [...sensiveisOmitidos].sort()
    motivosIncompleto.push(`${lista.length} arquivo(s) sensível(is) omitido(s): ${lista.join(', ')}`)
  }
  if (binariosOmitidos.size > 0) {
    const lista = [...binariosOmitidos].sort()
    motivosIncompleto.push(`${lista.length} binário(s) omitido(s): ${lista.join(', ')}`)
  }
  if (grandesOmitidos.size > 0) {
    const lista = [...grandesOmitidos].sort()
    motivosIncompleto.push(`${lista.length} arquivo(s) novo(s) grande(s) omitido(s): ${lista.join(', ')}`)
  }
  if (errosOmitidos.size > 0) {
    const lista = [...errosOmitidos].sort()
    motivosIncompleto.push(`${lista.length} arquivo(s) novo(s) ilegível(is): ${lista.join(', ')}`)
  }
  if (linhasRedigidas > 0) {
    motivosIncompleto.push(`${linhasRedigidas} linha(s) redigida(s)`)
  }
  if (truncado) {
    motivosIncompleto.push('diff truncado em 256 KiB')
  }

  const arquivosOmitidos = [
    ...new Set([...sensiveisOmitidos, ...binariosOmitidos, ...grandesOmitidos, ...errosOmitidos])
  ].sort()

  const identificacaoCodigo = codigo.digest('hex')
  const identificacao = createHash('sha256')
    .update(identificacaoCodigo)
    .update(documento.digest())
    .update(JSON.stringify(motivosIncompleto))
    .digest('hex')
  return {
    identificacaoCodigo,
    impedimentoCommit,
    indiceVazio: preparados.length === 0,
    texto,
    vazio,
    incompleto: motivosIncompleto.length > 0,
    motivosIncompleto,
    truncado,
    // Trecho cortado ou arquivo ilegível fica fora da identificação.
    naoConferivel: truncado || errosOmitidos.size > 0,
    arquivos: [...arquivosSet].sort(),
    arquivosOmitidos,
    arquivosPorSecao: {
      indice: [...new Set(statIndice.arquivos)].sort(),
      local: [...new Set(statLocal.arquivos)].sort(),
      novos
    },
    identificacao,
    topo,
    prefixo
  }
}
