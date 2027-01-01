import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const lib = await server.ssrLoadModule('/src/lib/wineImport.ts')

test.after(async () => {
  await server.close()
})

const now = new Date(2026, 11, 9)
let n = 0
const opts = { now, newId: () => `id-${++n}` }

const VIVINO = [
  'Winery,Wine name,Vintage,Region,Country,Regional wine style,Average rating,Scan date,Scan/Review Location,Your rating,Your review,Personal Note,Wine type',
  'Catena Zapata,Malbec Argentino,2019,Mendoza,Argentina,Argentinian Malbec,4.3,2024-05-01 19:22:11,"Bar Lupo, London",4.5,"Plush, dark fruit",,Red Wine',
  'Catena Zapata,Malbec Argentino,2019,Mendoza,Argentina,Argentinian Malbec,4.3,2025-02-14 20:00:00,Home,4,"Still great",,Red Wine',
  'Cloudy Bay,Sauvignon Blanc,2023,Marlborough,New Zealand,New Zealand Sauvignon Blanc,4.0,2025-07-04,,3.5,,Pool party,White Wine',
  'Moët & Chandon,Impérial Brut,,Champagne,France,Champagne,4.1,2025-12-31,,,,,Sparkling',
].join('\n')

const CELLARTRACKER = [
  'iNote,iWine,Type,Color,Category,Vintage,Wine,Locale,Producer,Varietal,MasterVarietal,Country,Region,SubRegion,Appellation,TastingDate,Rating,TastingNotes,Price',
  '1,11,Red,Red,Dry,2016,Giacomo Conterno Barolo Cascina Francia,"Italy, Piedmont",Giacomo Conterno,Nebbiolo,Nebbiolo,Italy,Piedmont,Langhe,Barolo,3/14/2024,96,Stunning,180',
  '2,12,White - Sparkling,White,Sparkling,2012,Krug Vintage Brut,"France, Champagne",Krug,Champagne Blend,Champagne Blend,France,Champagne,Unknown,Champagne,12/25/2023,90-92,,',
  '3,13,Red,Red,Dry,2020,Ridge Geyserville,"USA, California",Ridge,Zinfandel Blend,Zinfandel,USA,California,Sonoma County,Alexander Valley,1/2/2025,85,,45',
].join('\r\n')

