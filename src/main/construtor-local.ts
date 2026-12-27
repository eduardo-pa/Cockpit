import { randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  LIMITE_ARQUIVO_LOCAL, pedidoLocal, validarConteudoLocal, validarDestinoLocal, validarTextoLocal, type PropostaLocal
} from '../domain/construtor-local'
import { modeloLocalValido } from '../domain/papeis'
import { lerRespostaLocal, type UsoTokens } from '../domain/revisor'
import { listarModelosLocais, solicitar } from './revisores/local'

/** Cada componente deve existir sem links, salvo o arquivo final em uma criação. */
function lerBase(raiz: string, caminho: string): string | null {
  if (realpathSync.native(raiz) !== raiz) throw new Error('A pasta do projeto mudou. Abra o projeto de novo.')
  const partes = caminho.split('/')
  let alvo = raiz
  for (const [i, nome] of partes.entries()) {
    alvo = join(alvo, nome)
    const stat = lstatSync(alvo, { throwIfNoEntry: false })
    const ultimo = i === partes.length - 1
    if (!stat && ultimo) return null
    if (!stat) throw new Error('Escolha uma pasta existente no projeto.')
    if (stat.isSymbolicLink() || realpathSync.native(alvo).toLowerCase() !== alvo.toLowerCase()) {
      throw new Error('O Construtor local não segue links nem atalhos.')
    }
    if (!ultimo && !stat.isDirectory()) throw new Error('A pasta informada é inválida.')
    if (ultimo && (!stat.isFile() || stat.nlink !== 1 || stat.size > LIMITE_ARQUIVO_LOCAL * 4)) {
      throw new Error('Escolha um arquivo de texto pequeno, sem links.')
    }
  }
  const texto = readFileSync(alvo, 'utf8')
  validarTextoLocal(texto)
  return texto
}

function gravar(raiz: string, proposta: PropostaLocal): void {
  const { caminho, anterior, conteudo } = proposta
  const alvo = join(raiz, caminho)
  const conferirBase = (): void => {
    if (lerBase(raiz, caminho) !== anterior) {
      throw new Error('O arquivo mudou desde a leitura. Descarte esta proposta e gere outra.')
    }
  }
  conferirBase()
  const temporario = join(dirname(alvo), '.cockpit-' + randomUUID() + '.tmp')
  const fd = openSync(temporario, 'wx')
  let limpar = true
  try {
    try {
      writeFileSync(fd, conteudo)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    conferirBase()
    // A criação por link falha se outro processo já criou o destino.
    if (anterior === null) {
      try {
        linkSync(temporario, alvo)
      } catch (erro) {
        let causa = erro as NodeJS.ErrnoException
        // exFAT, FAT32 e alguns compartilhamentos não têm hard link: cria exigindo que não exista.
        if (causa.code !== 'EEXIST') {
          try {
            writeFileSync(alvo, conteudo, { flag: 'wx', flush: true })
            return
          } catch (segundo) {
            causa = segundo as NodeJS.ErrnoException
          }
        }
        if (causa.code === 'EEXIST') {
          throw new Error('O arquivo mudou desde a leitura. Descarte esta proposta e gere outra.')
        }
        throw causa
      }
    } else {
      renameSync(temporario, alvo)
      limpar = false
    }
  } finally {
    if (limpar) {
      try {
        unlinkSync(temporario)
      } catch {
        // Não mascara o erro original caso o temporário já tenha sumido.
      }
    }
  }
  if (lerBase(raiz, caminho) !== conteudo) throw new Error('Confira o arquivo. A leitura após a gravação divergiu.')
}

export function criarConstrutorLocal(
  pasta: string,
  modelo: string | undefined,
  aoConsumir: (uso: UsoTokens) => void,
  porta = 1234
) {
  const raiz = realpathSync.native(pasta)
  let pendente: PropostaLocal | undefined
  let gerando: AbortController | undefined
  let encerrado = false

  function cancelar(): void {
    gerando?.abort()
    pendente = undefined
  }

  return {
    async gerar(tarefa: unknown, destino: unknown): Promise<PropostaLocal> {
      if (encerrado) throw new Error('Sessão encerrada.')
      if (gerando) throw new Error('Aguarde a geração atual.')
      if (!modeloLocalValido(modelo)) throw new Error('Configure o modelo do Agente local em Papéis.')
      pendente = undefined
      const caminho = validarDestinoLocal(destino)
      const anterior = lerBase(raiz, caminho)
      const corpo = pedidoLocal(modelo, tarefa, caminho, anterior)
      gerando = new AbortController()
      const prazo = AbortSignal.timeout(180_000)
      const sinal = AbortSignal.any([gerando.signal, prazo])
      try {
        const modelos = await listarModelosLocais(porta, sinal)
        if (!modelos.includes(modelo)) throw new Error('O modelo escolhido não está disponível no LM Studio. Confira os Papéis.')
        const resposta = await solicitar(porta, sinal, corpo)
        sinal.throwIfAborted()
        const { texto, uso } = lerRespostaLocal(resposta, modelo)
        if (uso) aoConsumir(uso)
        const conteudo = validarConteudoLocal(texto, caminho, anterior)
        pendente = { id: randomUUID(), caminho, anterior, conteudo }
        return { ...pendente }
      } catch (erro) {
        if (gerando.signal.aborted) throw new Error('Geração cancelada.')
        if (prazo.aborted) throw new Error('O LM Studio excedeu três minutos. Tente uma Tarefa menor.')
        throw erro
      } finally {
        gerando = undefined
      }
    },
    aplicar(id: unknown): void {
      if (!pendente || pendente.id !== id) throw new Error('Proposta expirada. Gere outra proposta.')
      gravar(raiz, pendente)
      pendente = undefined
    },
    cancelar,
    encerrar(): void {
      encerrado = true
      cancelar()
    }
  }
}
