import { statSync } from 'node:fs'
import { resolve } from 'node:path'

export type ResultadoValidacaoPasta =
  | { ok: true; caminho: string }
  | { ok: false; motivo: string }

/**
 * Valida que o caminho existe, é acessível e é um diretório real (S06).
 */
export function validarPastaProjeto(caminho: string): ResultadoValidacaoPasta {
  if (!caminho.trim()) {
    return { ok: false, motivo: 'Informe o caminho da pasta do projeto.' }
  }
  try {
    const st = statSync(caminho)
    if (!st.isDirectory()) {
      return { ok: false, motivo: `O caminho informado não é uma pasta:\n${caminho}` }
    }
    // A pasta vira chave no banco: `.`, `D:pasta` e `\pasta` dependem de onde o app abriu.
    // Caminho já completo fica como está, para não mudar chaves existentes.
    return { ok: true, caminho: /^([a-z]:[\\/]|[\\/]{2})/i.test(caminho) ? caminho : resolve(caminho) }
  } catch (erro) {
    const codigo = (erro as NodeJS.ErrnoException).code
    if (codigo === 'ENOENT') {
      return { ok: false, motivo: `A pasta do projeto não existe:\n${caminho}` }
    }
    return {
      ok: false,
      motivo: `Não foi possível acessar a pasta do projeto (${codigo ?? 'erro de leitura'}):\n${caminho}`
    }
  }
}
