// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIMITE_QUEBRA, LINHAS_POR_PAGINA, lerDiff, VisorDiff } from './CodigoInspecao'
import { MAX_MARCAS, MAX_MARCAS_ATUAL, MAX_TERMO, VisorArquivo } from './VisorArquivo'

afterEach(cleanup)

const DIFF = [
  '### Alterações locais não preparadas',
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -10,3 +10,3 @@ function f() {',
  ' const x = 1',
  '--- comentário removido',
  '+++i',
  ' fim',
  '',
  '### Arquivos novos não rastreados',
  'diff --git a/.env b/.env',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/.env',
  '[conteúdo omitido: arquivo sensível]',
  '',
  '[... diff truncado em 256 KiB ...]'
].join('\n')

describe('lerDiff', () => {
  it('numera as linhas antigas e novas, conta só o que está no hunk e preserva omissões', () => {
    const { arquivos } = lerDiff(DIFF)
    const [a, env] = arquivos
    expect(a?.caminho).toBe('src/a.ts')
    expect([a?.adicionadas, a?.removidas]).toEqual([1, 1])
    expect(a?.linhas.slice(1)).toEqual([
      { tipo: 'ctx', texto: 'const x = 1', antigo: 10, novo: 10 },
      { tipo: 'del', texto: '-- comentário removido', antigo: 11 },
      { tipo: 'add', texto: '++i', novo: 11 },
      { tipo: 'ctx', texto: 'fim', antigo: 12, novo: 12 }
    ])
    expect(env?.situacao).toBe('novo')
    expect(env?.linhas.map((l) => l.texto)).toEqual([
      '[conteúdo omitido: arquivo sensível]',
      '[... diff truncado em 256 KiB ...]'
    ])
  })
})

describe('VisorDiff', () => {
  it('recolhe arquivo e alterna para o diff bruto', async () => {
    const user = userEvent.setup()
    const { container } = render(<VisorDiff texto={DIFF} lido={lerDiff(DIFF)} />)
    const cabeca = screen.getByRole('button', { name: /a\.ts/ })
    await user.click(cabeca)
    expect(cabeca.getAttribute('aria-expanded')).toBe('false')
    await user.click(screen.getByRole('button', { name: 'Diff bruto' }))
    expect(container.querySelector('pre')?.textContent).toBe(DIFF)
  })

  it('mostra o texto cru quando o formato não é reconhecido', () => {
    const { container } = render(<VisorDiff texto="+solto" lido={lerDiff('+solto')} />)
    expect(container.querySelector('pre')?.textContent).toBe('+solto')
  })

  it('limita as linhas no DOM e oferece o restante', () => {
    const n = LINHAS_POR_PAGINA + 50
    const texto = `diff --git a/g.txt b/g.txt\n@@ -0,0 +1,${n} @@\n${'+x\n'.repeat(n)}`
    const { container } = render(<VisorDiff texto={texto} lido={lerDiff(texto)} />)
    expect(container.querySelectorAll('.ins-linha').length).toBe(LINHAS_POR_PAGINA)
    expect(screen.getByRole('button', { name: /Mostrar mais linhas/ })).toBeTruthy()
  })
})

describe('VisorArquivo', () => {
  it('busca além da primeira página, navega e não interpreta HTML', () => {
    // fireEvent e consultas por texto: getByRole é lento demais num DOM deste tamanho.
    const linhas = Array.from({ length: LINHAS_POR_PAGINA + 10 }, (_, i) => `// linha ${i + 1}`)
    linhas[0] = 'const h = "<img src=x>" // Alvo'
    linhas[LINHAS_POR_PAGINA + 4] = '// alvo'
    const { container } = render(
      <VisorArquivo arquivo={{ caminho: 'src/g.ts', conteudo: linhas.join('\n'), truncado: true, binario: false }} />
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('primeiros 512 KiB')).toBeTruthy()
    expect(container.querySelectorAll('.ins-linha').length).toBe(LINHAS_POR_PAGINA)

    fireEvent.change(screen.getByLabelText('Buscar no arquivo'), { target: { value: 'alvo' } })
    expect(screen.getByText('1/2 linhas')).toBeTruthy()
    fireEvent.click(screen.getByText('Próximo'))
    expect(container.querySelector('.ins-atual .ins-num')?.textContent).toBe(String(LINHAS_POR_PAGINA + 5))
  })

  it('uso extremo: linha de 512 KiB e termo colado não explodem o DOM', () => {
    const conteudo = 'a'.repeat(512 * 1024)
    const { container } = render(
      <VisorArquivo arquivo={{ caminho: 'min.js', conteudo, truncado: false, binario: false }} />
    )
    const campo = screen.getByLabelText<HTMLInputElement>('Buscar no arquivo')

    fireEvent.change(campo, { target: { value: 'a' } })
    expect(container.querySelectorAll('mark').length).toBe(MAX_MARCAS_ATUAL)
    expect(container.querySelector('.ins-atual code')?.textContent).toBe(conteudo)
    expect(screen.getByText('1/1 linha')).toBeTruthy()

    fireEvent.change(campo, { target: { value: 'a'.repeat(100_000) } })
    expect(campo.value.length).toBe(MAX_TERMO)
    expect(container.querySelectorAll('mark').length).toBe(MAX_MARCAS_ATUAL)
  })

  it('limita os destaques somados da página sem perder a marcação da linha atual', () => {
    const conteudo = Array.from({ length: 30 }, () => 'a'.repeat(100)).join('\n')
    const { container } = render(
      <VisorArquivo arquivo={{ caminho: 'a.txt', conteudo, truncado: false, binario: false }} />
    )
    fireEvent.change(screen.getByLabelText('Buscar no arquivo'), { target: { value: 'a' } })
    fireEvent.click(screen.getByText('Anterior'))
    expect(container.querySelectorAll('mark').length).toBe(MAX_MARCAS + MAX_MARCAS_ATUAL)
    expect(container.querySelectorAll('.ins-atual mark').length).toBe(MAX_MARCAS_ATUAL)
  })

  it('só rola ao navegar na busca e volta ao topo ao trocar de página', () => {
    const rolar = vi.fn()
    Element.prototype.scrollIntoView = rolar
    const arquivo = {
      caminho: 'g.txt',
      conteudo: 'alvo\n'.repeat(LINHAS_POR_PAGINA + 1),
      truncado: false,
      binario: false
    }
    const { rerender } = render(<VisorArquivo arquivo={arquivo} />)
    fireEvent.change(screen.getByLabelText('Buscar no arquivo'), { target: { value: 'alvo' } })
    expect(rolar).toHaveBeenCalledTimes(1)
    rerender(<VisorArquivo arquivo={{ ...arquivo }} />)
    expect(rolar).toHaveBeenCalledTimes(1)

    const codigo = screen.getByLabelText('Conteúdo do arquivo')
    codigo.scrollTop = 500
    fireEvent.click(screen.getByText('Próxima página'))
    expect(codigo.scrollTop).toBe(0)
    expect(rolar).toHaveBeenCalledTimes(1)
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('Quebrar linhas vem ativo, alterna e poupa linhas enormes, no arquivo e no Diff', () => {
    const longa = 'x'.repeat(LIMITE_QUEBRA + 1)
    const diff = `diff --git a/a.js b/a.js\n@@ -0,0 +1,2 @@\n+  curta\n+${longa}`
    for (const visor of [
      <VisorArquivo arquivo={{ caminho: 'a.js', conteudo: `  curta\n${longa}`, truncado: false, binario: false }} />,
      <VisorDiff texto={diff} lido={lerDiff(diff)} />
    ]) {
      const { container, unmount } = render(visor)
      const botao = screen.getByText('Quebrar linhas')
      const quebradas = () => [...container.querySelectorAll('code.ins-quebrada')].map((c) => c.textContent)
      expect(botao.getAttribute('aria-pressed')).toBe('true')
      expect(quebradas()).toContain('  curta')
      expect(quebradas()).not.toContain(longa)
      fireEvent.click(botao)
      expect(botao.getAttribute('aria-pressed')).toBe('false')
      expect(quebradas()).toEqual([])
      unmount()
    }
  })

  it('indica arquivo binário', () => {
    render(<VisorArquivo arquivo={{ caminho: 'logo.png', conteudo: '', truncado: false, binario: true }} />)
    expect(screen.getByText('Arquivo binário não pode ser exibido como texto.')).toBeTruthy()
  })
})