test('parses quoted CSV with escaped quotes, newlines and other delimiters', () => {
  assert.deepEqual(lib.parseCsv('a,b\n"x, y","say ""hi""\nthere"\n'), [['a', 'b'], ['x, y', 'say "hi"\nthere']])
  assert.deepEqual(lib.parseCsv('a;b\r\n1;2'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(lib.parseCsv('a\tb\n1\t2\n\n'), [['a', 'b'], ['1', '2']])
})

test('decodes UTF-8 and falls back to Windows-1252', () => {
  assert.equal(lib.decodeImportBytes(new TextEncoder().encode('﻿Rosé')), 'Rosé')
  assert.equal(lib.decodeImportBytes(new Uint8Array([0x52, 0x6f, 0x73, 0xe9])), 'Rosé')
})

test('converts ratings from each scale', () => {
  assert.equal(lib.toDecantiScore('4.5', 5), 9)
  assert.equal(lib.toDecantiScore('3', 5), 6)
  assert.equal(lib.toDecantiScore('90', 100), 8)
  assert.equal(lib.toDecantiScore('100', 100), 10)
  assert.equal(lib.toDecantiScore('90-92', 100), 8.25)
  assert.equal(lib.toDecantiScore('93+', 100), 8.5)
  assert.equal(lib.toDecantiScore('', 100), null)
  assert.equal(lib.toDecantiScore('0', 5), null)
  assert.equal(lib.toDecantiScore('7,5', 10), 7.5)
})

test('reads dates in the formats the exports use', () => {
  assert.equal(lib.parseImportDate('2024-05-01 19:22:11', now), '2024-05-01')
  assert.equal(lib.parseImportDate('3/14/2024', now), '2024-03-14')
  assert.equal(lib.parseImportDate('14/03/2024', now), '2024-03-14')
  assert.equal(lib.parseImportDate('2/30/2024', now), null)
  assert.equal(lib.parseImportDate('2030-01-01', now), null)
  assert.equal(lib.parseImportDate('soon', now), null)
})

test('maps export wine types', () => {
  assert.equal(lib.importWineType('White - Sparkling'), 'Sparkling')
  assert.equal(lib.importWineType('Red - Fortified'), 'Fortified')
  assert.equal(lib.importWineType('White - Sweet/Dessert'), 'Dessert')
  assert.equal(lib.importWineType('Rosé Wine'), 'Rosé')
  assert.equal(lib.importWineType('White Wine'), 'White')
  assert.equal(lib.importWineType('Red Wine'), 'Red')
  assert.equal(lib.importWineType(''), undefined)
})

test('imports a Vivino export', () => {
  const result = lib.parseWineImport(VIVINO, [], opts)
  assert.equal(result.ok, true)
  const { preview } = result
  assert.equal(preview.source, 'vivino')
  assert.equal(preview.rows, 4)
  assert.equal(preview.unrated, 1)
  assert.equal(preview.wines.length, 2)

  const catena = preview.wines.find((w: { winery: string }) => w.winery === 'Catena Zapata')
  assert.equal(catena.name, 'Malbec Argentino')
  assert.equal(catena.vintage, 2019)
  assert.equal(catena.type, 'Red')
  assert.equal(catena.varietal, 'Malbec')
  assert.equal(catena.region, 'Mendoza, Argentina')
  assert.equal(catena.triedOn, '2024-05-01')
  assert.deepEqual(catena.pours, [{ triedOn: '2025-02-14' }])
  // The latest rating counts.
  assert.equal(catena.ratingEnjoyment, 8)
  assert.equal(catena.notes, 'Plush, dark fruit\n\nStill great')
  assert.equal(catena.purchasedAt, 'Bar Lupo, London')
  assert.equal(catena.tasteSource, 'typical')
  assert.ok(catena.taste.body != null)
  assert.equal(catena.status, 'tried')

  const cloudy = preview.wines.find((w: { winery: string }) => w.winery === 'Cloudy Bay')
  assert.equal(cloudy.type, 'White')
  assert.equal(cloudy.ratingEnjoyment, 7)
  assert.equal(cloudy.notes, 'Pool party')
})

test('a style named after its region is not taken as the grape', () => {
  const csv = 'Winery,Wine name,Region,Country,Regional wine style,Your rating,Wine type\nBollinger,Special Cuvée,Champagne,France,Champagne,5,Sparkling'
  const [wine] = lib.parseWineImport(csv, [], opts).preview.wines
  assert.equal(wine.varietal, '')
  assert.equal(wine.region, 'Champagne, France')
  assert.equal(wine.type, 'Sparkling')
})

// The column titles of a real tasting-notes export (Table=Notes), 2026-12-26. The rows are made up.
const CELLARTRACKER_NOTES = [
  '"iNote","iWine","Type","iUser","Vintage","Wine","SortWine","Locale","Producer","Varietal","MasterVarietal","Designation","Vineyard","Country","Region","SubRegion","Appellation","Color","TastingDate","Defective","fAllowComments","Views","Name","fHelpful","fFavorite","Rating","EventLocation","EventTitle","iEvent","EventDate","EventEndDate","TastingNotes","fLikeIt","CNotes","CScore","LikeVotes","LikePercent","Votes","Comments","cLabels"',
  '"1","11","White - Fortified","9","1001","Example Estate Muscat Reserve","Example Estate Muscat Reserve","Australia, Victoria","Example Estate","Muscat","Muscat","Reserve","Unknown","Australia","Victoria","Unknown","Unknown","White","12/1/2026","False","True","0","someone","","0","80","Wine bar","","","","","Good color, ""nutty""","","306","91.7","47","0.93","0","0","24"',
  '"2","12","Red","9","2019","Sample Cellars Shiraz","Sample Cellars Shiraz","Australia, Victoria","Sample Cellars","Shiraz","Syrah","Unknown","Unknown","Australia","Victoria","Unknown","Unknown","Red","12/2/2026","True","True","1","someone","","0","0","","","","","","Corked","","155","89.4","39","1","0","2","58"',
].join('\r\n')

test('imports the columns of a real CellarTracker tasting-notes export', () => {
  const result = lib.parseWineImport(CELLARTRACKER_NOTES, [], opts)
  assert.equal(result.ok, true)
  const { preview } = result
  assert.equal(preview.source, 'cellartracker')
  // A rating of 0 means the note has no score.
  assert.equal(preview.unrated, 1)
  assert.equal(preview.wines.length, 1)
  const [wine] = preview.wines
  assert.equal(wine.name, 'Muscat Reserve')
  assert.equal(wine.winery, 'Example Estate')
  // 1001 is CellarTracker's way of writing "no vintage".
  assert.equal(wine.vintage, null)
  assert.equal(wine.type, 'Fortified')
  assert.equal(wine.region, 'Victoria, Australia')
  assert.equal(wine.rating, 6)
  assert.equal(wine.triedOn, '2026-12-01')
  assert.equal(wine.purchasedAt, 'Wine bar')
  // Not followed by the "Comments" count.
  assert.equal(wine.notes, 'Good color, "nutty"')
})

test('reads names CellarTracker writes as codes, and keeps them apart', () => {
  assert.equal(lib.decodeTextCodes('&#1042;&#1080;&#1085;&#1086; Roz&#xE9; &amp; Co'), 'Вино Rozé & Co')
  assert.equal(lib.decodeTextCodes('&#0; &#99999999; AT&T; Smith & Sons'), '&#0; &#99999999; AT&T; Smith & Sons')
  const file = [
    'iWine,Wine,Producer,Vintage,Rating,TastingNotes',
    // Вино, Дом and Сад: made-up producers.
    '1,&#1042;&#1080;&#1085;&#1086;,,2020,80,fine',
    '2,&#1044;&#1086;&#1084;,,2020,85,better',
    '3,&#1057;&#1072;&#1076; Roze,&#1057;&#1072;&#1076; Roze,2020,65,good rose',
  ].join('\n')
  const { preview } = lib.parseWineImport(file, [], opts)
  assert.deepEqual(preview.wines.map((w: { name: string }) => w.name), ['Вино', 'Дом', 'Сад Roze'])
  const again = lib.parseWineImport(file, preview.wines, opts)
  assert.equal(again.preview.wines.length, 0)
  assert.equal(again.preview.duplicates, 3)
})

test('a spreadsheet with a Comments column keeps it as the note', () => {
  const result = lib.parseWineImport('Wine,Score,Comments\nSample Shiraz,8,Lovely', [], opts)
  assert.equal(result.preview.wines[0].notes, 'Lovely')
})

test('imports a CellarTracker export', () => {
  const result = lib.parseWineImport(CELLARTRACKER, [], opts)
  assert.equal(result.ok, true)
  const { preview } = result
  assert.equal(preview.source, 'cellartracker')
  assert.equal(preview.wines.length, 3)

  const [barolo, krug, ridge] = preview.wines
  assert.equal(barolo.name, 'Barolo Cascina Francia')
  assert.equal(barolo.winery, 'Giacomo Conterno')
  assert.equal(barolo.varietal, 'Nebbiolo')
  assert.equal(barolo.region, 'Barolo, Italy')
  assert.equal(barolo.ratingEnjoyment, 9.25)
  assert.equal(barolo.bottlePrice, 180)
  assert.equal(barolo.triedOn, '2024-03-14')
  assert.equal(barolo.notes, 'Stunning')

  assert.equal(krug.type, 'Sparkling')
  assert.equal(krug.region, 'Champagne, France')
  assert.equal(krug.ratingEnjoyment, 8.25)

  assert.equal(ridge.ratingEnjoyment, 7)
  assert.equal(ridge.addedAt, new Date('2025-01-02T12:00:00').getTime())
})

test('skips wines already in the cellar', () => {
  const existing = [{ id: 'x', name: 'Sauvignon Blanc', winery: 'Cloudy Bay', vintage: 2023, status: 'tried' }]
  const result = lib.parseWineImport(VIVINO, existing, opts)
  assert.equal(result.preview.duplicates, 1)
  assert.equal(result.preview.wines.length, 1)
})

test('reads a plain spreadsheet and guesses its rating scale', () => {
  const csv = 'Name,Producer,Score,Grape\nOld Vine Zin,Ridge,88,Zinfandel\nRIESLING KABINETT,DR. LOOSEN,91,'
  const result = lib.parseWineImport(csv, [], opts)
  assert.equal(result.preview.source, 'spreadsheet')
  assert.equal(result.preview.wines[0].ratingEnjoyment, 7.5)
  assert.equal(result.preview.wines[1].name, 'Riesling Kabinett')
  assert.equal(result.preview.wines[1].winery, 'Dr. Loosen')
  assert.equal(result.preview.wines[1].type, 'White')

  const tens = lib.parseWineImport('Wine,Rating\nA,7\nB,9.5', [], opts)
  assert.equal(tens.preview.wines[1].ratingEnjoyment, 9.5)
})

// The import sheet's first screen tells people to use exactly these titles.
test('reads every column title the import sheet names, as a spreadsheet', () => {
  const titles = 'Wine name,Rating,Producer,Vintage,Type,Grape,Region,Country,Date tasted,Place,Notes,Price'
  const result = lib.parseWineImport(`${titles}\nHill Block,4.5,Sample Estate,2019,Red,Malbec,Mendoza,Argentina,2026-05-01,Corner Bistro,Dark fruit,24.50`, [], opts)
  assert.equal(result.ok, true)
  assert.equal(result.preview.source, 'spreadsheet')
  assert.equal(result.preview.wines.length, 1)
  const [wine] = result.preview.wines
  assert.equal(wine.name, 'Hill Block')
  assert.equal(wine.ratingEnjoyment, 9)
  assert.equal(wine.winery, 'Sample Estate')
  assert.equal(wine.vintage, 2019)
  assert.equal(wine.type, 'Red')
  assert.equal(wine.varietal, 'Malbec')
  assert.equal(wine.region, 'Mendoza, Argentina')
  assert.equal(wine.triedOn, '2026-05-01')
  assert.equal(wine.purchasedAt, 'Corner Bistro')
  assert.equal(wine.notes, 'Dark fruit')
  assert.equal(wine.price, 24.5)

  const sheet = readFileSync(new URL('../src/components/ImportHistorySheet.tsx', import.meta.url), 'utf8')
  const [name, rating, ...optional] = titles.split(',')
  // Only the wine name is needed (#939).
  assert.ok(sheet.includes(`<dd>${name}</dd>`))
  assert.ok(sheet.includes(`<dd>${rating} (out of 5, 10 or 100), ${optional.join(', ')}</dd>`))
})

test('a spreadsheet that shares a title with an export keeps its own rating scale (#872)', () => {
  const scores = (csv: string) => {
    const { preview } = lib.parseWineImport(csv, [], opts)
    assert.equal(preview.source, 'spreadsheet', csv)
    return preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment)
  }
  // The two files from the issue, out of 10.
  assert.deepEqual(scores('Wine,Your rating\nAlpha,8\nBeta,4'), [8, 4])
  assert.deepEqual(scores('Wine,Rating,Tasting date\nAlpha,8,2026-05-01\nBeta,4,2026-05-02'), [8, 4])
  // The other titles that used to decide it alone, and the pairs people type.
  assert.deepEqual(scores('Wine,Rating,Regional wine style\nAlpha,8,Rioja\nBeta,4,Rioja'), [8, 4])
  assert.deepEqual(scores('Wine,Rating,Master varietal\nAlpha,8,Syrah\nBeta,4,Syrah'), [8, 4])
  assert.deepEqual(scores('Wine,Your rating,Average rating,Tasting date,Tasting notes\nAlpha,8,4.1,2026-05-01,Good\nBeta,4,3.9,2026-05-02,Thin'), [8, 4])
  // The other scales are still read from the numbers.
  assert.deepEqual(scores('Wine,Your rating\nAlpha,4\nBeta,3.5'), [8, 7])
  assert.deepEqual(scores('Wine,Rating,Tasting date\nAlpha,90,2026-05-01\nBeta,85,2026-05-02'), [8, 7])
})

test('still knows a Vivino or CellarTracker export by its titles (#872)', () => {
  const source = (titles: string) => lib.detectImportSource(lib.parseCsv(titles)[0])
  assert.equal(source(VIVINO.split('\n')[0]), 'vivino')
  assert.equal(source(CELLARTRACKER.split('\r\n')[0]), 'cellartracker')
  assert.equal(source(CELLARTRACKER_NOTES.split('\r\n')[0]), 'cellartracker')
  // With columns removed.
  assert.equal(source('Wine name,Rating,Scan/Review Location'), 'vivino')
  assert.equal(source('Wine name,Regional wine style,Your rating'), 'vivino')
  assert.equal(source('Wine name,Scan date,Your rating'), 'vivino')
  assert.equal(source('iWine,Wine,Rating'), 'cellartracker')
  assert.equal(source('iNote,Wine,Rating'), 'cellartracker')
  assert.equal(source('Wine,MasterVarietal,TastingDate,Rating'), 'cellartracker')

  // The scale follows: these numbers alone would be read as another one.
  const vivino = lib.parseWineImport(`${VIVINO.split('\n')[0]}\nSample,One,2020,,,,4.0,,,4,,,Red Wine`, [], opts)
  assert.equal(vivino.preview.wines[0].ratingEnjoyment, 8)
  const cellartracker = lib.parseWineImport('iWine,Wine,Rating\n1,One,8', [], opts)
  assert.equal(cellartracker.preview.wines[0].ratingEnjoyment, 0.25)
})

test('explains files it cannot use', () => {
  assert.deepEqual(lib.parseWineImport('', [], opts), { ok: false, error: 'empty' })
  assert.deepEqual(lib.parseWineImport('[{"id":1}]', [], opts), { ok: false, error: 'not_csv' })
  assert.deepEqual(lib.parseWineImport('Foo,Bar\n1,2', [], opts), { ok: false, error: 'no_name_column' })
  assert.deepEqual(lib.parseWineImport('Wine,Rating\n,8\n,9', [], opts), { ok: false, error: 'no_wines' })
})

test('leaves out notes with blocked words', () => {
  const result = lib.parseWineImport('Wine,Rating,Notes\nA,8,this is shit', [], opts)
  assert.equal(result.preview.notesRemoved, 1)
  assert.equal(result.preview.wines[0].notes, '')
})

test('a free account takes its best-rated wines first', () => {
  const wines = [
    { id: 'a', ratingEnjoyment: 6, addedAt: 1 },
    { id: 'b', ratingEnjoyment: 9, addedAt: 2 },
    { id: 'c', ratingEnjoyment: 8, addedAt: 3 },
  ]
  const split = lib.splitImportForPlan(wines, 2)
  assert.deepEqual(split.now.map((w: { id: string }) => w.id), ['b', 'c'])
  assert.deepEqual(split.later.map((w: { id: string }) => w.id), ['a'])
  assert.equal(lib.splitImportForPlan(wines, null).later.length, 0)
  assert.equal(lib.splitImportForPlan(wines, -3).now.length, 0)
})

const ratingsOf = (csv: string) => {
  const { preview } = lib.parseWineImport(csv, [], opts)
  return {
    source: preview.source as string,
    scores: preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment) as number[],
  }
}

test('a rating above 5 overrules Vivino titles (#872)', () => {
  const tens = { source: 'spreadsheet', scores: [8, 6] }
  assert.deepEqual(ratingsOf('Wine,Regional wine style,Your rating\nA,Rioja,8\nB,Rioja,6'), tens)
  assert.deepEqual(ratingsOf('Wine,Your rating,Scan date\nA,8,2026-05-01\nB,6,2026-05-02'), tens)
  const full = VIVINO.split('\n')[0]
  assert.deepEqual(ratingsOf(`${full}\nW,A,2020,,,,4.0,,,8,,,Red Wine\nW,B,2020,,,,4.0,,,6,,,Red Wine`), tens)
  // Up to 5 they are still Vivino's.
  assert.deepEqual(ratingsOf('Wine,Your rating,Scan date\nA,5,2026-05-01\nB,3,2026-05-02'), { source: 'vivino', scores: [10, 6] })
})

test('a CellarTracker title pair is overruled only when no rating is above 10 (#872)', () => {
  const file = (a: string, b: string) => `Wine,Master varietal,Tasting date,Rating\nA,Syrah,2026-05-01,${a}\nB,Syrah,2026-05-02,${b}`
  assert.deepEqual(ratingsOf(file('8', '6')), { source: 'spreadsheet', scores: [8, 6] })
  // A real export with a very low score among ordinary ones.
  assert.deepEqual(ratingsOf(file('8', '90')), { source: 'cellartracker', scores: [0.25, 8] })
  // CellarTracker's record numbers settle it, whatever the scores are.
  assert.deepEqual(ratingsOf('iWine,Wine,Master varietal,Tasting date,Rating\n1,A,Syrah,2026-05-01,8'), { source: 'cellartracker', scores: [0.25] })
})

