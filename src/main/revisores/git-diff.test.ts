import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ehRepositorioGit, inicializarGit, obterDiffProjeto } from './git-diff'

function comTemp(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'cockpit-git-'))
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }))
}

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, windowsHide: true })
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
    })
  })

  it('inclui staged, unstaged e untracked mesmo sem commits (HEAD ausente)', async () => {
    await comTemp(async (dir) => {
      await inicializarGit(dir)
      writeFileSync(join(dir, 'staged.ts'), 'export const a = 1\n', 'utf8')
      git(dir, ['add', 'staged.ts'])
      writeFileSync(join(dir, 'staged.ts'), 'export const a = 2\n', 'utf8')
      writeFileSync(join(dir, 'novo.ts'), 'export const b = 3\n', 'utf8')

      const diff = await obterDiffProjeto(dir)
      expect(diff.vazio).toBe(false)
      expect(diff.arquivos).toEqual(['novo.ts', 'staged.ts'])
      expect(diff.texto).toContain('+export const a = 1')
      expect(diff.texto).toContain('+export const a = 2')
      expect(diff.texto).toContain('+export const b = 3')
    })
  })

  it('calcula diff contra HEAD e ignora conteúdo de arquivo binário untracked', async () => {
    await comTemp(async (dir) => {
      await inicializarGit(dir)
      git(dir, ['config', 'user.email', 'teste@example.com'])
      git(dir, ['config', 'user.name', 'Teste'])
      writeFileSync(join(dir, 'app.ts'), 'const x = 1\n', 'utf8')
      git(dir, ['add', 'app.ts'])
      git(dir, ['commit', '-m', 'inicial'])

      expect((await obterDiffProjeto(dir)).vazio).toBe(true)

      writeFileSync(join(dir, 'app.ts'), 'const x = 2\n', 'utf8')
      writeFileSync(join(dir, 'binario.dat'), Buffer.from([0x01, 0x00, 0x02]))
      mkdirSync(join(dir, 'sub', 'pasta'), { recursive: true })
      writeFileSync(join(dir, 'sub', 'pasta', 'novo.ts'), 'export const z = 9\n', 'utf8')

      const diff = await obterDiffProjeto(dir)
      expect(diff.vazio).toBe(false)
      expect(diff.truncado).toBe(true)
      expect(diff.arquivosOmitidos).toEqual(['binario.dat'])
      expect(diff.arquivos).toContain('sub/pasta/novo.ts')
      expect(diff.texto).toContain('-const x = 1')
      expect(diff.texto).toContain('+const x = 2')
      expect(diff.texto).toContain('+export const z = 9')
      expect(diff.texto).toContain('arquivo binário novo omitido')
    })
  })
})
