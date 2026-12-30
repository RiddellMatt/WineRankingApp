import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import type { AiLabelScan } from '../src/lib/labelScanApi.ts'
import type { WineType } from '../src/types.ts'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { labelStyleType, labelTypeAndGrape } = (await server.ssrLoadModule('/src/lib/labelScanType.ts')) as typeof import('../src/lib/labelScanType.ts')
const { aiLabelToScanResult } = (await server.ssrLoadModule('/src/lib/labelScanApi.ts')) as typeof import('../src/lib/labelScanApi.ts')
const { varietalFitsType } = (await server.ssrLoadModule('/src/lib/wineVarietals.ts')) as typeof import('../src/lib/wineVarietals.ts')
const { parseLabelText } = (await server.ssrLoadModule('/src/scanner.ts')) as typeof import('../src/scanner.ts')

test.after(async () => {
  await server.close()
})

// What a label scan makes of the type and the grape (#745). The form itself is walked by
// scripts/harness/checks/label-scan-type.mjs.

const ai = (label: Partial<AiLabelScan>, keptType: WineType | null = null, hasGrape = false) =>
  labelTypeAndGrape({
    scan: aiLabelToScanResult({ name: 'Hill House', winery: null, vintage: null, varietal: null, region: null, type: null, uncertain: [], ...label }),
    fromAi: true, keptType, hasGrape,
  })
const phone = (text: string, keptType: WineType | null = null, hasGrape = false) =>
  labelTypeAndGrape({ scan: parseLabelText(text), fromAi: false, keptType, hasGrape })

/** Issue #745, first table: the stated type and the grape. */
const STATED: [WineType, string][] = [
  ['Sparkling', 'Chardonnay'],
  ['Sparkling', 'Moscato'],
  ['Sparkling', 'Pinot Noir'],
  ['Sparkling', 'Pinot Meunier'],
  ['Sparkling', 'Shiraz'],
  ['Fortified', 'Touriga Nacional'],
  ['Dessert', 'Corvina'],
  ['Rosé', 'Chardonnay'],
  ['White', 'Pinot Noir'],
]

/** Second table: label text, type, grape. */
const READ: [string, WineType, string][] = [
  ['Champagne Brut, Chardonnay, Pinot Noir', 'Sparkling', 'Pinot Noir'],
  ['Blanc de Noirs, Pinot Noir', 'Sparkling', 'Pinot Noir'],
  ['Brut Rosé Champagne, Pinot Noir', 'Sparkling', 'Pinot Noir'],
  ['Domaine Chandon Brut, Chardonnay', 'Sparkling', 'Chardonnay'],
  ['Rose, Grenache', 'Rosé', 'Grenache'],
  ['White Zinfandel', 'Rosé', 'Zinfandel'],
  ['Late Harvest Riesling', 'Dessert', 'Riesling'],
  // 'Port' comes first in the grape list, which is out of scope here.
  ['Tawny Port, Touriga Nacional', 'Fortified', 'Port'],
  ['Chardonnay, Burgundy', 'White', 'Chardonnay'],
  ['Pinot Noir, Port Phillip', 'Red', 'Pinot Noir'],
  ['Cabernet Sauvignon, Imported by Hill Wines, Port Washington, NY', 'Red', 'Cabernet Sauvignon'],
  ['Cascina delle Rose, Barbaresco, Nebbiolo', 'Red', 'Nebbiolo'],
  ['Château Cheval Blanc, Merlot, Cabernet Franc', 'Red', 'Cabernet Franc'],
]

test('the type an AI scan states stands, with its grape', () => {
  for (const [type, varietal] of STATED) assert.deepEqual(ai({ type, varietal }), { type, varietal }, `${type}, ${varietal}`)
})

test('the on-device scan reads a style word before the grape, on one line or several', () => {
  for (const [text, type, varietal] of READ) {
    assert.deepEqual(phone(text), { type, varietal }, text)
    assert.deepEqual(phone(text.replaceAll(', ', '\n')), { type, varietal }, `${text}, a line each`)
    assert.deepEqual(phone(text.toUpperCase().replaceAll(', ', '\n')), { type, varietal }, `${text}, in capitals`)
  }
})

test('an AI answer with a grape but no type is read the same way', () => {
  for (const [text, type, varietal] of READ) {
    const [name, ...rest] = text.split(', ')
    assert.deepEqual(ai({ name, winery: rest.join(', '), varietal }), { type, varietal }, text)
  }
  assert.deepEqual(ai({ name: 'Cuvée 12', region: 'Champagne', varietal: 'Chardonnay' }).type, 'Sparkling')
  assert.deepEqual(ai({ name: 'Merlot' }), { type: 'Red', varietal: 'Merlot' })
  assert.deepEqual(ai({}), { type: null, varietal: '' })
})