test('a trimmed CellarTracker file does not save the comment count as a note', () => {
  const notes = (csv: string) => lib.parseWineImport(csv, [], opts).preview.wines.map((w: { notes: string }) => w.notes)
  assert.deepEqual(notes('Wine,MasterVarietal,Rating,Comments\nA,Syrah,90,0\nB,Syrah,85,2'), ['', ''])
  // The same with the tasting date as the CellarTracker title that is left.
  assert.deepEqual(notes('Wine,TastingDate,Rating,Comments\nA,3/1/2024,90,0\nB,3/1/2024,85,2'), ['', ''])
  // Written comments are still notes, and so are numbers in a file with no CellarTracker column.
  assert.deepEqual(notes('Wine,MasterVarietal,Rating,Comments\nA,Syrah,90,0\nB,Syrah,85,Lovely'), ['0', 'Lovely'])
  assert.deepEqual(notes('Wine,TastingDate,Rating,Comments\nA,3/1/2024,90,Lovely\nB,3/1/2024,85,2 bottles left'), ['Lovely', '2 bottles left'])
  assert.deepEqual(notes('Wine,Tasting date,Rating,Comments\nA,2026-05-01,8,Lovely'), ['Lovely'])
  assert.deepEqual(notes('Wine,Rating,Comments\nA,8,2019'), ['2019'])
})

test('reads ratings written as fractions (#878)', () => {
  const one = (rating: string) => ratingsOf(`Wine,Rating\nA,"${rating}"`).scores[0]
  assert.equal(one('9/10'), 9)
  assert.equal(one('4/5'), 8)
  assert.equal(one('92/100'), lib.toDecantiScore('92', 100))
  assert.equal(one('8 out of 10'), 8)
  assert.equal(one('4,5 / 5'), 9)
  assert.equal(one('4/5 stars'), 8)
  assert.equal(one('90-92/100'), lib.toDecantiScore('91', 100))
  // Ranges still average.
  assert.equal(one('90-92'), lib.toDecantiScore('91', 100))
})

test('a denominator does not change the scale of the other ratings (#878)', () => {
  const scores = (...ratings: string[]) =>
    ratingsOf(['Wine,Rating', ...ratings.map((r, i) => `W${i},${r}`)].join('\n')).scores
  assert.deepEqual(scores('4/5', '3'), [8, 6])
  assert.deepEqual(scores('9/10', '4'), [9, 4])
  assert.deepEqual(scores('92/100', '8', '6'), [lib.toDecantiScore('92', 100), 8, 6])
  assert.deepEqual(scores('4/5', '8'), [8, 8])
  assert.deepEqual(scores('8/10', '90'), [8, 8])
  // Under an export's titles a fraction still says its own scale.
  assert.deepEqual(ratingsOf('Wine,Your rating,Scan date\nA,8/10,2026-05-01\nB,4,2026-05-02'), { source: 'vivino', scores: [8, 8] })
  assert.deepEqual(ratingsOf('iWine,Wine,Rating\n1,A,9/10'), { source: 'cellartracker', scores: [9] })
})

test('a few bad cells do not take a Vivino file off its scale (#872)', () => {
  const full = VIVINO.split('\n')[0]
  const file = (...ratings: string[]) =>
    ratingsOf([full, ...ratings.map((r, i) => `W,N${i},2020,,,,4.0,2025-05-01,Home,${r},,,Red Wine`)].join('\n'))
  // The bad cell is left out (#879); the others are out of 5 as before.
  const rows: [string[], number[]][] = [
    [['4.5', '4', '3.5', '45'], [9, 8, 7]],
    [['4.5', '4', '3.5', '8'], [9, 8, 7]],
    [['4.5', '4', '55'], [9, 8]],
    [['4.5', '4', '5.5'], [9, 8]],
    [['4.5', '4', '2019'], [9, 8]],
    [['4.5', '4', '2025-05-01'], [9, 8]],
    [['4.5', '4 better than 2018'], [9]],
    [['4.5', '18/20'], [9, 9]],
    [['4.5', '4', '45', '8', '3'], [9, 8, 6]],
  ]
  for (const [ratings, scores] of rows) {
    assert.deepEqual(file(...ratings), { source: 'vivino', scores }, ratings.join(' '))
  }
  assert.deepEqual(ratingsOf('Wine,Your rating,Scan date\nA,4.5,2025-05-01\nB,4,2025-05-01\nC,45,2025-05-01'), {
    source: 'vivino',
    scores: [9, 8],
  })
})

test('Vivino titles are overruled only when most ratings are above 5 (#872)', () => {
  const file = (...ratings: string[]) =>
    ratingsOf(['Wine,Your rating,Scan date', ...ratings.map((r, i) => `W${i},${r},2026-05-01`)].join('\n'))
  assert.deepEqual(file('8', '6', '4'), { source: 'spreadsheet', scores: [8, 6, 4] })
  // Exactly half is not most: the titles stand.
  assert.deepEqual(file('8', '4'), { source: 'vivino', scores: [8] })
  // Cells with no score of their own do not count either way.
  assert.deepEqual(file('8', '6', '', '0', '4/5'), { source: 'spreadsheet', scores: [8, 6, 8] })
  // With one title only, it is not an export to begin with.
  assert.deepEqual(ratingsOf('Wine,Your rating\nA,8\nB,4'), { source: 'spreadsheet', scores: [8, 4] })
})

test('plain ratings are not put on a smaller scale than a fraction out of 10 beside them (#878)', () => {
  const scores = (...ratings: string[]) =>
    ratingsOf(['Wine,Rating', ...ratings.map((r, i) => `W${i},${r}`)].join('\n')).scores
  assert.deepEqual(scores('8/10', '3', '4', '5'), [8, 3, 4, 5])
  assert.deepEqual(scores('10/10', '5', '4', '3'), [10, 5, 4, 3])
  assert.deepEqual(scores('9/10', '4'), [9, 4])
  assert.deepEqual(scores('7 out of 10', '2'), [7, 2])
  // Out of 5 changes nothing, and out of 100 does not push small numbers to the bottom.
  assert.deepEqual(scores('4/5', '3'), [8, 6])
  assert.deepEqual(scores('92/100', '4'), [lib.toDecantiScore('92', 100), 8])
  assert.deepEqual(scores('92/100', '8', '6'), [lib.toDecantiScore('92', 100), 8, 6])
  // A date typed into a rating cell ends like a fraction, and is no evidence of one.
  assert.equal(scores('4', '2026/5/10')[0], 8)
})

test('reads a denominator written with a decimal (#878)', () => {
  const one = (rating: string) => ratingsOf(`Wine,Rating\nA,"${rating}"`).scores[0]
  assert.equal(one('4.5/5.0'), 9)
  assert.equal(one('3/5.0'), 6)
  assert.equal(one('4,5/5,0'), 9)
  assert.equal(one('8/10.0'), 8)
  assert.equal(one('92/100.0'), lib.toDecantiScore('92', 100))
})

interface Wineish { name: string; ratingEnjoyment: number; price: number | null }
/** Each rating's score, with null for one that was left out. */
const readAs = (...ratings: string[]) => {
  const result = lib.parseWineImport(['Wine,Rating', ...ratings.map((r, i) => `Hill Block ${i},"${r}"`)].join('\n'), [], opts)
  if (!result.ok) return { result, scores: ratings.map(() => null) }
  const byName = new Map(result.preview.wines.map((w: Wineish) => [w.name, w.ratingEnjoyment]))
  return { result, scores: ratings.map((_, i) => byName.get(`Hill Block ${i}`) ?? null) }
}

test('reads a rating only when it is sure of it (#879)', () => {
  const rows: [string[], (number | null)[]][] = [
    [['4', '45', '5', '3', '4.5'], [8, null, 10, 6, 9]],
    [['4', '45'], [8, null]],
    [['8', '9', '85'], [8, 9, null]],
    [['92', '88', '8'], [8.5, 7.5, null]],
    [['18', '14', '16.5'], [null, null, null]],
    [['18/20', '14/20', '15.5 out of 20'], [9, 7, 7.75]],
    [['18/20', '8'], [9, 8]],
    [['8/10-9/10'], [8.5]],
    [['3/4', '8'], [null, 8]],
    [['3/4/2026', '8', '7'], [null, 8, 7]],
    [['★★★★☆', '★★★½', '⭐⭐⭐'], [8, 7, 6]],
    [['****', '**'], [8, 4]],
    [['4 stars', '3.5 stars'], [8, 7]],
    [['A-', 'B+'], [null, null]],
    // Asterisks are stars only when the whole column is written that way; empty cells don't count.
    [['****', '', 'NR', '**'], [8, null, null, 4]],
    [['***', '8'], [null, 8]],
    // Dates in other forms, one of them what a spreadsheet makes of 3/4, and ones that start like a fraction.
    [['4-Mar', 'May 4', '2026-05-01', '5/10/2026', '3.4.2026', '8'], [null, null, null, null, null, 8]],
    // More than its own scale, two scores, and numbers that aren't a score.
    [['6/5', '25/20', '8/10 nose, 7/10 palate', '4 better than 2018', '-5', '8'], [null, null, null, null, null, 8]],
    [['★★★★★★', '☆☆☆', '8'], [null, null, 8]],
    // Still read with words around them.
    [['9/10, better than 2018', '8.5/10 (2 glasses)', '4 stars out of 5', '7½', '8 or so'], [9, 8.5, 8, 7.5, 8]],
    // Half of the numbers over 50 isn't most, and a range counts by both ends.
    [['92', '8'], [null, 8]],
    [['7-8', '8-12'], [7.5, null]],
    [['90', '92', '48-52'], [8, 8.5, null]],
  ]
  for (const [ratings, scores] of rows) assert.deepEqual(readAs(...ratings).scores, scores, ratings.join(' | '))
})

test('says which scale the plain numbers were read on (#879)', () => {
  const scale = (...ratings: string[]) => readAs(...ratings).result.preview.scale
  assert.equal(scale('4', '45'), 5)
  assert.equal(scale('8', '4'), 10)
  assert.equal(scale('92', '88'), 100)
  // Nothing plain was read, or an app wrote the file.
  assert.equal(scale('18/20', '★★★'), null)
  assert.equal(scale('18/20', '18'), null)
  assert.equal(lib.parseWineImport(VIVINO, [], opts).preview.scale, null)
  assert.equal(lib.parseWineImport(CELLARTRACKER, [], opts).preview.scale, null)
})

