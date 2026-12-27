import { homedir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgenteCli } from '../domain/revisor'
import { ambienteLimpo, ambienteRevisor, modeloAgy, prepararAgente } from './assinaturas'

const resolver = (): { arquivo: string; args: string[] } => ({ arquivo: 'C:\\Tools\\cli.exe', args: [] })

const claude = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }
const agy = (fracao: number): string =>
  JSON.stringify({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', remaining_fraction: fracao }] }] }
    }
  })

function preparar(agente: AgenteCli,stdout: string, stderr = '', codigo = 0) {
  return prepararAgente(agente, 'E:\\GQD', {
    resolver,
    env: { Anthropic_Api_Key: 'x', PATH: 'C:\\x' },
    executar: async () => ({ codigo, stdout, stderr })
  })
}

describe('ambienteRevisor', () => {
  it('não entrega credenciais de outros serviços, mas mantém o que o CLI usa', () => {
    const credenciais = [
      'STRIPE_SECRET_KEY', 'OPENROUTER_API_KEY', 'HF_TOKEN', 'PGPASSWORD', 'GITLAB_TOKEN', 'DB_PASSWD', 'DATABASE_URL',
      'APP_ENCRYPTION_KEY', 'JWT_SECRET', 'minha_senha', 'GOOGLE_CREDENTIALS', 'NODE_OPTIONS', 'AWS_PROFILE'
    ]
    const uteis = ['Path', 'USERPROFILE', 'APPDATA', 'HTTPS_PROXY', 'CODEX_HOME', 'CLAUDE_CODE_MAX_OUTPUT_TOKENS', 'KEYBOARD']
    const env = ambienteRevisor(Object.fromEntries([...credenciais, ...uteis].map((nome) => [nome, 'x'])))
    expect(Object.keys(env).sort()).toEqual([...uteis, 'NoDefaultCurrentDirectoryInExePath'].sort())
  })
})

describe('ambienteLimpo', () => {
  it('remove credenciais e provedores sem diferenciar maiúsculas, preservando o resto', () => {
    const env = ambienteLimpo({
      anthropic_api_key: 'x',
      ANTHROPIC_BASE_URL: 'x',
      Claude_Code_Use_Bedrock: '1',
      openai_api_key: 'x',
      CODEX_API_KEY: 'x',
      Gemini_Api_Key: 'x',
      GOOGLE_API_KEY: 'x',
      GOOGLE_GENAI_USE_VERTEXAI: '1',
      CODEX_HOME: 'C:\\codex',
      Path: 'C:\\x'
    })
    expect(env).toEqual({ CODEX_HOME: 'C:\\codex', Path: 'C:\\x', NoDefaultCurrentDirectoryInExePath: '1' })
  })
})

describe('modeloAgy', () => {
  it('aceita só Gemini', () => {
    expect(modeloAgy('')).toBe('gemini-4-neon-medium')
    expect(modeloAgy('gemini-4-neon-high')).toBe('gemini-4-neon-high')
    expect(() => modeloAgy('claude-sonnet')).toThrow(/Gemini/)
  })
})

describe('prepararAgente', () => {
  it('devolve comando e ambiente limpo com assinatura válida', async () => {
    const pronto = await preparar('claude', JSON.stringify(claude))
    expect(pronto.arquivo).toBe('C:\\Tools\\cli.exe')
    expect(pronto.args).toEqual(['--add-dir', 'E:\\GQD', '--setting-sources', ''])
    expect(pronto.env['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD']).toBe('1')
    expect(pronto.env['CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT']).toBe('0')
    expect(pronto.env).not.toHaveProperty('Anthropic_Api_Key')
    expect((await preparar('codex', '', 'Logged in using ChatGPT\n')).args).toContain('forced_login_method=chatgpt')
    expect((await preparar('agy', agy(0.94))).args.slice(0, 2)).toEqual(['--settings', '{"useG1Credits":false}'])
  })

  it.each([
    ['claude', ['--setting-sources', '', 'auth', 'status', '--json'], JSON.stringify(claude)],
    ['codex', ['login', 'status'], 'Logged in using ChatGPT'],
    ['agy', ['usage', '--json'], agy(1)]
  ] as const)('valida %s sem flags de execução indevidas', async (agente, esperado, stdout) => {
    let args: string[] = []
    await prepararAgente(agente, 'E:\\GQD', {
      resolver,
      env: {},
      executar: async (o) => {
        args = o.args
        return { codigo: 0, stdout, stderr: '' }
      }
    })
    expect(args).toEqual(esperado)
  })

  it('recusa CLAUDE_CONFIG_DIR diferente do que o chat acompanha, só para o Claude', async () => {
    const com = (agente: AgenteCli,pasta: string, stdout: string) =>
      prepararAgente(agente, 'E:\\GQD', {
        resolver,
        env: { Claude_Config_Dir: pasta },
        executar: async () => ({ codigo: 0, stdout, stderr: '' })
      })
    await expect(com('claude', 'D:\\outra', JSON.stringify(claude))).rejects.toThrow(/CLAUDE_CONFIG_DIR/)
    await expect(com('claude', join(homedir(), '.claude'), JSON.stringify(claude))).resolves.toBeDefined()
    await expect(com('codex', 'D:\\outra', 'Logged in using ChatGPT')).resolves.toBeDefined()
  })

  it('recusa login por chave, provedor de terceiros, falta de cota ou código de erro', async () => {
    await expect(preparar('claude', JSON.stringify({ ...claude, authMethod: 'api_key' }))).rejects.toThrow()
    await expect(preparar('claude', JSON.stringify({ ...claude, apiProvider: 'bedrock' }))).rejects.toThrow()
    await expect(preparar('codex', '', 'Logged in using an API key')).rejects.toThrow()
    await expect(preparar('codex', '', 'Logged in using ChatGPT', 1)).rejects.toThrow()
    await expect(preparar('agy', agy(0))).rejects.toThrow()
    await expect(preparar('agy', '{"status":"ERROR"}')).rejects.toThrow()
  })
})