test('a style word counts below the two lines kept as winery and name', () => {
  assert.equal(phone('Hill House\nCuvée Anna\nPinot Noir\nMéthode Traditionnelle\n12% vol BRUT 750ml').type, 'Sparkling')
  assert.equal(phone('Hill House\nCuvée Anna\nRiesling\n2019\nLate\nHarvest').type, 'Dessert')
})

test('an address is not a Port, and a Port is', () => {
  for (const text of [
    'Merlot\nImported by\nHill Wines\nPort Washington, NY 11050',
    'Merlot\nHill Wines, Port Ewen, NY',
    'Touriga Nacional\nDouro\nBottled by Quinta Alta, Porto',
    'Touriga Nacional\nDouro\nPorto, Portugal',
    'Cascina delle\nRose\nNebbiolo',
    'Zinfandel\nAged in port barrels',
  ]) assert.equal(phone(text).type, 'Red', text)
  for (const text of [
    'Late Bottled Vintage Port\nTouriga Nacional',
    'Quinta Alta\nPorto\nPortugal\nTouriga Nacional',
    'Fine Ruby Port, NV\nTouriga Nacional\nImported by Hill Wines, Port Washington, NY',
  ]) assert.equal(phone(text).type, 'Fortified', text)
  assert.equal(labelStyleType('Ramato\nPinot Grigio'), 'Orange')
})

/** Both QA reports' labels that name a style, and others laid out like them: the style, then the producer and the grape. */
const STYLED: [string, WineType][] = [
  ['Champagne Bollinger\nPinot Noir', 'Sparkling'],
  ['Champagne Veuve Clicquot Brut\nChardonnay', 'Sparkling'],
  ['Cava Juve y Camps\nChardonnay', 'Sparkling'],
  ['Moet et Chandon Champagne\nPinot Noir', 'Sparkling'],
  ['Champagne Drappier Pinot Noir', 'Sparkling'],
  ['Champagne Ruinart\n100% Chardonnay', 'Sparkling'],
  ['Champagne Gosset Brut\nPinot Noir, Chardonnay', 'Sparkling'],
  ['Champagne Bollinger\nReims\nPinot Noir', 'Sparkling'],
  ['Champagne de Venoge\nPinot Noir', 'Sparkling'],
  ['Champagne Mumm\nCordon Rouge\nPinot Noir', 'Sparkling'],
  ['Crémant de Bourgogne Louis Bouillot\nPinot Noir', 'Sparkling'],
  ['Rosé Château Minuty\nGrenache', 'Rosé'],
  ['Late Harvest Selection Santa Carolina\nSauvignon Blanc', 'Dessert'],
  // Initials, "et Fils", and the wine's own name after the producer's.
  ['Champagne A. Margaine\nChardonnay', 'Sparkling'],
  ['G.H. Mumm Champagne\nPinot Noir', 'Sparkling'],
  ['Champagne Pierre Gimonnet et Fils\nChardonnay', 'Sparkling'],
  ['Champagne Moutard Père et Fils\nPinot Noir', 'Sparkling'],
  ['Champagne Clos des Goisses Philipponnat\nPinot Noir', 'Sparkling'],
  ['Champagne Billecart-Salmon Brut Sous Bois\nPinot Noir', 'Sparkling'],
  ['Louis Roederer Champagne Cristal\nPinot Noir', 'Sparkling'],
  // Other styles that take a name.
  ['Prosecco Rosé Zonin\nPinot Noir', 'Sparkling'],
  ['Franciacorta Bellavista\nChardonnay', 'Sparkling'],
  ['Schramsberg Sparkling Wine North Coast\nChardonnay', 'Sparkling'],
  ['Nicolas Feuillatte Brut Réserve Exclusive\nPinot Noir', 'Sparkling'],
  ['Château Minuty Rosé Prestige\nGrenache', 'Rosé'],
  ['Rosado Marqués de Cáceres\nGarnacha', 'Rosé'],
  ['Hill\nSkin Contact\nPinot Gris', 'Orange'],
  ['Fino\nJerez', 'Fortified'],
  ['Korbel Extra Dry\nCalifornia Champagne\nChenin Blanc', 'Sparkling'],
]