test('tells no rating from a rating it could not read (#879)', () => {
  const { preview } = readAs('8', '', '0', '-', '—', '?', 'NR', 'N/A', 'not rated', 'Unrated', 'A-', '85').result
  assert.deepEqual([preview.unrated, preview.unreadable, preview.unreadableExample], [9, 2, 'A-'])
  // The same in the exports.
  const vivino = lib.parseWineImport('Wine,Your rating,Scan/Review Location\nA,4,\nB,45,\nC,,\nD,4.5,', [], opts).preview
  assert.deepEqual([vivino.source, vivino.unrated, vivino.unreadable, vivino.unreadableExample], ['vivino', 1, 1, '45'])
  const cellartracker = lib.parseWineImport('iWine,Wine,Rating\n1,A,90\n2,B,0\n3,C,A-', [], opts).preview
  assert.deepEqual([cellartracker.unrated, cellartracker.unreadable], [1, 1])
  // A long cell is cut for the screen.
  assert.equal(readAs('8', 'lovely with the lamb we had in May').result.preview.unreadableExample, 'lovely with the lamb we…')
})

test('counts what is left out by wine, not row, and not what the cellar has (#879)', () => {
  const file = [
    'Wine,Vintage,Rating,Date tasted',
    // The latest rating is a letter: the latest one we can read counts.
    'Hill Block,2019,7,2026-01-01',
    'Hill Block,2019,8,2026-02-01',
    'Hill Block,2019,A-,2026-03-01',
    'Creek Bend,2020,B+,2026-01-01',
    'Creek Bend,2020,,2026-02-01',
    'Stone Row,2021,,2026-01-01',
    'Stone Row,2021,NR,2026-02-01',
    'Far Field,2018,C,2026-01-01',
    'Low Gate,2018,,2026-01-01',
  ].join('\n')
  const existing = [
    { id: 'x', name: 'Far Field', winery: '', vintage: 2018, status: 'tried' },
    { id: 'y', name: 'Low Gate', winery: '', vintage: 2018, status: 'tried' },
  ]
  const { preview } = lib.parseWineImport(file, existing, opts)
  assert.deepEqual(preview.wines.map((w: Wineish) => [w.name, w.ratingEnjoyment]), [['Hill Block', 8]])
  assert.deepEqual([preview.unrated, preview.unreadable, preview.unreadableExample], [1, 1, 'B+'])
})

test('explains a file whose ratings it cannot read (#879)', () => {
  assert.deepEqual(readAs('A-', '', 'B+').result, { ok: false, error: 'unreadable_ratings', example: 'A-' })
  assert.deepEqual(readAs('18', '14', '16.5').result, { ok: false, error: 'unreadable_ratings', example: '18' })
  // Nothing to fix here: they can go in without a rating (#939).
  assert.equal(readAs('NR', '', '0').result.preview.unratedWines.length, 3)
  // The ways on without ratings are in the test on letter grades (#998).
  const fix = "We couldn't read the ratings in that file, such as “A-”. Use numbers out of 5, 10 or 100, or write scores out of 20 like 18/20."
  assert.equal(lib.unreadableRatingsMessage('A-', false), `${fix} Or empty that column to add the wines without ratings, then rate them in Decanti.`)
  assert.equal(lib.unreadableRatingsMessage('A-', true), `${fix} Or pick “They aren't in this file” to add them without ratings.`)
})

test('reads prices with thousands, and leaves blank what it cannot read (#879)', () => {
  const price = (written: string) => {
    const { preview } = lib.parseWineImport(`Wine,Rating,Price\nHill Block,8,"${written}"`, [], opts)
    assert.equal(preview.wines.length, 1, written)
    return [preview.wines[0].price, preview.unreadPrices.length]
  }
  const read: [string, number][] = [
    ['$1,200.00', 1200], ['€1.200,50', 1200.5], ['1 200', 1200], ['1\u00a0200', 1200], ["1'200", 1200], ['1,200', 1200],
    ['USD 1,200', 1200], ['12,500', 12500], ['12,50', 12.5], ['1,5', 1.5], ['24.50', 24.5], ['$15-20', 15],
    ['$1,200 - $1,500', 1200], ['1 200,50 €', 1200.5], ['0,500', 0.5], ['24.583333333', 24.58], ['Rs. 500', 500], ['CHF 20.-', 20], ['$20 a bottle', 20],
  ]
  for (const [written, value] of read) assert.deepEqual(price(written), [value, 0], written)
  for (const written of ['1.200', '2 x $20', '6 for $90', '$20 (2019)', '$20 750ml', '3/4/2026', '12 bottles', '-20', 'gift', '250000']) {
    assert.deepEqual(price(written), [null, 1], written)
  }
  for (const written of ['', '0', '$0.00', '-', '?']) assert.deepEqual(price(written), [null, 0], written)
})

const importOf = (file: string, existing: unknown[] = []) => lib.parseWineImport(file, existing, opts)
const prices = (...written: string[]) => {
  const { preview } = importOf(['Wine;Rating;Price', ...written.map((price, i) => `Hill Block ${i};8;${price}`)].join('\n'))
  return [preview.wines.map((w: Wineish) => w.price), preview.unreadPrices.length]
}

test('the other prices of a column say what a comma is (#879)', () => {
  // [column, saved]: null is left blank, and every null is counted.
  const mixes: [string, string[], (number | null)[]][] = [
    ['one kind only: thousands', ['12,500', '1,200', '24.50', '950'], [12500, 1200, 24.5, 950]],
    ['one kind only: decimals', ['12,50', '9,9', '1.200,50 €', '30'], [12.5, 9.9, 1200.5, 30]],
    ['one with three digits beside a decimal', ['24,125', '12,50'], [24.13, 12.5]],
    ['the same, beside a thousands space', ['24,125', '1 200,50'], [24.13, 1200.5]],
    ['mostly decimal, one with three digits', ['12,50', '9,90', '24,125', '14,25', '20'], [12.5, 9.9, 24.13, 14.25, 20]],
    ['mostly decimal, one that reads as thousands', ['12,50', '9,90', '1,200', '14,25'], [12.5, 9.9, null, 14.25]],
    ['the same, not ending in 0', ['12,50', '9,90', '1,275', '14,25'], [12.5, 9.9, null, 14.25]],
    ['mostly decimal, two with three digits', ['12,50', '9,90', '24,125', '31,375', '14,25'], [12.5, 9.9, null, null, 14.25]],
    ['mostly decimal, one that settles itself', ['12,50', '9,90', '1,200.00', '24,125'], [12.5, 9.9, 1200, null]],
    ['mostly thousands, one decimal', ['$1,200', '$950', '$3,400', '€12,50'], [null, 950, null, 12.5]],
    ['mostly thousands, one of them clear', ['1,200.00', '3,400', '24,125', '12,50'], [1200, null, null, 12.5]],
    ['mostly thousands, one a decimal point', ['1,200', '3,400', '24.50'], [1200, 3400, 24.5]],
    ['a decimal comma and a decimal point', ['24,125', '24.50', '12,50'], [null, 24.5, 12.5]],
    ['evenly split', ['1,200', '12,50', '3,400', '9,90'], [null, 12.5, null, 9.9]],
    ['one of each', ['1,200', '12,50'], [null, 12.5]],
    ['a range with a decimal', ['1,200', '10,5-12'], [null, 10.5]],
    ['millions', ['1,200,000', '24,125', '12,50'], [null, null, 12.5]],
    // Volumes and notes say nothing about the others.
    ...['$20 (0,75l)', '1,75 L', '45 (3,5)', '0,75 cl', '2 x 12,50'].map((note): [string, string[], (number | null)[]] => [note, ['1,200', '24,125', note], [1200, 24125, null]]),
    ['see invoice 4,2', ['1,200', '24,125', 'see invoice 4,2'], [1200, 24125, 4.2]],
    ['13,5 % vol', ['1,200', '13,5 % vol'], [1200, 13.5]],
    // Money with words around it does.
    ['words', ['24,125', 'about 12,50 € a bottle'], [24.13, 12.5]],
    ['currency', ['24,125', 'CHF 12,50'], [24.13, 12.5]],
  ]
  for (const [what, column, saved] of mixes) {
    assert.deepEqual(prices(...column), [saved, saved.filter((price) => price == null).length], what)
    // The order of the rows doesn't matter.
    assert.deepEqual(prices(...[...column].reverse()), [[...saved].reverse(), saved.filter((price) => price == null).length], `${what}, reversed`)
  }
})

test('never saves part of a number: fractions and shortened thousands (#879)', () => {
  assert.deepEqual(readAs('3¾', '4½', '4¼', '3⅓', '3.5½', '3¾/5').scores, [7.5, 9, 8.5, null, null, 7.5])
  assert.deepEqual(prices('$1.2k', '$1-2k', '2 thousand', '12½', '250 Kč', '20 kr'), [[null, null, null, null, 250, 20], 4])
})

test('the scale in the title of the rating column is the one used (#879)', () => {
  const read = (title: string, ...ratings: string[]) => {
    const result = importOf([`Wine,${title}`, ...ratings.map((r, i) => `Hill Block ${i},${r}`)].join('\n'))
    assert.equal(result.ok, true, title)
    return [result.preview.scale, result.preview.wines.map((w: Wineish) => w.ratingEnjoyment), result.preview.unreadable]
  }
  assert.deepEqual(read('Out of 20', '9', '10', '14', '18/20', '25'), [20, [4.5, 5, 7, 9], 1])
  for (const title of ['Out of 10', 'My score /10', 'Rating (1-10)', 'Score (10)', 'Out of ten', '10-point score']) {
    assert.deepEqual(read(title, '4', '3', '5'), [10, [4, 3, 5], 0], title)
  }
  assert.deepEqual(read('Rating /100', '92', '8', '9'), [100, [8.5], 2])
  assert.deepEqual(read('5 star rating', '4', '3', '8'), [5, [8, 6], 1])
  // A year, or "with": the slash isn't "out of".
  for (const title of ['Rating/2026', 'Rating (FY/24)', 'Rating FY/20', 'Rating /25', 'Score w/5 friends']) {
    assert.deepEqual(read(title, '4', '3', '8'), [10, [4, 3, 8], 0], title)
  }
  assert.equal(importOf('Wine,Rating /50\nA,9\nB,8').error, 'unreadable_ratings')
  assert.equal(importOf('Wine,Score out of twenty-five\nA,9\nB,8').error, 'unreadable_ratings')
  // Two scales, or a date, name none.
  assert.deepEqual(read('Score out of 5 or out of 10', '8', '9'), [10, [8, 9], 0])
  assert.deepEqual(read('Rating 5/10/2026', '4', '3'), [5, [8, 6], 0])
  // A scale we don't read isn't taken for another.
  assert.equal(importOf('Wine,Out of 50\nA,9\nB,8').error, 'unreadable_ratings')
  // An export whose rating column someone retitled is their own list now.
  assert.deepEqual(importOf('Wine,Rating out of 10,Scan/Review Location\nA,4,\nB,3,').preview.wines.map((w: Wineish) => w.ratingEnjoyment), [4, 3])
})

