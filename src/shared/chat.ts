/**
 * Converte o registro de sessão do Claude Code (JSONL) em itens de chat.
 * O formato é interno do Claude Code e pode mudar (ADR 0004): tudo que não
 * for reconhecido é ignorado em silêncio, nunca quebra o chat.
 */

export type ItemChat =
  | { tipo: 'humano'; id: string; texto: string }
  | { tipo: 'texto'; id: string; texto: string }
  | { tipo: 'raciocinio'; id: string; duracaoMs?: number }
  | { tipo: 'ferramenta'; id: string; nome: string; entrada: unknown; resultado?: { texto: string; erro: boolean } }
  | { tipo: 'fim-resposta'; id: string; duracaoMs?: number }

export interface EstadoChat {
  itens: ItemChat[]
  titulo?: string
}

export function chatVazio(): EstadoChat {
  return { itens: [] }
}

type Registro = Record<string, unknown>

const ehObjeto = (v: unknown): v is Registro => typeof v === 'object' && v !== null && !Array.isArray(v)
const texto = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function textoDosBlocos(conteudo: unknown): string {
  if (typeof conteudo === 'string') return conteudo
  if (!Array.isArray(conteudo)) return ''
  return conteudo
    .map((b) => (ehObjeto(b) ? (b['type'] === 'text' ? (texto(b['text']) ?? '') : b['type'] === 'image' ? '[imagem]' : '') : ''))
    .filter(Boolean)
    .join('\n')
}

function tag(conteudo: string, nome: string): string | undefined {
  return conteudo.match(new RegExp(`<${nome}>([\\s\\S]*?)</${nome}>`))?.[1]
}

/** Texto que o humano realmente digitou, ou undefined se a linha não deve aparecer. */
function textoDoHumano(conteudo: unknown): string | undefined {
  const bruto = textoDosBlocos(conteudo).trim()
  if (!bruto || bruto.startsWith('<local-command')) return undefined
  const comando = tag(bruto, 'command-name')
  if (comando) return [comando, tag(bruto, 'command-args')?.trim()].filter(Boolean).join(' ')
  return bruto
}

function aplicarRegistro(itens: ItemChat[], r: Registro, estado: EstadoChat): void {
  if (r['isSidechain'] === true) return

  if (r['type'] === 'ai-title') {
    estado.titulo = texto(r['aiTitle']) ?? estado.titulo
    return
  }

  if (r['type'] === 'system' && r['subtype'] === 'turn_duration') {
    itens.push({ tipo: 'fim-resposta', id: texto(r['uuid']) ?? `fim-${itens.length}`, duracaoMs: numero(r['durationMs']) })
    return
  }

  const mensagem = r['message']
  if (!ehObjeto(mensagem)) return
  const id = texto(r['uuid']) ?? `item-${itens.length}`

  if (r['type'] === 'user') {
    const conteudo = mensagem['content']
    if (Array.isArray(conteudo) && conteudo.some((b) => ehObjeto(b) && b['type'] === 'tool_result')) {
      for (const b of conteudo) {
        if (!ehObjeto(b) || b['type'] !== 'tool_result') continue
        const idx = itens.findLastIndex((i) => i.tipo === 'ferramenta' && i.id === b['tool_use_id'])
        const alvo = idx >= 0 ? itens[idx] : undefined
        if (alvo?.tipo === 'ferramenta') {
          // Compartilhamento estrutural (S03): só clona o item realmente atualizado.
          itens[idx] = { ...alvo, resultado: { texto: textoDosBlocos(b['content']), erro: b['is_error'] === true } }
        }
      }
      return
    }
    if (r['isMeta'] === true) return
    const t = textoDoHumano(conteudo)
    if (t) itens.push({ tipo: 'humano', id, texto: t })
    return
  }

  if (r['type'] === 'assistant' && Array.isArray(mensagem['content'])) {
    mensagem['content'].forEach((b, n) => {
      if (!ehObjeto(b)) return
      const idBloco = `${id}:${n}`
      if (b['type'] === 'text') {
        const t = texto(b['text'])?.trim()
        if (t) itens.push({ tipo: 'texto', id: idBloco, texto: t })
      } else if (b['type'] === 'thinking') {
        itens.push({ tipo: 'raciocinio', id: idBloco, duracaoMs: numero(r['thinkingDurationMs']) })
      } else if (b['type'] === 'tool_use') {
        itens.push({ tipo: 'ferramenta', id: texto(b['id']) ?? idBloco, nome: texto(b['name']) ?? '?', entrada: b['input'] })
      }
    })
  }
}

/**
 * Mantém os ids das ferramentas sem resultado. Enquanto houver alguma, o Claude Code pode
 * estar com um pedido de permissão na tela, onde um Enter responderia pelo humano.
 */
export function atualizarFerramentasPendentes(pendentes: Set<string>, linhas: string[]): void {
  for (const linha of linhas) {
    let r: unknown
    try {
      r = JSON.parse(linha)
    } catch {
      continue
    }
    if (!ehObjeto(r) || r['isSidechain'] === true) continue
    if (r['type'] === 'system' && r['subtype'] === 'turn_duration') {
      pendentes.clear()
      continue
    }
    const mensagem = r['message']
    if (!ehObjeto(mensagem)) continue
    const blocos = Array.isArray(mensagem['content']) ? mensagem['content'].filter(ehObjeto) : []
    if (r['type'] === 'assistant') {
      for (const b of blocos) {
        const id = texto(b['id'])
        if (b['type'] === 'tool_use' && id) pendentes.add(id)
      }
    } else if (r['type'] === 'user') {
      const resultados = blocos.filter((b) => b['type'] === 'tool_result')
      for (const b of resultados) pendentes.delete(texto(b['tool_use_id']) ?? '')
      // Uma mensagem nova do humano encerra o que tenha ficado sem resultado.
      if (resultados.length === 0 && r['isMeta'] !== true) pendentes.clear()
    }
  }
}

/** Aplica linhas novas do registro com compartilhamento estrutural (S03). */
export function aplicarLinhas(anterior: EstadoChat, linhas: string[]): EstadoChat {
  const itens = [...anterior.itens]
  const estado: EstadoChat = { ...anterior, itens }
  for (const linha of linhas) {
    if (!linha.trim()) continue
    let r: unknown
    try {
      r = JSON.parse(linha)
    } catch {
      continue
    }
    if (ehObjeto(r)) aplicarRegistro(itens, r, estado)
  }
  return estado
}
