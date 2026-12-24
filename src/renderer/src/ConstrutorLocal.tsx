import { useMemo, useRef, useState } from 'react'
import { gerarDiffUnificado } from '../../domain/diff-texto'
import type { PropostaLocal } from '../../domain/construtor-local'
import { lerDiff, VisorDiff } from './CodigoInspecao'
import { Icone } from './Identidade'

interface Props {
  selecionado?: string
  ocupado: boolean
  aoAplicar: (caminho: string) => void
}

function mensagem(erro: unknown): string {
  if (!(erro instanceof Error)) return 'Falha no Construtor local.'
  return erro.message.replace(/^Error invoking remote method 'local:[^']+': (?:Error: )?/, '')
}

export function ConstrutorLocal({ selecionado, ocupado, aoAplicar }: Props): React.JSX.Element {
  const [tarefa, setTarefa] = useState('')
  const [caminho, setCaminho] = useState('index.html')
  const [proposta, setProposta] = useState<PropostaLocal>()
  const [modoVisualizacao, setModoVisualizacao] = useState<'diff' | 'completo'>('diff')
  const [operacao, setOperacao] = useState<'gerando' | 'aplicando' | 'cancelando'>()
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const geracao = useRef(0)
  const bloqueado = !!operacao || !!proposta

  const diffCalculado = useMemo(() => {
    if (!proposta || proposta.anterior === null) return undefined
    const texto = gerarDiffUnificado(proposta.caminho, proposta.anterior, proposta.conteudo)
    if (!texto) return undefined
    return { texto, lido: lerDiff(texto) }
  }, [proposta])

  async function gerar(): Promise<void> {
    const atual = ++geracao.current
    setOperacao('gerando')
    setErro('')
    setAviso('')
    try {
      const nova = await window.cockpit.local.gerar(tarefa.trim(), caminho)
      if (atual === geracao.current) {
        setModoVisualizacao('diff')
        setProposta(nova)
      }
    } catch (e) {
      if (atual === geracao.current) setErro(mensagem(e))
    } finally {
      if (atual === geracao.current) setOperacao(undefined)
    }
  }

  async function cancelar(): Promise<void> {
    geracao.current++
    setOperacao('cancelando')
    setErro('')
    try {
      await window.cockpit.local.cancelar()
      setAviso(proposta ? 'Proposta descartada.' : 'Geração cancelada.')
      setProposta(undefined)
    } catch (e) {
      setErro(mensagem(e))
    } finally {
      setOperacao(undefined)
    }
  }

  async function aplicar(): Promise<void> {
    if (!proposta) return
    setOperacao('aplicando')
    setErro('')
    try {
      await window.cockpit.local.aplicar(proposta.id)
      setAviso('Arquivo salvo e conferido em ' + proposta.caminho + '.')
      setProposta(undefined)
      setTarefa('')
      aoAplicar(proposta.caminho)
    } catch (e) {
      setErro(mensagem(e))
    } finally {
      setOperacao(undefined)
    }
  }

  const mostrandoDiff = proposta?.anterior !== null && !!diffCalculado && modoVisualizacao === 'diff'

  return (
    <main className="construtor-local">
      <div className="local-corpo">
        {!proposta ? (
          <>
            <h1>O que vamos construir?</h1>
            <p>O LM Studio recebe sua Tarefa e o conteúdo do arquivo escolhido, se ele já existir.
              Você confere a proposta antes de salvar.</p>
            <label>
              Arquivo no projeto
              <input className="mono" value={caminho} maxLength={240} disabled={bloqueado}
                onChange={(e) => setCaminho(e.target.value)} placeholder="src/soma.js" />
            </label>
            {selecionado && selecionado !== caminho && (
              <button className="btn-link local-selecao" disabled={bloqueado} onClick={() => setCaminho(selecionado)}>
                <Icone nome="arquivo" tamanho={13} /> Usar {selecionado}
              </button>
            )}
            <label>
              Tarefa
              <textarea rows={5} value={tarefa} maxLength={2000} disabled={bloqueado}
                onChange={(e) => setTarefa(e.target.value)}
                placeholder="Crie uma landing page para uma cafeteria com cardápio e horário de funcionamento." />
            </label>
            <div className="local-acoes">
              {operacao ? (
                <>
                  <span role="status">{operacao === 'gerando' ? 'Gerando proposta no LM Studio…' : 'Cancelando…'}</span>
                  <button onClick={() => void cancelar()} disabled={operacao !== 'gerando'}>Cancelar</button>
                </>
              ) : (
                <>
                  <button className="btn-acao" disabled={!tarefa.trim() || !caminho.trim()} onClick={() => void gerar()}>
                    Gerar proposta
                  </button>
                  <span>Um arquivo por vez · Até 10.000 caracteres</span>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <h1>{proposta.anterior === null ? 'Criar' : 'Editar'} <code>{proposta.caminho}</code></h1>
            <p>{tarefa}</p>
            {proposta.anterior !== null && diffCalculado && (
              <div className="local-abas" role="tablist" aria-label="Modo de conferência">
                <button
                  role="tab"
                  className="ins-botao"
                  aria-selected={modoVisualizacao === 'diff'}
                  aria-pressed={modoVisualizacao === 'diff'}
                  onClick={() => setModoVisualizacao('diff')}
                >
                  Diferenças
                </button>
                <button
                  role="tab"
                  className="ins-botao"
                  aria-selected={modoVisualizacao === 'completo'}
                  aria-pressed={modoVisualizacao === 'completo'}
                  onClick={() => setModoVisualizacao('completo')}
                >
                  Arquivo completo
                </button>
              </div>
            )}
            {mostrandoDiff ? (
              <div className="local-diff">
                <VisorDiff texto={diffCalculado.texto} lido={diffCalculado.lido} />
              </div>
            ) : (
              <>
                {proposta.anterior !== null && (
                  <details>
                    <summary>Conteúdo atual</summary>
                    <pre>{proposta.anterior || '(arquivo vazio)'}</pre>
                  </details>
                )}
                <strong>Conteúdo proposto</strong>
                <pre>{proposta.conteudo}</pre>
              </>
            )}
            <div className="local-acoes">
              <button className="btn-acao" disabled={!!operacao || ocupado} onClick={() => void aplicar()}>
                {operacao === 'aplicando' ? 'Salvando…' : 'Aplicar proposta'}
              </button>
              <button disabled={!!operacao} onClick={() => void cancelar()}>Descartar</button>
              <span>{ocupado ? 'Conclua a Rodada antes de aplicar.' : 'Confira o arquivo inteiro antes de aplicar.'}</span>
            </div>
          </>
        )}
        {erro && <div role="alert" className="papeis-erro">{erro}</div>}
        {aviso && <div role="status" className="local-aviso">{aviso}</div>}
      </div>
    </main>
  )
}
