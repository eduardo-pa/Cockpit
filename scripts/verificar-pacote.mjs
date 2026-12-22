// Confere o pacote Windows do electron-builder sem executar nenhum binário e sem gravar arquivos.
// Uso: node scripts/verificar-pacote.mjs [pasta-de-saida]
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import asar from '@electron/asar'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const saida = process.argv[2] ? resolve(process.argv[2]) : join(raiz, 'dist', 'Cockpit-Windows')
const projeto = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'))
const versao = projeto.version

const app = join(saida, 'win-unpacked')
const recursos = join(app, 'resources')
const pacote = join(recursos, 'app.asar')
const desempacotado = `${pacote}.unpacked`
const instalador = join(saida, `Cockpit-Setup-${versao}.exe`)

const PTY = 'node_modules/@lydell/node-pty-win32-x64'
const NATIVOS = ['conpty.node', 'conpty_console_list.node', 'conpty/conpty.dll', 'conpty/OpenConsole.exe'].map(
  (nome) => `${PTY}/prebuilds/win32-x64/${nome}`
)
const SENSIVEL =
  /(^|\/)(\.env(\..*)?|\.npmrc|\.git|\.claude|\.codex|auth\.json|\.?credentials(\.json)?|vereditos\.md)(\/|$)|\.(sqlite(-wal|-shm|-journal)?|db|jsonl|pem|pfx|p12|key|log)$/i
const FONTE_OU_TESTE = /\.(tsx?|map)$|\.(test|spec)\.|(^|\/)(__tests__|tests?)\//i
// Exigem um valor completo, para não acusar os padrões de saneamento presentes no próprio bundle.
const SEGREDOS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----(\r?\n|\\n)[A-Za-z0-9+/=]{40}/,
  /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{32,}/,
  /\bAIza[A-Za-z0-9_-]{35}/,
  /\bgh[pousr]_[A-Za-z0-9]{36}/
]

const falhas = []
const exigir = (condicao, motivo) => {
  if (!condicao) falhas.push(motivo)
  return Boolean(condicao)
}
function arquivo(caminho) {
  const info = statSync(caminho, { throwIfNoEntry: false })
  return info?.isFile() && info.size > 0
}

/** Lê o cabeçalho PE: `undefined` se não for executável Windows, senão a arquitetura. */
function arquiteturaPe(caminho) {
  const fd = openSync(caminho, 'r')
  try {
    // O executável do Electron tem centenas de MB. Bastam o cabeçalho DOS e os primeiros campos PE.
    const bytes = Buffer.alloc(64)
    if (readSync(fd, bytes, 0, 64, 0) !== 64 || bytes.readUInt16LE(0) !== 0x5a4d) return undefined
    const inicio = bytes.readUInt32LE(0x3c)
    if (inicio < 64 || readSync(fd, bytes, 0, 6, inicio) !== 6 || bytes.readUInt32LE(0) !== 0x4550) return undefined
    return bytes.readUInt16LE(4)
  } finally {
    closeSync(fd)
  }
}
const X64 = 0x8664

/** Caminhos de todos os arquivos sob `pasta`, relativos e com `/`. */
function listar(pasta) {
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((item) => !item.isDirectory())
    .map((item) => join(item.parentPath, item.name).slice(pasta.length + 1).replaceAll('\\', '/'))
}

function conferirConteudo(nome, texto) {
  exigir(!SEGREDOS.some((padrao) => padrao.test(texto)), `Possível credencial em ${nome}.`)
  // Caminhos desta máquina (projeto ou usuário) não podem ir para o pacote.
  const normalizado = texto.replace(/\\+/g, '/').toLowerCase()
  for (const local of [raiz, homedir()]) {
    const alvo = local.replace(/\\+/g, '/').replace(/\/$/, '').toLowerCase()
    exigir(alvo.length < 4 || !normalizado.includes(`${alvo}/`), `Caminho local da máquina de compilação em ${nome}.`)
  }
}

