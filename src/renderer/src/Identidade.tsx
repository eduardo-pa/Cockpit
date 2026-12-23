import { useId, type ReactNode } from 'react'
import type { NomeAgente } from '../../domain/revisor'

interface PropsVetor {
  tamanho?: number
  className?: string
}

// Placa isométrica 2:1, centrada na origem: face de 136x68, espessura 9.
const FACE =
  'M-8-32Q0-36 8-32L64-4Q72 0 64 4L8 32Q0 36-8 32L-64 4Q-72 0-64-4Z'
const LADO_ESQUERDO =
  'M-68 0Q-68 2-64 4L-8 32Q-4 34 0 34V43Q-4 43-8 41L-64 13Q-68 11-68 9Z'
const LADO_DIREITO = 'M68 0Q68 2 64 4L8 32Q4 34 0 34V43Q4 43 8 41L64 13Q68 11 68 9Z'
const ARESTA_FRONTAL = 'M-68 0Q-68 2-64 4L-8 32Q0 36 8 32L64 4Q68 2 68 0'
// Leva coordenadas planas (quadrado de -40 a 40) para o plano superior da placa.
const PLANO_SUPERIOR = 'matrix(.894 .447 -.894 .447 0 0)'

export function IlustracaoInicio({ tamanho = 300, className }: PropsVetor) {
  const id = useId()
  const ref = (nome: string) => `url(#${id}${nome})`

  return (
    <svg
      width={tamanho}
      height={(tamanho * 154) / 300}
      viewBox="0 0 300 154"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <pattern id={`${id}pontos`} width="16" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="2" r=".7" fill="#8fb8aa" />
          <circle cx="12" cy="6" r=".7" fill="#8fb8aa" />
        </pattern>
        <radialGradient id={`${id}esvair`}>
          <stop offset="0" stopColor="#fff" stopOpacity=".55" />
          <stop offset=".55" stopColor="#fff" stopOpacity=".25" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}mascara`} maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="154">
          <rect width="300" height="154" fill={ref('esvair')} />
        </mask>
        <radialGradient id={`${id}brilho`}>
          <stop offset="0" stopColor="#67e8be" stopOpacity=".2" />
          <stop offset="1" stopColor="#67e8be" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}face`} x1="-50" y1="-28" x2="48" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2b3033" stopOpacity=".96" />
          <stop offset=".55" stopColor="#1c2a28" stopOpacity=".93" />
          <stop offset="1" stopColor="#27594b" stopOpacity=".88" />
        </linearGradient>
        <linearGradient id={`${id}esquerdo`} x1="-68" y1="0" x2="0" y2="43" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1b1f21" />
          <stop offset="1" stopColor="#1d352f" />
        </linearGradient>
        <linearGradient id={`${id}direito`} x1="0" y1="43" x2="68" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2b6553" />
          <stop offset="1" stopColor="#17201f" />
        </linearGradient>
        <linearGradient id={`${id}borda`} x1="-68" y1="-20" x2="68" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#67e8be" stopOpacity=".45" />
          <stop offset=".5" stopColor="#b4fae0" />
          <stop offset="1" stopColor="#67e8be" stopOpacity=".65" />
        </linearGradient>
      </defs>

      <rect width="300" height="154" fill={ref('pontos')} mask={ref('mascara')} />
      <ellipse cx="150" cy="92" rx="106" ry="60" fill={ref('brilho')} />
      <ellipse cx="150" cy="142" rx="52" ry="8" fill={ref('brilho')} />

      <g stroke="#67e8be" strokeWidth=".9">
        <g strokeOpacity=".36">
          <path d="M80 73L62 64L40 75L26 68" />
          <path d="M220 54L238 45L254 53L272 44" />
          <path d="M214 101L234 111L256 100" />
          <path d="M62 64V50" strokeDasharray="1 3" />
          <path d="M234 111V124" strokeDasharray="1 3" />
        </g>
        <g fill="#101113" strokeOpacity=".75">
          <circle cx="26" cy="68" r="2.4" />
          <circle cx="272" cy="44" r="2.4" />
          <circle cx="256" cy="100" r="2.4" />
          <circle cx="62" cy="47" r="1.8" />
        </g>
        <path
          strokeOpacity=".55"
          d="M37 98h6m-3-3v6M258 72h6m-3-3v6M231 127h6m-3-3v6M76 31h5m-2.500-2.500v5"
        />
        <g fill="#b4fae0" stroke="none">
          <circle cx="40" cy="75" r="1.2" />
          <circle cx="238" cy="45" r="1.2" />
          <circle cx="234" cy="111" r="1.2" />
        </g>
      </g>

      {/* De baixo para cima, para cada placa cobrir a anterior. */}
      {[93, 73, 53].map((y) => (
        <g key={y} transform={`translate(150 ${y})`}>
          <path d={LADO_ESQUERDO} fill={ref('esquerdo')} stroke="#4b7568" strokeWidth="1.3" />
          <path d={LADO_DIREITO} fill={ref('direito')} stroke="#4b8d77" strokeWidth="1.3" />
          <path d={FACE} fill={ref('face')} />
          <path d={ARESTA_FRONTAL} stroke="#67e8be" strokeOpacity=".18" strokeWidth="4" />
          <path d={FACE} stroke={ref('borda')} strokeWidth="1.3" />
          <path d="M-54 16L-40 23M-34 26L-30 28M44 21L54 16" stroke="#67e8be" strokeOpacity=".8" strokeWidth="1.6" />

          <g transform={PLANO_SUPERIOR} stroke="#67e8be" strokeWidth=".9">
            {y === 53 ? (
              <>
                <rect x="-28" y="-28" width="56" height="56" rx="7" fill="#0e1716" fillOpacity=".8" strokeOpacity=".45" />
                <path strokeOpacity=".5" d="M-34-14V-30Q-34-34-30-34H-12M34 12V30Q34 34 30 34H14M-28 6H-34V22M6-28V-34H22" />
                <g fill="#b4fae0" stroke="none">
                  <circle cx="-12" cy="-34" r="1.6" />
                  <circle cx="14" cy="34" r="1.6" />
                  <circle cx="-34" cy="22" r="1.6" />
                  <circle cx="22" cy="-34" r="1.6" />
                </g>
                <path stroke="#67e8be" strokeOpacity=".2" strokeWidth="8" d="M-16-13L-2 0L-16 13M4 13H19" />
                <path stroke="#c5ffe9" strokeWidth="3.8" d="M-16-13L-2 0L-16 13M4 13H19" />
              </>
            ) : (
              <>
                <path strokeOpacity=".5" d="M-24 34H-6L0 28M10 34H24M34-24V-8L28-2M34 8V22" />
                <g fill="#b4fae0" stroke="none">
                  <circle cx="-24" cy="34" r="1.6" />
                  <circle cx="24" cy="34" r="1.6" />
                  <circle cx="34" cy="-24" r="1.6" />
                  <circle cx="34" cy="22" r="1.6" />
                </g>
              </>
            )}
          </g>
        </g>
      ))}
    </svg>
  )
}

