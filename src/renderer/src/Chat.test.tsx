// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ItemChat } from '../../shared/chat'
import { Chat } from './Chat'

const markdown = vi.hoisted(() => vi.fn(({ children }: { children: string }) => <p>{children}</p>))
vi.mock('react-markdown', () => ({ default: markdown }))

afterEach(cleanup)

it('uma mensagem nova não refaz o Markdown das anteriores', () => {
  const itens: ItemChat[] = [
    { tipo: 'texto', id: 'a', texto: 'um' },
    { tipo: 'texto', id: 'b', texto: 'dois' }
  ]
  const { rerender, container } = render(<Chat itens={itens} />)
  markdown.mockClear()
  rerender(<Chat itens={[...itens, { tipo: 'texto', id: 'c', texto: 'três' }]} />)
  expect(markdown.mock.calls.map(([p]) => p.children)).toEqual(['três'])
  expect(container.textContent).toBe('umdoistrês')
})
