import { REGIONS, VARIETALS } from '../scanner'
import type { Wine, WineType } from '../types'

/**
 * The words in a wine's name and winery, and what each one says about it:
 * grape, place, colour, style, or something only this wine is called.
 * `sameBottle.ts` compares wines with it.
 */

/** Words that never tell two wines apart. */
const FILLER = new Set([
  'the', 'and', 'by', 'wine', 'wines', 'winery', 'company', 'co', 'estate', 'estates', 'vineyard', 'vineyards',
  'cellars', 'domaine', 'chateau', 'bodega', 'bodegas', 'tenuta', 'cantina', 'weingut', 'nv', 'bottled',
  'de', 'di', 'da', 'do', 'la', 'le', 'les', 'du', 'des', 'del', 'della', 'dei', 'von', 'van', 'las', 'los', 'el',
  'ava', 'aoc', 'aop', 'doc', 'docg', 'doca', 'dop', 'igt', 'igp', 'of', 'grown',
  // Country and state codes
  'us', 'ca', 'calif', 'or', 'wa', 'ny', 'nz', 'au', 'fr', 'za',
])

/** How it is served: "Merlot, glass", "Glass of Merlot", "Pinot Noir 6oz". */
const SERVINGS = new Set(['glass', 'bottle', 'btl', 'magnum'])
/**
 * A size, or a whole word to step over: a size never starts inside a word ("x12oz").
 * iOS 15.0 can't parse a lookbehind (#519), so what follows a unit's letters ("6oz9") is
 * captured with it. "%" isn't a letter, so another size can follow it ("13%6oz").
 */
const SIZE_OR_WORD =
  /(?:\d+(?:[.,]\d+)?\s*(?:oz|ml|cl)|\d[.,]\d+\s*l)(?![\p{L}'’])([\p{L}\p{N}]*)|\d+(?:[.,]\d+)?\s*%(?![\p{L}'’])|([\p{L}\p{N}]+)/giu

/** Swaps each serving size for a space. */
export function dropServingSizes(text: string): string {
  return text.replace(SIZE_OR_WORD, (_, rest: string = '', word?: string) => word ?? ` ${rest}`)
}

/** Spellings of the same word. */
const WORD_ALIASES: Record<string, string> = {
  et: 'and', ch: 'chateau', cab: 'cabernet', sauv: 'sauvignon', chard: 'chardonnay', zin: 'zinfandel',
  st: 'saint', ste: 'saint', sainte: 'saint', '1er': 'premier',
  reserva: 'reserve', riserva: 'reserve', icewine: 'ice', eiswein: 'ice',
}

const COLOUR_WORDS: Record<string, WineType> = {
  rose: 'Rosé', rosado: 'Rosé', rosato: 'Rosé',
  red: 'Red', rouge: 'Red', rosso: 'Red', tinto: 'Red',
  white: 'White', blanc: 'White', blanco: 'White', bianco: 'White', branco: 'White',
}

/** Style and quality words. Both names need them, but many producers use them, so they identify nothing. */
const STYLE_WORDS = new Set([
  'reserve', 'special', 'selection', 'select', 'limited', 'edition', 'private', 'house', 'table', 'blend', 'cuvee',
  'sweet', 'nature', 'natural', 'zero', 'organic', 'blancs', 'noirs',
  'grand', 'grande', 'gran', 'premier', 'cru', 'crus', 'classe', 'superiore', 'superieur', 'classico', 'village', 'villages',
  'old', 'vine', 'vines', 'vieilles', 'vignes', 'single', 'barrel', 'vintage', 'crianza', 'joven', 'vin', 'vino',
  'kabinett', 'spatlese', 'auslese', 'beerenauslese', 'trockenbeerenauslese', 'trocken', 'late', 'harvest', 'ice',
  'dessert', 'sparkling', 'tawny', 'ruby', 'lbv', 'year', 'years', 'bin', 'noir', 'gris', 'pinot',
  'oaked', 'unoaked', 'chilled', 'orange', 'nouveau', 'sangria', 'vermouth', 'pet', 'nat', 'argentino',
  'valley', 'county', 'coast', 'hills', 'river', 'mountain', 'district', 'north', 'south',
])

