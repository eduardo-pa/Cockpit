import { describe, expect, it } from 'vitest'
import { ehCaminhoSensivel, redigirLinha, sanitizarDiff, sanitizarTexto } from './protecao-credenciais'

describe('ehCaminhoSensivel', () => {
  it('detecta arquivos sensíveis sem diferenciar maiúsculas e libera exemplos', () => {
    expect(ehCaminhoSensivel('.env')).toBe(true)
    expect(ehCaminhoSensivel('config/.ENV.production')).toBe(true)
    expect(ehCaminhoSensivel('certs/Test.KEY')).toBe(true)
    expect(ehCaminhoSensivel('cert.pem')).toBe(true)
    expect(ehCaminhoSensivel('a.p12')).toBe(true)
    expect(ehCaminhoSensivel('a.pfx')).toBe(true)
    expect(ehCaminhoSensivel('app.keystore')).toBe(true)
    expect(ehCaminhoSensivel('app.jks')).toBe(true)
    expect(ehCaminhoSensivel('ssh/id_rsa')).toBe(true)
    expect(ehCaminhoSensivel('ssh/id_ed25519.pub')).toBe(true)
    expect(ehCaminhoSensivel('ssh/id_ecdsa')).toBe(true)
    expect(ehCaminhoSensivel('.npmrc')).toBe(true)
    expect(ehCaminhoSensivel('.netrc')).toBe(true)
    expect(ehCaminhoSensivel('.pypirc')).toBe(true)
    expect(ehCaminhoSensivel('dir/credentials.json')).toBe(true)
    expect(ehCaminhoSensivel('secrets.yaml')).toBe(true)

    expect(ehCaminhoSensivel('.env.example')).toBe(false)
    expect(ehCaminhoSensivel('.env.sample')).toBe(false)
    expect(ehCaminhoSensivel('.env.template')).toBe(false)
    expect(ehCaminhoSensivel('.env.dist')).toBe(false)
    expect(ehCaminhoSensivel('src/app.ts')).toBe(false)
  })
})

describe('redigirLinha', () => {
  it('redige padrões conhecidos de credenciais sintéticas', () => {
    const aws = 'AKIA' + '1234567890ABCDEF'
    const gh = 'ghp_' + 'a'.repeat(24)
    const sk = 'sk-' + 'b'.repeat(24)
    const slack = 'xoxb-' + '12345-67890-abc'
    const senha = 'meu' + 'Segredo99'

    for (const segredo of [aws, gh, sk, slack]) {
      const r = redigirLinha(`+val = "${segredo}"`)
      expect(r.redigida).toBe(true)
      expect(r.texto).not.toContain(segredo)
      expect(r.texto).toContain('[REDIGIDO]')
    }

    const attr = redigirLinha(`-password="${senha}"`)
    expect(attr.redigida).toBe(true)
    expect(attr.texto).not.toContain(senha)
    expect(attr.texto).toContain('[REDIGIDO]')
  })

  it('não altera linhas comuns sem credenciais', () => {
    const r = redigirLinha('+const nome = "Cockpit"')
    expect(r).toEqual({ texto: '+const nome = "Cockpit"', redigida: false })
  })
})

describe('ehCaminhoSensivel — caminhos adicionais (R02)', () => {
  it('cobre credenciais de ferramentas comuns e armadilhas do Windows', () => {
    for (const c of [
      '.git-credentials',
      '.aws/credentials',
      'C:\\Users\\x\\.docker\\config.json',
      'infra/prod.tfvars',
      'infra/terraform.tfstate',
      'keys/deploy.ppk',
      '.env.',
      '.env::$DATA',
      'ssh/id_dsa'
    ]) {
      expect(ehCaminhoSensivel(c), c).toBe(true)
    }
    for (const c of ['docs/credentials.md', 'src/config.json', '.env.example.', 'src/token.ts']) {
      expect(ehCaminhoSensivel(c), c).toBe(false)
    }
  })
})

