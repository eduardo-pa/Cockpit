// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PAPEIS_PADRAO } from '../../domain/papeis'
import type { Rodada, Tarefa } from '../../domain/rodadas'
import { App } from './App'

const reiniciarTerminal = vi.fn()
let emitirEstado: (e: { encerrado: boolean; codigo?: number; reiniciando: boolean; erroReinicio?: string }) => void

// O xterm não roda em jsdom: o stub só repassa o estado como o Terminal real faz.
vi.mock('./Terminal', async () => {
  const { useEffect } = await import('react')
  return {
    Terminal: ({ aoMudarEstado }: { aoMudarEstado?: (e: unknown) => void }) => {
      useEffect(() => {
        emitirEstado = (e) => aoMudarEstado?.({ ...e, reiniciar: reiniciarTerminal })
      })
      return <div data-testid="terminal" />
    }
  }
})

const semEvento = () => () => {}
type Mock = ReturnType<typeof vi.fn>
// Chaves literais: com Record<string, …> o noUncheckedIndexedAccess deixaria cada mock possivelmente undefined.
let projeto: Record<'info' | 'escolherPasta' | 'gitInit' | 'listarArquivos' | 'lerArquivo' | 'diff', Mock>
let chat: Record<
  'pronto' | 'enviar' | 'escolherSessao' | 'aoReiniciar' | 'aoReceberLinhas' | 'aoSessaoAmbigua' | 'aoTrocaExpirada',
  Mock
>
let papeis: Record<'obter' | 'salvar', Mock>
let emitirChamada: (e: { tarefa: string; emAndamento: boolean }) => void
let emitirTarefa: (t: Tarefa) => void