/**
 * Style names many producers sell. Without a shared producer they identify nothing. Matched whole:
 * "black" or "signature" alone can be part of a cuvée's own name.
 */
export const STYLE_NAMES: readonly (readonly string[])[] = [
  ['fino'], ['amontillado'], ['secco'], ['frizzante'], ['dolce'], ['amabile'], ['selezione'], ['recioto'],
  ['appassimento'], ['vin', 'santo'], ['black', 'label'], ['signature', 'red'], ['classic', 'red'],
  ['founders', 'reserve'], ['winemakers', 'blend'],
  ['manzanilla'], ['oloroso'], ['cream'], ['blue', 'label'], ['red', 'label'], ['winemakers', 'selection'],
  ['signature', 'blend'], ['classic'], ['family', 'reserve'], ['proprietary'], ['no'], ['number'], ['lot'], ['batch'],
]

/** One letter from a place, but a word of its own: Catena's Malbec Argentino isn't their Malbec. */
const NOT_MISREAD = new Set(['argentino'])

/** How dry it is. */
const SWEETNESS_WORDS = new Set(['brut', 'extra', 'dry', 'sec', 'demi', 'doux'])

/** Entries of the app's grape list that name a place, a colour or a style instead. */
const NOT_GRAPES = new Set([
  'champagne', 'prosecco', 'cava', 'cremant', 'port', 'sherry', 'madeira', 'tokaji', 'sauternes', 'muscadet',
  'rose', 'rosado', 'rosato', 'ice', 'bordeaux blanc', 'white bordeaux', 'red bordeaux', 'blanc blancs', 'blanc noirs',
])

const GRAPE_ALIASES: Record<string, string> = {
  shiraz: 'syrah', primitivo: 'zinfandel', garnacha: 'grenache', monastrell: 'mourvedre', carignane: 'carignan',
  'pinot gris': 'pinot grigio', 'pinot bianco': 'pinot blanc', 'pinot nero': 'pinot noir', 'ugni blanc': 'trebbiano',
  cabernet: 'cabernet sauvignon', sauvignon: 'sauvignon blanc', gruner: 'gruner veltliner', chenin: 'chenin blanc',
  cannonau: 'grenache', meritage: 'bordeaux blend',
}

/** Entries of the grape list that say a colour, not which grape. */
const BLENDS = new Set(['red blend', 'white blend', 'bordeaux blend', 'rhone blend', 'gsm', 'super tuscan'])

/** Grape names the app's list doesn't have. White Zinfandel is a rosé, and not a Zinfandel. */
const MORE_GRAPES: [string, WineType][] = [
  ['cabernet', 'Red'], ['sauvignon', 'White'], ['pinot nero', 'Red'], ['pinot bianco', 'White'],
  ['white zinfandel', 'Rosé'], ['nero davola', 'Red'], ['gruner', 'White'], ['chenin', 'White'],
  // Without these, "Xinomavro" alone would read as one maker's wine.
  ['xinomavro', 'Red'], ['agiorgitiko', 'Red'], ['dornfelder', 'Red'], ['nero di troia', 'Red'], ['counoise', 'Red'],
  ['cannonau', 'Red'],
]

