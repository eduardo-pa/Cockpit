import { useRef, useState } from 'react'
import { Icone } from './Identidade'

/**
 * Pede uma Rodada de revisão do diff atual do git e mostra o retorno completo para o humano copiar
 * e colar no Construtor. O Cockpit não escreve no terminal (ADR 0002).
 * Recolher só esconde o corpo: o texto digitado e o retorno continuam montados.
 */
export function RevisaoManual({
  aoPedir,
  aberta,
  aoAlternar
}: {
  aoPedir: (titulo: string, resumo: string) => Promise<{ ok: boolean; texto?: string; motivo?: string }>
  aberta: boolean
  aoAlternar: () => void
}): React.JSX.Element {
  const [titulo, setTitulo] = useState('')
  const [resumo, setResumo] = useState('')
  const [pedindo, setPedindo] = useState(false)
  const [texto, setTexto] = useState<string | undefined>()
  const [erro, setErro] = useState<string | undefined>()
  const [copiado, setCopiado] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const pronto = titulo.trim() !== '' && resumo.trim() !== ''

  const pedir = async (): Promise<void> => {
    setPedindo(true)
    setErro(undefined)
    setTexto(undefined)
    setCopiado(false)
    try {
      const res = await aoPedir(titulo.trim(), resumo.trim())
      if (res.ok && res.texto !== undefined) setTexto(res.texto)
      else setErro(res.motivo ?? 'A revisão não retornou resultado.')
    } catch {
      setErro('Falha ao pedir a revisão.')
    } finally {
      setPedindo(false)
    }
  }

  const copiar = async (): Promise<void> => {
    if (texto === undefined) return
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
    } catch {
      area.current?.select()
      setCopiado(document.execCommand('copy'))
    }
  }

  const situacao = pedindo ? ' — em andamento' : texto !== undefined ? ' — retorno disponível' : erro ? ' — com erro' : ''

  return (
    <section className="revisao-manual" aria-label="Revisão manual">
      <button
        className="acao-caixa"
        aria-expanded={aberta}
        aria-label={`Revisão manual do diff atual${situacao}`}
        onClick={aoAlternar}
      >
        <Icone nome="revisao" tamanho={13} />
        Revisão manual{situacao}
      </button>
      <div className="revisao-corpo" hidden={!aberta}>
        <label>
          <span>Título da tarefa</span>
          <input value={titulo} maxLength={200} disabled={pedindo} onChange={(e) => setTitulo(e.target.value)} />
        </label>
        <label>
          <span>Resumo da mudança</span>
          <textarea rows={3} value={resumo} maxLength={8000} disabled={pedindo} onChange={(e) => setResumo(e.target.value)} />
        </label>
        <div className="papeis-acoes">
          <button className="btn-acao" disabled={!pronto || pedindo} onClick={() => void pedir()}>
            {pedindo ? 'Revisando…' : 'Pedir revisão'}
          </button>
          {pedindo && <span className="papeis-aviso">Em Impasse, a revisão só termina depois do seu Veredito.</span>}
        </div>
        {erro && <p className="papeis-erro">{erro}</p>}
        {texto !== undefined && (
          <div className="revisao-retorno">
            <div className="quadro-topo">
              <span>Retorno completo — copie e cole no Construtor:</span>
              <button className="btn-pequeno" onClick={() => void copiar()}>
                {copiado ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <textarea ref={area} readOnly rows={8} value={texto} aria-label="Retorno da revisão" />
          </div>
        )}
      </div>
    </section>
  )
}
