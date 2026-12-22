/**
 * Corta uma string para no máximo `limiteBytes` em UTF-8 sem partir nenhum
 * caractere multibyte ao meio (recua bytes de continuação 0b10xxxxxx).
 */
export function cortarUtf8(texto: string, limiteBytes: number): { texto: string; truncado: boolean } {
  if (limiteBytes <= 0) return { texto: '', truncado: texto.length > 0 }
  const buf = Buffer.from(texto, 'utf8')
  if (buf.length <= limiteBytes) return { texto, truncado: false }

  let fim = limiteBytes
  // Se o byte imediatamente após o corte é de continuação (10xxxxxx),
  // estamos no meio de um caractere multibyte: recua até o byte inicial dele.
  if (fim < buf.length && (buf[fim]! & 0b11000000) === 0b10000000) {
    while (fim > 0 && (buf[fim]! & 0b11000000) === 0b10000000) {
      fim--
    }
  }
  return { texto: buf.subarray(0, fim).toString('utf8'), truncado: true }
}