/** Common appellations the app's region list doesn't have. Names after = are the same place. */
const MORE_REGIONS = `
napa valley = napa
sonoma = sonoma county | sonoma valley
sonoma coast | sonoma mountain | green valley | arroyo seco | santa clara valley
alexander valley | dry creek valley = dry creek | knights valley | russian river = russian river valley
rutherford | oakville | saint helena | stags leap district | howell mountain | mount veeder | spring mountain
diamond mountain | atlas peak | coombsville | calistoga | yountville | carneros = los carneros
anderson valley | mendocino = mendocino county | lodi | monterey = monterey county | santa lucia highlands
santa rita hills = sta rita hills | santa maria valley | santa ynez valley | santa barbara = santa barbara county
edna valley | livermore valley | sierra foothills | amador county = amador | central coast | north coast
willamette valley = willamette | rogue valley | umpqua valley | dundee hills | eola amity hills | yamhill carlton | columbia valley
walla walla valley = walla walla | red mountain | yakima valley | horse heaven hills
burgundy = bourgogne | beaujolais | beaujolais villages | cote de nuits | cote de beaune | cote d'or | maconnais
macon = macon villages | chassagne montrachet | puligny montrachet | batard montrachet | montrachet | meursault
gevrey chambertin | chambertin | chambolle musigny | morey saint denis | vosne romanee | nuits saint georges
clos vougeot = clos de vougeot | vougeot | aloxe corton | corton charlemagne | corton | pommard | volnay | savigny les beaune
beaune | santenay | mercurey | givry | rully | saint aubin | marsannay | fixin | pouilly fuisse | saint veran | vire clesse
fleurie | morgon | moulin a vent | brouilly | cote de brouilly | julienas | chiroubles | chenas | regnie
petit chablis | medoc | haut medoc | saint julien | saint estephe | moulis | listrac | graves | pessac leognan
pomerol | lalande de pomerol | fronsac | entre deux mers | cotes de bordeaux | bordeaux superieur | barsac | sauternes
loire = loire valley | pouilly fume | vouvray | chinon | bourgueil | saumur | saumur champigny | anjou | savennieres
touraine | menetou salon | quincy | muscadet = muscadet sevre et maine
rhone = rhone valley | cotes du rhone | cotes du rhone villages | chateauneuf du pape = chateauneuf | gigondas | vacqueyras
hermitage | crozes hermitage | cote rotie | condrieu | cornas | saint joseph | tavel | lirac | rasteau | cairanne | ventoux
bandol | provence = cotes de provence | saint chinian | fitou | cotes du roussillon | languedoc = coteaux du languedoc = pays d'oc
cotes de gascogne | beaumes de venise | coteaux d'aix en provence | minervois | corbieres | picpoul de pinet | cahors | madiran | jura
roussillon | limoux | cremant | champagne | cava | prosecco = prosecco superiore | valdobbiadene | franciacorta
tuscany = toscana | bolgheri | maremma | chianti | chianti classico | chianti rufina | carmignano
brunello di montalcino = brunello | montalcino | rosso di montalcino | vino nobile di montepulciano = vino nobile
rosso di montepulciano | vernaccia di san gimignano | morellino di scansano
piedmont = piemonte | barolo | barbaresco | langhe | alba | asti | roero | gavi | monferrato | gattinara
valpolicella | valpolicella ripasso | ripasso | amarone della valpolicella = amarone = amarone classico = amarone della valpolicella classico | soave | bardolino | lugana
alto adige | trentino | collio | friuli = friuli venezia giulia | etna | sicily = sicilia = terre siciliane | puglia = apulia | salento
sardinia = sardegna | umbria | orvieto | montefalco | marche | rosso piceno | manduria | taurasi | vulture | abruzzo | campania
rioja = rioja alta | rioja alavesa | ribera del duero = ribera | rueda | toro | bierzo | navarra | montsant | penedes
priorat = priorato | rias baixas | txakoli | jumilla | jerez | sherry | port = porto | douro = douro valley | dao | bairrada | madeira
mosel | rheingau | rheinhessen | pfalz | nahe | baden | franken | wachau | kamptal | kremstal | burgenland | tokaj = tokaji
barossa = barossa valley | eden valley | clare valley | mclaren vale | coonawarra | adelaide hills | yarra valley
mornington peninsula | margaret river | hunter valley | heathcote | tasmania
marlborough | wairau valley | awatere valley | central otago | hawkes bay | martinborough | wairarapa | waipara | gisborne
mendoza | valle de uco = uco valley | lujan de cuyo | maipu | agrelo | gualtallary | salta | cafayate | patagonia
maipo = maipo valley | colchagua = colchagua valley | casablanca = casablanca valley | aconcagua | leyda | rapel | maule
stellenbosch | swartland | paarl | franschhoek | constantia | walker bay | hemel en aarde | elgin
okanagan = okanagan valley | niagara peninsula = niagara | bekaa valley = bekaa | santorini | naoussa | nemea
`

/** Places wide enough to hold many regions: "California" never disagrees with "Napa Valley". */
const WIDE_PLACES = [
  'usa', 'california', 'oregon', 'washington', 'washington state', 'new york', 'texas', 'virginia', 'canada',
  'france', 'italy', 'italia', 'spain', 'espana', 'portugal', 'germany', 'austria', 'hungary', 'greece', 'lebanon',
  'argentina', 'chile', 'australia', 'south australia', 'western australia', 'victoria', 'new zealand', 'south africa',
]

