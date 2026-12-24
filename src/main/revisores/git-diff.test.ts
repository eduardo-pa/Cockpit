import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ehRepositorioGit, inicializarGit, obterDiffProjeto, obterIdentificacaoProjeto, obterInfoProjeto } from './git-diff'

function comTemp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'cockpit-git-'))
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }))
}

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, windowsHide: true })
}

function initComAutor(dir: string): void {
  git(dir, ['init'])
  git(dir, ['config', 'user.email', 'teste@example.com'])
  git(dir, ['config', 'user.name', 'Teste'])
}

describe('git-diff', () => {
  it('detecta pasta não-git e permite inicializar Git', async () => {
    await comTemp(async (dir) => {
      expect(await ehRepositorioGit(dir)).toBe(false)
      await expect(obterDiffProjeto(dir)).rejects.toThrow(/não é um repositório Git/)
      await inicializarGit(dir)
      expect(await ehRepositorioGit(dir)).toBe(true)
      const diff = await obterDiffProjeto(dir)
      expect(diff.vazio).toBe(true)
      expect(diff.incompleto).toBe(false)
    })
  })

  it('informa o ramo antes do primeiro commit, depois o HEAD curto em detached', async () => {
    await comTemp(async (dir) => {
      expect(await obterInfoProjeto(dir)).toStrictEqual({ pasta: dir, ehGit: false })
      initComAutor(dir)
      git(dir, ['symbolic-ref', 'HEAD', 'refs/heads/feature/ramo-teste'])
      expect(await obterInfoProjeto(dir)).toStrictEqual({ pasta: dir, ehGit: true, ramo: 'feature/ramo-teste' })

      git(dir, ['commit', '--allow-empty', '-m', 'inicial'])
      git(dir, ['checkout', '--detach'])
      const curto = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir, windowsHide: true }).toString().trim()
      expect(await obterInfoProjeto(dir)).toStrictEqual({ pasta: dir, ehGit: true, ramo: curto })
    })
  })

  it('separa índice, alterações locais e arquivos novos mesmo sem HEAD (B01)', async () => {
    await comTemp(async (dir) => {
      await inicializarGit(dir)
      writeFileSync(join(dir, 'staged.ts'), 'export const a = 1\n', 'utf8')
      git(dir, ['add', 'staged.ts'])
      writeFileSync(join(dir, 'staged.ts'), 'export const a = 2\n', 'utf8')
      writeFileSync(join(dir, 'novo.ts'), 'export const b = 3\n', 'utf8')

      const diff = await obterDiffProjeto(dir)
      expect(diff.vazio).toBe(false)
      expect(diff.arquivosPorSecao).toEqual({
        indice: ['staged.ts'],
        local: ['staged.ts'],
        novos: ['novo.ts']
      })
      expect(diff.texto).toContain('Alterações preparadas')
      expect(diff.texto).toContain('+export const a = 1')
      expect(diff.texto).toContain('Alterações locais não preparadas')
      expect(diff.texto).toContain('+export const a = 2')
      expect(diff.texto).toContain('Arquivos novos não rastreados')
      expect(diff.texto).toContain('+export const b = 3')
    })
  })

  it('detecta a.ts preparado e restaurado na cópia de trabalho + b.ts local (B01)', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'a.ts'), 'base-a\n')
      writeFileSync(join(dir, 'b.ts'), 'base-b\n')
      git(dir, ['add', '.'])
      git(dir, ['commit', '-m', 'inicial'])

      writeFileSync(join(dir, 'a.ts'), 'staged-a\n')
      git(dir, ['add', 'a.ts'])
      writeFileSync(join(dir, 'a.ts'), 'base-a\n')
      writeFileSync(join(dir, 'b.ts'), 'worktree-b\n')

      const diff = await obterDiffProjeto(dir)
      expect(diff.arquivosPorSecao.indice).toEqual(['a.ts'])
      expect(diff.arquivosPorSecao.local).toEqual(['a.ts', 'b.ts'])
      expect(diff.texto).toContain('+staged-a')
      expect(diff.texto).toContain('+worktree-b')

      const id1 = diff.identificacao
      expect(await obterIdentificacaoProjeto(dir)).toBe(id1)
      writeFileSync(join(dir, 'b.ts'), 'worktree-b-2\n')
      expect(await obterIdentificacaoProjeto(dir)).not.toBe(id1)
    })
  })

  it('detecta binário rastreado alterado como incompleto (B04)', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'logo.bin'), Buffer.from([1, 0, 2, 3]))
      git(dir, ['add', '.'])
      git(dir, ['commit', '-m', 'inicial'])

      writeFileSync(join(dir, 'logo.bin'), Buffer.from([1, 0, 9, 9]))
      const diff = await obterDiffProjeto(dir)
      expect(diff.vazio).toBe(false)
      expect(diff.incompleto).toBe(true)
      expect(diff.arquivosOmitidos).toContain('logo.bin')
      expect(diff.motivosIncompleto.join(' ')).toContain('binário')
    })
  })

  it('limita o diff ao escopo da subpasta aberta em monorepo (B12)', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      mkdirSync(join(dir, 'pkgA'), { recursive: true })
      mkdirSync(join(dir, 'pkgB'), { recursive: true })
      writeFileSync(join(dir, 'pkgA', 'a.ts'), 'a\n')
      writeFileSync(join(dir, 'pkgB', 'b.ts'), 'b\n')
      git(dir, ['add', '.'])
      git(dir, ['commit', '-m', 'inicial'])

      writeFileSync(join(dir, 'pkgB', 'b.ts'), 'b-mod\n')
      writeFileSync(join(dir, 'pkgA', 'novo.ts'), 'novo-a\n')

      const diff = await obterDiffProjeto(join(dir, 'pkgA'))
      expect(diff.prefixo).toBe('pkgA/')
      expect(diff.arquivos).toEqual(['pkgA/novo.ts'])
      expect(diff.texto).toContain('+novo-a')
      expect(diff.texto).not.toContain('b-mod')
      expect(diff.texto).not.toContain('pkgB')
    })
  })

  it('omite arquivos sensíveis e redige linhas removidas sem expor segredos (B02)', async () => {
    const fakeKey = 'AKIA' + 'TESTEFICTICIO123'
    const fakeRemovido = 'segredo' + 'Removido99'
    const fakePriv = ['-----BEGIN ' + 'PRIVATE KEY-----', 'MIIC' + 'Ficticio', '-----END ' + 'PRIVATE KEY-----'].join('\n')

    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'cfg.ts'), `export const api_key = "${fakeRemovido}"\n`)
      git(dir, ['add', 'cfg.ts'])
      git(dir, ['commit', '-m', 'inicial'])

      writeFileSync(join(dir, 'cfg.ts'), 'export const api_key = "vazio"\n')
      writeFileSync(join(dir, '.env'), `AWS_KEY=${fakeKey}\n`)
      writeFileSync(join(dir, 'test.key'), fakePriv + '\n')

      const diff = await obterDiffProjeto(dir)
      expect(diff.incompleto).toBe(true)
      expect(diff.arquivosOmitidos).toEqual(['.env', 'test.key'])
      expect(diff.texto).not.toContain(fakeKey)
      expect(diff.texto).not.toContain(fakeRemovido)
      expect(diff.texto).not.toContain('MIIC' + 'Ficticio')
      const motivos = diff.motivosIncompleto.join(' ')
      expect(motivos).toContain('.env')
      expect(motivos).toContain('test.key')
      expect(motivos).not.toContain(fakeKey)
      expect(motivos).not.toContain(fakeRemovido)
    })
  })

  it('corta diff rastreado > 256 KiB por bytes mantendo UTF-8 válido (S01)', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'grande.txt'), 'base\n', 'utf8')
      git(dir, ['add', 'grande.txt'])
      git(dir, ['commit', '-m', 'inicial'])

      // 200.000 caracteres 'é' ocupam 400.000 bytes em UTF-8 (> 256 KiB).
      writeFileSync(join(dir, 'grande.txt'), 'é'.repeat(200_000) + '\n', 'utf8')
      const diff = await obterDiffProjeto(dir)
      expect(diff.truncado).toBe(true)
      expect(diff.incompleto).toBe(true)
      expect(Buffer.byteLength(diff.texto, 'utf8')).toBeLessThanOrEqual(256 * 1024 + 128)
      expect(diff.texto).not.toContain('\uFFFD')
    })
  })

  it('vincula a identificação ao conteúdo preparado mesmo com o mesmo arquivo local', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      const preparar = async (conteudo: string) => {
        writeFileSync(join(dir, 'a.ts'), conteudo)
        git(dir, ['add', 'a.ts'])
        writeFileSync(join(dir, 'a.ts'), 'local\n')
        return obterDiffProjeto(dir)
      }
      const primeira = await preparar('primeira\n')
      const segunda = await preparar('segunda\n')
      expect(primeira.texto).toContain('+primeira')
      expect(segunda.texto).toContain('+segunda')
      expect(primeira.identificacao).not.toBe(segunda.identificacao)
      expect((await preparar('primeira\n')).identificacao).toBe(primeira.identificacao)
    })
  })

  it('limita o conjunto de arquivos novos e marca o resultado como incompleto', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      for (let n = 0; n < 12; n++) {
        writeFileSync(join(dir, `arquivo-${n}.txt`), 'x'.repeat(64 * 1024))
      }
      const diff = await obterDiffProjeto(dir)
      expect(diff.truncado).toBe(true)
      expect(diff.incompleto).toBe(true)
      expect(Buffer.byteLength(diff.texto)).toBeLessThanOrEqual(256 * 1024)
      expect(diff.texto).not.toContain('arquivo-9.txt')
    })
  })

  it('oculta credenciais no diff da interface antes de enviar ao Revisor', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'settings.json'), '{"password":"EXAMPLE_JSON_VALUE"}\n')
      git(dir, ['add', 'settings.json'])
      writeFileSync(join(dir, 'AGENTS.md'), '**token:** EXAMPLE_MD_VALUE\n')
      writeFileSync(join(dir, 'config.yaml'), 'password: |\n  EXAMPLE_BLOCK_VALUE\n  EXAMPLE_LINE_2\n')
      const diff = await obterDiffProjeto(dir)
      expect(diff.incompleto).toBe(true)
      expect(diff.texto).not.toContain('EXAMPLE_')
      expect(diff.texto).toContain('[REDIGIDO]')
    })
  })
})

