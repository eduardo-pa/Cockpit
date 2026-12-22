import { useState, type ReactNode } from 'react'
import { Icone } from './Identidade'

/** Teto de linhas no DOM; acima disso o conteúdo é paginado. */
export const LINHAS_POR_PAGINA = 2000
const LIMITE_REALCE = 200_000
/** Linhas maiores que isto ficam sem quebra: o layout delas trava o renderer. */
export const LIMITE_QUEBRA = 2000

export function BotaoQuebra({ ativa, aoAlternar }: { ativa: boolean; aoAlternar: () => void }) {
  return (
    <button className="ins-botao" aria-pressed={ativa} onClick={aoAlternar}>
      Quebrar linhas
    </button>
  )
}

const EXTENSOES_REALCE = /\.(?:[cm]?[jt]sx?|jsonc?|json5)$/i
export const EXTENSOES_CODIGO = /\.(?:[cm]?[jt]sx?|jsonc?|json5|css|html|md|ya?ml|toml|py|ps1|sh)$/i

const TOKENS =
  /(\/\/.*$|\/\*.*?(?:\*\/|$)|^\s*\*(?:\s.*|\/.*)?$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|false|finally|for|from|function|if|implements|import|in|instanceof|interface|let|new|null|of|private|public|readonly|return|static|super|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield)\b|\b(\d[\d_]*(?:\.\d+)?)\b/g

// shortcut: realce linha a linha (sem estado de comentário/template multilinha); trocar por um tokenizador se isso incomodar.
export function realcar(linha: string, caminho: string): ReactNode {
  if (!EXTENSOES_REALCE.test(caminho) || linha.length > 2000) return linha
  const partes: ReactNode[] = []
  let fim = 0
  for (const m of linha.matchAll(TOKENS)) {
    const texto = m[0]
    const [, comentario, cadeia, palavra] = m
    const chave = cadeia && /^\s*:/.test(linha.slice(m.index + texto.length))
    const classe = comentario ? 'tk-com' : chave ? 'tk-chave' : cadeia ? 'tk-str' : palavra ? 'tk-kw' : 'tk-num'
    partes.push(linha.slice(fim, m.index), <span key={m.index} className={classe}>{texto}</span>)
    fim = m.index + texto.length
  }
  partes.push(linha.slice(fim))
  return partes
}

export interface LinhaDiff {
  tipo: 'hunk' | 'add' | 'del' | 'ctx' | 'nota'
  texto: string
  antigo?: number
  novo?: number
}

export interface ArquivoDiff {
  secao?: string
  caminho: string
  linhas: LinhaDiff[]
  adicionadas: number
  removidas: number
  situacao?: 'novo' | 'removido'
}

export interface DiffLido {
  arquivos: ArquivoDiff[]
  /** Linhas que não pertencem a nenhum arquivo (ex.: aviso de truncamento). */
  notas: string[]
}

export function lerDiff(texto: string): DiffLido {
  const arquivos: ArquivoDiff[] = []
  const notas: string[] = []
  let secao: string | undefined
  let atual: ArquivoDiff | undefined
  let antigo = 0
  let novo = 0
  let restaAntigo = 0
  let restaNovo = 0
  let noCabecalho = false

  for (const linha of texto.split('\n')) {
    const marca = linha[0]
    if (atual && (restaAntigo > 0 || restaNovo > 0) && (marca === ' ' || marca === '+' || marca === '-' || marca === '\\')) {
      const corpo = linha.slice(1)
      if (marca === '+') {
        atual.linhas.push({ tipo: 'add', texto: corpo, novo: novo++ })
        atual.adicionadas++
        restaNovo--
      } else if (marca === '-') {
        atual.linhas.push({ tipo: 'del', texto: corpo, antigo: antigo++ })
        atual.removidas++
        restaAntigo--
      } else if (marca === ' ') {
        atual.linhas.push({ tipo: 'ctx', texto: corpo, antigo: antigo++, novo: novo++ })
        restaAntigo--
        restaNovo--
      } else {
        atual.linhas.push({ tipo: 'nota', texto: linha })
      }
      continue
    }
    restaAntigo = restaNovo = 0

    if (linha.startsWith('diff --git ')) {
      const resto = linha.slice('diff --git '.length)
      const caminho = (/^a\/(.*) b\/\1$/.exec(resto) ?? /^"?a\/.*?"? "?b\/(.*?)"?$/.exec(resto))?.[1] ?? resto
      atual = { secao, caminho, linhas: [], adicionadas: 0, removidas: 0 }
      arquivos.push(atual)
      noCabecalho = true
    } else if (linha.startsWith('### ')) {
      secao = linha.slice(4)
      atual = undefined
    } else if (!atual) {
      if (linha) notas.push(linha)
    } else {
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(linha)
      if (hunk) {
        noCabecalho = false
        antigo = Number(hunk[1])
        restaAntigo = Number(hunk[2] ?? 1)
        novo = Number(hunk[3])
        restaNovo = Number(hunk[4] ?? 1)
        atual.linhas.push({ tipo: 'hunk', texto: linha })
      } else if (noCabecalho && /^new file mode /.test(linha)) {
        atual.situacao = 'novo'
      } else if (noCabecalho && /^deleted file mode /.test(linha)) {
        atual.situacao = 'removido'
      } else if (linha && !(noCabecalho && /^(index |--- |\+\+\+ )/.test(linha))) {
        // "\ No newline" depois do fim do hunk e avisos de omissão/truncamento ficam visíveis.
        atual.linhas.push({ tipo: 'nota', texto: linha })
      }
    }
  }
  return { arquivos, notas }
}