beforeEach(() => {
  projeto = {
    info: vi.fn().mockResolvedValue({ pasta: 'C:\\p', ehGit: false }),
    escolherPasta: vi.fn(),
    gitInit: vi.fn(),
    listarArquivos: vi.fn().mockResolvedValue([]),
    lerArquivo: vi.fn(),
    diff: vi.fn()
  }
  chat = {
    pronto: vi.fn(),
    enviar: vi.fn(),
    escolherSessao: vi.fn(),
    aoReiniciar: vi.fn(semEvento),
    aoReceberLinhas: vi.fn(semEvento),
    aoSessaoAmbigua: vi.fn((cb: (c: unknown[]) => void) => {
      cb([{ id: 'sessao-aaaa-1111', criadoEm: '2026-12-22T00:00:00Z', confirmado: false }])
      return () => {}
    }),
    aoTrocaExpirada: vi.fn(semEvento)
  }
  papeis = {
    obter: vi.fn().mockResolvedValue({ papeis: PAPEIS_PADRAO, ocupado: false }),
    salvar: vi.fn()
  }
  window.cockpit = {
    terminal: {} as never,
    comandos: { listar: vi.fn().mockResolvedValue([]) },
    chat,
    projeto,
    revisao: {
      estado: vi.fn().mockResolvedValue(undefined),
      historico: vi.fn().mockResolvedValue([]),
      aoChamar: (cb: typeof emitirChamada) => {
        emitirChamada = cb
        return () => {}
      },
      aoAtualizar: (cb: typeof emitirTarefa) => {
        emitirTarefa = cb
        return () => {}
      }
    },
    papeis,
    consumo: { resumo: vi.fn().mockResolvedValue(undefined), aoAtualizar: semEvento }
  } as never
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('App: progresso dos Revisores', () => {
  const inicio = '2026-12-22T15:00:00Z'
  const rodada: Rodada = {
    numero: 1, status: 'em_andamento', resumoMudanca: 'Mudança', arquivosDiff: ['a.ts'], identificacao: 'h1',
    diffRevisado: '+linha', diffIncompleto: false, motivosIncompleto: [], pareceres: [], falhas: [], criadaEm: inicio,
    execucoes: [
      { revisor: 'codex', estado: 'revisando', iniciadaEm: inicio },
      { revisor: 'agy', estado: 'revisando', iniciadaEm: inicio }
    ]
  }
  const tarefa: Tarefa = {
    id: 't1', titulo: 'Ajuste de cálculo', critica: true, estado: 'em_revisao',
    rodadas: [rodada], criadaEm: inicio, atualizadaEm: inicio
  }
  const parcial: Rodada = {
    ...rodada,
    execucoes: [
      { revisor: 'codex', estado: 'revisando', iniciadaEm: inicio },
      { revisor: 'agy', estado: 'concluida', iniciadaEm: inicio, finalizadaEm: '2026-12-22T15:00:59Z' }
    ],
    pareceres: [{ revisor: 'agy', semBloqueantes: true, resumo: 'Parecer do Gemini', bloqueantes: [], sugestoes: [] }]
  }
  const progresso = () => within(screen.getByRole('list', { name: 'Progresso dos Revisores' }))

  it('atualiza o tempo só de quem revisa e preserva o diff aberto quando chega um parecer', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-22T15:00:59Z'))
    await act(async () => { render(<App />) })
    await act(async () => emitirTarefa(tarefa))
    expect(progresso().getAllByText('Revisando')).toHaveLength(2)
    fireEvent.click(screen.getByText('Ver diff revisado'))
    await act(async () => emitirTarefa({ ...tarefa, rodadas: [parcial], atualizadaEm: new Date().toISOString() }))
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByText('Ver diff revisado').closest('details')?.open).toBe(true)
    expect(progresso().getByText('1:01')).toBeTruthy()
    expect(progresso().getByText('0:59')).toBeTruthy()
    expect(screen.getByText('Parecer do Gemini')).toBeTruthy()
    expect(screen.queryByText('Acordo')).toBeNull()

    const falhou: Rodada = {
      ...parcial, status: 'falhou', falhas: [{ revisor: 'codex', mensagem: 'Tempo esgotado' }],
      execucoes: parcial.execucoes?.map((e) => e.revisor === 'codex'
        ? { ...e, estado: 'falhou', finalizadaEm: '2026-12-22T15:01:02Z' } : e)
    }
    await act(async () => emitirTarefa({ ...tarefa, estado: 'erro_revisor', rodadas: [falhou] }))
    act(() => vi.advanceTimersByTime(3000))
    expect(progresso().getByText('Falhou')).toBeTruthy()
    expect(progresso().getByText('1:02')).toBeTruthy()
    expect(progresso().queryByText('Revisando')).toBeNull()
  })

  it('preserva a aba escolhida e permite voltar à Rodada ativa pela barra de status', async () => {
    render(<App />)
    await act(async () => emitirTarefa(tarefa))
    fireEvent.click(screen.getByRole('tab', { name: 'Diff' }))
    await act(async () => emitirTarefa({ ...tarefa, rodadas: [parcial] }))
    expect(screen.getByRole('tab', { name: 'Diff' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Rodada 1 · Em revisão · 1/2' }))
    expect(screen.getByText('Parecer do Gemini')).toBeTruthy()
    expect(window.cockpit.revisao.historico).toHaveBeenCalledTimes(1)
  })

  it('não reinicia o cronômetro de uma Rodada interrompida de outra sessão', async () => {
    vi.mocked(window.cockpit.revisao.historico).mockResolvedValue([{ ...tarefa, rodadas: [parcial] }])
    render(<App />)
    fireEvent.click(screen.getByRole('tab', { name: 'Histórico' }))
    expect(await screen.findByText('Interrompida')).toBeTruthy()
    fireEvent.click(screen.getByText(tarefa.titulo))
    expect(progresso().getByText('Interrompida')).toBeTruthy()
    expect(progresso().getByText('—')).toBeTruthy()
    expect(progresso().getByText('0:59')).toBeTruthy()
  })
})

describe('App: papéis e revisão manual', () => {
  it('atualiza `ocupado` quando uma revisão começa e bloqueia a confirmação pendente', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /Papéis: Claude Code constrói/ }))
    await user.click(screen.getByLabelText(/Sempre chamar os dois/))
    await user.click(screen.getByRole('button', { name: /Aplicar papéis/ }))
    expect(screen.getByRole('button', { name: /Confirmar e reiniciar/ })).toBeTruthy()

    papeis.obter.mockResolvedValue({ papeis: PAPEIS_PADRAO, ocupado: true })
    emitirChamada({ tarefa: 'T', emAndamento: true })
    expect(await screen.findByText(/Rodada ou Impasse em andamento/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Confirmar e reiniciar/ })).toBeNull()

    papeis.obter.mockResolvedValue({ papeis: PAPEIS_PADRAO, ocupado: false })
    emitirChamada({ tarefa: 'T', emAndamento: false })
    await waitFor(() => expect(screen.queryByText(/Rodada ou Impasse em andamento/)).toBeNull())
  })

  it('abre Papéis como diálogo com foco, fecha com Esc e devolve o foco', async () => {
    const user = userEvent.setup()
    render(<App />)
    const botao = await screen.findByRole('button', { name: /Claude Construtor/ })
    await user.click(botao)
    expect(screen.getByRole('dialog', { name: 'Papéis dos Agentes' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText(/Construtor interativo/))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(botao)
  })

  it('Revisão manual começa recolhida com o Claude e orienta a abrir o terminal na primeira vez', async () => {
    const user = userEvent.setup()
    render(<App />)
    const cabeca = await screen.findByRole('button', { name: /Revisão manual do diff atual/ })
    expect(cabeca.getAttribute('aria-expanded')).toBe('false')
    await user.click(cabeca)
    expect(cabeca.getAttribute('aria-expanded')).toBe('true')
    expect(await screen.findByText(/Primeiro acesso/)).toBeTruthy()
  })

  it('com Construtor externo a revisão manual abre sozinha e o chat some', async () => {
    papeis.obter.mockResolvedValue({
      papeis: { ...PAPEIS_PADRAO, construtor: 'codex', revisorPrincipal: 'claude' },
      ocupado: false
    })
    render(<App />)
    const cabeca = await screen.findByRole('button', { name: /Revisão manual do diff atual/ })
    expect(cabeca.getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByPlaceholderText(/Descreva uma tarefa/)).toBeNull()
    expect(screen.queryByText(/Primeiro acesso/)).toBeNull()
  })

  it('não oferece chat nem envio sem saber o papel, e recupera ao tentar de novo', async () => {
    const user = userEvent.setup()
    papeis.obter.mockRejectedValueOnce(new Error('ipc caiu'))
    render(<App />)
    expect(screen.queryByPlaceholderText(/Descreva uma tarefa/)).toBeNull()
    const tentar = await screen.findByRole('button', { name: 'Tentar de novo' })
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Revisão manual/ })).toBeNull()
    await user.click(tentar)
    expect(await screen.findByPlaceholderText(/Descreva uma tarefa/)).toBeTruthy()
  })
})

