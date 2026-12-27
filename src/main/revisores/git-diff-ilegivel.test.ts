import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type * as Fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { inicializarGit, obterDiffProjeto } from './git-diff'

// Simula EACCES: no Windows não há como negar a leitura por permissão de forma portátil.
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof Fs>()
  return {
    ...fs,
    openSync: (...args: Parameters<typeof fs.openSync>) => {
      if (String(args[0]).endsWith('.env')) throw new Error('EACCES')
      return fs.openSync(...args)
    }
  }
})

it('arquivo sensível ilegível fica marcado como não conferível', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cockpit-ilegivel-'))
  try {
    await inicializarGit(dir)
    writeFileSync(join(dir, '.env'), 'A=1\n')
    const diff = await obterDiffProjeto(dir)
    expect(diff.naoConferivel).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
