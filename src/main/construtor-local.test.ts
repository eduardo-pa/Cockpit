import { describe, expect, it, vi } from 'vitest'
import { ambienteConstrutorLocal, prepararConstrutorLocal } from './construtor-local'

const CASA = 'C:\\Dados\\codex-local'

function dependencias(modelos: string[] = ['org/codigo']) {
  return {
    resolver: vi.fn(() => ({ arquivo: 'C:\\Tools\\node.exe', args: ['C:\\Tools\\codex.js'] })),
    listarModelos: vi.fn(async () => modelos),
    criarPasta: vi.fn(),
    env: { Path: 'C:\\x' }
  }
}

describe('ambienteConstrutorLocal', () => {
  it('não herda chaves, proxies, provedores nem a configuração de outros Agentes', () => {
    const env = ambienteConstrutorLocal(CASA, {
      Path: 'C:\\x',
      SystemRoot: 'C:\\Windows',
      OPENAI_API_KEY: 'x',
      OPENAI_BASE_URL: 'x',
      ANTHROPIC_API_KEY: 'x',
      GEMINI_API_KEY: 'x',
      OPENROUTER_API_KEY: 'x',
      HTTP_PROXY: 'x',
      https_proxy: 'x',
      ALL_PROXY: 'x',
      CODEX_HOME: 'C:\\pessoal',
      CODEX_OSS_BASE_URL: 'https://exemplo',
      CODEX_OSS_PORT: '9999'
    })
    expect(env).toEqual({
      Path: 'C:\\x',
      SystemRoot: 'C:\\Windows',
      CODEX_HOME: CASA,
      CODEX_OSS_BASE_URL: 'http://127.0.0.1:1234/v1',
      NO_PROXY: '127.0.0.1,localhost',
      NoDefaultCurrentDirectoryInExePath: '1'
    })
  })
})

describe('prepararConstrutorLocal', () => {
  it('abre o Codex interativo com o modelo escolhido, sem validar assinatura', async () => {
    const deps = dependencias()
    const pronto = await prepararConstrutorLocal('org/codigo', 'E:\\GQD', CASA, deps)
    expect(pronto.arquivo).toBe('C:\\Tools\\node.exe')
    expect(pronto.args).toEqual([
      'C:\\Tools\\codex.js',
      '--oss',
      '--local-provider',
      'lmstudio',
      '--model',
      'org/codigo',
      '-c',
      'model_provider=lmstudio',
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
    ])
    expect(pronto.env['CODEX_HOME']).toBe(CASA)
    expect(deps.resolver).toHaveBeenCalledExactlyOnceWith('codex', 'E:\\GQD')
    expect(deps.criarPasta).toHaveBeenCalledExactlyOnceWith(CASA)
  })

  it('consulta o LM Studio a cada início e não substitui um modelo ausente', async () => {
    const deps = dependencias()
    await prepararConstrutorLocal('org/codigo', 'E:\\GQD', CASA, deps)
    deps.listarModelos.mockResolvedValueOnce(['outro'])
    await expect(prepararConstrutorLocal('org/codigo', 'E:\\GQD', CASA, deps)).rejects.toThrow(/não está disponível/)
    expect(deps.listarModelos).toHaveBeenCalledTimes(2)
    expect(deps.resolver).toHaveBeenCalledTimes(1)
  })

  it('não abre nada sem modelo válido ou com o servidor fora do ar', async () => {
    const deps = dependencias()
    for (const modelo of [undefined, '', '--flag', 'https://exemplo']) {
      await expect(prepararConstrutorLocal(modelo, 'E:\\GQD', CASA, deps)).rejects.toThrow(/Configure o modelo/)
    }
    expect(deps.listarModelos).not.toHaveBeenCalled()
    deps.listarModelos.mockRejectedValueOnce(new Error('servidor fora'))
    await expect(prepararConstrutorLocal('org/codigo', 'E:\\GQD', CASA, deps)).rejects.toThrow('servidor fora')
    expect(deps.resolver).not.toHaveBeenCalled()
  })
})
