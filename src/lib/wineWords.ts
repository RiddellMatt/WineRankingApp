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
  'ava', 'aoc', 'aop', 'doc', 'docg', 'doca', 'dop', 'igt',
])

/** Spellings of the same word. */
const WORD_ALIASES: Record<string, string> = {
  et: 'and', ch: 'chateau', cab: 'cabernet', sauv: 'sauvignon', chard: 'chardonnay',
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
  'brut', 'extra', 'sec', 'demi', 'doux', 'dry', 'sweet', 'nature', 'natural', 'zero', 'organic', 'blancs', 'noirs',
  'grand', 'grande', 'gran', 'premier', 'cru', 'crus', 'classe', 'superiore', 'superieur', 'classico', 'village', 'villages',
  'old', 'vine', 'vines', 'vieilles', 'vignes', 'single', 'barrel', 'vintage', 'crianza', 'joven', 'vin', 'vino',
  'kabinett', 'spatlese', 'auslese', 'beerenauslese', 'trockenbeerenauslese', 'trocken', 'late', 'harvest', 'ice',
  'dessert', 'sparkling', 'tawny', 'ruby', 'lbv', 'year', 'years', 'bin', 'noir', 'gris', 'pinot',
  'valley', 'county', 'coast', 'hills', 'river', 'mountain', 'district', 'north', 'south',
])

/** Entries of the app's grape list that name a place, a colour or a style instead. */
const NOT_GRAPES = new Set([
  'champagne', 'prosecco', 'cava', 'cremant', 'port', 'sherry', 'madeira', 'tokaji', 'sauternes', 'muscadet',
  'rose', 'rosado', 'rosato', 'ice', 'bordeaux blanc', 'white bordeaux', 'red bordeaux', 'blanc blancs', 'blanc noirs',
])

const GRAPE_ALIASES: Record<string, string> = {
  shiraz: 'syrah', primitivo: 'zinfandel', garnacha: 'grenache', monastrell: 'mourvedre', carignane: 'carignan',
  'pinot gris': 'pinot grigio', 'pinot bianco': 'pinot blanc', 'pinot nero': 'pinot noir', 'ugni blanc': 'trebbiano',
  cabernet: 'cabernet sauvignon', sauvignon: 'sauvignon blanc', meritage: 'bordeaux blend',
}

/** Grape names the app's list doesn't have. White Zinfandel is a rosé, and not a Zinfandel. */
const MORE_GRAPES: [string, WineType][] = [
  ['cabernet', 'Red'], ['sauvignon', 'White'], ['pinot nero', 'Red'], ['pinot bianco', 'White'],
  ['white zinfandel', 'Rosé'], ['nero davola', 'Red'],
]