/** A still wine, and words about it that name a style: a note, an address, an importer or a name. */
const STILL: [string, WineType][] = [
  // From the review of the first build.
  ['Oak Ridge\nPinot Noir\nExtended skin contact gives\ndeep colour', 'Red'],
  ['Bodega Sur\nMalbec\nVino Fino Tinto\nMendoza', 'Red'],
  ['Tenuta Alta\nSangiovese\nFino a 18 mesi in botte', 'Red'],
  ['Sauvignon Blanc\nBright, sparkling acidity', 'White'],
  ['Chardonnay\nFrom chalk soils like those of Champagne', 'White'],
  ['Ripasso\nCorvina\nRefermented on the skins of Amarone and Recioto', 'Red'],
  ['Zinfandel\nwith a port-like finish', 'Red'],
  ['Grillo\nImbottigliato da Feudo Alto, Marsala (TP), Italia', 'White'],
  ['Merlot\nProduzido por Serra Alta, Porto Alegre', 'Red'],
  ['Shiraz\nImported by ABC Champagne & Wine Co.', 'Red'],
  ['Champagne Creek\nChardonnay', 'White'],
  ['Old Port Road\nSyrah', 'Red'],
  ['Tenuta Porto\nPrimitivo', 'Red'],
  ['Nebbiolo\nnotes of tar, rose, and cherry', 'Red'],
  ['Cabernet Sauvignon\npairs well with a Port wine sauce', 'Red'],
  ['Bodega Cava Alta\nMalbec', 'Red'],
  ['Domaine Fino\nMalbec', 'Red'],
  ['Touriga Nacional\nDouro\nVila Nova de Gaia - Porto', 'Red'],
  // Laid out like a Champagne or a Cava, but a place, a company, a cellar or a note.
  ['Champagne Creek Estate Reserve\nChardonnay', 'White'],
  ['Champagne Creek\nShiraz', 'Red'],
  ['Shiraz\nImported by\nABC Champagne & Wine Co.', 'Red'],
  ['Chardonnay\nABC Champagne Imports', 'White'],
  ['Pinot Noir\n12 Avenue de Champagne, Épernay', 'Red'],
  ['Chardonnay\nCRISP APPLE, CHAMPAGNE TOAST, LEMON', 'White'],
  ['Pinot Noir\nChampagne Clone Selection', 'Red'],
  ['Chardonnay\nChampagne Cask Finish', 'White'],
  ['Coteaux Champenois\nChampagne Bollinger\nPinot Noir', 'Red'],
  ['Hill Cava\nMalbec', 'Red'],
  ['Cava Alta\nMalbec', 'Red'],
  ['Cava Negra\nChardonnay\nMendoza', 'White'],
  ['Vinos de la Cava\nGarnacha\nRioja', 'Red'],
  ['Prosecco Hill\nMerlot', 'Red'],
  ['Brut de Cuve\nSyrah', 'Red'],
  ['Rose Hill\nSyrah', 'Red'],
  ['Black Rose\nCabernet Sauvignon', 'Red'],
  ['Quinta do Porto\nTouriga Nacional', 'Red'],
  ['Rose Rock\nChardonnay', 'White'],
  ['Late Harvest Moon Vineyard\nChardonnay', 'White'],
  ['Merlot\nCerise et Porto', 'Red'],
  // English.
  ['Merlot\nAromas of dried orange and sherry', 'Red'],
  ['Pinot Noir\nLong skin contact.', 'Red'],
  ['Pinot Noir\nThe palate is silky, with\nChampagne-like lift', 'Red'],
  ['Syrah\nDecant like a fine old Port', 'Red'],
  ['Merlot\nsparkling acidity', 'Red'],
  ['Cabernet Sauvignon\nMadeira Valley', 'Red'],
  ['Merlot\nSherry Lane Vineyard', 'Red'],
  ['Syrah\nBest with\nsherry trifle', 'Red'],
  // Italian.
  ['Barbera\nAffinato in botti fino alla primavera', 'Red'],
  ['Sangiovese\nPerfetto con formaggi e vin santo', 'Red'],
  ['Merlot\nIdeale con\ncantucci e vin santo', 'Red'],
  ['Chardonnay\nPiù elegante di uno spumante', 'White'],
  ['Merlot\nVia Marsala 12, Verona', 'Red'],
  // Spanish and Portuguese.
  ['Tempranillo\nCriado en cava durante 12 meses', 'Red'],
  ['Tempranillo\nSabor fino y elegante', 'Red'],
  ['Albariño\nVino fino de Rías Baixas', 'White'],
  ['Garnacha\nElaborado por Bodegas Cava Sur, Zaragoza', 'Red'],
  ['Grenache\nEstagio de seis meses em\nmadeira.', 'Red'],
  // French.
  ['Syrah\nÉlevé en fûts, une finale de porto', 'Red'],
  ['Cabernet Franc\nCuvée des Amis\nComme un vieux porto', 'Red'],
  ['Pinot Gris\nMis en bouteille par Maison Champagne Frères', 'White'],
]

