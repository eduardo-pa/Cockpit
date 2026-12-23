// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tarefa } from '../../domain/rodadas'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import { PreviaLateral } from './PreviaLateral'

afterEach(() => {
  cleanup()
})

describe('PreviaLateral', () => {
  it('exibe status invalidada, motivosIncompleto e botão Verificar antes do commit (B01/B04/B02)', async () => {
    const user = userEvent.setup()
    const aoVerificarCommit = vi.fn(async () => 'OK: conteúdo idêntico.')
    const tarefa: Tarefa = {
      id: 't1',
      titulo: 'Minha Tarefa',
      critica: false,
      estado: 'acordo',
      identificacaoAcordo: 'h1',
      rodadas: [
        {
          numero: 1,
          status: 'invalidada',
          resumoMudanca: 'R1',
          arquivosDiff: ['a.ts'],
          identificacao: 'h0',
          diffRevisado: '+linha revisada',
          diffIncompleto: true,
          motivosIncompleto: ['1 binário(s) omitido(s): logo.bin'],
          pareceres: [],
          falhas: [],
          criadaEm: '2026-12-22T00:00:00Z'
        }
      ],
      criadaEm: '2026-12-22T00:00:00Z',
      atualizadaEm: '2026-12-22T00:00:00Z'
    }

    render(
      <PreviaLateral
        aba="revisoes"
        aoMudarAba={vi.fn()}
        aoFechar={vi.fn()}
        tarefa={tarefa}
        aoAtualizarDiff={vi.fn()}
        aoVerificarCommit={aoVerificarCommit}
      />
    )

    expect(screen.getByText('invalidada')).toBeTruthy()
    expect(screen.getByText(/logo\.bin/)).toBeTruthy()
    expect(screen.getByText('+linha revisada')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Verificar antes do commit' }))
    expect(aoVerificarCommit).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('OK: conteúdo idêntico.')).toBeTruthy()
  })

  it('Diff: resume arquivos e linhas, atualiza e trata pasta sem Git', async () => {
    const user = userEvent.setup()
    const aoAtualizarDiff = vi.fn()
    const diff = {
      texto: 'diff --git a/a.ts b/a.ts\n@@ -1 +1,2 @@\n-um\n+dois\n+tres',
      vazio: false,
      incompleto: false,
      motivosIncompleto: [],
      truncado: false,
      arquivos: ['a.ts']
    } as unknown as DiffProjeto
    const props = { aba: 'diff' as const, aoMudarAba: vi.fn(), aoFechar: vi.fn(), aoAtualizarDiff, diff }

    const { container, rerender } = render(<PreviaLateral {...props} largura={400} />)
    expect(screen.getByText('1 arquivo alterado')).toBeTruthy()
    expect(container.querySelector('.ins-barra .ins-stats')?.textContent).toBe('+2 −1')
    expect(container.querySelector<HTMLElement>('aside.previa-lateral')?.style.width).toBe('400px')
    await user.click(screen.getByRole('button', { name: 'Atualizar' }))
    expect(aoAtualizarDiff).toHaveBeenCalledTimes(1)

    rerender(<PreviaLateral {...props} diff={undefined} />)
    expect(screen.getByText('Carregando alterações…')).toBeTruthy()
    rerender(<PreviaLateral {...props} diff={undefined} erroDiff="falhou o git" />)
    expect(screen.queryByText('Carregando alterações…')).toBeNull()

    rerender(<PreviaLateral {...props} ehGit={false} />)
    expect(screen.getByText('Pasta sem Git')).toBeTruthy()

    rerender(<PreviaLateral {...props} diff={{ ...diff, vazio: true, arquivos: [], texto: '' }} />)
    expect(screen.getByText('Nenhuma alteração pendente no Git.')).toBeTruthy()
  })

  it('mostra a falha original e a substituição pela reserva', () => {
    const tarefa: Tarefa = {
      id: 'r',
      titulo: 'Com reserva',
      critica: false,
      estado: 'acordo',
      rodadas: [
        {
          numero: 1,
          status: 'concluida',
          resumoMudanca: 'R',
          arquivosDiff: [],
          identificacao: 'h',
          diffRevisado: '',
          diffIncompleto: false,
          motivosIncompleto: [],
          pareceres: [{ revisor: 'claude', semBloqueantes: true, resumo: 'ok', bloqueantes: [], sugestoes: [] }],
          falhas: [{ revisor: 'codex', mensagem: 'ETIMEDOUT', substituidaPor: 'claude' }],
          criadaEm: '2026-12-23T00:00:00Z'
        }
      ],
      criadaEm: '2026-12-23T00:00:00Z',
      atualizadaEm: '2026-12-23T00:00:00Z'
    }

    render(
      <PreviaLateral aba="revisoes" aoMudarAba={vi.fn()} aoFechar={vi.fn()} tarefa={tarefa} aoAtualizarDiff={vi.fn()} />
    )
    expect(screen.getByText(/ETIMEDOUT/)).toBeTruthy()
    expect(screen.getByText(/substituído pela reserva Claude Code/)).toBeTruthy()
    expect(screen.getByText('reserva')).toBeTruthy()
  })

  it('tolera Tarefa antiga sem status, motivosIncompleto ou diffRevisado', () => {
    const antiga = {
      id: 'old',
      titulo: 'Legada',
      critica: false,
      estado: 'acordo',
      rodadas: [
        {
          numero: 1,
          resumoMudanca: 'Resumo antigo',
          arquivosDiff: [],
          diffTruncado: false,
          pareceres: [],
          falhas: [],
          criadaEm: '2026-10-01T00:00:00Z'
        }
      ],
      criadaEm: '2026-10-01T00:00:00Z',
      atualizadaEm: '2026-10-01T00:00:00Z'
    } as unknown as Tarefa

    render(
      <PreviaLateral
        aba="revisoes"
        aoMudarAba={vi.fn()}
        aoFechar={vi.fn()}
        tarefa={antiga}
        aoAtualizarDiff={vi.fn()}
      />
    )
    expect(screen.getByText('concluída')).toBeTruthy()
    expect(screen.getByText('Resumo antigo')).toBeTruthy()
  })
})