function conferirAsar() {
  // A API do asar espera o separador do sistema; as regras daqui usam `/`.
  const internos = new Map(
    asar.listPackage(pacote, { isPack: false }).map((item) => [item.replaceAll('\\', '/').replace(/^\//, ''), item.slice(1)])
  )
  const entradas = new Map([...internos].map(([nome, interno]) => [nome, asar.statFile(pacote, interno)]))
  const arquivos = [...entradas].filter(([, e]) => !('files' in e)).map(([nome]) => nome)
  const ler = (nome) => asar.extractFile(pacote, internos.get(nome)).toString('utf8')
  const temArquivo = (nome) => exigir(arquivos.includes(nome), `Falta no app.asar: ${nome}`)

  for (const nome of arquivos) {
    exigir(!SENSIVEL.test(nome), `Dado sensível no app.asar: ${nome}`)
    if (nome.startsWith('node_modules/')) {
      exigir(!nome.endsWith('.node') || entradas.get(nome).unpacked, `Módulo nativo preso no app.asar: ${nome}`)
      continue
    }
    exigir(nome === 'package.json' || nome.startsWith('out/'), `Arquivo do projeto fora de out/: ${nome}`)
    exigir(!FONTE_OU_TESTE.test(nome), `Fonte, teste ou source map no pacote: ${nome}`)
    if (/\.(js|cjs|mjs|css|html|json)$/.test(nome)) conferirConteudo(nome, ler(nome))
  }

  if (temArquivo('package.json')) {
    const manifesto = JSON.parse(ler('package.json'))
    exigir(manifesto.name === projeto.name, 'Nome incorreto no pacote.')
    exigir(manifesto.version === versao, `Versão no app.asar é ${manifesto.version}. Esperada ${versao}.`)
    exigir(manifesto.author?.name === projeto.author.name, 'Autor incorreto no pacote.')
    exigir(manifesto.main === projeto.main, 'Entrada principal incorreta no pacote.')
    for (const dependencia of Object.keys(projeto.dependencies)) {
      temArquivo(`node_modules/${dependencia}/package.json`)
    }
  }
  temArquivo('out/main/index.js')
  temArquivo('out/preload/index.js')

  if (temArquivo('out/renderer/index.html')) {
    const referencias = [...ler('out/renderer/index.html').matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1])
    exigir(referencias.some((r) => r.endsWith('.js')), 'index.html não referencia o JavaScript do renderer.')
    exigir(referencias.some((r) => r.endsWith('.css')), 'index.html não referencia o CSS do renderer.')
    referencias.forEach((r) => temArquivo(`out/renderer/${r}`))
  }

  for (const nome of NATIVOS) {
    const fisico = join(desempacotado, nome)
    exigir(entradas.get(nome)?.unpacked, `node-pty não marcado como descompactado: ${nome}`)
    if (exigir(arquivo(fisico), `Falta em app.asar.unpacked: ${nome}`)) {
      exigir(arquiteturaPe(fisico) === X64, `Binário não é Windows x64: ${nome}`)
    }
  }
}

function conferir() {
  if (!exigir(existsSync(saida), `Pasta de saída não encontrada: ${saida}. Rode "npm.cmd run dist:win".`)) return

  if (exigir(arquivo(instalador), `Instalador ausente ou vazio: ${instalador}`)) {
    // O stub do NSIS é x86; aqui basta ser um executável válido.
    exigir(arquiteturaPe(instalador) !== undefined, 'O instalador não é um executável Windows válido.')
  }

  const exe = join(app, 'Cockpit.exe')
  if (exigir(arquivo(exe), `Falta o aplicativo descompactado: ${exe}`)) {
    exigir(arquiteturaPe(exe) === X64, 'Cockpit.exe não é Windows x64.')
  }

  if (exigir(existsSync(app), `Pasta ausente: ${app}`)) {
    for (const nome of listar(app)) {
      exigir(!SENSIVEL.test(nome), `Dado sensível em win-unpacked: ${nome}`)
      exigir(nome.includes('node_modules/') || !FONTE_OU_TESTE.test(nome), `Fonte ou teste em win-unpacked: ${nome}`)
    }
  }
  if (existsSync(desempacotado)) {
    for (const nome of listar(desempacotado)) {
      exigir(nome.startsWith('node_modules/'), `Arquivo inesperado em app.asar.unpacked: ${nome}`)
    }
  }
  exigir(!existsSync(join(recursos, 'app')), 'resources/app existe e concorre com o app.asar.')

  if (exigir(arquivo(pacote), `Falta o ASAR: ${pacote}`)) conferirAsar()
}

try {
  conferir()
} catch (erro) {
  falhas.push(`Não foi possível ler o pacote: ${erro instanceof Error ? erro.message : String(erro)}`)
}

if (falhas.length > 0) {
  console.error(`Pacote REPROVADO (${falhas.length}):\n${falhas.map((f) => `- ${f}`).join('\n')}`)
  process.exitCode = 1
} else {
  const hash = createHash('sha256')
  for await (const parte of createReadStream(instalador)) hash.update(parte)
  console.log(`Pacote aprovado: Cockpit ${versao} (Windows x64)`)
  console.log(`Instalador: ${instalador}`)
  console.log(`SHA256: ${hash.digest('hex').toUpperCase()}`)
}
