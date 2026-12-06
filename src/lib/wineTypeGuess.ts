import { VARIETALS } from '../scanner'
import { containsPhrase } from '../textMatch'
import type { WineType } from '../types'

/**
 * Styles that decide the type whatever grape is named: "Brut Rosé" is a
 * sparkling wine, "Late Harvest Riesling" is a dessert wine.
 */
const STYLE_WORDS: [string, WineType][] = [
  ['champagne', 'Sparkling'],
  ['prosecco', 'Sparkling'],
  ['cava', 'Sparkling'],
  ['crémant', 'Sparkling'],
  ['cremant', 'Sparkling'],
  ['franciacorta', 'Sparkling'],
  ['asti spumante', 'Sparkling'],
  ['spumante', 'Sparkling'],
  ['sekt', 'Sparkling'],
  ['cap classique', 'Sparkling'],
  ['pét-nat', 'Sparkling'],
  ['pet-nat', 'Sparkling'],
  ['pet nat', 'Sparkling'],
  ['petillant naturel', 'Sparkling'],
  ['sparkling', 'Sparkling'],
  ['brut', 'Sparkling'],
  ['extra brut', 'Sparkling'],
  ['blanc de blancs', 'Sparkling'],
  ['blanc de noirs', 'Sparkling'],
  ['lambrusco', 'Sparkling'],
  ['moscato d’asti', 'Sparkling'],
  ["moscato d'asti", 'Sparkling'],
  ['tawny', 'Fortified'],
  ['ruby port', 'Fortified'],
  ['port', 'Fortified'],
  ['porto', 'Fortified'],
  ['sherry', 'Fortified'],
  ['fino', 'Fortified'],
  ['manzanilla', 'Fortified'],
  ['amontillado', 'Fortified'],
  ['oloroso', 'Fortified'],
  ['madeira', 'Fortified'],
  ['marsala', 'Fortified'],
  ['vermouth', 'Fortified'],
  ['late harvest', 'Dessert'],
  ['ice wine', 'Dessert'],
  ['icewine', 'Dessert'],
  ['eiswein', 'Dessert'],
  ['sauternes', 'Dessert'],
  ['barsac', 'Dessert'],
  ['tokaji', 'Dessert'],
  ['vin santo', 'Dessert'],
  ['passito', 'Dessert'],
  ['beerenauslese', 'Dessert'],
  ['trockenbeerenauslese', 'Dessert'],
  ['dessert wine', 'Dessert'],
  ['orange wine', 'Orange'],
  ['skin contact', 'Orange'],
  ['skin-contact', 'Orange'],
  ['ramato', 'Orange'],
  ['amber wine', 'Orange'],
  ['rosé', 'Rosé'],
  ['rose', 'Rosé'],
  ['rosado', 'Rosé'],
  ['rosato', 'Rosé'],
  ['blush', 'Rosé'],
  ['white zinfandel', 'Rosé'],
]

/** Words that name the colour outright, used before grape and place names. */
const COLOUR_WORDS: [string, WineType][] = [
  ['blanc', 'White'],
  ['blanco', 'White'],
  ['bianco', 'White'],
  ['branco', 'White'],
  ['weiss', 'White'],
  ['white', 'White'],
  ['rouge', 'Red'],
  ['rosso', 'Red'],
  ['tinto', 'Red'],
  ['red', 'Red'],
]

/** Appellations whose wines are almost always one colour. */
const PLACE_WORDS: [string, WineType][] = [
  ['sancerre', 'White'],
  ['pouilly-fumé', 'White'],
  ['pouilly-fume', 'White'],
  ['pouilly-fuissé', 'White'],
  ['pouilly-fuisse', 'White'],
  ['chablis', 'White'],
  ['meursault', 'White'],
  ['montrachet', 'White'],
  ['vouvray', 'White'],
  ['muscadet', 'White'],
  ['soave', 'White'],
  ['gavi', 'White'],
  ['vinho verde', 'White'],
  ['rueda', 'White'],
  ['rías baixas', 'White'],
  ['rias baixas', 'White'],
  ['txakoli', 'White'],
  ['picpoul de pinet', 'White'],
  ['entre-deux-mers', 'White'],
  ['barolo', 'Red'],
  ['barbaresco', 'Red'],
  ['brunello', 'Red'],
  ['chianti', 'Red'],
  ['amarone', 'Red'],
  ['valpolicella', 'Red'],
  ['ripasso', 'Red'],
  ['montepulciano', 'Red'],
  ['rioja', 'Red'],
  ['ribera del duero', 'Red'],
  ['priorat', 'Red'],
  ['beaujolais', 'Red'],
  ['châteauneuf-du-pape', 'Red'],
  ['chateauneuf-du-pape', 'Red'],
  ['côtes du rhône', 'Red'],
  ['cotes du rhone', 'Red'],
  ['gigondas', 'Red'],
  ['hermitage', 'Red'],
  ['côte-rôtie', 'Red'],
  ['cote-rotie', 'Red'],
  ['pauillac', 'Red'],
  ['margaux', 'Red'],
  ['saint-émilion', 'Red'],
  ['saint-emilion', 'Red'],
  ['pomerol', 'Red'],
  ['médoc', 'Red'],
  ['medoc', 'Red'],
  ['super tuscan', 'Red'],
  ['claret', 'Red'],
]

function firstHit(text: string, entries: readonly [string, WineType][]): WineType | undefined {
  const sorted = [...entries].sort((a, b) => b[0].length - a[0].length)
  return sorted.find(([word]) => containsPhrase(text, word))?.[1]
}

/**
 * Best guess at a wine's type from what the person typed: name, winery,
 * grape and region. Returns undefined when nothing in the text points to one,
 * so the form can ask instead of assuming red.
 */
export function guessWineType(...parts: (string | null | undefined)[]): WineType | undefined {
  const text = parts.filter(Boolean).join(' ').trim()
  if (!text) return undefined
  return (
    firstHit(text, STYLE_WORDS) ??
    firstHit(text, COLOUR_WORDS) ??
    firstHit(text, VARIETALS) ??
    firstHit(text, PLACE_WORDS)
  )
}
