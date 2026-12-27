import { memo, useLayoutEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ItemChat } from '../../shared/chat'
import { Icone, SimboloAgente } from './Identidade'

type Ferramenta = Extract<ItemChat, { tipo: 'ferramenta' }>

const segundos = (ms?: number): string => (ms === undefined ? '' : `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}s`)

/** Uma linha que resume a chamada: comando, arquivo, padrão ou descrição. */
function resumoDaEntrada(entrada: unknown): string {
  if (typeof entrada !== 'object' || entrada === null) return ''
  const e = entrada as Record<string, unknown>
  for (const chave of ['description', 'command', 'file_path', 'pattern', 'url', 'query', 'prompt']) {
    if (typeof e[chave] === 'string') return (e[chave] as string).split('\n')[0]!
  }
  return ''
}

const LIMITE_RESULTADO = 4000

function CartaoFerramenta({ item }: { item: Ferramenta }): React.JSX.Element {
  const [aberto, setAberto] = useState(false)
  const estado = !item.resultado ? 'executando' : item.resultado.erro ? 'erro' : 'ok'
  const resultado = item.resultado?.texto ?? ''

  return (
    <div className={`cartao ${estado}`}>
      <button className="cartao-cabeca" onClick={() => setAberto((a) => !a)}>
        <span className="cartao-status" aria-label={estado} />
        <span className="cartao-nome">{item.nome}</span>
        <span className="cartao-resumo">{resumoDaEntrada(item.entrada)}</span>
        <span className="cartao-seta">
          <Icone nome={aberto ? 'chevronBaixo' : 'chevronDireita'} tamanho={12} />
        </span>
      </button>
      {aberto && (
        <div className="cartao-corpo">
          <div className="rotulo">Entrada</div>
          <pre>{JSON.stringify(item.entrada, null, 2)}</pre>
          {item.resultado && (
            <>
              <div className="rotulo">Resultado</div>
              <pre>
                {resultado.slice(0, LIMITE_RESULTADO)}
                {resultado.length > LIMITE_RESULTADO && `\n… (+${resultado.length - LIMITE_RESULTADO} caracteres)`}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// Os itens antigos mantêm a identidade: sem `memo`, cada linha nova refaria o Markdown da conversa inteira.
const Item = memo(function Item({ item }: { item: ItemChat }): React.JSX.Element {
  switch (item.tipo) {
    case 'humano':
      return <div className="msg humano">{item.texto}</div>
    case 'texto':
      return (
        <div className="msg claude">
          <SimboloAgente agente="claude" tamanho={15} />
          <div className="md">
            <Markdown remarkPlugins={[remarkGfm]}>{item.texto}</Markdown>
          </div>
        </div>
      )
    case 'raciocinio':
      return <div className="raciocinio">Pensou{item.duracaoMs ? ` por ${segundos(item.duracaoMs)}` : ''}</div>
    case 'ferramenta':
      return <CartaoFerramenta item={item} />
    case 'fim-resposta':
      return <div className="fim-resposta">{item.duracaoMs ? `concluído em ${segundos(item.duracaoMs)}` : 'concluído'}</div>
  }
})

export function Chat({ itens, vazio }: { itens: ItemChat[]; vazio?: React.ReactNode }): React.JSX.Element {
  const rolagem = useRef<HTMLDivElement>(null)
  const grudadoNoFim = useRef(true)

  // Só acompanha o fim se o humano já estava lá; não puxa quem rolou para ler.
  useLayoutEffect(() => {
    const el = rolagem.current
    if (el && grudadoNoFim.current) el.scrollTop = el.scrollHeight
  }, [itens])

  return (
    <div
      className="chat"
      ref={rolagem}
      onScroll={(e) => {
        const el = e.currentTarget
        grudadoNoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      <div className="chat-coluna">
        {itens.length === 0 && vazio}
        {itens.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </div>
    </div>
  )
}
