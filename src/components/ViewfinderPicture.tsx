import type { ReactNode } from 'react'
import type { FinderMode } from '../lib/viewfinderCopy'

/* Drawn examples for the Add tab's frame. What is drawn in them (glass, paper, a shop's
   bottles) keeps its own colours in both themes; what belongs to the app uses tokens. */

const INK = '#231f20'
const PAPER = '#f3ead9'
const CAPSULE = '#b5213a'
const LABEL_RED = '#8c2b3a'

/** The frame's four corners. */
function Corners({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const [long, round, right, bottom] = [26, 10, x + w, y + h]
  return (
    <path
      className="finder-corners"
      d={[
        `M${x} ${y + long}V${y + round}Q${x} ${y} ${x + round} ${y}H${x + long}`,
        `M${right - long} ${y}H${right - round}Q${right} ${y} ${right} ${y + round}V${y + long}`,
        `M${right} ${bottom - long}V${bottom - round}Q${right} ${bottom} ${right - round} ${bottom}H${right - long}`,
        `M${x + long} ${bottom}H${x + round}Q${x} ${bottom} ${x} ${bottom - round}V${bottom - long}`,
      ].join(' ')}
    />
  )
}

function Bottle({ x, y, scale, glass, children }: { x: number; y: number; scale: number; glass: string; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d="M-9 0h18v44c0 16 25 22 25 48v150q0 8-8 8h-52q-8 0-8-8v-150c0-26 25-32 25-48Z" fill={glass} />
      <rect x="-10" y="-2" width="20" height="18" rx="3" fill={CAPSULE} />
      {children}
    </g>
  )
}

/** What a scan read, on a tag. */
function Tag({ x, y, width, children }: { x: number; y: number; width: number; children: string }) {
  return (
    <g>
      <rect x={x} y={y} width={width} height="32" rx="16" fill="#fff" stroke={INK} strokeOpacity=".12" />
      <circle cx={x + 16} cy={y + 16} r="5" fill="#2f7d4f" />
      <text x={x + 27} y={y + 21} fontSize="14" fontWeight="600" fill={INK}>
        {children}
      </text>
    </g>
  )
}

function LabelPicture() {
  return (
    <svg viewBox="0 8 320 250" role="img" aria-label="Example: a wine label in the frame, read as Hollow Creek, Syrah, 2021">
      <Bottle x={160} y={8} scale={1.12} glass="var(--finder-glass)">
        <rect x="-34" y="108" width="68" height="100" rx="3" fill={PAPER} />
        <path d="M-22 134Q-8 114 0 134T22 134" fill="none" stroke={LABEL_RED} strokeWidth="3" />
        <g className="finder-print" textAnchor="middle" fill={INK}>
          <text y="156" fontSize="15">Hollow</text>
          <text y="172" fontSize="15">Creek</text>
          <text y="192" fontSize="9" letterSpacing="2">SYRAH</text>
          <text y="203" fontSize="9">2021</text>
        </g>
        <path d="M-18 180h36" stroke={INK} />
      </Bottle>
      <Corners x={105} y={108} w={110} h={142} />
      <path className="finder-corners" strokeWidth="2" opacity=".8" d="M112 185h96" />
      <Tag x={188} y={92} width={128}>Hollow Creek</Tag>
      <Tag x={12} y={160} width={76}>Syrah</Tag>
      <Tag x={214} y={224} width={70}>2021</Tag>
    </svg>
  )
}

const LIST = [
  ['Harbor Point Chardonnay', 14],
  ['Cask & Cove Rosé', 12],
  ['Old Ferry Red Blend', 16],
  ['Marsh Lane Pinot Noir', 18],
] as const

function MenuPicture() {
  return (
    <svg viewBox="0 0 320 300" role="img" aria-label="Example: a wine list in the frame, with one wine marked as the top pick">
      <g transform="rotate(-2 160 150)">
        <rect x="60" y="28" width="200" height="248" rx="6" fill={PAPER} />
        <g className="finder-print" fill={INK}>
          <text x="163" y="60" fontSize="17" letterSpacing="6" textAnchor="middle">WINE</text>
          {LIST.map(([name, price], i) => {
            const y = 102 + i * 44
            return (
              <g key={name}>
                {i === 2 && <rect x="68" y={y - 22} width="184" height="42" rx="8" fill="#f0c977" />}
                <text x="80" y={y} fontSize="11.5">{name}</text>
                <text className="finder-small-print" x="80" y={y + 13} fontSize="9">glass {price}</text>
              </g>
            )
          })}
        </g>
        <path d="M130 72h60" stroke={LABEL_RED} strokeWidth="2" />
      </g>
      <Corners x={36} y={14} w={248} h={276} />
      <Tag x={196} y={148} width={96}>Top pick</Tag>
    </svg>
  )
}

const SHELF = [
  ['#41503a', '#efe6d5'],
  ['#6d1f2e', '#e9c7b4'],
  ['#2b2430', '#d9e0d2'],
  ['#7a5a2c', '#f6efe1'],
  ['#2f4650', '#e8d9a8'],
  ['#5a1b33', '#e6d3df'],
] as const
const PICKED = 3

function ShelfPicture() {
  return (
    <svg viewBox="0 20 320 270" role="img" aria-label="Example: a shop shelf in the frame, with one bottle marked as the top pick">
      {SHELF.map(([glass, label], i) => (
        <Bottle
          key={glass}
          x={40 + i * 48}
          y={i === PICKED ? 64 : 78 + (i % 2) * 10}
          scale={i === PICKED ? 0.74 : 0.68 - (i % 2) * 0.04}
          glass={glass}
        >
          <rect x="-30" y="132" width="60" height="68" rx="3" fill={label} />
          <path d="M-18 154h36M-12 168h24" stroke={INK} strokeWidth="5" />
        </Bottle>
      ))}
      <rect x="8" y="255" width="304" height="10" rx="3" fill="var(--finder-shelf)" />
      <Corners x={14} y={44} w={292} h={236} />
      <rect x="162" y="56" width="44" height="202" rx="14" fill="none" stroke="#f0c977" strokeWidth="4" />
      <Tag x={136} y={30} width={96}>Top pick</Tag>
    </svg>
  )
}

const PICTURES = { label: LabelPicture, menu: MenuPicture, shelf: ShelfPicture }

export function ViewfinderPicture({ mode }: { mode: FinderMode }) {
  const Picture = PICTURES[mode]
  return (
    <div className={`finder-picture${mode === 'label' ? ' is-label' : ''}`}>
      <span className="finder-example" aria-hidden="true">
        Example
      </span>
      <Picture />
    </div>
  )
}
