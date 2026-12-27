import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { AgenteCli } from '../domain/revisor'
import { localizarClaudeReal } from './localizar-claude'
import { depsReaisResolucao, resolverCli, type ComandoResolvido } from './resolver-executavel'
import { executarCli, type OpcoesExecucaoCli, type ResultadoExecucaoCli } from './revisores/executar-cli'

export const MODELO_AGY_PADRAO = 'gemini-4-neon-medium'
/** Sem créditos pagos quando a cota acaba: https://antigravity.google/docs/cli/credits/ */
export const ARGS_AGY_SEM_CREDITOS = ['--settings', JSON.stringify({ useG1Credits: false })]
/** Ignora os settings (usuário, projeto, local), que podem injetar chave de API ou outro provedor. */
export const ARGS_CLAUDE_SEM_SETTINGS = ['--setting-sources', '']
/** Só depois de validar o login: com login por chave, `forced_login_method` faria logout. */
export const ARGS_CODEX_ASSINATURA = ['-c', 'model_provider=openai', '-c', 'forced_login_method=chatgpt']

/** Credenciais de API, endpoints e provedores alternativos: o CLI deve usar só o login da assinatura. */
const VARIAVEIS_PROIBIDAS = [
  /^ANTHROPIC_/i,
  /^CLAUDE_CODE_(USE_|SKIP_.*AUTH|API_KEY|OAUTH_)/i,
  /^AWS_BEARER_TOKEN_BEDROCK$/i,
  /^(AZURE_)?OPENAI_/i,
  /^CODEX_(API_KEY|ACCESS_TOKEN|OSS_)/i,
  /^GEMINI_/i,
  /^GOOGLE_(API_KEY|GENAI_|GEMINI_|VERTEX_|CLOUD_|APPLICATION_CREDENTIALS)/i,
  /^(ANTIGRAVITY|AGY)_.*(API_KEY|TOKEN|BASE_URL)$/i,
  /^(CLOUD_ML_REGION$|VERTEX_)/i
]

export function ambienteLimpo(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const limpo = Object.fromEntries(
    Object.entries(env).filter(([chave]) => !VARIAVEIS_PROIBIDAS.some((padrao) => padrao.test(chave)))
  )
  return { ...limpo, NoDefaultCurrentDirectoryInExePath: '1' }
}

/** Um Revisor não precisa das credenciais de outros serviços nem de código injetado no Node. */
const PROIBIDAS_REVISOR =
  /^(NODE_OPTIONS|DATABASE_URL|AWS_.*|AZURE_.*)$|SECRET|PASSWORD|PASSWD|SENHA|CREDENTIAL|TOKEN(?!S)|API_?KEY|_KEY$/i

export function ambienteRevisor(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(ambienteLimpo(env)).filter(([chave]) => !PROIBIDAS_REVISOR.test(chave)))
}

export function modeloAgy(override = process.env['COCKPIT_AGY_MODEL']): string {
  const modelo = override?.trim() || MODELO_AGY_PADRAO
  if (!/^gemini-[\w.-]+$/.test(modelo)) {
    throw new Error('O modelo do AGY precisa ser Gemini (gemini-*).')
  }
  return modelo
}

export function resolverAgente(agente: AgenteCli, pastaProjeto: string): ComandoResolvido {
  if (agente === 'claude') return localizarClaudeReal(pastaProjeto)
  const local = process.env['LOCALAPPDATA']
  const preferidos =
    agente === 'agy' && process.platform === 'win32' && local ? [join(local, 'agy', 'bin', 'agy.exe')] : []
  return resolverCli(agente, preferidos, depsReaisResolucao([pastaProjeto]), `COCKPIT_${agente.toUpperCase()}`)
}

type Objeto = Record<string, unknown>
const objeto = (v: unknown): Objeto => (typeof v === 'object' && v !== null ? (v as Objeto) : {})

function lerJson(saida: string): Objeto {
  try {
    return objeto(JSON.parse(saida.slice(saida.indexOf('{'), saida.lastIndexOf('}') + 1)))
  } catch {
    return {}
  }
}

function temCotaGemini(saida: string): boolean {
  const resposta = lerJson(saida)
  const grupos = objeto(objeto(resposta['command'])['data'])['groups']
  if (resposta['status'] !== 'SUCCESS' || !Array.isArray(grupos)) return false
  const buckets = grupos
    .flatMap((g) => {
      const lista = objeto(g)['buckets']
      return Array.isArray(lista) ? lista.map(objeto) : []
    })
    .filter((b) => String(b['id']).startsWith('gemini-'))
  return (
    buckets.length > 0 &&
    buckets.every((b) => typeof b['remaining_fraction'] === 'number' && b['remaining_fraction'] > 0)
  )
}