test('compares only wines of the same name with the cellar (#879)', () => {
  // Counted, not timed: 400 unrated wines against 300 once read each cellar name 120,000 times.
  let reads = 0
  const existing = Array.from({ length: 300 }, (_, i) => ({
    id: `x${i}`, winery: '', vintage: null, status: 'tried', get name() { reads++; return `Cellar ${i}` },
  }))
  const { preview } = importOf(['Wine,Rating', 'Hill Block,8', ...Array.from({ length: 400 }, (_, i) => `Cellar ${i},`)].join('\n'), existing)
  assert.equal(preview.unrated, 100)
  assert.ok(reads < 3000, `${reads} reads`)
})

interface Unratedish { id: string; name: string; status: string; rating: number; ratingEnjoyment: number; ratingValue: number | null; notes: string; triedOn: string | null; pours: unknown[] }
const namesOf = (wines: { name: string }[]) => wines.map((wine) => wine.name)

test('wines without a rating are offered as tried wines with no score, never a made-up one (#939)', () => {
  const file = [
    'Wine,Vintage,Rating,Date tasted,Notes,Price',
    'Hill Block,2019,8,2026-01-01,,20',
    'Creek Bend,2020,,2026-02-01,Plum,1.200',
    'Creek Bend,2020,NR,2026-03-01,this is shit,',
    'Stone Row,2021,0,,,',
    'Low Gate,2018,A-,,,',
  ].join('\n')
  const { preview } = importOf(file)
  // What goes in without asking is what it always was.
  assert.deepEqual(namesOf(preview.wines), ['Hill Block'])
  assert.deepEqual(namesOf(preview.unratedWines), ['Creek Bend', 'Stone Row'])
  for (const wine of preview.unratedWines as Unratedish[]) {
    assert.deepEqual([wine.status, wine.rating, wine.ratingEnjoyment, wine.ratingValue], ['tried', 0, 0, null], wine.name)
    assert.equal(lib.isUnrated(wine), true)
  }
  // Two rows of one wine are one wine, and the number is of wines.
  const creek = preview.unratedWines[0] as Unratedish
  assert.deepEqual([creek.triedOn, creek.pours, creek.notes], ['2026-02-01', [{ triedOn: '2026-03-01' }], 'Plum'])
  assert.deepEqual([preview.unrated, preview.unreadable, preview.unreadableExample], [2, 1, 'A-'])
  // Said only when these wines are added.
  assert.deepEqual([preview.notesRemoved, preview.unratedNotesRemoved], [0, 1])
  assert.deepEqual(preview.unreadPrices, [creek.id])
  assert.equal(preview.noRatings, null)
})

test('a wine rated on any row is a rated wine, and one we could not read is never added without its rating (#939)', () => {
  for (const rows of [['Hill Block,', 'Hill Block,8'], ['Hill Block,8', 'Hill Block,NR'], ['Hill Block,A-', 'Hill Block,8', 'Hill Block,']]) {
    const { preview } = importOf(['Wine,Rating', ...rows].join('\n'))
    assert.deepEqual([preview.wines.map((w: Wineish) => w.ratingEnjoyment), preview.unratedWines.length, preview.unrated, preview.unreadable], [[8], 0, 0, 0], rows.join())
  }
  for (const rows of [['Creek Bend,', 'Creek Bend,A-'], ['Creek Bend,A-', 'Creek Bend,']]) {
    const { preview } = importOf(['Wine,Rating', 'Hill Block,8', ...rows].join('\n'))
    assert.deepEqual([preview.unratedWines.length, preview.unrated, preview.unreadable], [0, 0, 1], rows.join())
  }
})

test('every named wine of a file is new, in the cellar, or counted as left out (#939)', () => {
  const ratings = ['8', '', 'A-', '0', '9', 'NR', '85', '7']
  const file = ['Wine,Rating', ...ratings.map((rating, i) => `Hill Block ${i},${rating}`)].join('\n')
  for (const have of [[], [0, 1, 2], [1, 3, 5], [0, 4, 7], [0, 1, 2, 3, 4, 5, 6, 7]]) {
    const existing = have.map((i) => ({ id: `x${i}`, name: `Hill Block ${i}`, winery: '', vintage: null, status: 'tried', ratingEnjoyment: 5 }))
    const { preview } = importOf(file, existing)
    const unreadableInCellar = have.filter((i) => ['A-', '85'].includes(ratings[i])).length
    assert.equal(preview.wines.length + preview.unratedWines.length + preview.duplicates + preview.unreadable + unreadableInCellar, ratings.length, have.join())
    assert.equal(preview.unrated, preview.unratedWines.length, have.join())
  }
})

test('a file whose ratings mostly cannot be read says so; a stray one does not stop the rest (#939)', () => {
  assert.equal(readAs('A-', '', 'B+').result.error, 'unreadable_ratings')
  assert.equal(readAs('A-', '').result.error, 'unreadable_ratings')
  const { preview } = readAs('', '', 'A-').result
  assert.deepEqual([preview.unratedWines.length, preview.unreadable, preview.unreadableExample], [2, 1, 'A-'])
})

test('the same file again adds nothing, also after some were rated (#939)', () => {
  for (const file of ['Wine,Rating\nHill Block,8\nCreek Bend,\nMalbec,', 'Wine\nHill Block\nCreek Bend\nMalbec']) {
    const { preview } = importOf(file)
    const cellar = [...preview.wines, ...preview.unratedWines].map((wine) => ({ ...wine, ratingEnjoyment: wine.ratingEnjoyment || 9, rating: wine.rating || 9 }))
    assert.equal(cellar.length, 3)
    const again = importOf(file, cellar).preview
    assert.deepEqual([again.wines, again.unratedWines, again.unrated, again.duplicates], [[], [], 0, 3], file)
  }
})

test('a file with no rating column is a list of wines without one (#939)', () => {
  const { preview } = importOf('Wine,Vintage,Producer\nHill Block,2019,Sample\nCreek Bend,2020,Sample')
  assert.deepEqual([preview.wines.length, namesOf(preview.unratedWines), preview.unrated], [0, ['Hill Block', 'Creek Bend'], 2])
  // What "Pick the column" opens with.
  assert.deepEqual([preview.noRatings.name, preview.noRatings.rating, preview.noRatings.labels], [0, 'none', ['Wine', 'Vintage', 'Producer']])
  // One column, titled like a wine name.
  for (const file of ['Wine\nHill Block\nCreek Bend', 'Name\r\nHill Block\r\nCreek Bend', 'My list\nWine\nHill Block\nCreek Bend']) {
    assert.deepEqual(namesOf(importOf(file).preview.unratedWines), ['Hill Block', 'Creek Bend'], file)
  }
  assert.equal(importOf('Dear diary\nToday it rained').error, 'not_csv')
})

test('a comma in a plain list of wines is part of the name, unless ratings follow it (#939)', () => {
  assert.deepEqual(namesOf(importOf('Wine\nMargaux, 2015\nHill Block\nPauillac, Reserve, 2016').preview.unratedWines), ['Margaux, 2015', 'Hill Block', 'Pauillac, Reserve, 2016'])
  assert.deepEqual(lib.parseCsv('Wine\nHill Block,4\nCreek Bend,3'), [['Wine'], ['Hill Block', '4'], ['Creek Bend', '3']])
  assert.deepEqual(lib.parseCsv('Wine\nName,Rating\nHill Block,4'), [['Wine'], ['Name', 'Rating'], ['Hill Block', '4']])
})

test('without ratings, a wine column or first row that is only our guess is asked about (#939)', () => {
  const guessed = importOf('Thing I drank,Country\nHill Block Reserve,Spain\nCreek Bend Estate,Italy')
  assert.equal(guessed.error, 'pick_columns')
  assert.deepEqual([guessed.choice.name, guessed.choice.rating, guessed.choice.nameGuessed, guessed.choice.ratingGuessed], [0, 'none', true, false])
  // No title we know: the first row may be a wine, and is neither lost nor turned into one.
  const file = 'My wines\nHill Block\nCreek Bend'
  const asked = importOf(file)
  assert.deepEqual([asked.error, asked.choice.firstRowUnclearWithout, asked.choice.rating], ['pick_columns', true, 'none'])
  const answer = (firstRow?: string) => lib.parseWineTable(lib.parseCsv(file), [], { ...opts, columns: { name: 0, rating: 'none', firstRow } })
  assert.equal(answer().error, 'pick_columns')
  assert.deepEqual(namesOf(answer('titles').preview.unratedWines), ['Hill Block', 'Creek Bend'])
  assert.deepEqual(namesOf(answer('wine').preview.unratedWines), ['My wines', 'Hill Block', 'Creek Bend'])
})

test('"They aren\'t in this file" is taken at its word (#939)', () => {
  const table = lib.parseCsv('Wine,Body\nHill Block,3\nCreek Bend,12')
  assert.deepEqual([lib.parseWineTable(table, [], opts).error, lib.parseWineTable(table, [], opts).choice.rating], ['pick_columns', 'none'])
  const { preview } = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 'none' } })
  assert.deepEqual([preview.wines.length, preview.unratedWines.length, preview.noRatings.rating], [0, 2, 'none'])
})

test('few ratings under a rating title are asked about, not called missing (#939)', () => {
  const rows = Array.from({ length: 10 }, (_, i) => `Hill Block ${i},${i === 0 ? '8' : ''}`)
  const asked = importOf(['Wine,Marks out of 10', ...rows].join('\n'))
  assert.deepEqual([asked.error, asked.choice.rating], ['pick_columns', 1])
})

test('a CellarTracker cellar list has no ratings: its numbers are never offered as them (#982)', () => {
  const { preview } = importOf([
    'iWine,Quantity,Pending,Vintage,Wine,Locale,Producer',
    '11,3,0,2016,Giacomo Conterno Barolo Cascina Francia,"Italy, Piedmont",Giacomo Conterno',
    '12,12,1,2020,Ridge Geyserville,"USA, California",Ridge',
    '13,1,0,1001,Krug Grande Cuvée,"France, Champagne",Krug',
  ].join('\n'))
  assert.equal(preview.source, 'cellartracker')
  assert.deepEqual(preview.wines, [])
  assert.deepEqual(
    preview.unratedWines.map((w: Unratedish & { winery: string; vintage: number | null }) => [w.name, w.winery, w.vintage, w.rating]),
    [['Barolo Cascina Francia', 'Giacomo Conterno', 2016, 0], ['Geyserville', 'Ridge', 2020, 0], ['Grande Cuvée', 'Krug', null, 0]],
  )
  assert.equal(preview.noRatings.rating, 'none')
})