describe('sanitizarTexto (R02)', () => {
  const V = 'EXAMPLE_JSON_VALUE'
  const redige = (entrada: string): string => {
    const r = sanitizarTexto(entrada)
    expect(r.redigido, entrada).toBe(true)
    expect(r.texto, entrada).not.toContain(V)
    expect(r.texto, entrada).toContain('[REDIGIDO]')
    return r.texto
  }

  it('redige JSON, inclusive chave entre aspas, JSON escapado e minificado', () => {
    expect(redige(`{\n  "password": "${V}"\n}`)).toContain('"password": "[REDIGIDO]"')
    redige(`{"user":"a","password":"${V}"}`)
    redige(`{"db": {"api_key" : '${V}'}}`)
    redige(`"{\\"password\\": \\"${V}\\"}"`)
    redige(`  "client_secret": ${V}`)
  })

  it('redige YAML, .env-like e Markdown, com espaços na senha', () => {
    expect(redige(`db:\n  password: ${V}`)).toBe('db:\n  password: [REDIGIDO]')
    expect(redige(`- password: ${V} # comentário`)).toBe('- password: [REDIGIDO] # comentário')
    expect(redige(`senha: ${V} com varias palavras`)).toBe('senha: [REDIGIDO]')
    expect(redige(`DB_PASSWORD=${V}`)).toBe('DB_PASSWORD=[REDIGIDO]')
    expect(redige(`password = "${V} com espaço"`)).toBe('password = "[REDIGIDO]"')
    redige(`- **Senha:** ${V} e mais texto`)
    redige(`| password | ${V} |`)
    redige(`> \`password\`: ${V}`)
    redige(`curl --password ${V} http://x`)
    redige(`https://usuario:${V}@host.exemplo/p`)
  })

  it('redige bloco YAML multilinha e preserva CRLF', () => {
    const r = sanitizarTexto(`chave:\r\n  password: |\r\n    ${V}\r\n    segunda linha\r\n  outro: ok\r\n`)
    expect(r.texto).toBe('chave:\r\n  password: |\r\n    [REDIGIDO]\r\n    [REDIGIDO]\r\n  outro: ok\r\n')
    expect(r.redigido).toBe(true)
  })

  it('redige Bearer/Basic, JWT e tokens conhecidos, mas não prosa', () => {
    const jwt = 'eyJ' + 'hbGciOiJIUzI1NiJ9' + '.' + 'eyJzdWIiOiIxMjM0' + '.' + 'assinaturaFicticia'
    expect(redige(`Authorization: Bearer ${'ab12'.repeat(5)}`)).toBe('Authorization: Bearer [REDIGIDO]')
    expect(sanitizarTexto(`Use Bearer authentication e Basic authentication.`).redigido).toBe(false)
    expect(sanitizarTexto(`x ${jwt} y`).texto).toBe('x [REDIGIDO] y')
    expect(sanitizarTexto(`k=github_pat_${'A1b2C3d4E5'.repeat(3)}`).redigido).toBe(true)
  })

  it('protege Bearer e Basic sem dígitos e senhas curtas em JSON', () => {
    for (const valor of ['Authorization: Bearer EXAMPLE_TOKEN_VALUE', 'authorization: basic ABCD', '{"password":"ab"}']) {
      const resultado = sanitizarTexto(valor)
      expect(resultado.redigido).toBe(true)
      expect(resultado.texto).toContain('[REDIGIDO]')
      expect(sanitizarTexto(resultado.texto).redigido).toBe(false)
    }
  })

  it('redige blocos PEM multilinha, inclusive sem END e OpenSSH', () => {
    const begin = '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----'
    const end = '-----END ' + 'OPENSSH PRIVATE KEY-----'
    const completo = sanitizarTexto(`antes\n${begin}\nAAAAficticio\nBBBBficticio\n${end}\ndepois`)
    expect(completo.texto).toBe('antes\n[REDIGIDO]\ndepois')
    const truncado = sanitizarTexto(`antes\n${begin}\nAAAAficticio\nBBBB`)
    expect(truncado.texto).toBe('antes\n[REDIGIDO]')
  })

  it('não confunde atribuições de código com segredo', () => {
    for (const codigo of [
      'const token = getToken(sessao)',
      'const password = await pedirSenha()',
      'token = tokens.pop()',
      'senha = input.senha',
      'secret = process.env.APP_SECRET',
      'const token = process.env.TOKEN',
      'password: string',
      'token?: string | undefined',
      'private token: string = ""',
      'function entrar(usuario: string, password: string) {',
      'password: password,',
      'password: this.password,',
      'if (password === esperado) {',
      'const { token } = opcoes',
      'api_key: ${API_KEY}',
      'password: "${PASSWORD}"',
      'password: "[REDIGIDO]"',
      'senha: {{ vault.senha }}',
      'max_tokens: 4096',
      'const tokenizer = criar()',
      'token => token.id',
      'password: null',
      'x = obj.password ?? ""'
    ]) {
      const r = sanitizarTexto(codigo)
      expect(r, codigo).toEqual({ texto: codigo, redigido: false })
    }
  })

  it('ainda redige literal de fallback em atribuição de código', () => {
    const r = sanitizarTexto(`const token = process.env.TOKEN || "${'literal_fictício_9'}"`)
    expect(r.texto).toBe('const token = process.env.TOKEN || "[REDIGIDO]"')
    expect(r.redigido).toBe(true)
  })

  it('é idempotente e não interpreta cabeçalhos Git', () => {
    const entrada = `a\n"password": "${V}"\nBearer ${'zz99'.repeat(6)}\nsenha: ${V} x\n`
    const um = sanitizarTexto(entrada)
    const dois = sanitizarTexto(um.texto)
    expect(dois).toEqual({ texto: um.texto, redigido: false })
    expect(um.texto).not.toContain('[REDIGIDO][REDIGIDO]')

    const git = 'diff --git a/.env b/.env\n--- a/.env\n+++ b/.env\n+X=1'
    expect(sanitizarTexto(git)).toEqual({ texto: git, redigido: false })
  })
})

