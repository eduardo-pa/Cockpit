import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ConteudoArquivoProjeto } from '../../main/arquivos-projeto'
import { BotaoQuebra, LIMITE_QUEBRA, LINHAS_POR_PAGINA, realcar } from './CodigoInspecao'
import { Icone } from './Identidade'

export const MAX_TERMO = 256
/** Destaques por página; a linha atual tem cota própria para nunca ficar sem. */
export const MAX_MARCAS = 500
export const MAX_MARCAS_ATUAL = 50

// matchAll é preguiçoso: para no limite e o resto da linha segue como um único texto.
function marcar(linha: string, termo: string, limite: number): { partes: ReactNode[]; usadas: number } {
  const partes: ReactNode[] = []
  let fim = 0
  let usadas = 0
  for (const m of linha.matchAll(new RegExp(termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'))) {
    if (usadas >= limite) break
    partes.push(linha.slice(fim, m.index), <mark key={m.index}>{m[0]}</mark>)
    fim = m.index + m[0].length
    usadas++
  }
  partes.push(linha.slice(fim))
  return { partes, usadas }
}

export function VisorArquivo({ arquivo }: { arquivo: ConteudoArquivoProjeto }) {
  const [termo, setTermo] = useState('')
  const [indice, setIndice] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [quebra, setQuebra] = useState(true)
  const [copia, setCopia] = useState<'ok' | 'falhou' | undefined>()

  const linhas = useMemo(() => {
    const todas = arquivo.conteudo.split(/\r?\n/)
    if (todas.length > 1 && todas.at(-1) === '') todas.pop()
    return todas
  }, [arquivo.conteudo])

  const achadas = useMemo(() => {
    const alvo = termo.toLowerCase()
    if (!alvo) return []
    return linhas.flatMap((l, i) => (l.toLowerCase().includes(alvo) ? [i] : []))
  }, [linhas, termo])

  const atual = achadas[indice]
  const paginas = Math.ceil(linhas.length / LINHAS_POR_PAGINA)
  const inicio = pagina * LINHAS_POR_PAGINA
  const visiveis = linhas.slice(inicio, inicio + LINHAS_POR_PAGINA)
  const realce = visiveis.reduce((soma, l) => soma + l.length, 0) <= 200_000

  const codigoRef = useRef<HTMLDivElement>(null)
  const atualRef = useRef<HTMLDivElement>(null)
  // Só a navegação da busca rola a tela; rerenders alheios (streaming do chat) não.
  const [salto, setSalto] = useState(0)
  useEffect(() => {
    const linha = atualRef.current
    ;(linha?.querySelector('mark') ?? linha)?.scrollIntoView?.({ block: 'center', inline: 'nearest' })
  }, [salto])

  let marcasRestantes = MAX_MARCAS

  const mudarPagina = (nova: number): void => {
    setPagina(nova)
    if (codigoRef.current) codigoRef.current.scrollTop = 0
  }

  const irPara = (novo: number, lista = achadas): void => {
    setSalto((s) => s + 1)
    setIndice(novo)
    const linha = lista[novo]
    if (linha !== undefined) setPagina(Math.floor(linha / LINHAS_POR_PAGINA))
  }
  const passo = (delta: number): void => {
    if (achadas.length) irPara((indice + delta + achadas.length) % achadas.length)
  }

  const buscar = (digitado: string): void => {
    const valor = digitado.slice(0, MAX_TERMO)
    setTermo(valor)
    const alvo = valor.toLowerCase()
    const primeira = alvo ? linhas.findIndex((l) => l.toLowerCase().includes(alvo)) : -1
    irPara(0, primeira < 0 ? [] : [primeira])
  }

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(arquivo.caminho)
      setCopia('ok')
    } catch {
      setCopia('falhou')
    }
  }

  const partes = arquivo.caminho.split('/')

  return (
    <div className="ins-visor">
      <div className="ins-barra">
        <span className="ins-migalhas" title={arquivo.caminho}>
          {partes.map((p, i) => (
            <span key={i}>
              {i > 0 && <Icone nome="chevronDireita" tamanho={11} />}
              {p}
            </span>
          ))}
        </span>
        <button className="ins-icone" aria-label="Copiar caminho" title="Copiar caminho" onClick={() => void copiar()}>
          <Icone nome={copia === 'ok' ? 'check' : copia === 'falhou' ? 'alerta' : 'copiar'} tamanho={14} />
        </button>
        <span className="ins-selo">somente leitura</span>
        {arquivo.truncado && <span className="ins-selo ins-selo-aviso">primeiros 512 KiB</span>}
        {!arquivo.binario && (
          <span className="ins-fim">
            <BotaoQuebra ativa={quebra} aoAlternar={() => setQuebra(!quebra)} />
          </span>
        )}
        <span className="ins-so-leitor" role="status">
          {copia === 'ok' ? 'Caminho copiado.' : copia === 'falhou' ? 'Não foi possível copiar.' : ''}
        </span>
      </div>

      {arquivo.binario ? (
        <div className="ins-vazio">
          <Icone nome="arquivo" tamanho={28} />
          <p>Arquivo binário não pode ser exibido como texto.</p>
        </div>
      ) : (
        <>
          <div className="ins-busca" role="search">
            <input
              type="search"
              aria-label="Buscar no arquivo"
              placeholder="Buscar no arquivo"
              value={termo}
              maxLength={MAX_TERMO}
              title={`Até ${MAX_TERMO} caracteres`}
              onChange={(e) => buscar(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                passo(e.shiftKey ? -1 : 1)
              }}
            />
            <span aria-live="polite">
              {termo
                ? achadas.length
                  ? `${indice + 1}/${achadas.length} ${achadas.length === 1 ? 'linha' : 'linhas'}`
                  : 'sem resultados'
                : ''}
            </span>
            <button className="ins-botao" disabled={!achadas.length} onClick={() => passo(-1)}>
              Anterior
            </button>
            <button className="ins-botao" disabled={!achadas.length} onClick={() => passo(1)}>
              Próximo
            </button>
          </div>

          <div ref={codigoRef} className="ins-rolagem ins-codigo" tabIndex={0} aria-label="Conteúdo do arquivo">
            <div className="ins-linhas">
              {visiveis.map((l, i) => {
                const n = inicio + i
                const achada = termo !== '' && l.toLowerCase().includes(termo.toLowerCase())
                let marcada: ReactNode[] | undefined
                if (achada) {
                  const limite = n === atual ? MAX_MARCAS_ATUAL : marcasRestantes
                  const { partes, usadas } = marcar(l, termo, limite)
                  if (n !== atual) marcasRestantes -= usadas
                  if (usadas) marcada = partes
                }
                return (
                  <div
                    key={n}
                    className={`ins-linha${achada ? ' ins-achada' : ''}${n === atual ? ' ins-atual' : ''}`}
                    ref={n === atual ? atualRef : undefined}
                  >
                    <span className="ins-num">{n + 1}</span>
                    <code className={quebra && l.length <= LIMITE_QUEBRA ? 'ins-quebrada' : undefined}>{marcada ?? (realce ? realcar(l, arquivo.caminho) : l)}</code>
                  </div>
                )
              })}
            </div>
          </div>

          {paginas > 1 && (
            <div className="ins-paginas">
              <button className="ins-botao" disabled={pagina === 0} onClick={() => mudarPagina(pagina - 1)}>
                Página anterior
              </button>
              <span>
                linhas {inicio + 1}–{inicio + visiveis.length} de {linhas.length}
              </span>
              <button className="ins-botao" disabled={pagina >= paginas - 1} onClick={() => mudarPagina(pagina + 1)}>
                Próxima página
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