describe('git em pasta não confiável', () => {
  it('não executa o core.fsmonitor definido no .git/config', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'a.txt'), 'a\n')
      git(dir, ['add', '.'])
      git(dir, ['commit', '-m', 'inicial'])
      git(dir, ['config', 'core.fsmonitor', 'echo x > executou.txt;'])

      await obterDiffProjeto(dir)

      expect(existsSync(join(dir, 'executou.txt'))).toBe(false)
    })
  })
})

describe('git-diff em pasta não confiável', () => {
  it('não executa hook da pasta ao calcular o diff', async () => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, 'a.txt'), 'a\n')
      git(dir, ['add', '-A'])
      git(dir, ['commit', '-m', 'i'])
      const marca = join(dir, '.git', 'marca-hook').replaceAll('\\', '/')
      writeFileSync(join(dir, '.git', 'hooks', 'post-index-change'), `#!/bin/sh\necho x > "${marca}"\n`, { mode: 0o755 })
      // Só a data muda: o diff atualiza o índice, que é quando o hook rodaria.
      utimesSync(join(dir, 'a.txt'), new Date(), new Date(Date.now() + 5000))
      await obterDiffProjeto(dir)
      expect(existsSync(marca)).toBe(false)
    })
  })

  it.each(['clean', 'process'])('recusa o diff quando a configuração local define filtro %s', async (chave) => {
    await comTemp(async (dir) => {
      initComAutor(dir)
      writeFileSync(join(dir, '.gitattributes'), '*.txt filter=x\n')
      writeFileSync(join(dir, 'a.txt'), 'a\n')
      const marca = join(dir, '.git', 'marca-filtro').replaceAll('\\', '/')
      git(dir, ['config', `filter.x.${chave}`, `echo x > "${marca}"; cat`])
      await expect(obterDiffProjeto(dir)).rejects.toThrow(new RegExp(`filter\\.x\\.${chave}`))
      expect(existsSync(marca)).toBe(false)
    })
  })

  it('recusa filtro definido na configuração de um submódulo', async () => {
    await comTemp(async (dir) => {
      const sub = join(dir, 'sub')
      mkdirSync(sub)
      initComAutor(sub)
      git(sub, ['commit', '--allow-empty', '-m', 'i'])
      git(sub, ['config', 'filter.x.clean', 'cat'])
      initComAutor(dir)
      git(dir, ['add', 'sub'])
      await expect(obterDiffProjeto(dir)).rejects.toThrow(/filter\.x\.clean/)
    })
  })
})
