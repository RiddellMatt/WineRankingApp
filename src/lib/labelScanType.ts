import { REGIONS, VARIETALS, type ScanResult } from '../scanner'
import type { WineType } from '../types'
import { menuWineKind } from './menuWineType'
import { foldText } from './menuWords'
import { canonicalVarietal, isListedVarietal, typeForVarietal, varietalFitsType } from './wineVarietals'

/**
 * The type and grape a label scan gives the add form (#745). A grape alone can't
 * say the type: Chardonnay and Pinot Noir are also in Champagne. So the type is, in order:
 * the one the person tapped, the one the AI states, a style word on the label, the grape's own.
 */

/** Whole words, keeping what comes before them as $1: the oldest iPhones we support can't look behind (iOS 15). */
const words = (pattern: string, flags = 'giu') => new RegExp(String.raw`(^|[^\p{L}])(?:${pattern})(?!\p{L})`, flags)

/** Who bottled or imported it, and everything after on that line: a company and its address, not the wine. */
const BOTTLER = words(
  String.raw`(?:imported|importé|importado|importato|bottled|mis en bouteilles?|embouteillé|élaboré|imbottigliato|embotellado|elaborado|engarrafado|produced|prodotto|producido|produzido|produit|distributed|shipped)(?!\p{L}).{0,40}?\s(?:by|for|par|por|da|dal|dalla)(?!\p{L}).*`,
)
const NOT_A_STYLE = [
  // An address on a line of its own. "NV" is a wine without a vintage, not Nevada.
  words(String.raw`port[ \t]+(?:washington|chester|jefferson|townsend|angeles|orchard|charlotte|huron|melbourne|macquarie|lincoln|fairy|elizabeth|elliot|phillip)`),
  words(String.raw`(?:Port|PORT)[ \t]+\p{L}+(?:[ \t]\p{L}+)?,[ \t]*(?!NV)[A-Z]{2}`, 'gu'),
  words(String.raw`porto[ \t]*[,-][ \t]*portugal`),
  // A town after other words says where the wine is from: "Quinta Alta, Porto", "Marsala (TP)".
  /([^\s,])[ \t]*(?:,|[ \t][-–—])[ \t]*(?:porto|marsala)(?=[ \t]*(?:$|[,(\d]))/gimu,
  words(String.raw`marsala[ \t]*\([ \t]*TP[ \t]*\)`),
  // What a still wine was kept in: "Aged in port barrels".
  words(String.raw`(?:port|sherry|madeira|marsala)[ \t]+(?:wine[ \t]+)?(?:barrels?|casks?|pipes?)`),
  // "Fine wine" in Spanish, not a Fino sherry.
  words(String.raw`vinos?[ \t]+finos?`),
  words(String.raw`(?:product|produce|wine)[ \t]+of[ \t]+\p{L}+`),
]
/** "Rosé of Pinot Noir" names the wine: without its "of" it isn't read as a sentence. */
const ROSE_OF = /(^|[^\p{L}])(ros[eé])[ \t]+of(?=[ \t]+\p{L})/giu

/*
 * A style word counts only where a label names its wine, not where it describes it (#745):
 * "Domaine Chandon Brut" and "Tawny Port", not "bright, sparkling acidity" or "Champagne Creek".
 * The lists below are compared without accents or capitals.
 */
const wordSet = (list: string) => new Set(list.split(' '))
/** Words of a sentence, which a wine's name doesn't have. "de", "di", "del" and "la" are in names. */
const PROSE = wordSet(
  'a an the of with and or but is are was be this that these its it our your from on in to for like than as at by has have gives ' +
    'give shows e y et o em com un una uno une il lo gli con che per nel nella en el los las que por para como come comme avec est dans pour aux ' +
    'extended long short brief lunga lungo larga largo longue',
)
/** What a label prints around a style word: grapes, places, strengths and ranks. Names are the other words. */
const LABEL_WORDS = new Set([
  ...wordSet(
    'brut extra dry sec secco dolce demi doux nature natural zero dosage blanc blancs noir noirs rose rosado rosato rouge rosso bianco ' +
      'blanco white red de d da di del della dell delle la le vintage nv non millesime millesimato reserva reserve riserva gran grand premier cru cuvee ' +
      'imperial special selection select classic classico superiore methode metodo method traditional traditionnelle tradicional ' +
      'classique cap champenoise vin vino wine sweet fine ruby old year years aged lbv bottled late harvest crusted single colheita ' +
      'doc docg docq aoc aop ac dop do igt igp vol alc ml cl l champagne prosecco cava cremant franciacorta spumante sekt sparkling ' +
      'frizzante pet nat petillant naturel lambrusco asti tawny port porto sherry fino manzanilla amontillado oloroso madeira marsala ' +
      'vermouth chinato fortified ice icewine eiswein sauternes barsac aszu puttonyos santo passito recioto beerenauslese ' +
      'trockenbeerenauslese dessert orange skin contact ramato amber tokaji ' +
      'france italy italia spain espana portugal germany austria california jerez xeres sanlucar andalucia sicilia sicily veneto ' +
      'toscana tuscany treviso valdobbiadene conegliano penedes sorbara modena alsace anjou limoux bourgogne burgundy jura savoie ' +
      'chianti soave valpolicella gambellara pantelleria',
  ),
  ...[...VARIETALS.map(([grape]) => grape), ...REGIONS].flatMap((phrase) => foldText(phrase).split(/[^\p{L}]+/u)),
])
// Parts of a region's name that are in any name: "Madeira Valley".
for (const word of ['valley', 'river']) LABEL_WORDS.delete(word)
/** An address, not a wine: "Via Marsala 12", "Sparkling Lane". */
const STREET = wordSet('via viale rua rue calle avenida avenue street road lane')
/** The words that name a style, to find where in a phrase it starts. */
const STYLE_WORDS = wordSet(
  'champagne prosecco cava cremant franciacorta spumante sekt sparkling frizzante brut blancs noirs noir pet petillant lambrusco ' +
    'moscato classico tawny port porto sherry fino manzanilla amontillado oloroso madeira marsala vermouth chinato fortified harvest ' +
    'ice icewine eiswein sauternes barsac aszu puttonyos santo passito recioto beerenauslese trockenbeerenauslese dessert orange ' +
    'skin ramato amber rose rosado rosato zinfandel',
)
/** "Tenuta Porto" and "Domaine Fino" are estates. */
const ESTATE = wordSet('domaine tenuta bodega bodegas cantina chateau casa cascina weingut finca quinta mas clos villa')
/** A producer's name before the style: "Moët & Chandon", "Louis Roederer". */
const MOST_NAME_WORDS = 3

const tokens = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const fold = (word: string) => foldText(word)
/** A number, or the "s" and "d" an apostrophe leaves, is neither a name nor a sentence. */
const isLabelWord = (word: string) => /\p{N}/u.test(word) || word.length === 1 || LABEL_WORDS.has(fold(word))

/** The label's lines, with a sentence that runs over two put back together. */
function sentences(text: string): string[] {
  const lines: string[] = []
  for (const line of text.split('\n').map((each) => each.trim()).filter(Boolean)) {
    const before = lines[lines.length - 1]
    const beforeWords = before ? tokens(before) : []
    const goesOn = before != null && !/[.!?]$/.test(before) && ((/^\p{Ll}/u.test(line) && beforeWords.length > 1) || PROSE.has(fold(beforeWords[beforeWords.length - 1] ?? '')))
    if (goesOn) lines[lines.length - 1] = `${before} ${line}`
    else lines.push(line)
  }
  return lines.flatMap((line) => line.split(/[·|•;:!?]|\.(?!\d)/))
}

/** The phrases a style word may count in. A sentence's are all left out. */
function phrases(text: string): string[] {
  const found: string[] = []
  let run: string[] = []
  for (const sentence of sentences(text)) {
    const all = tokens(sentence)
    // "Notes of tar, rose, and cherry": no part of a sentence names the wine.
    // "cherry, rose, violet": two words in small letters that no label prints make it a description too.
    const described = all.filter((word) => /^\p{Ll}/u.test(word) && !isLabelWord(word)).length > 1
    if (described || (all.length > 4 && all.some((word) => PROSE.has(fold(word))))) {
      run = []
      continue
    }
    for (const phrase of sentence.split(/[,()/]/)) {
      const own = tokens(phrase)
      if (own.length === 0) continue
      // "Late" over "Harvest": lines of label words alone are also read together.
      const plain = own.every(isLabelWord)
      found.push(phrase)
      run = plain ? [...run, phrase] : []
      if (run.length > 1) found.push(run.join(' '))
    }
  }
  return found
}

/** Whether a phrase reads as a wine's name: a few capitalised names, then the style and only label words. */
function namesAStyle(phrase: string): boolean {
  const all = tokens(phrase)
  if (all.some((word) => PROSE.has(fold(word)) || STREET.has(fold(word)))) return false
  const start = all.findIndex((word) => STYLE_WORDS.has(fold(word)))
  if (start < 0 || ESTATE.has(fold(all[start - 1] ?? ''))) return false
  const names = all.flatMap((word, at) => (isLabelWord(word) || ESTATE.has(fold(word)) ? [] : [{ word, at }]))
  return names.length <= MOST_NAME_WORDS && names.every(({ word, at }) => at < start && !/^\p{Ll}/u.test(word))
}

/** A name can go over two lines: "Cascina delle / Rose". */
const NAME_GOES_ON = /(^|[^\p{L}])(delle|della|di|le|la|les|des)\s*\n\s*/giu

const STYLES: readonly WineType[] = ['Sparkling', 'Fortified', 'Dessert', 'Orange', 'Rosé']

/** The type a style word gives where it names the wine, on any line of the label: "Brut", "Late Harvest", "Tawny". Never Red or White. */
export function labelStyleType(text: string, grape = ''): WineType | undefined {
  const label = NOT_A_STYLE.reduce(
    (rest, pattern) => rest.replace(pattern, '$1 '),
    text.replace(BOTTLER, '$1 ').replace(ROSE_OF, '$1$2'),
  )
  const found = new Set(
    phrases(label.replace(NAME_GOES_ON, '$1$2 '))
      .filter(namesAStyle)
      .map((phrase) => menuWineKind({ name: phrase }).type),
  )
  // Red grapes on their skins make red wine: "skin contact" there is how it was made.
  if (typeForVarietal(grape) === 'Red') found.delete('Orange')
  return STYLES.find((type) => found.has(type))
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
  const type = (fromAi && scan.type) || labelStyleType(text, grape || scan.varietal) || scan.type || typeForVarietal(grape) || null
  return { type, varietal: grape }
}