test('a column titled as an ID, a quantity or a count is never suggested as the rating (#982)', () => {
  const file = (title: string, other?: string) => ['Wine', title, other].filter((cell) => cell != null).join(',') +
    ['\nHill Block,3,8', '\nCreek Bend,1,9', '\nStone Row,2,7'].map((row) => (other == null ? row.slice(0, -2) : row)).join('')
  const titles = [
    'ID', 'WineID', 'Wine ID', 'iWine', 'Qty', 'Quantity', 'My quantity', 'Quantity (5)', 'Qty 5*', 'Count', 'Rating count', 'Number of ratings', '#', '# bottles', 'N°',
    'Bottles', 'Bottles left', 'Bottles out of 50', 'In stock', 'Out of stock', 'Pending', 'Cases', 'Bin', 'Bin (20)', 'Shelf', 'Size', 'Alcohol', 'ExchangeRate', 'Anzahl', 'Quantité',
  ]
  for (const title of titles) {
    const alone = importOf(file(title))
    assert.equal(alone.ok, true, title)
    assert.deepEqual([alone.preview.wines.length, alone.preview.unratedWines.length, alone.preview.noRatings.rating], [0, 3, 'none'], title)
    // Another number column beside it is asked about, and this one is still not picked.
    assert.equal(importOf(file(title, 'Verdict')).choice.rating, 'none', title)
    // And it can still be picked by hand.
    const picked = lib.parseWineTable(lib.parseCsv(file(title)), [], { ...opts, columns: { name: 0, rating: 1 } })
    if (title === 'Bottles out of 50') assert.equal(picked.error, 'unreadable_ratings')
    else assert.equal(picked.preview.wines.length, 3, title)
  }
  // Rating titles that only look like one.
  for (const title of ['Bottle score', 'Stock rating', 'Number of stars', 'Mark']) {
    const result = importOf(file(title))
    assert.equal(result.ok ? result.preview.wines.length : result.choice.rating, result.ok ? 3 : 1, title)
  }
  // In a list without titles "NR" is the first wine's rating.
  assert.equal(importOf('Hill Block,NR\nCreek Bend,88\nStone Row,92').choice.rating, 1)
})

test('unrated wines take the free room after the rated ones, and never the place of one in a big file (#939)', () => {
  const { preview } = importOf(['Wine,Rating', 'Creek Bend,', 'Stone Row,', 'Hill Block,6', 'Low Gate,9'].join('\n'))
  const all = [...preview.wines, ...preview.unratedWines]
  const split = (room: number) => {
    const { now, later } = lib.splitImportForPlan(all, room)
    assert.equal(now.length + later.length, all.length)
    return namesOf(now)
  }
  assert.deepEqual(split(1), ['Low Gate'])
  assert.deepEqual(split(2), ['Hill Block', 'Low Gate'])
  assert.deepEqual(split(3), ['Hill Block', 'Low Gate', 'Creek Bend'])
  assert.deepEqual(lib.topImportedWines(all).map((w: Wineish) => w.name), ['Low Gate', 'Hill Block'])
  assert.deepEqual(lib.topImportedWines(preview.unratedWines), [])

  const rows = (count: number, name: string, rating: string) => Array.from({ length: count }, (_, i) => `${name} ${i},${rating}`)
  const big = importOf(['Wine,Rating', ...rows(40, 'Creek Bend', ''), ...rows(lib.MAX_IMPORT_WINES - 10, 'Hill Block', '8')].join('\n')).preview
  assert.deepEqual([big.wines.length, big.unratedWines.length, big.unrated], [lib.MAX_IMPORT_WINES - 10, 10, 40])
})

test('ratings we can’t read are never "no ratings", whatever the column is called (#939)', () => {
  for (const [title, ...cells] of [
    ['My grade', 'A-', 'B+', 'A'],
    ['Wine rating', 'great', 'fine', 'good'],
    ['Personal rating', 'loved it', 'meh', 'superb'],
    ['Our stars', 'three', 'four', 'five'],
    ['Mine', 'A-', 'B+', 'A'],
  ]) {
    const result = importOf([`Wine,${title}`, ...cells.map((cell, i) => `Hill ${i},${cell}`)].join('\n'))
    assert.deepEqual([result.ok, result.error, result.example], [false, 'unreadable_ratings', cells[0]], title)
  }
  // Also beside an empty "Rating" column.
  assert.equal(importOf('Wine,Rating,My grade\nHill,,A-\nCreek,,B+').error, 'unreadable_ratings')
  // Somebody else's grades, a date, and words that aren't ratings stay as they were.
  for (const file of ['Wine,Critic grade\nHill,A-\nCreek,B+', 'Wine,Rating date\nHill,2025-01-02\nCreek,2025-02-03', 'Wine,Body\nHill,A\nCreek,B']) {
    assert.equal(importOf(file).preview.unratedWines.length, 2, file)
  }
})

test('in a file with titles only a ratings title is filled in; any other number column is asked about, unpicked (#982)', () => {
  const cellar = 'iWine,Type,Size,Currency,Value,Price,TotalQuantity,Quantity,Pending,Vintage,Wine,Locale,Producer\n1,Red,750ml,USD,45,40,2,2,0,2015,Margaux,France,Chateau M\n2,Red,750ml,USD,80,70,1,1,0,2016,Opus One,USA,Opus'
  const titles = ['Value', 'Valuation', 'My number', 'Nr', 'How many', 'On hand', 'Amount', 'In cellar', 'Total', 'Bouteilles', 'Flaschen']
  for (const file of [cellar, ...titles.map((title) => `Wine,${title}\nHill Block,8\nCreek Bend,9`)]) {
    const { error, choice } = importOf(file)
    assert.deepEqual([error, choice?.rating], ['pick_columns', 'none'], file)
  }
  for (const title of ['Quantity', 'WineID', 'ID', 'Qty', 'Count', 'Bin']) {
    assert.equal(importOf(`Wine,${title}\nHill Block,8\nCreek Bend,9`).preview.unratedWines.length, 2, title)
  }
})

test('"Pick the column" is offered beside an empty ratings column when there is another one', () => {
  const { preview } = importOf('Wine,Rating,Stars\nHill,,4\nCreek,,5')
  assert.deepEqual([preview.unratedWines.length, preview.noRatings?.rating, preview.noRatings?.emptyColumn, preview.noRatings?.labels], [2, 'none', 'Rating', ['Wine', 'Rating', 'Stars']])
  assert.equal(importOf('Wine,Rating\nHill,\nCreek,').preview.noRatings, null)
})

const list = (title: string, ...cells: string[]) => [`Wine,${title}`, ...cells.map((cell, i) => `Hill ${i},${cell}`)].join('\n')
/** The scores a file is read to without a question, or the question's filled-in column. */
const filledIn = (text: string) => {
  const result = importOf(text)
  if (result.ok) return result.preview.wines.map((w: Wineish) => w.ratingEnjoyment)
  return result.error === 'pick_columns' ? `asks ${result.choice.rating}` : result.error
}

test('a ratings title in Italian, French, German, Spanish or Portuguese fills the rating in (#939)', () => {
  const titles = [
    'Punti', 'Voto', 'Voti', 'Punteggio', 'Valutazione', 'Stelle', 'Il mio voto',
    'Notation', 'Points', 'Étoiles', 'Mes points', 'Évaluation',
    'Punkte', 'Bewertung', 'Wertung', 'Sterne', 'Meine Punkte',
    'Puntos', 'Puntuación', 'Calificación', 'Valoración', 'Estrellas', 'Mi puntuación',
    'Pontos', 'Pontuação', 'Avaliação', 'Classificação', 'Estrelas', 'Minha nota',
    'Nota', 'Note', 'Note /20', 'Nota /20', 'Punkte (100)', 'Punti su 100', 'Note sur 20',
  ]
  for (const title of titles) {
    const cells = /100/.test(title) ? ['92', '88'] : /20/.test(title) ? ['18', '16'] : ['4', '3']
    const scores = /100/.test(title) ? [8.5, 7.5] : /20/.test(title) ? [9, 8] : [8, 6]
    assert.deepEqual(filledIn(list(title, ...cells)), scores, title)
  }
  assert.deepEqual(filledIn('Vino,Punti\nColle Alto,4\nRiva Bassa,3'), [8, 6])
})

test('cells that state a scale or stars fill the rating in, whatever the title; an odd title is still asked about (#939)', () => {
  for (const cells of [['18/20', '16/20'], ['4 stars', '3 stars'], ['★★★★', '★★★'], ['*****', '***'], ['9/10', '8/10']]) {
    for (const title of ['My number', 'Verdict']) {
      assert.equal(filledIn(list(title, ...cells)), 'asks 1', `${title} ${cells[0]}`)
    }
    assert.equal(filledIn(list('Nota', ...cells)).length, 2, cells[0])
  }
  // Also in the notes column, when nothing but scores is in it.
  assert.equal(filledIn(list('Tasting notes', '18/20', '16/20')), 'asks 1')
})

test('"Note" and "Nota" are a rating only when the cells are scores (#939)', () => {
  for (const title of ['Note', 'Nota', 'Notes', 'Notas']) {
    const result = importOf(list(title, 'Ciliegia e spezie', 'Un po’ corto'))
    assert.equal(result.ok, true, title)
    assert.deepEqual([result.preview.wines.length, result.preview.unratedWines.length, result.preview.noRatings.unused], [0, 2, []], title)
  }
  // One remark among the numbers: not read as ratings by itself, and asked about.
  assert.equal(filledIn(list('Note', '4', '3', '5', '4', 'corked')), 'asks none')
  // Beside a ratings column it stays the note.
  assert.equal(importOf('Wine,Rating,Note\nHill,8,2\nCreek,9,3').preview.wines[0].notes, '2')
})

