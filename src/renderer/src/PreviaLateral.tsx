import { useEffect, useMemo, useState } from 'react'
import { ROTULO_PARTICIPANTE } from '../../domain/papeis'
import type { Achado } from '../../domain/revisor'
import type { ExecucaoRevisor, Tarefa } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto } from '../../main/arquivos-projeto'
import type { DiffProjeto } from '../../main/revisores/git-diff'
import { Estatisticas, lerDiff, VisorDiff } from './CodigoInspecao'
import { AcoesTarefa } from './AcoesTarefa'
import { ROTULO_ESTADO } from './BarraLateral'
import { Icone, SimboloAgente } from './Identidade'
import { VisorArquivo } from './VisorArquivo'
import './inspecao.css'

export type AbaPrevia = 'revisoes' | 'diff' | 'arquivo'

interface Props {
  aba: AbaPrevia
  aoMudarAba: (aba: AbaPrevia) => void
  aoFechar: () => void
  tarefa?: Tarefa
  aoVivo?: boolean
  /** A Tarefa mostrada é a ativa: aceita decisões do humano. */
  ativa?: boolean
  diff?: DiffProjeto
  erroDiff?: string
  aoAtualizarDiff: () => void
  aoVerificarCommit?: () => Promise<string>
  arquivo?: ConteudoArquivoProjeto
  erroArquivo?: string
  ehGit?: boolean
  /** Largura em pixels; sem ela vale o clamp do CSS. */
  largura?: number
}

const ROTULO_STATUS_RODADA: Record<'em_andamento' | 'concluida' | 'falhou' | 'invalidada', string> = {
  em_andamento: 'em andamento',
  concluida: 'concluída',
  falhou: 'falhou',
  invalidada: 'invalidada'
}

const ROTULO_REVISOR = ROTULO_PARTICIPANTE
const ROTULO_EXECUCAO = {
  revisando: 'Revisando',
  concluida: 'Concluiu',
  falhou: 'Falhou',
  interrompida: 'Interrompida'
}