test('a note, an address, an importer or a name leaves a still wine the grape’s type', () => {
  for (const [text, type] of STILL) {
    assert.equal(phone(text).type, type, text)
    assert.equal(phone(text.toUpperCase()).type, type, `${text}, in capitals`)
  }
})

test('a style word followed by the producer keeps the style when a grape is named', () => {
  for (const [text, type] of STYLED) {
    assert.equal(phone(text).type, type, text)
    assert.equal(phone(text.toUpperCase()).type, type, `${text}, in capitals`)
  }
  // The reader can lose the accent. Before an estate the word is still a rosé.
  assert.equal(phone('Rose Chateau Minuty\nGrenache').type, 'Rosé')
  assert.equal(phone('Champagne Bollinger\nPinot Noir').varietal, 'Pinot Noir')
})

test('a list of flavours is a description', () => {
  assert.equal(phone('Nebbiolo\ncherry, rose, violet').type, 'Red')
  assert.equal(phone('Nebbiolo\nfruta madura, rose y violeta').type, 'Red')
})

test('a label that names its style is still read', () => {
  for (const [text, type] of [
    ['Hill\nSkin Contact\nPinot Gris', 'Orange'],
    ['Fino\nJerez', 'Fortified'],
    ['Prosecco Superiore DOCG\nValdobbiadene', 'Sparkling'],
    ['Moët & Chandon\nChampagne\nPinot Noir', 'Sparkling'],
    ['Louis Roederer Champagne', 'Sparkling'],
    ['Taylor’s 10 Year Old Tawny Port', 'Fortified'],
    ['Crémant de Loire\nChenin Blanc', 'Sparkling'],
    ['Vin Santo del Chianti', 'Dessert'],
    ['Recioto della Valpolicella\nCorvina', 'Dessert'],
    ['Cava Brut Nature\nPenedès', 'Sparkling'],
    ['Manzanilla\nSanlúcar de Barrameda', 'Fortified'],
    ['Florio\nMarsala Superiore', 'Fortified'],
    ['Château Doisy\nSauternes', 'Dessert'],
    ['Inniskillin\nVidal Icewine', 'Dessert'],
    ['Gran Feudo\nRosado', 'Rosé'],
    ['Rosé of Pinot Noir', 'Rosé'],
    ['Korbel Extra Dry\nCalifornia Champagne', 'Sparkling'],
  ] as const) assert.equal(phone(text).type, type, text)
})

test('a type the person tapped is not touched, and a grape that does not fit it is left out', () => {
  for (const scan of [(kept: WineType) => ai({ type: 'Red', varietal: 'Merlot' }, kept), (kept: WineType) => phone('Hill House\nMerlot', kept)]) {
    assert.deepEqual(scan('White'), { type: null, varietal: '' })
    assert.deepEqual(scan('Orange'), { type: null, varietal: '' })
    for (const kept of ['Red', 'Rosé', 'Sparkling', 'Fortified', 'Dessert'] as const) assert.deepEqual(scan(kept), { type: null, varietal: 'Merlot' }, kept)
  }
})

test('a grape already in the form is kept over the scanned one, and the type still comes from the scan', () => {
  assert.deepEqual(ai({ type: 'White', varietal: 'Riesling' }, null, true), { type: 'White', varietal: '' })
  assert.deepEqual(phone('Hill House\nRiesling', null, true), { type: 'White', varietal: '' })
})

test('tapping Sparkling, Fortified or Dessert keeps a red or white grape; the still types clear one that does not fit', () => {
  const kept = (grape: string) => (['Red', 'White', 'Rosé', 'Orange', 'Sparkling', 'Fortified', 'Dessert'] as const).filter((type) => varietalFitsType(grape, type))
  assert.deepEqual(kept('Chardonnay'), ['White', 'Orange', 'Sparkling', 'Fortified', 'Dessert'])
  for (const grape of ['Pinot Noir', 'Touriga Nacional']) assert.deepEqual(kept(grape), ['Red', 'Rosé', 'Sparkling', 'Fortified', 'Dessert'], grape)
  // A style that is a type of its own still belongs to that one only.
  assert.deepEqual(kept('Prosecco'), ['Sparkling'])
  assert.deepEqual(kept('Port'), ['Fortified'])
})

test('a scan that read nothing gives no type and no grape', () => {
  assert.deepEqual(phone(''), { type: null, varietal: '' })
  assert.deepEqual(phone('~~ 1 | ;'), { type: null, varietal: '' })
})
