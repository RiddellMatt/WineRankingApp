import type { Wine, WineType } from '../types'
import { normalizeWine } from './ranking'

/**
 * "Pick 3 wines you've loved" (DEVELOPMENT_PLAN #30): well-known bottles that
 * are easy to find in shops and on wine lists, so a new cellar starts with a
 * ranking instead of an empty page. Vintages are left off on purpose: most
 * people remember the bottle, not the year.
 */
export interface LovedWine {
  key: string
  name: string
  winery: string
  type: WineType
  varietal: string
  region: string
}

export const LOVED_WINES: readonly LovedWine[] = [
  { key: 'caymus-cab', name: 'Cabernet Sauvignon', winery: 'Caymus', type: 'Red', varietal: 'Cabernet Sauvignon', region: 'Napa Valley, USA' },
  { key: 'prisoner', name: 'The Prisoner', winery: 'The Prisoner Wine Company', type: 'Red', varietal: 'Red blend', region: 'Napa Valley, USA' },
  { key: 'meiomi-pinot', name: 'Pinot Noir', winery: 'Meiomi', type: 'Red', varietal: 'Pinot Noir', region: 'California, USA' },
  { key: 'josh-cab', name: 'Cabernet Sauvignon', winery: 'Josh Cellars', type: 'Red', varietal: 'Cabernet Sauvignon', region: 'California, USA' },
  { key: 'catena-malbec', name: 'Malbec', winery: 'Catena', type: 'Red', varietal: 'Malbec', region: 'Mendoza, Argentina' },
  { key: 'penfolds-389', name: 'Bin 389', winery: 'Penfolds', type: 'Red', varietal: 'Cabernet Shiraz', region: 'South Australia, Australia' },
  { key: 'tignanello', name: 'Tignanello', winery: 'Antinori', type: 'Red', varietal: 'Sangiovese blend', region: 'Tuscany, Italy' },
  { key: 'ducale', name: 'Riserva Ducale Chianti Classico', winery: 'Ruffino', type: 'Red', varietal: 'Sangiovese', region: 'Tuscany, Italy' },
  { key: 'riscal-reserva', name: 'Rioja Reserva', winery: 'Marqués de Riscal', type: 'Red', varietal: 'Tempranillo', region: 'Rioja, Spain' },
  { key: 'guigal-cdr', name: 'Côtes du Rhône', winery: 'E. Guigal', type: 'Red', varietal: 'Grenache blend', region: 'Rhône, France' },
  { key: 'kim-crawford-sb', name: 'Sauvignon Blanc', winery: 'Kim Crawford', type: 'White', varietal: 'Sauvignon Blanc', region: 'Marlborough, New Zealand' },
  { key: 'cloudy-bay-sb', name: 'Sauvignon Blanc', winery: 'Cloudy Bay', type: 'White', varietal: 'Sauvignon Blanc', region: 'Marlborough, New Zealand' },
  { key: 'santa-margherita-pg', name: 'Pinot Grigio', winery: 'Santa Margherita', type: 'White', varietal: 'Pinot Grigio', region: 'Alto Adige, Italy' },
  { key: 'kj-chard', name: 'Vintner’s Reserve Chardonnay', winery: 'Kendall-Jackson', type: 'White', varietal: 'Chardonnay', region: 'California, USA' },
  { key: 'rombauer-chard', name: 'Chardonnay', winery: 'Rombauer', type: 'White', varietal: 'Chardonnay', region: 'Carneros, USA' },
  { key: 'jadot-chablis', name: 'Chablis', winery: 'Louis Jadot', type: 'White', varietal: 'Chardonnay', region: 'Burgundy, France' },
  { key: 'csm-riesling', name: 'Riesling', winery: 'Chateau Ste. Michelle', type: 'White', varietal: 'Riesling', region: 'Washington, USA' },
  { key: 'whispering-angel', name: 'Whispering Angel', winery: 'Château d’Esclans', type: 'Rosé', varietal: 'Grenache blend', region: 'Provence, France' },
  { key: 'miraval', name: 'Rosé', winery: 'Miraval', type: 'Rosé', varietal: 'Grenache blend', region: 'Provence, France' },
  { key: 'veuve-brut', name: 'Yellow Label Brut', winery: 'Veuve Clicquot', type: 'Sparkling', varietal: 'Champagne blend', region: 'Champagne, France' },
  { key: 'moet-imperial', name: 'Impérial Brut', winery: 'Moët & Chandon', type: 'Sparkling', varietal: 'Champagne blend', region: 'Champagne, France' },
  { key: 'la-marca', name: 'Prosecco', winery: 'La Marca', type: 'Sparkling', varietal: 'Glera', region: 'Veneto, Italy' },
  { key: 'chandon-brut', name: 'Brut', winery: 'Chandon', type: 'Sparkling', varietal: 'Sparkling blend', region: 'California, USA' },
  { key: 'grahams-10', name: '10 Year Old Tawny Port', winery: 'Graham’s', type: 'Fortified', varietal: 'Port blend', region: 'Douro, Portugal' },
]

export const LOVED_WINES_TO_PICK = 3
/** Where the score slider starts: "loved" is above average, and easy to move. */
export const LOVED_DEFAULT_SCORE = 8

export function filterLovedWines(query: string, type: WineType | 'All'): LovedWine[] {
  const q = query.trim().toLowerCase()
  return LOVED_WINES.filter((w) => {
    if (type !== 'All' && w.type !== type) return false
    if (!q) return true
    return `${w.winery} ${w.name} ${w.varietal} ${w.region}`.toLowerCase().includes(q)
  })
}

/** A tried wine for the cellar, from a pick and its score. */
export function lovedWineToTried(pick: LovedWine, score: number, now = Date.now()): Wine {
  return normalizeWine({
    name: pick.name,
    winery: pick.winery,
    vintage: null,
    type: pick.type,
    varietal: pick.varietal,
    region: pick.region,
    price: null,
    status: 'tried',
    ratingEnjoyment: score,
    ratingScale: 10,
    notes: '',
    purchasedAt: '',
    addedAt: now,
  })
}
