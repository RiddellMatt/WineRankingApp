import type { ScanResult } from '../scanner'
import type { WineType } from '../types'
import { menuWineKind } from './menuWineType'
import { canonicalVarietal, isListedVarietal, typeForVarietal, varietalFitsType } from './wineVarietals'

/**
 * The type and grape a label scan gives the add form (#745). A grape alone can't
 * say the type: Chardonnay and Pinot Noir are also in Champagne. So the type is, in order:
 * the one the person tapped, the one the AI states, a style word on the label, the grape's own.
 */

/** Whole words, keeping what comes before them as $1: the oldest iPhones we support can't look behind (iOS 15). */
const words = (pattern: string, flags = 'giu') => new RegExp(String.raw`(^|[^\p{L}])(?:${pattern})(?!\p{L})`, flags)

/** Where a bottler or importer is: "Imported by Hill Wines, Port Washington, NY" isn't a Port. "Late Bottled Vintage Port" is. */
const BOTTLER = words(String.raw`(?:imported|importé|bottled|embouteillé|engarrafado|produced|distributed|shipped)(?!\p{L}).{0,40}?\s(?:by|for|par|por)\s.*`)
const PLACE_IN_ADDRESS = words('port|porto|marsala|madeira')
const NOT_A_STYLE = [
  // The same address when it is on a line of its own. "NV" is a wine without a vintage, not Nevada.
  words(String.raw`port[ \t]+(?:washington|chester|jefferson|townsend|angeles|orchard|charlotte|huron|melbourne|macquarie|lincoln|fairy|elizabeth|elliot|phillip)`),
  words(String.raw`(?:Port|PORT)[ \t]+\p{L}+(?:[ \t]\p{L}+)?,[ \t]*(?!NV)[A-Z]{2}`, 'gu'),
  words(String.raw`porto[ \t]*[,-][ \t]*portugal`),
  // What a still wine was kept in: "Aged in port barrels".
  words(String.raw`(?:port|sherry|madeira|marsala)[ \t]+(?:wine[ \t]+)?(?:barrels?|casks?|pipes?)`),
]
/** A name can go over two lines: "Cascina delle / Rose". Any other line ends its phrase. */
const NAME_GOES_ON = /(^|[^\p{L}])(delle|della|di|le|la|les|des)\s*\n\s*/giu

const STYLES: readonly WineType[] = ['Sparkling', 'Rosé', 'Fortified', 'Dessert', 'Orange']

/** The type a style word on the label gives, wherever it is: "Brut", "Late Harvest", "Tawny". Never Red or White. */
export function labelStyleType(text: string): WineType | undefined {
  const label = NOT_A_STYLE.reduce(
    (rest, pattern) => rest.replace(pattern, '$1 '),
    text.replace(BOTTLER, (address) => address.replace(PLACE_IN_ADDRESS, '$1 ')),
  )
  const { type } = menuWineKind({ name: label.replace(NAME_GOES_ON, '$1$2 ').replace(/\s*\n\s*/g, ' | ') })
  return type && STYLES.includes(type) ? type : undefined
}

export interface LabelTypeInput {
  scan: ScanResult
  /** The AI read the label, so `scan.type` is what it states. The on-device reader's comes from the grape. */
  fromAi: boolean
  /** A type the scan may not change: tapped by the person, or a saved wine's. */
  keptType: WineType | null
  /** The form has a grape already: the scanned one isn't used. */
  hasGrape: boolean
}

export interface LabelType {
  /** Null when the scan has no type to give, or may not give one. */
  type: WineType | null
  /** Empty when there is no grape to fill in. */
  varietal: string
}

export function labelTypeAndGrape({ scan, fromAi, keptType, hasGrape }: LabelTypeInput): LabelType {
  const grape = hasGrape
    ? ''
    : scan.varietal
      ? canonicalVarietal(scan.varietal)
      : scan.name && isListedVarietal(scan.name)
        ? canonicalVarietal(scan.name)
        : ''
  if (keptType) return { type: null, varietal: grape && varietalFitsType(grape, keptType) ? grape : '' }
  const text = scan.rawText || [scan.name, scan.winery, scan.varietal, scan.region].filter(Boolean).join('\n')
  const type = (fromAi && scan.type) || labelStyleType(text) || scan.type || typeForVarietal(grape) || null
  return { type, varietal: grape }
}