function duracao(inicio: string, fim: number): string {
  const segundos = Math.max(0, Math.floor((fim - Date.parse(inicio)) / 1000))
  if (!Number.isFinite(segundos)) return '—'
  return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`
}

function ProgressoRevisores({ execucoes, aoVivo }: { execucoes: ExecucaoRevisor[]; aoVivo: boolean }) {
  const [agora, setAgora] = useState(Date.now)
  const contando = aoVivo && execucoes.some((e) => e.estado === 'revisando')
  useEffect(() => {
    if (!contando) return
    setAgora(Date.now())
    const timer = window.setInterval(() => setAgora(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [contando])

  return (
    <ul className="ins-progresso" aria-label="Progresso dos Revisores">
      {execucoes.map((e) => {
        const estado = e.estado === 'revisando' && !aoVivo ? 'interrompida' : e.estado
        const fim = e.finalizadaEm ? Date.parse(e.finalizadaEm) : estado === 'revisando' ? agora : NaN
        return (
          <li key={e.revisor}>
            <SimboloAgente agente={e.revisor} tamanho={15} />
            <strong aria-hidden="true">{ROTULO_REVISOR[e.revisor]}</strong>
            <span className={`ins-execucao ${estado}`} role="status">
              <span className="ins-so-leitor">{ROTULO_REVISOR[e.revisor]} </span>
              {ROTULO_EXECUCAO[estado]}
            </span>
            <span className="ins-duracao" title="Duração em minutos e segundos">{duracao(e.iniciadaEm, fim)}</span>
          </li>
        )
      })}
    </ul>
  )
}

const ABAS = [
  { id: 'revisoes', rotulo: 'Revisões', icone: 'revisoes' },
  { id: 'diff', rotulo: 'Diff', icone: 'diff' },
  { id: 'arquivo', rotulo: 'Arquivo', icone: 'codigo' }
] as const

function Vazio({ icone, titulo, texto }: { icone: 'git' | 'check' | 'revisoes' | 'codigo'; titulo: string; texto: string }) {
  return (
    <div className="ins-vazio">
      <Icone nome={icone} tamanho={28} />
      <strong>{titulo}</strong>
      <p>{texto}</p>
    </div>
  )
}

function Erro({ mensagem }: { mensagem: string }) {
  return (
    <div className="ins-erro" role="alert">
      <Icone nome="alerta" tamanho={15} /> {mensagem}
    </div>
  )
}

function Achados({ titulo, classe, achados }: { titulo: string; classe: string; achados: Achado[] }) {
  if (achados.length === 0) return null
  return (
    <div className="ins-achados">
      <div className="ins-rotulo">{titulo}</div>
      <ul>
        {achados.map((a, i) => (
          <li key={i} className={classe}>
            <strong>{a.titulo}</strong>
            {a.arquivo && (
              <span className="ins-local">
                {' '}
                ({a.arquivo}
                {a.linha ? `:${a.linha}` : ''})
              </span>
            )}
            <div>{a.detalhe}</div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function AbaDiff({ diff, erroDiff, aoAtualizarDiff, ehGit }: Pick<Props, 'diff' | 'erroDiff' | 'aoAtualizarDiff' | 'ehGit'>) {
  const lido = useMemo(() => lerDiff(diff?.texto ?? ''), [diff?.texto])

  if (ehGit === false) {
    return (
      <Vazio
        icone="git"
        titulo="Pasta sem Git"
        texto="Este projeto não é um repositório Git, então não há Diff para mostrar."
      />
    )
  }

  const adicionadas = lido.arquivos.reduce((soma, a) => soma + a.adicionadas, 0)
  const removidas = lido.arquivos.reduce((soma, a) => soma + a.removidas, 0)

  return (
    <div className="ins-diff">
      <div className="ins-barra">
        <span className="ins-resumo">
          {!diff
            ? 'Diff do repositório'
            : diff.arquivos.length === 1
              ? '1 arquivo alterado'
              : `${diff.arquivos.length} arquivos alterados`}
          {diff?.truncado ? ' · truncado' : ''}
        </span>
        {diff && !diff.vazio && lido.arquivos.length > 0 && (
          <span title={diff.incompleto ? 'Contagem só das linhas exibidas' : undefined}>
            <Estatisticas adicionadas={adicionadas} removidas={removidas} />
            {diff.incompleto && <small> (parcial)</small>}
          </span>
        )}
        <button className="ins-botao ins-fim" onClick={aoAtualizarDiff}>
          <Icone nome="atualizar" tamanho={13} /> Atualizar
        </button>
      </div>
      {erroDiff && <Erro mensagem={erroDiff} />}
      {!!diff?.motivosIncompleto?.length && (
        <div className="ins-aviso">
          <strong>Diff incompleto:</strong> {diff.motivosIncompleto.join('; ')}
        </div>
      )}
      {!diff && !erroDiff && (
        <div className="ins-vazio" role="status">
          Carregando alterações…
        </div>
      )}
      {diff?.vazio && <Vazio icone="check" titulo="Tudo limpo" texto="Nenhuma alteração pendente no Git." />}
      {diff && !diff.vazio && <VisorDiff texto={diff.texto} lido={lido} />}
    </div>
  )
}

export function PreviaLateral({
  aba,
  aoMudarAba,
  aoFechar,
  tarefa,
  aoVivo = false,
  ativa = false,
  diff,
  erroDiff,
  aoAtualizarDiff,
  aoVerificarCommit,
  arquivo,
  erroArquivo,
  ehGit = true,
  largura
}: Props): React.JSX.Element {
  const [resultadoCommit, setResultadoCommit] = useState<string | undefined>()
  const [verificandoCommit, setVerificandoCommit] = useState(false)

  useEffect(() => {
    setResultadoCommit(undefined)
  }, [tarefa?.id])

  const verificarCommit = async (): Promise<void> => {
    if (!aoVerificarCommit || verificandoCommit) return
    setVerificandoCommit(true)
    try {
      setResultadoCommit(await aoVerificarCommit())
    } catch (e) {
      setResultadoCommit(e instanceof Error ? e.message : 'Falha ao verificar antes do commit.')
    } finally {
      setVerificandoCommit(false)
    }
  }

  return (
    <aside className="previa-lateral" style={largura === undefined ? undefined : { width: largura }}>
      <div className="ins-topo">
        <nav className="ins-abas" role="tablist">
          {ABAS.map((a) => (
            <button
              key={a.id}
              role="tab"
              aria-selected={aba === a.id}
              className={aba === a.id ? 'ativa' : ''}
              onClick={() => aoMudarAba(a.id)}
            >
              <Icone nome={a.icone} tamanho={14} />
              {a.rotulo}
            </button>
          ))}
        </nav>
        <button className="ins-icone" onClick={aoFechar} title="Fechar prévia" aria-label="Fechar prévia">
          <Icone nome="fechar" tamanho={15} />
        </button>
      </div>

      <div className="ins-corpo" role="tabpanel">
        {aba === 'revisoes' && (
          <div className="ins-revisoes">
            {!tarefa && (
              <Vazio icone="revisoes" titulo="Sem Rodadas por aqui" texto="Nenhuma Tarefa selecionada." />
            )}
            {tarefa && (
              <>
                <div>
                  <div className="ins-selos">
                    <span className={`ins-selo ins-estado-${tarefa.estado}`}>
                      {tarefa.estado === 'em_revisao' && !aoVivo ? 'Revisão interrompida' : ROTULO_ESTADO[tarefa.estado]}
                    </span>
                    {tarefa.critica && <span className="ins-selo ins-selo-ativo">Tarefa crítica</span>}
                    {aoVerificarCommit && tarefa.estado === 'acordo' && (
                      <button
                        className="ins-botao ins-fim"
                        disabled={verificandoCommit}
                        onClick={() => void verificarCommit()}
                      >
                        Verificar antes do commit
                      </button>
                    )}
                  </div>
                  <h3>{tarefa.titulo}</h3>
                  {ativa && tarefa.estado === 'em_andamento' && <AcoesTarefa key={tarefa.id} tarefa={tarefa} />}
                  {resultadoCommit && <div className="ins-aviso" role="status">{resultadoCommit}</div>}
                </div>

                {tarefa.veredito && (
                  <div className="ins-veredito">
                    <div className="ins-rotulo">
                      Veredito do humano
                      {tarefa.veredito.tipo === 'aprovar' && ' · aprovou o código'}
                      {tarefa.veredito.tipo === 'mudar' && ' · exigiu mudanças'}
                    </div>
                    <p>{tarefa.veredito.decisao}</p>
                  </div>
                )}

                {tarefa.rodadas.toReversed().map((r) => {
                  const status = r.status ?? 'concluida'
                  const motivos = r.motivosIncompleto ?? []
                  return (
                    <div key={r.numero} className="ins-rodada">
                      <div className="ins-selos">
                        <Icone nome="historico" tamanho={14} />
                        <strong>Rodada {r.numero}</strong>
                        <span className={`ins-selo ins-fim ins-status-${status}`}>
                          {status === 'em_andamento' && !aoVivo ? 'interrompida' : ROTULO_STATUS_RODADA[status]}
                        </span>
                        {r.diffIncompleto && <span className="ins-selo ins-selo-aviso">diff incompleto</span>}
                      </div>
                      <p className="ins-secundario">{r.resumoMudanca}</p>
                      {!!r.execucoes?.length && (
                        <ProgressoRevisores execucoes={r.execucoes} aoVivo={aoVivo && status === 'em_andamento'} />
                      )}
                      {motivos.length > 0 && (
                        <div className="ins-aviso">
                          <strong>Diff incompleto:</strong> {motivos.join('; ')}
                        </div>
                      )}
                      {r.diffRevisado && (
                        <details className="ins-historico">
                          <summary>Ver diff revisado</summary>
                          <pre className="ins-bruto">{r.diffRevisado}</pre>
                        </details>
                      )}

                      {r.falhas.map((f, i) => (
                        <div key={i} className="ins-erro">
                          {f.revisor === 'cockpit' ? (
                            <Icone nome="alerta" tamanho={15} />
                          ) : (
                            <SimboloAgente agente={f.revisor} tamanho={15} />
                          )}
                          <strong>{ROTULO_REVISOR[f.revisor]}:</strong> {f.mensagem}
                          {f.substituidaPor && <em> — substituído pela reserva {ROTULO_REVISOR[f.substituidaPor]}</em>}
                        </div>
                      ))}

                      {r.pareceres.map((p) => (
                        <div key={p.revisor} className="ins-parecer">
                          <div className="ins-selos">
                            <SimboloAgente agente={p.revisor} tamanho={16} />
                            <strong>{ROTULO_REVISOR[p.revisor]}</strong>
                            {r.falhas.some((f) => f.substituidaPor === p.revisor) && (
                              <span className="ins-selo ins-selo-aviso">reserva</span>
                            )}
                            <span className={p.semBloqueantes ? 'ins-mais' : 'ins-menos'}>
                              {p.semBloqueantes
                                ? 'Sem Bloqueantes'
                                : `${p.bloqueantes.length} ${p.bloqueantes.length === 1 ? 'Bloqueante' : 'Bloqueantes'}`}
                            </span>
                            {p.uso && (
                              <span className="ins-tokens ins-fim">{p.uso.total.toLocaleString('pt-BR')} tokens</span>
                            )}
                          </div>
                          <p className="ins-secundario">{p.resumo}</p>
                          <Achados titulo="Bloqueantes" classe="ins-bloqueante" achados={p.bloqueantes} />
                          <Achados titulo="Sugestões" classe="ins-sugestao" achados={p.sugestoes} />
                        </div>
                      ))}
                    </div>
                  )
                })}
              </>
            )}
          </div>
        )}

        {aba === 'diff' && (
          <AbaDiff diff={diff} erroDiff={erroDiff} aoAtualizarDiff={aoAtualizarDiff} ehGit={ehGit} />
        )}

        {aba === 'arquivo' && (
          <>
            {erroArquivo && <Erro mensagem={erroArquivo} />}
            {!arquivo && !erroArquivo && (
              <Vazio icone="codigo" titulo="Nenhum arquivo aberto" texto="Selecione um arquivo na barra lateral." />
            )}
            {arquivo && <VisorArquivo key={arquivo.caminho} arquivo={arquivo} />}
          </>
        )}
      </div>
    </aside>
  )
}
