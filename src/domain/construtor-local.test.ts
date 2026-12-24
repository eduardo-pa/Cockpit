import { describe, expect, it } from 'vitest'
import { pedidoLocal, validarConteudoLocal, validarDestinoLocal } from './construtor-local'

describe('proposta do Construtor local', () => {
  it.each([
    '../x.js', 'a/../x.ts', 'C:\\x.ts', '\\\\rede\\x.js', '/x.js', '.git/config.js', '.env', 'secrets.json',
    'credentials.json', 'a.js:fluxo.txt', 'NUL.js', 'com1 .js', 'foo./x.ts', 'src//x.ts', 'node_modules/x.js',
    'arquivo.exe', 'GIT~1/teste.js', null, { caminho: 'x.js' }
  ])('recusa destino inválido %#', (caminho) => {
    expect(() => validarDestinoLocal(caminho)).toThrow()
  })

  it('aceita pastas com espaços e acentos e preserva BOM e CRLF', () => {
    expect(validarDestinoLocal('código fonte\\a.js')).toBe('código fonte/a.js')
    const resposta = JSON.stringify({ conteudo: 'a\nb\n' })
    expect(validarConteudoLocal(resposta, 'a.js', '\uFEFFa\r\n')).toBe('\uFEFFa\r\nb\r\n')
  })

  it('recusa Tarefa ou base com credenciais em vez de propor substituir segredos', () => {
    expect(() => pedidoLocal('m', 'senha = "senha1234"', 'a.txt', null)).toThrow(/credencial/)
    expect(() => pedidoLocal('m', 'trocar', 'a.txt', 'token = "token1234"')).toThrow(/credencial/)
    expect(() => pedidoLocal('m', 'trocar', 'a.txt', 'x'.repeat(10_001))).toThrow(/10.000/)
    for (const valor of [undefined, ' ', 'x'.repeat(2001)]) {
      expect(() => pedidoLocal('m', valor, 'a.txt', null)).toThrow(/Tarefa/)
    }
  })

  it('recusa ferramentas, caminhos do modelo, arquivos inválidos e respostas vazias ou idênticas', () => {
    for (const dados of [{ conteudo: 'ok', caminho: 'b.js' }, { cmd: 'dir' }, null, { conteudo: '' },
      { conteudo: 'x\0x' }, { conteudo: 'atual' }, { conteudo: 'senha = "segredo123"' }]) {
      expect(() => validarConteudoLocal(JSON.stringify(dados), 'a.js', 'atual')).toThrow()
    }
    expect(() => validarConteudoLocal('não sei', 'a.js', null)).toThrow(/JSON/)
    expect(() => validarConteudoLocal('{"conteudo":"<html>"}', 'a.html', null)).toThrow(/HTML/)
    expect(() => validarConteudoLocal('{"conteudo":"abc"}', 'a.json', null)).toThrow(/JSON/)
  })
})