const VERIFICACOES: Record<
  AgenteCli,
  { args: string[]; aceita: (r: ResultadoExecucaoCli) => boolean; falha: string }
> = {
  claude: {
    args: [...ARGS_CLAUDE_SEM_SETTINGS, 'auth', 'status', '--json'],
    aceita: ({ stdout }) => {
      const s = lerJson(stdout)
      return (
        s['loggedIn'] === true &&
        s['authMethod'] === 'claude.ai' &&
        s['apiProvider'] === 'firstParty' &&
        typeof s['subscriptionType'] === 'string' &&
        s['subscriptionType'] !== ''
      )
    },
    falha: 'Claude Code sem login de assinatura claude.ai. Rode "claude auth login".'
  },
  codex: {
    args: ['login', 'status'],
    aceita: ({ stdout, stderr }) => /^Logged in using ChatGPT\s*$/m.test(`${stdout}\n${stderr}`),
    falha: 'Codex sem login do ChatGPT. Rode "codex login".'
  },
  agy: {
    args: ['usage', '--json'],
    aceita: ({ stdout }) => temCotaGemini(stdout),
    falha: 'AGY sem login de assinatura ou sem cota Gemini. Confira "agy usage".'
  }
}

export interface OpcoesValidacao {
  agente: AgenteCli
  comando: ComandoResolvido
  cwd: string
  env: NodeJS.ProcessEnv
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  sinal?: AbortSignal
}

/** Confirma o login de assinatura pelo CLI oficial. A saída nunca entra na mensagem de erro. */
export async function validarAssinatura(opcoes: OpcoesValidacao): Promise<void> {
  const { args, aceita, falha } = VERIFICACOES[opcoes.agente]
  const resultado = await (opcoes.executar ?? executarCli)({
    comando: opcoes.comando.arquivo,
    args: [...opcoes.comando.args, ...args],
    cwd: opcoes.cwd,
    env: opcoes.env,
    timeoutMs: 30_000,
    ...(opcoes.sinal ? { sinal: opcoes.sinal } : {})
  })
  if (resultado.codigo !== 0 || !aceita(resultado)) throw new Error(falha)
}

export interface DependenciasAssinatura {
  resolver?: typeof resolverAgente
  executar?: (opcoes: OpcoesExecucaoCli) => Promise<ResultadoExecucaoCli>
  env?: NodeJS.ProcessEnv
}

/** O chat lê os registros em `~/.claude/projects`; outra pasta de configuração o deixaria vazio. */
function exigirConfigClaudePadrao(env: NodeJS.ProcessEnv): void {
  const pasta = Object.entries(env).find(([chave]) => chave.toUpperCase() === 'CLAUDE_CONFIG_DIR')?.[1]
  if (pasta && resolve(pasta).toLowerCase() !== join(homedir(), '.claude').toLowerCase()) {
    throw new Error(
      'CLAUDE_CONFIG_DIR aponta para outra pasta e o chat não acompanharia a sessão. Remova a variável e abra o Cockpit de novo.'
    )
  }
}

/** Comando, argumentos base e ambiente para abrir o CLI interativo de um Construtor com assinatura. */
export async function prepararAgente(
  agente: AgenteCli,
  pastaProjeto: string,
  deps: DependenciasAssinatura = {}
): Promise<{ arquivo: string; args: string[]; env: NodeJS.ProcessEnv }> {
  const comando = (deps.resolver ?? resolverAgente)(agente, pastaProjeto)
  const env = ambienteLimpo(deps.env)
  if (agente === 'claude') {
    exigirConfigClaudePadrao(env)
    // Sem a fonte `project`, o CLAUDE.md só é lido como diretório adicional.
    env['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD'] = '1'
    // `pedir_revisao` fica calado enquanto espera o Veredito; o padrão abortaria em 5 minutos.
    env['CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT'] = '0'
  }
  const base: Record<AgenteCli, () => string[]> = {
    // `--add-dir` aceita vários valores; a flag seguinte encerra a lista.
    claude: () => ['--add-dir', pastaProjeto, ...ARGS_CLAUDE_SEM_SETTINGS],
    codex: () => ARGS_CODEX_ASSINATURA,
    agy: () => [...ARGS_AGY_SEM_CREDITOS, '--model', modeloAgy()]
  }
  const args = [...comando.args, ...base[agente]()]
  await validarAssinatura({
    agente,
    comando,
    cwd: pastaProjeto,
    env,
    ...(deps.executar ? { executar: deps.executar } : {})
  })
  return { arquivo: comando.arquivo, args, env }
}