describe('App: largura da prévia e atualização do projeto', () => {
  const larguraOriginal = window.innerWidth
  const redimensionarJanela = (largura: number): void => {
    Object.defineProperty(window, 'innerWidth', { value: largura, configurable: true, writable: true })
    fireEvent(window, new Event('resize'))
  }
  afterEach(() => redimensionarJanela(larguraOriginal))

  it('mantém 420px para o centro ao reabrir a lateral ou encolher a janela', () => {
    redimensionarJanela(1360)
    const { container } = render(<App />)
    const largura = (): string => container.querySelector<HTMLElement>('aside.previa-lateral')!.style.width
    const lateral = screen.getByRole('button', { name: 'Alternar barra lateral' })
    fireEvent.click(lateral)
    const divisoria = screen.getByRole('separator', { name: 'Largura da prévia' })
    for (let i = 0; i < 30; i++) fireEvent.keyDown(divisoria, { key: 'ArrowLeft' })
    expect(largura()).toBe('935px') // 1360 - 420 - 5
    fireEvent.click(lateral)
    expect(largura()).toBe('700px') // menos os 235 da lateral
    redimensionarJanela(1130)
    expect(largura()).toBe('470px')
  })

  it('agrupa eventos próximos num só diff e limpa a contagem quando o Git some', async () => {
    const user = userEvent.setup()
    projeto.info.mockResolvedValue({ pasta: 'C:\\p', ehGit: true, ramo: 'main' })
    projeto.diff.mockResolvedValue({ arquivos: ['a.ts', 'b.ts'], texto: '', vazio: false, truncado: false })
    render(<App />)
    await screen.findByRole('button', { name: '2 alterações' })
    const antes = projeto.diff.mock.calls.length
    for (let i = 0; i < 3; i++) emitirChamada({ tarefa: 'T', emAndamento: false })
    await new Promise((r) => setTimeout(r, 600))
    expect(projeto.diff).toHaveBeenCalledTimes(antes + 1)

    projeto.info.mockResolvedValue({ pasta: 'C:\\p', ehGit: false })
    await user.click(screen.getByRole('button', { name: '2 alterações' }))
    expect(await screen.findByText('sem Git')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '2 alterações' })).toBeNull()
  })
})