test('no ID, quantity, count or money column is filled in as a rating, whatever its cells say (#982)', () => {
  const titles = [
    'ID', 'WineID', 'Qty', 'Quantity', 'Count', 'Rating count', 'Bottles', 'Bin', 'Size', 'Bouteilles', 'Flaschen', 'Bottiglie', 'Botellas', 'Garrafas', 'Quantità', 'Quantidade', 'Cantidad', 'Menge',
    'Value', 'Valuation', 'Cost price', 'Paid', 'Total', 'Valeur', 'Prix d’achat', 'Valore', 'Prezzo', 'Wert', 'Preis', 'Valor', 'Precio', 'Preço', 'Price EUR', 'Value (€)',
    'Nombre de notes', 'Numero di voti', 'Número de puntuaciones', 'Número de avaliações',
  ]
  for (const title of titles) {
    for (const cells of [['4', '3'], ['4 stars', '3 stars'], ['8/10', '9/10']]) {
      const result = importOf(list(title, ...cells))
      const filled = result.ok ? result.preview.wines.length : result.choice?.rating === 1
      assert.ok(!filled, `${title} ${cells[0]}: ${JSON.stringify(result.ok ? result.preview.wines.length : result.choice?.rating)}`)
    }
  }
})

test('a column of numbers the person goes on without is named in the preview (#939)', () => {
  const unusedOf = (text: string, columns = { name: 0, rating: 'none' as const }) => lib.parseWineTable(lib.parseCsv(text), [], { ...opts, columns }).preview.noRatings?.unused
  assert.deepEqual(unusedOf(list('My number', '8', '9')), ['My number'])
  assert.deepEqual(unusedOf('Wine,Value,CT,Qty\nHill,45,91,2\nCreek,80,88,1'), ['Value', 'CT'])
  // Mostly empty: still asked about, and named.
  const sparse = list('My number', '8', '', '', '', '', '', '', '', '', '')
  assert.equal(filledIn(sparse), 'asks none')
  assert.deepEqual(unusedOf(sparse), ['My number'])
  // Beside an empty ratings column, offered by the preview by name.
  assert.deepEqual(importOf('Wine,Rating,My number\nHill,,8\nCreek,,9').preview.noRatings.unused, ['My number'])
})

/** What the preview of a file without ratings says, or how else it ended. */
const without = (text: string) => {
  const result = importOf(text)
  if (!result.ok) return result.error
  const { wines, unratedWines, noRatings } = result.preview
  return [wines.length, unratedWines.length, noRatings?.unused, noRatings?.emptyColumn]
}
const others = (titles: string, hill: string, creek: string) => `${titles}\nHill,${hill}\nCreek,${creek}`

test('a column of somebody else’s scores is never the person’s rating, asked about or not (#996)', () => {
  const titles = [
    'Critic score', 'Community rating', 'Avg rating', 'Average rating', 'CScore', 'LikeVotes', 'LikePercent', 'CT', 'Vivino rating', 'WS points', 'RP score',
    'Parker points', 'Punteggio critico', 'Voto medio', 'Note moyenne', 'Puntuación media', 'Durchschnittsbewertung', 'Critic', 'critic_score', 'AvgRating', 'CellarTracker score', 'cellartracker rating', 'Expert score',
    'CTScore', 'WSPoints', 'RPScore', 'WS SCORE',
  ]
  for (const title of titles) {
    for (const [hill, creek] of [['92', '88'], ['92/100', '88/100'], ['4 stars', '3 stars'], ['92', 'NR']]) {
      const file = others(`Wine,${title}`, hill, creek)
      assert.deepEqual(without(file), [0, 2, [title], undefined], file)
    }
  }
  assert.deepEqual(without(others('Wine,Critic score,Community rating', '92,4.1', '88,3.9')), [0, 2, ['Critic score', 'Community rating'], undefined])
  // Not scores we can read: still a file without ratings, not an error.
  assert.deepEqual(without(others('Wine,Critic score', 'A-', 'B+')), [0, 2, [], undefined])
  assert.deepEqual(without(others('Wine,Community rating', 'great', 'fine')), [0, 2, [], undefined])
  // A small "we" or "ct" is a word, not a critic.
  assert.deepEqual(filledIn(others('Wine,Score we gave', '92', '88')), [8.5, 7.5])
})

test('the person’s own ratings are read beside somebody else’s, and never filled up from them (#996)', () => {
  for (const own of ['Rating', 'Score', 'Points', 'My rating', 'Voto']) {
    for (const other of ['Critic score', 'Community rating', 'CScore']) {
      assert.deepEqual(filledIn(others(`Wine,${own},${other}`, '90,95', '85,91')), [8, 7], `${own}, ${other}`)
      assert.deepEqual(filledIn(others(`Wine,${other},${own}`, '95,90', '91,85')), [8, 7], `${other}, ${own}`)
    }
  }
  assert.equal(importOf(others('Wine,Rating,Critic score', '90,95', '85,91')).preview.noRatings, null)
  const { preview } = importOf(others('Wine,Rating,CScore', '90,95', ',91'))
  assert.deepEqual([namesOf(preview.wines), namesOf(preview.unratedWines)], [['Hill'], ['Creek']])
  assert.deepEqual(without(others('Wine,Rating,CScore', ',95', ',91')), [0, 2, ['CScore'], 'Rating'])
  const theirOwn = [
    'My average rating', 'Il mio voto medio', 'Our average rating', 'Il nostro voto medio', 'Nuestra puntuación media', 'MYScore',
    // "Our" in each form.
    ...['Our', 'Ours', 'Nostro', 'Nostra', 'Nostri', 'Nostre', 'Notre', 'Nos', 'Nuestro', 'Nuestra', 'Nuestros', 'Nuestras', 'Unser', 'Unsere', 'Nosso', 'Nossa', 'Nossos', 'Nossas'].map((our) => `${our} average rating`),
  ]
  for (const title of theirOwn) assert.deepEqual(filledIn(others(`Wine,${title}`, '92', '88')), [8.5, 7.5], title)
})

test('somebody else’s scores beside other numbers, and under titles we don’t know (#996)', () => {
  const table = lib.parseCsv(others('Wine,Critic score,My number', '92,8', '88,9'))
  const asked = lib.parseWineTable(table, [], opts)
  assert.deepEqual([asked.error, asked.choice.rating], ['pick_columns', 'none'])
  const { preview } = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 'none' } })
  assert.deepEqual(preview.noRatings.unused, ['Critic score', 'My number'])

  // The first row is the titles, also beside a column without one.
  for (const [titles, hill, creek] of [['Vino,Punteggio critico', '92', '88'], ['Vino,Punteggio critico', '92', 'NR'], ['Vino,Punteggio critico,', '92,3', '88,1']]) {
    const foreign = lib.parseCsv(others(titles, hill, creek))
    const { error, choice } = lib.parseWineTable(foreign, [], opts)
    assert.deepEqual([error, choice.name, choice.rating, choice.firstRowUnclearWithout, choice.firstRowUnclear.includes(true)], ['pick_columns', 0, 'none', false, false], titles)
    const went = lib.parseWineTable(foreign, [], { ...opts, columns: { name: 0, rating: 'none' } }).preview
    assert.deepEqual(namesOf(went.unratedWines), ['Hill', 'Creek'], titles)
  }
  // In a list without titles a critic's name is part of the first wine, which is never lost.
  assert.equal(importOf('Parker Estate Shiraz,Australia\nCreek Bend,Spain').choice.firstRowUnclearWithout, true)
  const bare = importOf('Hill Block,92/100 WS\nCreek Bend,88/100 WS')
  assert.deepEqual([bare.choice.rating, bare.choice.labels], [1, ['Column A', 'Column B']])
})

test('somebody else’s scores can be picked on purpose (#996)', () => {
  const table = lib.parseCsv(others('Wine,Critic score', '92', '88'))
  assert.deepEqual(lib.parseWineTable(table, [], opts).preview.noRatings.labels, ['Wine', 'Critic score'])
  const { preview } = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 1 } })
  assert.deepEqual([preview.wines.map((w: Wineish) => w.ratingEnjoyment), preview.scale], [[8.5, 7.5], 100])
})

/** A list without titles, read with no columns picked, then with the rating column picked or "not in this file". */
const headerless = (file: string, rating?: number | 'none') => {
  const columns = rating == null ? {} : { columns: { name: 0, rating } }
  const result = lib.parseWineTable(lib.parseCsv(file), [], { ...opts, ...columns })
  if (!result.ok) return result.error === 'pick_columns' ? [result.choice.labels[0], result.choice.rating] : result.error
  return namesOf([...result.preview.wines, ...result.preview.unratedWines]).sort()
}

test('a first row with a score of its own stays a wine beside a column that opens like somebody else’s (#996)', () => {
  const all = ['Creek Bend', 'Hill Block']
  // [the file, the column of the person's own scores]
  const files: [string, number, string[]][] = [
    ['Hill Block,8,WS 92\nCreek Bend,9,90', 1, all],
    ['Hill Block,8,Vivino\nCreek Bend,9,4', 1, all],
    ['Hill Block,8,Decanter Gold\nCreek Bend,9,\nOak,7,95', 1, [...all, 'Oak']],
    // The other way round.
    ['Hill Block,WS 92,8\nCreek Bend,90,9', 2, all],
    ['Hill Block,Vivino,8\nCreek Bend,4,9', 2, all],
    ['Hill Block,Decanter Gold,8\nCreek Bend,,9\nOak,95,7', 2, [...all, 'Oak']],
    // Beside a vintage, or a count of bottles.
    ['Hill Block,2015,8,WS 92\nCreek Bend,2016,9,90', 2, all],
    ['Hill Block,WS 92,2015,8\nCreek Bend,90,2016,9', 3, all],
    ['Hill Block,2,WS 92\nCreek Bend,3,90', 1, all],
  ]
  for (const [file, own, names] of files) {
    assert.deepEqual(headerless(file), ['Column A', own], file)
    assert.deepEqual(headerless(file, own), names, file)
    assert.deepEqual(headerless(file, 'none'), names, file)
  }
  // No score of their own yet: the row is kept too.
  assert.deepEqual(headerless('Hill Block,,WS 92\nCreek Bend,9,90'), ['Column A', 1])
  assert.deepEqual(headerless('Hill Block,,WS 92\nCreek Bend,9,90', 'none'), all)
})

test('with only a vintage beside somebody else’s scores, the first row is read as before (#996)', () => {
  const file = 'Hill Block,2015,WS 92\nCreek Bend,2016,90'
  // Nothing in the row is a score of theirs: the columns are asked about, under the row's own words.
  assert.deepEqual(headerless(file), ['Hill Block', 'none'])
  assert.deepEqual(headerless(file, 'none'), ['Creek Bend'])
})

// ── What the file doesn't say, and what isn't imported (#998) ───────────────

