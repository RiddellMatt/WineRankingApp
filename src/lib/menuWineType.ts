import { VARIETALS } from '../scanner'
import { WINE_TYPES, type WineType } from '../types'
import { foldText } from './menuWords'

/**
 * What type a wine on a menu or shelf is, from the words printed on its line
 * and the heading above it. Null means nothing says, and nobody may read that
 * as red (#537). `guessWineType` is the form's looser guess, which the person sees
 * and can change; this one is shown as a fact, so a place that makes both colours
 * (Rioja, Napa Valley, Chassagne-Montrachet) is never enough.
 */

type Entry = readonly [phrase: string, type: WineType | null]

/** Lower case, no accents, single spaces, "St." as "Saint". Words are then whole when a space is on both sides. */
function plainWords(text: string): string {
  const spaced = foldText(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return ` ${spaced} `.replace(/ (?:st|ste) /g, ' saint ')
}

const list = (type: WineType | null, phrases: string): Entry[] =>
  phrases.split('|').map((phrase) => [plainWords(phrase).trim(), type] as const)

const longestFirst = (entries: Entry[]) => [...entries].sort((a, b) => b[0].length - a[0].length)

/** Every phrase found, longest first. Found words are used up: "Grenache Blanc" isn't also Grenache. */
function takeAll(text: string, entries: Entry[]): { hits: Entry[]; rest: string } {
  const hits: Entry[] = []
  let rest = text
  for (const entry of entries) {
    if (!rest.includes(` ${entry[0]} `)) continue
    hits.push(entry)
    rest = rest.replaceAll(` ${entry[0]} `, ' | ')
  }
  return { hits, rest }
}

/** Producers and vineyards named after a colour, a grape or a place. */
const NAMES = longestFirst(
  list(null, 'cheval blanc|mas blanc|i blanc|mont blanc|giuseppe cortese|marchesi di barolo|tinto fino|cava de|cava d|port phillip|chateau de meursault'),
)

/** Styles that decide the type whatever grape or place is printed. */
const STYLES = longestFirst([
  ...list(
    'Sparkling',
    'champagne|prosecco|cava|cremant|franciacorta|spumante|sekt|cap classique|pet nat|petillant naturel|sparkling|frizzante|brut|blanc de blancs|blanc de noirs|blanc de noir|blanc de meunier|lambrusco|moscato d asti|metodo classico',
  ),
  ...list('Fortified', 'tawny|port|porto|sherry|fino|manzanilla|amontillado|oloroso|madeira|marsala|vermouth|chinato|fortified'),
  // Not Tokaji: it also makes dry wine.
  ...list('Dessert', 'late harvest|ice wine|icewine|eiswein|sauternes|barsac|aszu|puttonyos|vin santo|passito|recioto|beerenauslese|trockenbeerenauslese|dessert wine'),
  ...list('Orange', 'orange wine|skin contact|ramato|amber wine'),
  ...list('Rosé', 'rosado|rosato|white zinfandel'),
  ...list('White', 'blanc sec'),
])

/** Colour words that are part of a wine's name in French, Italian, Spanish and Portuguese. */
const COLOURS = longestFirst([
  ...list('White', 'blanc|blanco|bianco|branco'),
  ...list('Red', 'rouge|rosso|tinto|claret'),
])

/** Grapes the label scan doesn't list, or that lists shorten. */
const GRAPES = longestFirst([
  ...VARIETALS.filter(([, type]) => type === 'Red' || type === 'White').map(([grape, type]) => [plainWords(grape).trim(), type] as const),
  ...list(
    'White',
    'gruner|savagnin|weissburgunder|grauburgunder|sylvaner|friulano|ribolla gialla|timorasso|macabeo|viura|xarel lo|petit manseng|gros manseng|chasselas|jacquere|malagousia|rkatsiteli|fume blanc|vernaccia|trousseau gris|grenache gris',
  ),
  ...list('Red', 'cabernet|spatburgunder|xinomavro|saperavi|poulsard|trousseau|mondeuse|schiava|frappato|rossese|graciano|mazuelo|baga'),
])

/**
 * Places, and German ripeness words, whose wines are nearly always one colour.
 * `null` uses up a name that holds another: Chassagne-Montrachet makes red too.
 */
const PLACES = longestFirst([
  ...list(
    'White',
    'sancerre|pouilly fume|pouilly fuisse|pouilly vinzelles|pouilly loche|vire clesse|saint veran|macon villages|chablis|meursault|puligny montrachet|montrachet|corton charlemagne|' +
      'vouvray|montlouis|savennieres|quincy|muscadet|bouzeron|condrieu|chateau grillet|saint peray|entre deux mers|' +
      'soave|gavi|lugana|frascati|vinho verde|rueda|rias baixas|txakoli|txakolina|kabinett|spatlese|smaragd|federspiel',
  ),
  ...list(
    'Red',
    'barolo|barbaresco|brunello|chianti|amarone|valpolicella|ripasso|vino nobile|taurasi|gattinara|ghemme|ribera del duero|' +
      'pauillac|margaux|saint julien|saint estephe|saint emilion|pomerol|haut medoc|moulis|listrac|' +
      'gevrey chambertin|chambertin|chambolle musigny|vosne romanee|romanee conti|echezeaux|clos de vougeot|clos vougeot|clos de la roche|bonnes mares|richebourg|la tache|nuits saint georges|pommard|volnay|' +
      'cote rotie|cornas|gigondas|vacqueyras|morgon|fleurie|brouilly|moulin a vent|julienas|chenas|chiroubles|regnie',
  ),
  ...list(null, 'chassagne montrachet'),
])

/** A red grape and a white one: a blend that could be either colour. */
export function mixesColours(words: string): boolean {
  const { hits } = takeAll(takeAll(plainWords(words), NAMES).rest, GRAPES)
  return hits.length > 0 && !agreed(hits)
}

/** The one type all of these agree on, and the phrase that said it. */
function agreed(hits: Entry[]): Entry | null {
  const typed = hits.filter(([, type]) => type != null)
  return typed.length > 0 && typed.every(([, type]) => type === typed[0]![1]) ? typed[0]! : null
}

/** After a colour word that ends its phrase: "Three Valleys Red, Sonoma", not "Red Mountain" or "Rose Rock". */
const ENDS = String.raw`(?=\s*(?:$|[,;(|·/–—\d'"’”-]|(?:table |wine|blend)))`
const ENGLISH_WHITE = new RegExp(String.raw`(?:^|[^\p{L}])whites?${ENDS}`, 'u')
const ENGLISH_RED = new RegExp(String.raw`(?:^|[^\p{L}])reds?${ENDS}`, 'u')
const ACCENTED_ROSE = /(?:^|[^\p{L}])ros[éèê](?!\p{L})/iu
/** Without its accent the word is also a flower: "Cascina delle Rose", "Bussia Dardi le Rose", "notes of rose". */
const FLOWER = /(?:^|[^\p{L}])(?:delle|della|di|le|la|les|des|of|and|&)\s+rose(?!\p{L})/gu
const PLAIN_ROSE = new RegExp(String.raw`(?:^|[^\p{L}])rose(?:${ENDS}|\s+(?:of|de|d'))`, 'u')

function saysRose(text: string): boolean {
  return ACCENTED_ROSE.test(text.normalize('NFC')) || PLAIN_ROSE.test(foldText(text).replace(FLOWER, ' '))
}

/** Towns that also name a fortified wine. After a comma they are where the wine is from: "Donnafugata, Marsala". */
const MARSALA_PLACE = /,\s*marsala\s*(?=,|$)/gi
const PORTO_PLACE = /,\s*porto\s*(?=,|$)/gi

/** Region headings that hold a colour or a style. */
const HEADING_NAMES = longestFirst(list(null, 'orange county|orange valley|red mountain|red hills|red hill|white salmon|port phillip'))

export interface MenuWineWords {
  /** The wine as printed, without a producer the scan named separately. */
  name: string
  /** A producer the scan named separately: only a grape or a place in it counts, never a colour. */
  producer?: string
  /** The menu's blurb. Only a grape in it counts: "white peach and rose petals" isn't a type. */
  blurb?: string | null
  /** What the scan says: the heading above the wine, or the type the AI returned. */
  section?: WineType | null
}

export interface MenuWineKind {
  type: WineType | null
  /** The grape, style or place that names a taste profile, or empty. */
  basis: string
}

export function menuWineKind({ name, producer = '', blurb, section = null }: MenuWineWords): MenuWineKind {
  const still = section === 'Red' || section === 'White'
  const wine = name.replace(MARSALA_PLACE, '').replace(still ? PORTO_PLACE : /$^/, '')
  const text = takeAll(plainWords(wine), NAMES).rest
  const grapesIn = (words: string) => agreed(takeAll(words, GRAPES).hits)
  const placesIn = (words: string) => agreed(takeAll(words, PLACES).hits)

  const place = placesIn(text)
  // "Domaine de la Grand'Cour, Champagne, Fleurie" is a vineyard called Champagne.
  const grapes = takeAll(text, GRAPES).hits
  const grape = agreed(grapes)
  /** The grape and the heading say the same: a colour or a place in a name can't change that. */
  const sure = still && grape?.[1] === section
  const styles = takeAll(text, STYLES).hits.filter(([phrase]) => (phrase !== 'champagne' || !place) && !(sure && phrase === 'port'))
  // "Cava Rosado" is sparkling first.
  const style = styles.find(([, type]) => type === 'Sparkling') ?? styles[0]
  const blurbGrape = grapes.length === 0 ? grapesIn(plainWords(blurb ?? '')) : null

  const decide = (): WineType | null => {
    if (style) return style[1]
    // "Billecart-Salmon Rosé" under Champagne is sparkling, and a Riesling under Dessert is sweet.
    if (section && !still) return section
    if (saysRose(name)) return 'Rosé'
    const colour = agreed(takeAll(text, COLOURS).hits)
    if (colour && grape && colour[1] !== grape[1] && !sure) {
      // "Terre Rouge Viognier" is a name: no white grape makes a red wine. A red one can make a white.
      if (grape[1] === 'White') return 'White'
      return new RegExp(` ${grape[0]} (?:blanc|blanco|bianco|branco) `).test(text) ? 'White' : null
    }
    if (colour && !sure) return colour[1]
    if (grape) return grape[1]
    if (section) return section
    if (blurbGrape) return blurbGrape[1]
    // A red and a white grape: a blend that could be either.
    if (grapes.length > 0) return null
    if (place) return place[1]
    const folded = foldText(name)
    const [white, red] = [ENGLISH_WHITE.test(folded), ENGLISH_RED.test(folded)]
    if (white !== red) return white ? 'White' : 'Red'
    const own = takeAll(plainWords(producer), NAMES).rest
    return (grapesIn(own) ?? placesIn(own))?.[1] ?? null
  }

  const type = decide()
  const says = [style, grape, blurbGrape, place].find((entry) => entry && entry[1] === type)
  // Mostly red places with a profile of their own, once something else says the wine is red.
  const mostlyRed = type === 'Red' && !says ? text.match(/ (rioja|beaujolais) /)?.[1] : undefined
  return { type, basis: says?.[0] ?? mostlyRed ?? '' }
}

/**
 * Red grapes rosé is commonly made from, with their other names. Picked from the
 * rosés on the 18 wine lists used to check #537, and tuned on those lists alone.
 */
const ROSE_GRAPES = longestFirst(list('Red', 'grenache|garnacha|mourvedre|monastrell|cinsault|syrah|shiraz|pinot noir|gamay|xinomavro'))

/**
 * "Caymus Cabernet Sauvignon" under "Champagne": the heading over the still wines
 * may have been missed, and only a person can tell, so neither the heading nor the
 * grape decides. Rosé lists often name a red grape, so a Rosé heading stands when
 * the grapes above are all that makes the line read as red. Another red grape, a
 * red place or "Rouge" leaves it open, and so does anything that reads as white.
 */
export function lineDisputes(heading: WineType, name: string): boolean {
  if (heading !== 'Sparkling' && heading !== 'Rosé') return false
  const { type } = menuWineKind({ name })
  if (heading === 'Rosé' && type === 'Red') {
    const { hits, rest } = takeAll(plainWords(name), ROSE_GRAPES)
    return hits.length === 0 || menuWineKind({ name: rest }).type === 'Red'
  }
  return type === 'Red' || type === 'White'
}

const HEADING_COLOURS: [RegExp, WineType][] = [
  [/ (?:champagnes?|sparkling|sparklers|bubbles|bubbly|bulles|prosecco|cava|cremant|spumante|franciacorta) /, 'Sparkling'],
  [/ (?:roses?|rosado|rosato|pink) /, 'Rosé'],
  [/ (?:whites?|blancs?|blancos?|bianco|bianchi) /, 'White'],
  [/ (?:reds?|rouges?|tintos?|rosso|rossi) /, 'Red'],
  [/ (?:orange|amber|skin contact) /, 'Orange'],
  [/ (?:dessert|sweet) /, 'Dessert'],
  [/ (?:ports?|sherry|sherries|madeira|fortified) /, 'Fortified'],
]

export interface HeadingType {
  type: WineType | null
  /** `colour`: "White Wines". `grape` and `place`: a smaller heading inside one. `none`: it says neither. */
  from: 'colour' | 'grape' | 'place' | 'none'
}

/** The type a heading gives the wines under it. Two types ("White & Rosé") give none. */
export function headingType(line: string): HeadingType {
  const text = takeAll(plainWords(line), HEADING_NAMES).rest
  // "Blanc de Blancs", "Sauvignon Blanc", "Red Blends": not a colour section.
  const { hits, rest } = takeAll(text, longestFirst([...GRAPES, ...list('Sparkling', 'blanc de blancs|blanc de noirs')]))
  const colours = HEADING_COLOURS.filter(([pattern]) => pattern.test(rest)).map(([, type]) => type)
  if (colours.length > 0) {
    // "Sparkling Rosé" is one kind of wine, "Sparkling & Rosé" is two.
    const sparklingRose = colours.length === 2 && colours[0] === 'Sparkling' && colours[1] === 'Rosé' && !/&|\+|\/|,|\band\b/i.test(line)
    return { type: colours.length === 1 || sparklingRose ? colours[0]! : null, from: 'colour' }
  }
  const kinds = hits.length > 0 ? hits : takeAll(text, PLACES).hits
  if (kinds.some(([, type]) => type != null)) return { type: agreed(kinds)?.[1] ?? null, from: hits.length > 0 ? 'grape' : 'place' }
  return { type: null, from: 'none' }
}

/** A type as another part of the system sent it, or null when it isn't one of ours. */
export function asWineType(value: unknown): WineType | null {
  return WINE_TYPES.find((type) => type === value) ?? null
}