describe('App: rascunho, atalhos e barra de status', () => {
  it('sugestões preenchem o rascunho sem enviar e sem apagar o que já foi escrito', async () => {
    const user = userEvent.setup()
    render(<App />)
    const campo = (await screen.findByPlaceholderText(/Descreva uma tarefa/)) as HTMLTextAreaElement
    await user.click(screen.getByRole('button', { name: 'Corrigir bug' }))
    expect(campo.value).toBe('Corrija este bug: ')
    expect(document.activeElement).toBe(campo)
    await user.click(screen.getByRole('button', { name: 'Explorar projeto' }))
    expect(campo.value).toBe('Corrija este bug:\nExplore este projeto e me explique ')
    expect(chat.enviar).not.toHaveBeenCalled()
  })

  it('atalhos alternam painéis, mas não são interceptados dentro do terminal', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByTestId('terminal')
    const lateral = screen.getByRole('button', { name: 'Alternar barra lateral' })
    const terminal = screen.getByRole('button', { name: 'Alternar terminal' })

    fireEvent.keyDown(screen.getByTestId('terminal'), { key: 'b', ctrlKey: true })
    fireEvent.keyDown(screen.getByTestId('terminal'), { key: 'j', ctrlKey: true })
    expect(lateral.getAttribute('aria-pressed')).toBe('true')
    expect(terminal.getAttribute('aria-pressed')).toBe('false')

    await user.keyboard('{Control>}b{/Control}')
    expect(lateral.getAttribute('aria-pressed')).toBe('false')
    await user.keyboard('{Control>}j{/Control}')
    expect(terminal.getAttribute('aria-pressed')).toBe('true')
    await user.keyboard('{Escape}')
    expect(terminal.getAttribute('aria-pressed')).toBe('false')
  })

  it('mostra ramo, quantidade de mudanças e ausência de Rodada com dados do projeto', async () => {
    projeto.info.mockResolvedValue({ pasta: 'C:\\p', ehGit: true, ramo: 'feature/x' })
    projeto.diff.mockResolvedValue({ arquivos: ['a.ts', 'b.ts'], texto: '', vazio: false, truncado: false })
    render(<App />)
    expect(await screen.findByText('feature/x')).toBeTruthy()
    expect(await screen.findByRole('button', { name: '2 alterações' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sem Rodada' })).toBeTruthy()
  })
})

describe('App com Construtor local', () => {
  beforeEach(() => {
    papeis.obter.mockResolvedValue({
      papeis: { ...PAPEIS_PADRAO, construtor: 'local', modeloLocal: 'org/codigo' }, ocupado: false
    })
    window.cockpit.local = {
      gerar: vi.fn().mockResolvedValue({
        id: '123', caminho: 'index.html', anterior: null, conteudo: '<html><body>Olá</body></html>'
      }),
      aplicar: vi.fn().mockResolvedValue(undefined),
      cancelar: vi.fn().mockResolvedValue(undefined)
    }
  })

  it('mostra a proposta como texto e só grava ao aplicar, sem terminal', async () => {
    const user = userEvent.setup()
    render(<App />)
    const campo = await screen.findByLabelText('Tarefa')
    expect(screen.queryByTestId('terminal')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Alternar terminal' })).toBeNull()
    await user.type(campo, 'faz uma landing page')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))
    expect(window.cockpit.local.gerar).toHaveBeenCalledWith('faz uma landing page', 'index.html')
    expect(await screen.findByText('<html><body>Olá</body></html>')).toBeTruthy()
    expect(window.cockpit.local.aplicar).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Aplicar proposta' }))
    expect(window.cockpit.local.aplicar).toHaveBeenCalledExactlyOnceWith('123')
    expect(await screen.findByText(/Arquivo salvo e conferido/)).toBeTruthy()
    expect(projeto.lerArquivo).toHaveBeenCalledWith('index.html')
    expect(chat.enviar).not.toHaveBeenCalled()
  })

  it('permite descartar e mantém a Tarefa para tentar de novo', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText('Tarefa'), 'crie uma página')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))
    await user.click(await screen.findByRole('button', { name: 'Descartar' }))
    expect(window.cockpit.local.cancelar).toHaveBeenCalledOnce()
    expect(window.cockpit.local.aplicar).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('crie uma página')).toBeTruthy()
  })

  it('reinicia o Construtor local e limpa proposta pendente ao trocar a pasta', async () => {
    const user = userEvent.setup()
    projeto.escolherPasta.mockResolvedValueOnce({ ok: true, pasta: 'C:\\outro' })
    projeto.info.mockResolvedValueOnce({ pasta: 'C:\\p', ehGit: false }).mockResolvedValue({ pasta: 'C:\\outro', ehGit: false })
    render(<App />)
    await user.type(await screen.findByLabelText('Tarefa'), 'crie uma página')
    await user.click(screen.getByRole('button', { name: 'Gerar proposta' }))
    expect(await screen.findByText('<html><body>Olá</body></html>')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Abrir pasta' }))
    await waitFor(() => expect(screen.queryByText('<html><body>Olá</body></html>')).toBeNull())
    expect((screen.getByLabelText('Tarefa') as HTMLTextAreaElement).value).toBe('')
  })
})