export function MarcaCockpit({ tamanho = 26, className }: PropsVetor) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path fill="#a6f5d8" d="M3.900 9L16 2L28.100 9L21.600 12.750L16 9.500L10.400 12.750Z" />
      <path fill="#67e8be" d="M3.900 10.400L10.400 14.150V17.850L3.900 21.600Z" />
      <path fill="#35a783" d="M3.900 23L10.400 19.250L16 22.500L21.600 19.250L28.100 23L16 30Z" />
    </svg>
  )
}

export function SimboloAgente({ agente, tamanho = 19, className }: PropsVetor & { agente: NomeAgente }) {
  const gradiente = useId()

  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {agente === 'local' && (
        <g stroke="#68cdb6" strokeWidth="1.7">
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M8 21h8M12 17v4M7 9l2 2-2 2M12 13h4" />
        </g>
      )}
      {agente === 'claude' && (
        <path
          stroke="#d97745"
          strokeWidth="2"
          d="M12 12V2.500M12 12L16.500 4.500M12 12L20 7.500M12 12H21.500M12 12L19.500 17M12 12L15.500 20.500M12 12L11 21.500M12 12L6 19M12 12L3 15.500M12 12L2.500 10.500M12 12L4.800 6M12 12L8 3.800"
        />
      )}
      {agente === 'codex' && (
        <g stroke="#f4f5f5" strokeWidth="1.6">
          <path d="M7 19.500a5 5 0 0 1-1.200-9.850A6.500 6.500 0 0 1 18.300 9.700A5 5 0 0 1 17 19.500Z" />
          <path d="M8 11.500L10.500 13.750L8 16M13 16h3.500" />
        </g>
      )}
      {agente === 'agy' && (
        <>
          <defs>
            <linearGradient id={gradiente} x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#4796f7" />
              <stop offset=".55" stopColor="#7b83f5" />
              <stop offset="1" stopColor="#b77cf0" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradiente})`}
            d="M12 1.500C12.700 7.500 16.500 11.300 22.500 12C16.500 12.700 12.700 16.500 12 22.500C11.300 16.500 7.500 12.700 1.500 12C7.500 11.300 11.300 7.500 12 1.500Z"
          />
        </>
      )}
    </svg>
  )
}

export type NomeIcone =
  | 'menu'
  | 'lateral'
  | 'pasta'
  | 'pastaAberta'
  | 'arquivo'
  | 'codigo'
  | 'historico'
  | 'limites'
  | 'atualizar'
  | 'ajustes'
  | 'conversa'
  | 'diff'
  | 'revisoes'
  | 'terminal'
  | 'explorar'
  | 'criar'
  | 'bug'
  | 'enviar'
  | 'chevronBaixo'
  | 'chevronDireita'
  | 'fechar'
  | 'copiar'
  | 'check'
  | 'alerta'
  | 'mais'
  | 'git'
  | 'setaDireita'
  | 'revisao'
  | 'info'

const FOLHA = 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5'

const ICONES: Record<NomeIcone, ReactNode> = {
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  lateral: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M9 3v18" />
    </>
  ),
  pasta: <path d="M3 18V6a2 2 0 0 1 2-2h4l2.500 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  pastaAberta: (
    <path d="M3 18V6a2 2 0 0 1 2-2h4l2.500 3H17a2 2 0 0 1 2 2v2M3 18l3-6a2 2 0 0 1 1.800-1H20a1.500 1.500 0 0 1 1.400 2l-2.200 5.700a2 2 0 0 1-1.900 1.300H5a2 2 0 0 1-2-2Z" />
  ),
  arquivo: <path d={FOLHA} />,
  codigo: <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />,
  historico: <path d="M3 12a9 9 0 1 0 3-6.700L3 8M3 3v5h5M12 7v5l3 2" />,
  limites: <path d="M3.500 18a10 10 0 1 1 17 0M12 14l4-5M11 14a1 1 0 1 0 2 0a1 1 0 1 0-2 0" />,
  atualizar: <path d="M20 11a8 8 0 0 0-14.500-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 4L20 15M20 20v-5h-5" />,
  ajustes: (
    <>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="3" />
      <circle cx="8" cy="17" r="3" />
    </>
  ),
  conversa: <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />,
  diff: (
    <>
      <path d={FOLHA} />
      <path d="M9 11h6M12 8v6M9 17h6" />
    </>
  ),
  revisoes: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M15 3v18" />
    </>
  ),
  terminal: <path d="M4 17l6-5-6-5M12 19h8" />,
  explorar: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M16 8l-2.500 5.500L8 16l2.500-5.500Z" />
    </>
  ),
  criar: <path d="M10 4l1.800 5.200L17 11l-5.200 1.800L10 18l-1.800-5.200L3 11l5.200-1.800ZM18.500 3v4M16.500 5h4M18.500 16v4M16.500 18h4" />,
  bug: (
    <path d="M9 8V7a3 3 0 0 1 6 0v1M7 10a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v5a5 5 0 0 1-10 0ZM12 12v8M7 13H3M17 13h4M7.500 9.500L4 6M16.500 9.500L20 6M7.500 17L4 20M16.500 17l3.500 3" />
  ),
  enviar: <path d="M12 19V5M5 12l7-7 7 7" />,
  chevronBaixo: <path d="M6 9l6 6 6-6" />,
  chevronDireita: <path d="M9 6l6 6-6 6" />,
  fechar: <path d="M6 6l12 12M18 6L6 18" />,
  copiar: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
    </>
  ),
  check: <path d="M20 6L9 17l-5-5" />,
  alerta: <path d="M10.300 4a2 2 0 0 1 3.400 0l8 14a2 2 0 0 1-1.700 3H4a2 2 0 0 1-1.700-3ZM12 9v4M12 17h.01" />,
  mais: <path d="M12 5v14M5 12h14" />,
  git: (
    <>
      <circle cx="6" cy="5" r="2.500" />
      <circle cx="6" cy="19" r="2.500" />
      <circle cx="18" cy="7" r="2.500" />
      <path d="M6 7.500v9M18 9.500c0 5-6 4.500-11.500 7.500" />
    </>
  ),
  setaDireita: <path d="M5 12h14M12 5l7 7-7 7" />,
  revisao: (
    <>
      <path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 14l2 2 4-4" />
      <rect x="9" y="2" width="6" height="4" rx="1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.500h.01" />
    </>
  )
}

export function Icone({ nome, tamanho = 17, className }: PropsVetor & { nome: NomeIcone }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {ICONES[nome]}
    </svg>
  )
}