export function Estatisticas({ adicionadas, removidas }: { adicionadas: number; removidas: number }) {
  return (
    <span className="ins-stats">
      <span className="ins-mais">+{adicionadas}</span> <span className="ins-menos">−{removidas}</span>
    </span>
  )
}

interface PropsCartao {
  arquivo: ArquivoDiff
  limite: number
  realce: boolean
  quebra: boolean
}

function CartaoArquivo({ arquivo, limite, realce, quebra }: PropsCartao) {
  const [aberto, setAberto] = useState(true)
  const barra = arquivo.caminho.lastIndexOf('/')

  return (
    <section className="ins-arquivo">
      <button className="ins-arquivo-cabeca" aria-expanded={aberto} onClick={() => setAberto(!aberto)} title={arquivo.caminho}>
        <Icone nome={aberto ? 'chevronBaixo' : 'chevronDireita'} tamanho={13} />
        <Icone nome={EXTENSOES_CODIGO.test(arquivo.caminho) ? 'codigo' : 'arquivo'} tamanho={14} className="ins-tipo" />
        <span className="ins-nome">
          {arquivo.caminho.slice(barra + 1)}
          {barra > 0 && <small>{arquivo.caminho.slice(0, barra)}</small>}
        </span>
        {arquivo.situacao && <span className="ins-selo">{arquivo.situacao}</span>}
        <Estatisticas adicionadas={arquivo.adicionadas} removidas={arquivo.removidas} />
      </button>
      {aberto && limite > 0 && (
        <div className="ins-rolagem">
          <div className="ins-linhas">
            {arquivo.linhas.slice(0, limite).map((l, i) => (
              <div key={i} className={`ins-linha ins-${l.tipo}`}>
                <span className="ins-num">{l.antigo}</span>
                <span className="ins-num">{l.novo}</span>
                <span className="ins-sinal">{l.tipo === 'add' ? '+' : l.tipo === 'del' ? '−' : ''}</span>
                <code className={quebra && l.texto.length <= LIMITE_QUEBRA ? 'ins-quebrada' : undefined}>{l.tipo === 'hunk' || l.tipo === 'nota' || !realce ? l.texto : realcar(l.texto, arquivo.caminho)}</code>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function VisorDiff({ texto, lido }: { texto: string; lido: DiffLido }) {
  const [bruto, setBruto] = useState(false)
  const [limite, setLimite] = useState(LINHAS_POR_PAGINA)

  const [quebra, setQuebra] = useState(true)

  const reconhecido = lido.arquivos.length > 0
  // O diff bruto é um único nó de texto: basta uma linha enorme para ele ficar sem quebra.
  const quebraBruto = quebra && texto.split('\n').every((l) => l.length <= LIMITE_QUEBRA)
  const total = lido.arquivos.reduce((soma, a) => soma + a.linhas.length, 0)
  const realce = texto.length <= LIMITE_REALCE
  let usadas = 0

  return (
    <>
      <div className="ins-acoes">
        <BotaoQuebra ativa={quebra} aoAlternar={() => setQuebra(!quebra)} />
        {reconhecido && (
          <button className="ins-botao" aria-pressed={bruto} onClick={() => setBruto(!bruto)}>
            Diff bruto
          </button>
        )}
      </div>
      {bruto || !reconhecido ? (
        <pre className={`ins-bruto${quebraBruto ? ' ins-quebrada' : ''}`}>{texto}</pre>
      ) : (
        <>
          {lido.arquivos.map((a, i) => {
            const resta = Math.max(0, limite - usadas)
            usadas += a.linhas.length
            // Sem orçamento, o cabeçalho continua listado; as linhas vêm com "Mostrar mais".
            return (
              <div key={`${a.secao}-${a.caminho}-${i}`}>
                {a.secao && a.secao !== lido.arquivos[i - 1]?.secao && <h4 className="ins-secao">{a.secao}</h4>}
                <CartaoArquivo arquivo={a} limite={resta} realce={realce} quebra={quebra} />
              </div>
            )
          })}
          {total > limite && (
            <button className="ins-botao" onClick={() => setLimite(limite + LINHAS_POR_PAGINA)}>
              Mostrar mais linhas ({total - limite} ocultas)
            </button>
          )}
          {lido.notas.map((n, i) => (
            <p key={i} className="ins-aviso">{n}</p>
          ))}
        </>
      )}
    </>
  )
}