type Typed = { id: string; name: string; type: string; taste: unknown }
const allOf = (preview: { wines: Typed[]; unratedWines: Typed[] }) => [...preview.wines, ...preview.unratedWines]
const typesOf = (preview: { wines: Typed[]; unratedWines: Typed[] }) => allOf(preview).map((wine) => wine.type)
const unknownOf = (preview: { wines: Typed[]; unratedWines: Typed[]; unknownTypes: string[] }) =>
  allOf(preview).filter((wine) => preview.unknownTypes.includes(wine.id)).map((wine) => wine.name)

test('wines saved as Red for want of anything better are named, rated or not, without the ones in the cellar (#998)', () => {
  const file = ['Wine,Rating', 'Whispering Angel,4', 'Kim Crawford,', 'Miraval,5', 'Cloudy Bay Sauvignon Blanc,4', 'Dom Perignon,'].join('\n')
  const { preview } = importOf(file)
  assert.deepEqual(unknownOf(preview), ['Whispering Angel', 'Miraval', 'Kim Crawford', 'Dom Perignon'])
  assert.deepEqual(typesOf(preview), ['Red', 'Red', 'White', 'Red', 'Red'])
  const again = lib.parseWineImport(file, preview.wines, opts).preview
  assert.deepEqual(unknownOf(again), ['Kim Crawford', 'Dom Perignon'])
  assert.equal(again.unknownTypes.length, 2)
})

test('a wine whose type comes from a column, its name, grape or place is never counted, also when it is Red (#998)', () => {
  for (const file of [
    'Wine\nChateau Margaux\nApothic Red\nBarolo Cannubi\nHouse Merlot\nBrut Imperial',
    'Wine,Type\nHill Block,Red\nCreek Bend,White Wine',
    'Wine,Color\nHill Block,Rouge',
    'Wine,Style\nHill Block,Red\nCreek Bend,Argentinian Malbec',
    'Wine,Grape\nHill Block,Syrah\nCreek Bend,Chardonnay',
  ]) {
    assert.deepEqual(importOf(file).preview.unknownTypes, [], file)
  }
  assert.deepEqual(lib.parseWineImport(CELLARTRACKER, [], opts).preview.unknownTypes, [])
  assert.deepEqual(lib.parseWineImport(VIVINO, [], opts).preview.unknownTypes, [])
})

test('a type on another row of the same wine is used, and never replaces one the wine has (#998)', () => {
  const { preview } = importOf('Wine,Rating,Type\nHill Block,4,\nHill Block,5,White\nCreek Bend,3,Rosé\nCreek Bend,4,Red\nStone Row,,Sparkling\nStone Row,2,\nLow Gate,1,')
  assert.deepEqual(typesOf(preview), ['White', 'Rosé', 'Sparkling', 'Red'])
  assert.deepEqual(unknownOf(preview), ['Low Gate'])
  const white = importOf('Wine,Rating,Type\nHill Block,4,White').preview.wines[0]
  assert.deepEqual(preview.wines[0].taste, white.taste)
})

test('a Type or Color cell in German, Portuguese or Spanish is read, and one that is not is counted (#998)', () => {
  const words = {
    White: ['Branco', 'Weiss', 'Weiß', 'Weißwein', 'WEISSWEIN', 'Vinho branco', 'Weißwein, trocken'],
    Red: ['Rotwein', 'rotwein'],
    Sparkling: ['Schaumwein', 'Espumoso', 'Espumoso Rosado', 'Espumoso Blanco'],
  }
  for (const title of ['Type', 'Color']) {
    for (const [type, cells] of Object.entries(words)) {
      for (const cell of cells) {
        const { preview } = importOf(`Wine;${title}\nHill Block;${cell}`)
        assert.deepEqual([typesOf(preview), preview.unknownTypes], [[type], []], `${title}: ${cell}`)
      }
    }
    // A Weißherbst is a rosé: only whole words count.
    for (const cell of ['Weißherbst', 'Still', '3']) {
      const { preview } = importOf(`Wine;${title}\nHill Block;${cell}`)
      assert.deepEqual([typesOf(preview), unknownOf(preview)], [['Red'], ['Hill Block']], `${title}: ${cell}`)
    }
  }
  // What a name already says stays as it was: a winery called Weiss, a place called Branco.
  assert.deepEqual(typesOf(importOf('Wine\nWeiss Spätburgunder Rosé\nRotwein\nBranco Brut').preview), ['Rosé', 'Red', 'Sparkling'])
})

test('the line about types names three wines and counts the rest (#998)', () => {
  const ten = ['Whispering Angel', 'Veuve Clicquot Yellow Label', 'Kim Crawford', ...Array.from({ length: 7 }, (_, i) => `Hill ${i}`)]
  assert.equal(
    lib.unknownTypesMessage(ten),
    '10 wines of unknown type will be saved as Red: Whispering Angel, Veuve Clicquot Yellow Label, Kim Crawford and 7 more. After importing, open one and tap Edit.',
  )
  assert.equal(lib.unknownTypesMessage(['Kim Crawford']), '1 wine of unknown type will be saved as Red: Kim Crawford. After importing, open it and tap Edit.')
  assert.match(lib.unknownTypesMessage(ten.slice(0, 2)), /^2 wines .*: Whispering Angel and Veuve Clicquot Yellow Label\. /)
  assert.match(lib.unknownTypesMessage(ten.slice(0, 3)), /: Whispering Angel, Veuve Clicquot Yellow Label and Kim Crawford\. /)
  assert.match(lib.unknownTypesMessage(ten.slice(0, 4)), /, Kim Crawford and 1 more\. /)
  assert.match(lib.unknownTypesMessage(['A'.repeat(200)]), /: A{47}…\. /)
  assert.equal(lib.unknownTypesMessage([]), null)
})

test('a column of bottle counts is noticed in every language the importer reads (#998)', () => {
  const counted = (title: string, ...cells: string[]) =>
    importOf([`Wine;Rating;${title}`, ...cells.map((cell, i) => `Hill ${i};${i % 2 ? '' : 4};${cell}`)].join('\n')).preview.bottleCounts
  for (const title of [
    'Quantity', 'Qty', 'TotalQuantity', 'Bottles', 'Bottle count', 'Number of bottles', 'Quantità', 'Bottiglie', 'Quantité', 'Nombre de bouteilles',
    'Anzahl', 'Menge', 'Anzahl Flaschen', 'Stück', 'Cantidad', 'Botellas', 'Quantidade', 'Garrafas',
    'Quantity (750ml)', 'Qty 750ml', 'Bottles (75 cl)', 'totalquantity', 'TOTALQUANTITY', 'totalqty', 'User cellar count', 'Cellar Count',
  ]) {
    assert.equal(counted(title, '0', '2'), true, title)
    assert.equal(counted(title, '', '0', 'n/a'), false, `${title}, empty or 0`)
  }
  for (const cell of ['1', '2.0', 'x6', '12 bottles']) assert.equal(counted('Bottles', cell), true, cell)
  for (const title of [
    'ID', 'WineID', 'iWine', 'Rating count', 'Number of ratings', 'Bin', 'Size', 'Bottle size', 'Bottles cost', 'Anzahl Bewertungen', 'Nombre de notes',
    'Quantità di voti', 'Flaschengröße', 'Vintage', 'Price', 'Size (750ml)', 'Bottle size (ml)', 'Bin cellar count', 'Rating count (750ml)', 'totalratings',
  ]) {
    assert.equal(counted(title, '3', '2'), false, title)
  }
  assert.equal(counted('Bottles', '750 ml', '750 ml'), false)
  // Picked as the rating, it is imported.
  const picked = lib.parseWineTable(lib.parseCsv('Wine,Bottles\nHill Block,4'), [], { ...opts, columns: { name: 0, rating: 1 } })
  assert.equal(picked.preview.bottleCounts, false)
})

test('both ways on from letter grades bring every wine in unrated (#998)', () => {
  const file = (...grades: string[]) => ['Wine,My grade', ...grades.map((grade, i) => `Hill ${i},${grade}`)].join('\n')
  assert.equal(importOf(file('A-', 'B+', 'A')).error, 'unreadable_ratings')
  for (const way of [importOf(file('', '', '')), lib.parseWineTable(lib.parseCsv(file('A-', 'B+', 'A')), [], { ...opts, columns: { name: 0, rating: 'none' } })]) {
    assert.deepEqual([way.ok, way.preview.wines.length, way.preview.unratedWines.length, way.preview.unreadable], [true, 0, 3, 0])
  }
})

test('port and sweet wine words in a Type or Color cell are read, and win over a colour beside them (#998)', () => {
  const read = (type: string, color = '', name = 'Hill Block') => {
    const { preview } = importOf(`Wine;Type;Color\n${name};${type};${color}`)
    return [typesOf(preview)[0], preview.unknownTypes.length]
  }
  for (const [expected, cells] of [['Fortified', ['Porto', 'Portwein', 'PORTWEIN']], ['Dessert', ['Süßwein', 'Süsswein', 'Suesswein', 'Susswein', 'SÜSSWEIN']]] as const) {
    for (const cell of cells) {
      assert.deepEqual([read(cell), read('', cell), read(cell, 'Weiß'), read('Rotwein', cell), read(`${cell} weiß`), read(`${cell} Branco`)], Array(6).fill([expected, 0]), cell)
    }
  }
  assert.deepEqual(read('Porto Branco', '', 'Porto Cruz'), ['Fortified', 0])
  assert.deepEqual(read('Portwein weiß', '', 'X Port'), ['Fortified', 0])
  for (const name of ['Royal Tokaji Aszu', 'Kracher Beerenauslese']) assert.deepEqual(read('Süßwein', 'Weiß', name), ['Dessert', 0], name)
  assert.deepEqual(read('Portwein', 'Rotwein', 'Taylor Tawny'), ['Fortified', 0])
  assert.deepEqual(read('Weiß', '', 'Pol Roger Champagne'), ['White', 0])
  assert.deepEqual(read('Schaumwein', 'Süßwein'), ['Sparkling', 0])
})

test('a type on a row whose rating cannot be read is used only when no other row gives one (#998)', () => {
  const typeOf = (...rows: string[]) => {
    const { preview } = importOf(['Wine,Rating,Type', ...rows].join('\n'))
    return [typesOf(preview), preview.unknownTypes.length]
  }
  assert.deepEqual(typeOf('Hill Block,A-,White', 'Hill Block,4,'), [['White'], 0])
  assert.deepEqual(typeOf('Hill Block,4,', 'Hill Block,A-,White'), [['White'], 0])
  assert.deepEqual(typeOf('Hill Block,4,', 'Hill Block,A-,Red', 'Hill Block,5,White'), [['White'], 0])
  assert.deepEqual(typeOf('Hill Block,A-,White', 'Hill Block,4,Red'), [['Red'], 0])
})
