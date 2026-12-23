import { mkdirSync } from 'node:fs'
import { modeloLocalValido } from '../domain/papeis'
import { resolverAgente } from './assinaturas'
import { listarModelosLocais } from './revisores/local'

const ENDPOINT_LOCAL = 'http://127.0.0.1:1234/v1'

/**
 * Lista do que é herdado: só o necessário para o Windows e as ferramentas do projeto.
 * Chaves, proxies, provedores e a configuração de outros Agentes ficam de fora por construção.
 */
const VARIAVEIS_HERDADAS = new Set(
  [
    'ALLUSERSPROFILE', 'APPDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432',
    'COMPUTERNAME', 'COMSPEC', 'HOMEDRIVE', 'HOMEPATH', 'LANG', 'LC_ALL', 'LOCALAPPDATA', 'NUMBER_OF_PROCESSORS',
    'OS', 'PATH', 'PATHEXT', 'PROCESSOR_ARCHITECTURE', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)',
    'PROGRAMW6432', 'PSMODULEPATH', 'PUBLIC', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'USERDOMAIN',
    'USERNAME', 'USERPROFILE', 'WINDIR'
  ]
)

export function ambienteConstrutorLocal(
  pastaCodexHome: string,
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const herdado = Object.fromEntries(
    Object.entries(env).filter(([chave]) => VARIAVEIS_HERDADAS.has(chave.toUpperCase()))
  )
  return {
    ...herdado,
    CODEX_HOME: pastaCodexHome,
    CODEX_OSS_BASE_URL: ENDPOINT_LOCAL,
    // Impede que um proxy do sistema intercepte a conexão com o servidor local.
    NO_PROXY: '127.0.0.1,localhost',
    NoDefaultCurrentDirectoryInExePath: '1'
  }
}

export interface DependenciasConstrutorLocal {
  resolver?: typeof resolverAgente
  listarModelos?: () => Promise<string[]>
  criarPasta?: (caminho: string) => void
  env?: NodeJS.ProcessEnv
}

/**
 * Abre o Codex CLI interativo apenas como ferramenta do modelo local (ADR 0007):
 * sem login de assinatura e, se o modelo não estiver disponível, sem substituição.
 */
export async function prepararConstrutorLocal(
  modelo: string | undefined,
  pastaProjeto: string,
  pastaCodexHome: string,
  deps: DependenciasConstrutorLocal = {}
): Promise<{ arquivo: string; args: string[]; env: NodeJS.ProcessEnv }> {
  if (!modeloLocalValido(modelo)) throw new Error('Configure o modelo do Agente local em Papéis.')
  // Consulta a cada início e reinício: o Codex poderia tentar baixar um modelo ausente.
  const modelos = await (deps.listarModelos ?? listarModelosLocais)()
  if (!modelos.includes(modelo)) {
    throw new Error(`O modelo "${modelo}" não está disponível no LM Studio. Carregue-o ou escolha outro em Papéis.`)
  }
  const comando = (deps.resolver ?? resolverAgente)('codex', pastaProjeto)
  // O Codex exige que a pasta de CODEX_HOME exista.
  ;(deps.criarPasta ?? ((caminho: string) => void mkdirSync(caminho, { recursive: true })))(pastaCodexHome)
  return {
    arquivo: comando.arquivo,
    args: [
      ...comando.args,
      '--oss',
      '--local-provider',
      'lmstudio',
      '--model',
      modelo,
      // Precede um `model_provider` vindo da configuração do projeto.
      '-c',
      'model_provider=lmstudio',
      // Só no modo local: sem busca web nem subagentes, e com o contexto mais leve.
      '-c',
      'web_search=disabled',
      '-c',
      'features.multi_agent=false',
      '-c',
      'features.goals=false',
      '-c',
      'features.hooks=false',
      '-c',
      'features.plugins=false',
      '--sandbox',
      'workspace-write',
      '--ask-for-approval',
      'on-request'
    ],
    env: ambienteConstrutorLocal(pastaCodexHome, deps.env)
  }
}
