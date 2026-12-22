import type { Tarefa } from '../../domain/rodadas'
import type { ConteudoArquivoProjeto } from '../../main/arquivos-projeto'
import type { DiffProjeto } from '../../main/revisores/git-diff'

export type AbaPrevia = 'revisoes' | 'diff' | 'arquivo'

interface Props {
  aba: AbaPrevia
  aoMudarAba: (aba: AbaPrevia) => void
  aoFechar: () => void
  tarefa?: Tarefa
  diff?: DiffProjeto
  erroDiff?: string
  aoAtualizarDiff: () => void
  arquivo?: ConteudoArquivoProjeto
  erroArquivo?: string
}

const ROTULO_ESTADO: Record<Tarefa['estado'], string> = {
  em_andamento: 'Em andamento',
  em_revisao: 'Em revisão',
  acordo: 'Acordo',
  impasse: 'Impasse',
  erro_revisor: 'Atenção'
}

const ROTULO_REVISOR: Record<'agy' | 'codex', string> = {
  agy: 'Antigravity',
  codex: 'Codex'
}

function classeLinhaDiff(linha: string): string {
  if (linha.startsWith('diff --git') || linha.startsWith('@@')) return 'diff-cabeca'
  if (linha.startsWith('+++') || linha.startsWith('---')) return 'diff-meta'
  if (linha.startsWith('+')) return 'diff-add'
  if (linha.startsWith('-')) return 'diff-del'
  return ''
}

export function PreviaLateral({
  aba,
  aoMudarAba,
  aoFechar,
  tarefa,
  diff,
  erroDiff,
  aoAtualizarDiff,
  arquivo,
  erroArquivo
}: Props): React.JSX.Element {
  return (
    <aside className="previa-lateral">
      <div className="previa-topo">
        <nav className="abas-previa" role="tablist">
          <button className={aba === 'revisoes' ? 'ativa' : ''} onClick={() => aoMudarAba('revisoes')}>
            Revisões
          </button>
          <button className={aba === 'diff' ? 'ativa' : ''} onClick={() => aoMudarAba('diff')}>
            Diff
          </button>
          <button className={aba === 'arquivo' ? 'ativa' : ''} onClick={() => aoMudarAba('arquivo')}>
            Arquivo
          </button>
        </nav>
        <button className="btn-texto" onClick={aoFechar} title="Fechar prévia">
          ✕
        </button>
      </div>

      <div className="previa-corpo">
        {aba === 'revisoes' && (
          <div className="previa-revisoes">
            {!tarefa && <div className="lateral-vazio">Nenhuma Tarefa selecionada.</div>}
            {tarefa && (
              <>
                <div className="revisao-cabeca">
                  <div className="revisao-selos">
                    <span className={`selo-estado estado-${tarefa.estado}`}>{ROTULO_ESTADO[tarefa.estado]}</span>
                    {tarefa.critica && <span className="selo-critica">Tarefa crítica</span>}
                  </div>
                  <h3>{tarefa.titulo}</h3>
                </div>

                {tarefa.veredito && (
                  <div className="bloco-veredito">
                    <div className="rotulo">Veredito do humano</div>
                    <p>{tarefa.veredito.decisao}</p>
                  </div>
                )}

                {tarefa.rodadas.map((r) => (
                  <div key={r.numero} className="cartao-rodada">
                    <div className="rodada-topo">
                      <strong>Rodada {r.numero}</strong>
                      {r.diffTruncado && <span className="selo-aviso">diff truncado</span>}
                    </div>
                    <p className="rodada-resumo">{r.resumoMudanca}</p>

                    {r.falhas.map((f, i) => (
                      <div key={i} className="rodada-falha">
                        <strong>{ROTULO_REVISOR[f.revisor]}:</strong> {f.mensagem}
                      </div>
                    ))}

                    {r.pareceres.map((p, idx) => (
                      <div key={`${p.revisor}-${idx}`} className="parecer">
                        <div className="parecer-topo">
                          <span className="agente-nome">{ROTULO_REVISOR[p.revisor]}</span>
                          <span className={p.semBloqueantes ? 'parecer-ok' : 'parecer-bloq'}>
                            {p.semBloqueantes ? 'Sem Bloqueantes' : `${p.bloqueantes.length} Bloqueante(s)`}
                          </span>
                          {p.uso && (
                            <span className="parecer-tokens">{p.uso.total.toLocaleString('pt-BR')} tokens</span>
                          )}
                        </div>
                        <p className="parecer-resumo">{p.resumo}</p>

                        {p.bloqueantes.length > 0 && (
                          <div className="lista-achados">
                            <div className="rotulo">Bloqueantes</div>
                            <ul>
                              {p.bloqueantes.map((b, bi) => (
                                <li key={bi} className="achado-bloqueante">
                                  <strong>{b.titulo}</strong>
                                  {b.arquivo && (
                                    <span className="achado-loc">
                                      {' '}
                                      ({b.arquivo}
                                      {b.linha ? `:${b.linha}` : ''})
                                    </span>
                                  )}
                                  <div>{b.detalhe}</div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {p.sugestoes.length > 0 && (
                          <div className="lista-achados">
                            <div className="rotulo">Sugestões</div>
                            <ul>
                              {p.sugestoes.map((s, si) => (
                                <li key={si} className="achado-sugestao">
                                  <strong>{s.titulo}</strong>
                                  {s.arquivo && (
                                    <span className="achado-loc">
                                      {' '}
                                      ({s.arquivo}
                                      {s.linha ? `:${s.linha}` : ''})
                                    </span>
                                  )}
                                  <div>{s.detalhe}</div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {aba === 'diff' && (
          <div className="previa-diff">
            <div className="diff-acoes">
              <span className="diff-info">
                {diff ? `${diff.arquivos.length} arquivo(s)` : 'Diff do repositório'}
                {diff?.truncado ? ' · truncado' : ''}
              </span>
              <button className="btn-pequeno" onClick={aoAtualizarDiff}>
                Atualizar
              </button>
            </div>
            {erroDiff && <div className="lateral-erro">{erroDiff}</div>}
            {diff?.vazio && <div className="lateral-vazio">Nenhuma alteração pendente no Git.</div>}
            {diff && !diff.vazio && (
              <pre className="codigo-diff">
                {diff.texto.split('\n').map((linha, i) => (
                  <div key={i} className={classeLinhaDiff(linha)}>
                    {linha || ' '}
                  </div>
                ))}
              </pre>
            )}
          </div>
        )}

        {aba === 'arquivo' && (
          <div className="previa-arquivo">
            {erroArquivo && <div className="lateral-erro">{erroArquivo}</div>}
            {!arquivo && !erroArquivo && <div className="lateral-vazio">Selecione um arquivo na barra lateral.</div>}
            {arquivo && (
              <>
                <div className="arquivo-cabeca">
                  <span className="arquivo-caminho">{arquivo.caminho}</span>
                  {arquivo.truncado && <span className="selo-aviso">primeiros 512 KiB</span>}
                </div>
                {arquivo.binario ? (
                  <div className="lateral-vazio">Arquivo binário não pode ser exibido como texto.</div>
                ) : (
                  <pre className="codigo-arquivo">{arquivo.conteudo}</pre>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
