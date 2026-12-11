import type { ReactNode } from 'react'

/**
 * Line icons for badges, monthly challenges and journeys, drawn in the same
 * style as UiIcons (24px grid, 1.75 stroke, round caps).
 *
 * The data files and stored activity rows keep their emoji as a stable key
 * (`badge_icon`, `journey_icon`), so this maps those keys to drawings rather
 * than changing what is saved. Anything without a drawing, such as a country
 * flag on a passport stamp, is shown as it is.
 */
const GLYPHS: Record<string, ReactNode> = {
  // Wine glass: First Pour, style sampler challenge
  '🍷': (
    <>
      <path d="M7 3h10l-.4 4.6a4.6 4.6 0 0 1-9.2 0z" />
      <path d="M7.3 7h9.4" />
      <path d="M12 12.4V20" />
      <path d="M8.5 20.5h7" />
    </>
  ),
  // Globe: Globetrotter, new countries
  '🌍': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.5 2.6 3.75 5.6 3.75 9s-1.25 6.4-3.75 9c-2.5-2.6-3.75-5.6-3.75-9S9.5 5.6 12 3z" />
    </>
  ),
  // Clipboard: Curator
  '📋': (
    <>
      <rect x="5" y="4.5" width="14" height="16.5" rx="2" />
      <rect x="9" y="2.75" width="6" height="3.5" rx="1" />
      <path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" />
    </>
  ),
  // Plane: Traveler, new places challenge
  '✈': (
    <path d="M12 2.75c.85 0 1.4.85 1.4 1.9v4.6l6.85 4.4v1.6l-6.85-2v4.4l2.2 1.7v1.6L12 20.1l-3.6.85v-1.6l2.2-1.7v-4.4l-6.85 2v-1.6l6.85-4.4v-4.6c0-1.05.55-1.9 1.4-1.9z" />
  ),
  // Two people: Social, share-a-bottle challenge
  '👥': (
    <>
      <circle cx="9" cy="8" r="3.25" />
      <path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <path d="M15.25 4.9a3.25 3.25 0 0 1 0 6.2" />
      <path d="M17 14.2c2.4.55 4 2.45 4 5.3" />
    </>
  ),
  // Compass: Pathfinder, journey challenge
  '🧭': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.6 8.4 13.6 13.6 8.4 15.6 10.4 10.4z" />
    </>
  ),
  // Two flutes: Host, Champagne, sparkling challenge
  '🥂': (
    <>
      <g transform="translate(10.1 3.25) rotate(14)">
        <path d="M-2 0h4l-.35 6.2a1.65 1.65 0 0 1-3.3 0z" />
        <path d="M0 7.9V16M-2 16.5h4" />
      </g>
      <g transform="translate(13.9 3.25) rotate(-14)">
        <path d="M-2 0h4l-.35 6.2a1.65 1.65 0 0 1-3.3 0z" />
        <path d="M0 7.9V16M-2 16.5h4" />
      </g>
    </>
  ),
  // Tag: tasting notes challenge
  '🏷': (
    <>
      <path d="M3.5 12.1V4.5a1 1 0 0 1 1-1h7.6a1 1 0 0 1 .7.3l7.9 7.9a1 1 0 0 1 0 1.4l-7.6 7.6a1 1 0 0 1-1.4 0l-7.9-7.9a1 1 0 0 1-.3-.7z" />
      <circle cx="8" cy="8" r="1.4" />
    </>
  ),
  // Sliders: taste profile challenge
  '🎚': (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  // Balance scale: value rating challenge
  '⚖': (
    <>
      <path d="M12 3.5V20M8 20.5h8M5 6.5h14" />
      <path d="M6.5 6.5 3.5 13a3 3 0 0 0 6 0z" />
      <path d="M17.5 6.5 14.5 13a3 3 0 0 0 6 0z" />
    </>
  ),
  // Hourglass: aged wine challenge
  '⏳': (
    <>
      <path d="M6.5 3h11M6.5 21h11" />
      <path d="M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9" />
    </>
  ),
  // Sun over hills: Tuscany
  '🌄': (
    <>
      <path d="M8 13a4 4 0 0 1 8 0" />
      <path d="M12 4.5V6.5M6.3 7.3l1.4 1.4M17.7 7.3l-1.4 1.4" />
      <path d="M2.5 19.5c2.6-3.6 5.8-5.5 9.5-5.5s6.9 1.9 9.5 5.5" />
    </>
  ),
  // Grape bunch: Burgundy
  '🍇': (
    <>
      <path d="M12 6.75V3.5M12 4.5c1.4-1.3 3.4-1.4 5-.3" />
      <circle cx="8.25" cy="9" r="2" />
      <circle cx="12" cy="9" r="2" />
      <circle cx="15.75" cy="9" r="2" />
      <circle cx="10.1" cy="12.6" r="2" />
      <circle cx="13.9" cy="12.6" r="2" />
      <circle cx="12" cy="16.2" r="2" />
    </>
  ),
  // Castle: Rioja
  '🏰': (
    <>
      <path d="M3.5 21V8.5h3V11h3V8.5h5V11h3V8.5h3V21z" />
      <path d="M10 21v-3.5a2 2 0 0 1 4 0V21" />
    </>
  ),
  // Mountain: Piedmont
  '🏔': (
    <>
      <path d="M2.5 20 9.5 7l4 7.2 2.5-3.7 5.5 9.5z" />
      <path d="M7.5 10.7l2 1.2 1.8-1.3" />
    </>
  ),
  // Kiwi fruit: Marlborough
  '🥝': (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M16.25 13.76L17.45 14.26M13.76 16.25L14.26 17.45M10.24 16.25L9.74 17.45M7.75 13.76L6.55 14.26M7.75 10.24L6.55 9.74M10.24 7.75L9.74 6.55M13.76 7.75L14.26 6.55M16.25 10.24L17.45 9.74" />
    </>
  ),
  // Car, side view: Napa
  '🚗': (
    <>
      <path d="M5.1 16.5H2.75v-2.9a1 1 0 0 1 .75-.97L7 11.75l2.3-3.4a2 2 0 0 1 1.66-.85h3.62a2 2 0 0 1 1.52.7l3 3.55 1.6.5a1 1 0 0 1 .7.95v3.3h-2.3" />
      <path d="M8.9 16.5h6.2M7 11.75h12.4M12.75 7.5v4.25" />
      <circle cx="7" cy="16.5" r="1.9" />
      <circle cx="17" cy="16.5" r="1.9" />
    </>
  ),
  // River waves: Douro
  '🌊': (
    <path d="M2.5 8c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 3-1.5M2.5 12.75c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 3-1.5M2.5 17.5c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 3-1.5" />
  ),
  // Hills and a river: Mosel
  '🏞': (
    <>
      <path d="M2.5 17.5 8.5 9.5l3.6 4.8 3.4-4.8 6 8" />
      <path d="M7.5 21c2-2 6-1 8.5-3.5" />
    </>
  ),
  // Gum leaf: Barossa
  '🦘': (
    <>
      <path d="M5 19C5 11 11 5 19 5c0 8-6 14-14 14z" />
      <path d="M5 19 14.5 9.5" />
    </>
  ),
}

/** Drops emoji variation selectors so '🏔️' and '🏔' find the same drawing. */
function glyphKey(icon: string): string {
  return icon.replace(/️/g, '').trim()
}

interface Props {
  icon: string
  className?: string
}

/**
 * Sized at 1em in the current text colour, so it takes the place of the emoji
 * it replaces without layout changes.
 */
export function MilestoneGlyph({ icon, className = 'milestone-glyph' }: Props) {
  const drawing = GLYPHS[glyphKey(icon)]
  if (!drawing) return <>{icon}</>
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      {drawing}
    </svg>
  )
}
