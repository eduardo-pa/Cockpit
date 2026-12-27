import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listarComandos } from './catalogo-comandos'

function gravar(caminho: string, conteudo: string): void {
  mkdirSync(join(caminho, '..'), { recursive: true })
  writeFileSync(caminho, conteudo, 'utf8')
}

function comAmbiente(fn: (home: string, projeto: string) => void): void {
  const raiz = mkdtempSync(join(tmpdir(), 'cockpit-catalogo-'))
  try {
    const home = join(raiz, 'home')
    const projeto = join(raiz, 'projeto')
    mkdirSync(home, { recursive: true })
    mkdirSync(projeto, { recursive: true })
    fn(home, projeto)
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
}

describe('listarComandos', () => {
  it('dá precedência ao projeto sobre o usuário e inclui subpastas', () => {
    comAmbiente((home, projeto) => {
      gravar(join(projeto, '.claude', 'commands', 'revisar.md'), '---\ndescription: Do projeto\n---\n')
      gravar(join(home, '.claude', 'commands', 'revisar.md'), '---\ndescription: Do usuário\n---\n')
      gravar(join(projeto, '.claude', 'commands', 'git', 'status.md'), '---\ndescription: Subcomando\n---\n')

      const lista = listarComandos(home, projeto)
      expect(lista.find((c) => c.nome === 'revisar')).toMatchObject({ descricao: 'Do projeto', origem: 'comando' })
      expect(lista.find((c) => c.nome === 'git:status')).toMatchObject({ descricao: 'Subcomando', origem: 'comando' })
    })
  })

  it('lê skills com frontmatter inclusive em subnível', () => {
    comAmbiente((home, projeto) => {
      gravar(
        join(projeto, '.claude', 'skills', 'minha-skill', 'SKILL.md'),
        '---\nname: nome-custom\ndescription: "Skill local"\n---\n'
      )
      gravar(
        join(home, '.claude', 'skills', 'synced', 'conta', 'remota', 'SKILL.md'),
        '---\ndescription: Skill sincronizada\n---\n'
      )

      const lista = listarComandos(home, projeto)
      expect(lista.find((c) => c.nome === 'nome-custom')).toMatchObject({ descricao: 'Skill local', origem: 'skill' })
      expect(lista.find((c) => c.nome === 'remota')).toMatchObject({ descricao: 'Skill sincronizada', origem: 'skill' })
    })
  })

  it('inclui apenas plugins habilitados e plugins em synced/', () => {
    comAmbiente((home, projeto) => {
      const raizAtivo = join(home, 'ext-ativo')
      const raizInativo = join(home, 'ext-inativo')
      gravar(join(raizAtivo, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'eng' }))
      gravar(join(raizAtivo, 'skills', 'review', 'SKILL.md'), '---\ndescription: Ativo\n---\n')
      gravar(join(raizInativo, 'commands', 'oculto.md'), '---\ndescription: Inativo\n---\n')

      gravar(
        join(home, '.claude', 'settings.json'),
        JSON.stringify({ enabledPlugins: { 'eng@mkt': true, 'off@mkt': false } })
      )
      gravar(
        join(home, '.claude', 'plugins', 'installed_plugins.json'),
        JSON.stringify({
          plugins: {
            'eng@mkt': [{ installPath: raizAtivo }],
            'off@mkt': [{ installPath: raizInativo }]
          }
        })
      )
      gravar(join(home, '.claude', 'plugins', 'synced', 'conta1', 'meu-sync', 'plugin.json'), JSON.stringify({ name: 'sync' }))
      gravar(join(home, '.claude', 'plugins', 'synced', 'conta1', 'meu-sync', 'commands', 'oi.md'), '---\ndescription: Sync\n---\n')

      const lista = listarComandos(home, projeto)
      expect(lista.find((c) => c.nome === 'eng:review')).toMatchObject({ descricao: 'Ativo', origem: 'plugin' })
      expect(lista.find((c) => c.nome === 'off:oculto')).toBeUndefined()
      expect(lista.find((c) => c.nome === 'sync:oi')).toMatchObject({ descricao: 'Sync', origem: 'plugin' })
    })
  })

  it('ignora skill ligada por junção no projeto e aceita a do usuário', () => {
    comAmbiente((home, projeto) => {
      const fora = join(home, '..', 'fora')
      gravar(join(fora, 'doprojeto', 'SKILL.md'), '---\nname: ligada-projeto\n---\n')
      gravar(join(fora, 'dousuario', 'SKILL.md'), '---\nname: ligada-usuario\n---\n')
      for (const [base, nome] of [[projeto, 'doprojeto'], [home, 'dousuario']] as const) {
        mkdirSync(join(base, '.claude', 'skills'), { recursive: true })
        symlinkSync(join(fora, nome), join(base, '.claude', 'skills', nome), 'junction')
      }

      const nomes = listarComandos(home, projeto).map((c) => c.nome)
      expect(nomes).not.toContain('ligada-projeto')
      expect(nomes).toContain('ligada-usuario')
    })
  })

  it('tolera JSON inválido ou com formato inesperado', () => {
    comAmbiente((home, projeto) => {
      gravar(join(home, '.claude', 'settings.json'), '{invalido')
      gravar(join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { a: 'nao-array' } }))

      const lista = listarComandos(home, projeto)
      expect(lista.some((c) => c.nome === 'clear')).toBe(true)
    })
  })
})