describe('App: falhas de terminal e de projeto', () => {
  it('mostra a falha do terminal com a gaveta fechada e permite reabrir e tentar de novo', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByTestId('terminal')
    act(() => {
      emitirEstado({ encerrado: true, codigo: 1, reiniciando: false })
    })

    expect(await screen.findByText(/terminal do Claude Code encerrou \(código 1\)/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(reiniciarTerminal).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Abrir terminal' }))
    // Com a gaveta aberta, a barra do próprio terminal assume e o aviso some.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull())
  })

  it('exibe o motivo quando gitInit falha e ignora duplo clique', async () => {
    const user = userEvent.setup()
    let falhar!: (v: { ok: boolean; motivo?: string }) => void
    projeto.gitInit.mockReturnValue(new Promise((r) => (falhar = r)))
    render(<App />)

    const botao = await screen.findByRole('button', { name: 'Inicializar Git' })
    await user.dblClick(botao)
    expect(projeto.gitInit).toHaveBeenCalledTimes(1)
    falhar({ ok: false, motivo: 'git não encontrado' })
    expect((await screen.findByRole('alert')).textContent).toContain('git não encontrado')
  })

  it('trata rejeição de gitInit e de escolherPasta', async () => {
    const user = userEvent.setup()
    projeto.gitInit.mockRejectedValue(new Error('ipc caiu'))
    projeto.escolherPasta.mockRejectedValue(new Error('dialogo falhou'))
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Inicializar Git' }))
    expect((await screen.findByRole('alert')).textContent).toContain('ipc caiu')
    await user.click(screen.getByRole('button', { name: 'Abrir pasta' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('dialogo falhou'))
  })

  it('cancelar o seletor de pasta é silencioso; falha real mostra o motivo', async () => {
    const user = userEvent.setup()
    projeto.escolherPasta.mockResolvedValueOnce({ ok: false, cancelado: true })
    projeto.escolherPasta.mockResolvedValueOnce({ ok: false, motivo: 'pasta inacessível' })
    render(<App />)

    await user.click(await screen.findByRole('button', { name: 'Abrir pasta' }))
    await waitFor(() => expect(projeto.escolherPasta).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Abrir pasta' }))
    expect((await screen.findByRole('alert')).textContent).toContain('pasta inacessível')
  })

  it('mostra falha ao escolher sessão (rejeição ou motivo) e não duplica o envio', async () => {
    const user = userEvent.setup()
    let rejeitar!: (e: Error) => void
    chat.escolherSessao.mockReturnValue(new Promise((_, r) => (rejeitar = r)))
    render(<App />)

    const botao = await screen.findByRole('button', { name: /sessao-a/ })
    await user.dblClick(botao)
    expect(chat.escolherSessao).toHaveBeenCalledTimes(1)
    rejeitar(new Error('sessão sumiu'))
    expect((await screen.findByRole('alert')).textContent).toContain('sessão sumiu')
  })
})
