import { useState } from 'react'
import type { Tarefa } from '../../domain/rodadas'

type Resultado = { ok: boolean; motivo?: string }
type Acao = 'encerrar' | 'aceitar' | 'critica'

const CONFIRMAR: Record<Acao, string> = {
  encerrar: 'Confirmar: encerrar sem Acordo',
  aceitar: 'Confirmar: aceitar o que os Revisores não viram',
  critica: 'Confirmar: chamar os dois Revisores'
}

/** Decisões do humano sobre a Tarefa ativa. Todas pedem um segundo clique. */
export function AcoesTarefa({ tarefa }: { tarefa: Tarefa }): React.JSX.Element | null {
  const [confirmando, setConfirmando] = useState<Acao>()
  const [aviso, setAviso] = useState<string>()

  if (tarefa.estado === 'encerrada') return null
  const ultima = tarefa.rodadas.at(-1)
  const acoes: [Acao, string][] = []
  if (tarefa.estado === 'erro_revisor' && ultima?.aceitavel) acoes.push(['aceitar', 'Aceitar diff incompleto'])
  if (!tarefa.critica && (tarefa.estado === 'em_andamento' || tarefa.estado === 'erro_revisor')) {
    acoes.push(['critica', 'Marcar como Tarefa crítica'])
  }
  if (tarefa.estado !== 'em_revisao') acoes.push(['encerrar', 'Encerrar Tarefa'])
  if (acoes.length === 0) return null

  const clicar = async (acao: Acao): Promise<void> => {
    if (confirmando !== acao) return setConfirmando(acao)
    setConfirmando(undefined)
    setAviso(undefined)
    const api = window.cockpit.revisao
    const chamar: Record<Acao, (id: string) => Promise<Resultado>> = {
      encerrar: api.encerrar,
      aceitar: api.aceitarIncompleto,
      critica: api.marcarCritica
    }
    try {
      const res = await chamar[acao](tarefa.id)
      if (!res.ok) setAviso(res.motivo ?? 'Não foi possível concluir a ação.')
    } catch {
      setAviso('Falha ao falar com o Cockpit.')
    }
  }

  return (
    <div className="acoes-tarefa">
      {confirmando === 'aceitar' && ultima && (
        <p className="ins-aviso">Fora da revisão: {ultima.motivosIncompleto.join('; ')}</p>
      )}
      {acoes.map(([acao, rotulo]) => (
        <button key={acao} className="btn-pequeno" onClick={() => void clicar(acao)}>
          {confirmando === acao ? CONFIRMAR[acao] : rotulo}
        </button>
      ))}
      {aviso && <span className="aviso-envio">{aviso}</span>}
    </div>
  )
}