describe('sanitizarDiff — settings.json e linhas removidas (R02)', () => {
  const V = 'EXAMPLE_JSON_VALUE'

  it('redige JSON adicionado, removido e de contexto, e o código no cabeçalho do hunk', () => {
    const diff = [
      'diff --git a/settings.json b/settings.json',
      'index 111..222 100644',
      '--- a/settings.json',
      '+++ b/settings.json',
      `@@ -1,4 +1,4 @@ const senha = "${V}"`,
      `   "password": "${V}",`,
      `-  "password": "${V}_ANTIGO",`,
      `+  "password": "${V}_NOVO",`,
      '--- password: ' + V + '_REMOVIDA_COM_TRACOS',
      '+++ password: ' + V + '_ADICIONADA_COM_MAIS',
      '   "ok": true'
    ].join('\n')
    const r = sanitizarDiff(diff)
    expect(r.texto).not.toContain(V)
    expect(r.linhasRedigidas).toBe(6)
    expect(r.texto).toContain('--- a/settings.json')
    expect(r.texto).toContain('+++ b/settings.json')
    expect(r.texto).toContain('"ok": true')
  })

  it('omite arquivo sensível mesmo com cabeçalho entre aspas/não reconhecível', () => {
    const r = sanitizarDiff('diff --git "a/chave\\303\\247.pem" "b/chave\\303\\247.pem"\n+SEGREDO_FICTICIO\n')
    expect(r.texto).not.toContain('SEGREDO_FICTICIO')
    expect(r.arquivosOmitidos).toHaveLength(1)
  })
})

describe('sanitizarDiff', () => {
  it('omite blocos de arquivos sensíveis e redige linhas adicionadas, removidas e de contexto', () => {
    const fakeKey = 'AKIA' + 'TESTEFICTICIO123'
    const fakeSecret = 'segredo' + 'Removido99'
    const begin = '-----BEGIN ' + 'PRIVATE KEY-----'
    const end = '-----END ' + 'PRIVATE KEY-----'
    const miolo = 'MIIC' + 'FicticioConteudo'

    const diff = [
      'diff --git a/.env b/.env',
      'index 111..222 100644',
      '--- a/.env',
      '+++ b/.env',
      '@@ -1 +1 @@',
      `+AWS_KEY=${fakeKey}`,
      'diff --git a/src/cfg.ts b/src/cfg.ts',
      'index 333..444 100644',
      '--- a/src/cfg.ts',
      '+++ b/src/cfg.ts',
      '@@ -1,4 +1,4 @@',
      `-const api_key = "${fakeSecret}"`,
      `+const api_key = "nova_chave_123"`,
      `+${begin}`,
      `+${miolo}`,
      `+${end}`,
      ` const ok = true`
    ].join('\n')

    const res = sanitizarDiff(diff)
    expect(res.arquivosOmitidos).toEqual(['.env'])
    expect(res.linhasRedigidas).toBe(5)
    expect(res.texto).toContain('[conteúdo omitido: arquivo sensível]')
    expect(res.texto).not.toContain(fakeKey)
    expect(res.texto).not.toContain(fakeSecret)
    expect(res.texto).not.toContain(miolo)
    expect(res.texto).toContain('const ok = true')
  })
})

describe('formatos e arquivos que escapavam', () => {
  // Montados em partes para o próprio teste não ser redigido no diff de revisão.
  const corpo = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'
  it.each([
    'sk_' + 'live_' + corpo,
    'np' + 'm_' + corpo,
    'h' + 'f_' + corpo,
    'AS' + 'IA' + 'ABCDEFGHIJKLMNOP',
    'AccountName=x;Account' + 'Key=' + corpo
  ])('redige o formato %#', (amostra) => {
    expect(sanitizarTexto(`const x = "${amostra}"`).redigido).toBe(true)
  })

  it.each(['prod.env', '.envrc', 'config/service-account.json', 'service_account-prod.json'])('trata %s como sensível', (nome) => {
    expect(ehCaminhoSensivel(nome)).toBe(true)
  })

  it('mantém o modelo de ambiente liberado', () => {
    expect(ehCaminhoSensivel('prod.env.example')).toBe(false)
    expect(ehCaminhoSensivel('.env.example')).toBe(false)
  })
})

describe('custo em linhas longas', () => {
  // Custo quadrático: cada um levava de 4 a 30 segundos.
  it.each(['a.b.c.', 'ey' + 'Jaaaaaaaa-', 'tok' + 'en="'])('não cresce ao quadrado com 256 KB de "%s" em uma linha', (trecho) => {
    const inicio = performance.now()
    sanitizarTexto(trecho.repeat(Math.ceil(262_144 / trecho.length)))
    expect(performance.now() - inicio).toBeLessThan(3_000)
  }, 60_000)
})