/** Lowercase words with accents, apostrophes and punctuation gone and spellings evened out. Filler stays. */
export function wineWords(text: string): string[] {
  const words = dropServingSizes(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .replace(/ß/g, 'ss')
    .replace(/(^|[^\p{L}])[dl]['’‘`´](?=\p{L})/gu, '$1')
    .replace(/['’‘`´]/g, '')
    .replace(/(^|[^\p{L}])bin(?=\d)/gu, '$1bin ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (Object.hasOwn(WORD_ALIASES, word) ? WORD_ALIASES[word]! : word))
    .filter((word) => word !== 'and' && !/^(19[5-9]\d|20\d{2})$/.test(word))
  while (words.length > 1 && SERVINGS.has(words[words.length - 1]!)) words.pop()
  if (SERVINGS.has(words[0]!) && words[1] === 'of') words.splice(0, 2)
  // Initials are one word however they are spaced: "G.D. Vajra", "G D Vajra", "GD Vajra".
  const joined: string[] = []
  let initials = false
  for (const word of words) {
    const single = /^\p{L}$/u.test(word)
    if (single && initials) joined[joined.length - 1] += word
    else joined.push(word)
    initials = single
  }
  return joined
}

/** The words that say something about the wine. */
export function tellingWords(text: string): string[] {
  return withoutFiller(wineWords(text))
}

export function withoutFiller(words: readonly string[]): string[] {
  return words.filter((word) => !FILLER.has(word))
}

/** For words whose lengths differ by one at most. */
function oneEditApart(a: string, b: string): boolean {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length) {
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    )
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1)
}

/** The same word, give or take one misread letter in a long one. Numbers have to be exact. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.max(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false
  return oneEditApart(a, b) && !/\d/.test(a + b)
}

interface Phrase {
  words: string[]
  kind: 'grape' | 'region' | 'wide'
  /** One name for every spelling. */
  id: string
  colour?: WineType
}

function buildPhrases(): Map<string, Phrase> {
  const phrases = new Map<string, Phrase>()
  const add = (text: string, phrase: Omit<Phrase, 'words'>) => {
    const words = tellingWords(text)
    const key = words.join(' ')
    if (key && !phrases.has(key)) phrases.set(key, { words, ...phrase })
  }
  for (const [name, colour] of [...VARIETALS, ...MORE_GRAPES]) {
    const key = tellingWords(name).join(' ')
    if (!NOT_GRAPES.has(key)) add(name, { kind: 'grape', id: GRAPE_ALIASES[key] ?? key, colour })
  }
  for (const place of WIDE_PLACES) add(place, { kind: 'wide', id: place })
  for (const group of MORE_REGIONS.split(/[\n|]/)) {
    const names = group.split('=').map((name) => name.trim())
    for (const name of names) add(name, { kind: 'region', id: names[0]! })
  }
  for (const region of REGIONS) add(region, { kind: 'region', id: tellingWords(region).join(' ') })
  return phrases
}

/** Every known grape and place, by its words. */
const PHRASES = buildPhrases()
const LONGEST_PHRASE = Math.max(...[...PHRASES.values()].map((phrase) => phrase.words.length))
const PHRASE_WORDS = [...new Set([...PHRASES.values()].flatMap((phrase) => phrase.words))]

/** Part of a name: a grape, a place, a colour, how dry it is, or a word of its own. */
export interface Piece {
  words: string[]
  kind: Phrase['kind'] | 'colour' | 'sweetness' | 'rest'
  id: string
  colour?: WineType
}

export interface NameParts {
  grapes: Set<string>
  regions: Set<string>
  /** The colour the words state outright: rosé, blanc, rouge. */
  colour: WineType | null
  /** The colour of the grapes named, when they agree. */
  grapeColour: WineType | null
  sweetness: string[]
  /** Everything else: cuvée, bin number, Reserve. */
  rest: string[]
}

/** The places in a saved region that the lists don't know, one per comma. */
export function unknownPlaces(region: string): string[] {
  return region
    .split(/[,;/()]/)
    .map((part) => tellingWords(part).join(' '))
    .filter((part) => part && !PHRASES.has(part))
}

/** Sort a name's words into pieces. `places` are ones the lists may not know. */
export function readPieces(words: readonly string[], places: readonly string[] = [], exact = false): Piece[] {
  const phraseFor = (key: string): Omit<Phrase, 'words'> | undefined =>
    PHRASES.get(key) ?? (places.includes(key) ? { kind: 'region', id: key } : undefined)
  const longest = Math.max(LONGEST_PHRASE, ...places.map((place) => place.split(' ').length))

  const left: (string | null)[] = [...words]
  const pieces: Piece[] = []
  const take = (spelled: readonly string[]) => {
    for (let size = Math.min(longest, left.length); size > 0; size--) {
      for (let at = 0; at + size <= left.length; at++) {
        if (left.slice(at, at + size).includes(null)) continue
        const phrase = phraseFor(spelled.slice(at, at + size).join(' '))
        if (!phrase) continue
        pieces.push({ ...phrase, words: words.slice(at, at + size) })
        left.fill(null, at, at + size)
      }
    }
  }
  // Exact spellings first, so "Santa Barbara" is a place before "Barbara" is a misread Barbera.
  take(words)
  if (!exact && left.some((word) => word != null)) {
    const known = [...places.flatMap((place) => place.split(' ')), ...PHRASE_WORDS]
    const spell = (word: string) => known.find((w) => w === word) ?? known.find((w) => sameWord(w, word)) ?? word
    take(left.map((word) => (word == null ? '' : NOT_MISREAD.has(word) ? word : spell(word))))
  }

  left.forEach((word, i) => {
    if (word == null) return
    const blancDe = word === 'blanc' && (left[i + 1] === 'blancs' || left[i + 1] === 'noirs')
    if (!blancDe && Object.hasOwn(COLOUR_WORDS, word)) {
      pieces.push({ words: [word], kind: 'colour', id: word, colour: COLOUR_WORDS[word] })
    } else {
      pieces.push({ words: [word], kind: SWEETNESS_WORDS.has(word) ? 'sweetness' : 'rest', id: word })
    }
  })
  return pieces
}

export function sumUp(pieces: readonly Piece[]): NameParts {
  const ids = (kind: Piece['kind']) => pieces.filter((piece) => piece.kind === kind).map((piece) => piece.id)
  const colours = (kind: Piece['kind']) => pieces.filter((piece) => piece.kind === kind).map((piece) => piece.colour!)
  const stated = colours('colour')
  const grapeColours = new Set(colours('grape'))
  return {
    grapes: new Set(ids('grape')),
    regions: new Set(ids('region')),
    colour: stated.includes('Rosé') ? 'Rosé' : (stated[0] ?? null),
    grapeColour: grapeColours.size === 1 ? [...grapeColours][0]! : null,
    sweetness: ids('sweetness'),
    rest: ids('rest'),
  }
}

/** The grapes named, leaving out "Red Blend" and the like. */
export function realGrapes(parts: NameParts): string[] {
  return [...parts.grapes].filter((grape) => !BLENDS.has(grape))
}

/** True for a word only this wine or its maker would use: not a style word or a short number. */
export function isIdentifyingWord(word: string): boolean {
  return !STYLE_WORDS.has(word) && !SWEETNESS_WORDS.has(word) && !/^\d{1,2}$/.test(word)
}

/** Nothing but grapes, places and colours: "Cabernet Sauvignon", "Chianti Classico", "Rosé", "Malbec Argentino". */
export function isGrapeOrRegionOnly(name: string, ownRegion?: string): boolean {
  return !readPieces(tellingWords(name), unknownPlaces(ownRegion ?? '')).some(
    (piece) => (piece.kind === 'rest' && !NOT_MISREAD.has(piece.id)) || piece.kind === 'sweetness',
  )
}

/** Two wines can't be told to be the same by a shared grape or place when one of them has no producer. */
export function producerMissing(
  a: { name: string; winery?: string; region?: string },
  b: Pick<Wine, 'winery' | 'region'>,
): boolean {
  if (Boolean(a.winery?.trim()) === Boolean(b.winery?.trim())) return false
  return isGrapeOrRegionOnly(a.name, `${a.region ?? ''},${b.region ?? ''}`)
}