/** Common appellations the app's region list doesn't have. Names after = are the same place. */
const MORE_REGIONS = `
napa valley = napa
sonoma = sonoma county | sonoma valley
sonoma coast
alexander valley | dry creek valley = dry creek | knights valley | russian river = russian river valley
rutherford | oakville | saint helena | stags leap district | howell mountain | mount veeder | spring mountain
diamond mountain | atlas peak | coombsville | calistoga | yountville | carneros = los carneros
anderson valley | mendocino = mendocino county | lodi | monterey = monterey county | santa lucia highlands
santa rita hills = sta rita hills | santa maria valley | santa ynez valley | santa barbara = santa barbara county
edna valley | livermore valley | sierra foothills | amador county = amador | central coast | north coast
willamette valley = willamette | dundee hills | eola amity hills | yamhill carlton | columbia valley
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
bandol | cotes de provence | coteaux d'aix en provence | minervois | corbieres | picpoul de pinet | cahors | madiran | jura
roussillon | limoux | cremant | champagne | cava | prosecco = prosecco superiore | valdobbiadene | franciacorta
tuscany = toscana | bolgheri | maremma | chianti | chianti classico | chianti rufina | carmignano
brunello di montalcino = brunello | montalcino | rosso di montalcino | vino nobile di montepulciano = vino nobile
rosso di montepulciano | vernaccia di san gimignano | morellino di scansano
piedmont = piemonte | barolo | barbaresco | langhe | alba | asti | roero | gavi | monferrato | gattinara
valpolicella | valpolicella ripasso | ripasso | amarone della valpolicella = amarone | soave | bardolino | lugana
alto adige | trentino | collio | friuli = friuli venezia giulia | etna | sicily = sicilia | puglia = apulia | salento
sardinia = sardegna | umbria | montefalco | marche | taurasi | vulture | abruzzo | campania
rioja = rioja alta | rioja alavesa | ribera del duero = ribera | rueda | toro | bierzo | navarra | montsant | penedes
priorat = priorato | rias baixas | jumilla | jerez | sherry | port = porto | douro = douro valley | dao | bairrada | madeira
mosel | rheingau | rheinhessen | pfalz | nahe | baden | franken | wachau | kamptal | kremstal | burgenland | tokaj = tokaji
barossa = barossa valley | eden valley | clare valley | mclaren vale | coonawarra | adelaide hills | yarra valley
mornington peninsula | margaret river | hunter valley | heathcote | tasmania
marlborough | central otago | hawkes bay | martinborough | wairarapa | waipara | gisborne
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
  const words = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .replace(/ß/g, 'ss')
    .replace(/(^|[^\p{L}])[dl]['’‘`´](?=\p{L})/gu, '$1')
    .replace(/['’‘`´]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (Object.hasOwn(WORD_ALIASES, word) ? WORD_ALIASES[word]! : word))
    .filter((word) => word !== 'and' && !/^(19[5-9]\d|20\d{2})$/.test(word))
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
  return wineWords(text).filter((word) => !FILLER.has(word))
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

function buildPhrases(): Phrase[] {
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
  return longestFirst([...phrases.values()])
}

const longestFirst = (phrases: Phrase[]) => phrases.sort((a, b) => b.words.length - a.words.length)

const PHRASES = buildPhrases()
const KNOWN_PHRASES = new Set(PHRASES.map((phrase) => phrase.words.join(' ')))

export interface NameParts {
  grapes: Set<string>
  regions: Set<string>
  /** The colour the words state outright: rosé, blanc, rouge. */
  colour: WineType | null
  /** The colour of the grapes named, when they agree. */
  grapeColour: WineType | null
  /** Everything else: cuvée, bin number, Reserve. */
  rest: string[]
}

/** Sort a name's words into grapes, places, colours and the rest. `ownRegion` is a place the lists may not know. */
export function nameParts(words: readonly string[], ownRegion = '', exact = false): NameParts {
  const own: Phrase[] = ownRegion
    .split(/[,;/()]/)
    .map((part) => tellingWords(part))
    .filter((part) => part.length > 0 && !KNOWN_PHRASES.has(part.join(' ')))
    .map((part) => ({ words: part, kind: 'region', id: part.join(' ') }))
  const phrases = own.length > 0 ? longestFirst([...own, ...PHRASES]) : PHRASES

  const left: (string | null)[] = [...words]
  const found: Phrase[] = []
  const take = (same: (a: string, b: string) => boolean) => {
    for (const phrase of phrases) {
      for (let at = 0; at + phrase.words.length <= left.length; at++) {
        if (phrase.words.every((word, i) => left[at + i] != null && same(left[at + i]!, word))) {
          found.push(phrase)
          left.fill(null, at, at + phrase.words.length)
        }
      }
    }
  }
  // Exact spellings first, so "Santa Barbara" is a place before "Barbara" is a misread Barbera.
  take((a, b) => a === b)
  if (!exact) take(sameWord)

  const of = (kind: Phrase['kind']) => found.filter((phrase) => phrase.kind === kind)
  const blancDe = (i: number) => left[i] === 'blanc' && (left[i + 1] === 'blancs' || left[i + 1] === 'noirs')
  const isColour = (word: string | null, i: number) => word != null && Object.hasOwn(COLOUR_WORDS, word) && !blancDe(i)
  const colours = left.filter(isColour).map((word) => COLOUR_WORDS[word!]!)
  const grapeColours = new Set(of('grape').map((phrase) => phrase.colour!))
  return {
    grapes: new Set(of('grape').map((phrase) => phrase.id)),
    regions: new Set(of('region').map((phrase) => phrase.id)),
    colour: colours.includes('Rosé') ? 'Rosé' : (colours[0] ?? null),
    grapeColour: grapeColours.size === 1 ? [...grapeColours][0]! : null,
    rest: left.filter((word, i): word is string => word != null && !isColour(word, i)),
  }
}

/** True for a word only this wine or its maker would use: not a style word or a short number. */
export function isIdentifyingWord(word: string): boolean {
  return !STYLE_WORDS.has(word) && !/^\d{1,2}$/.test(word)
}

/** Nothing but grapes, places and colours: "Cabernet Sauvignon", "Chianti Classico", "Rosé". */
export function isGrapeOrRegionOnly(name: string, ownRegion?: string): boolean {
  return nameParts(tellingWords(name), ownRegion).rest.length === 0
}

/** Two wines can't be told to be the same by a shared grape or place when one of them has no producer. */
export function producerMissing(
  a: { name: string; winery?: string; region?: string },
  b: Pick<Wine, 'winery' | 'region'>,
): boolean {
  if (Boolean(a.winery?.trim()) === Boolean(b.winery?.trim())) return false
  return isGrapeOrRegionOnly(a.name, `${a.region ?? ''},${b.region ?? ''}`)
}
