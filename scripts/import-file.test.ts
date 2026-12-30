import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const files = await server.ssrLoadModule('/src/lib/importFile.ts')
const lib = await server.ssrLoadModule('/src/lib/wineImport.ts')

test.after(async () => {
  await server.close()
})

const now = new Date(2026, 11, 9)
let n = 0
const opts = { now, newId: () => `id-${++n}` }

/** A small workbook as Excel writes it: shared strings, a date style, floats. */
function workbook(): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="r"><sheets><sheet name="My wines" sheetId="1" r:id="rId3"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId3" Type="worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8(
      '<sst><si><t>Bottle</t></si><si><t>Stars</t></si><si><t>Drank</t></si>' +
        '<si><r><t>Ridge </t></r><r><t>Monte Bello</t></r></si><si><t>Tom &amp; Jerry Rosé</t></si></sst>',
    ),
    'xl/styles.xml': strToU8(
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="d/m/yyyy"/></numFmts>' +
        '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>',
    ),
    'xl/worksheets/sheet2.xml': strToU8(
      '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>4.5</v></c><c r="C2" s="1"><v>45658</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>4</v></c><c r="C3" s="1"><v>45700</v></c><c r="B3"><v>3.0000000000000004</v></c></row>' +
        '<row r="4"><c r="A4" t="inlineStr"><is><t>Krug</t></is></c><c r="B4"/></row>' +
        '</sheetData></worksheet>',
    ),
  })
}

test('reads an Excel workbook: first sheet, shared and inline text, dates, tidy numbers', async () => {
  const read = await files.readImportFile(workbook(), 'cellar.xlsx')
  assert.equal(read.ok, true)
  assert.equal(read.format, 'excel')
  assert.deepEqual(read.table, [
    ['Bottle', 'Stars', 'Drank'],
    ['Ridge Monte Bello', '4.5', '2025-01-01'],
    ['Tom & Jerry Rosé', '3', '2025-02-12'],
    ['Krug', ''],
  ])
  const parsed = lib.parseWineTable(read.table, [], opts)
  assert.equal(parsed.ok, true)
  assert.deepEqual(
    parsed.preview.wines.map((w: { name: string; ratingEnjoyment: number; triedOn: string }) => [w.name, w.ratingEnjoyment, w.triedOn]),
    [
      ['Ridge Monte Bello', 9, '2025-01-01'],
      ['Tom & Jerry Rosé', 6, '2025-02-12'],
    ],
  )
  assert.equal(parsed.preview.unrated, 1)
})

test("takes Vivino's zip as it arrives and finds full_wine_list.csv", async () => {
  const zip = zipSync({
    'vivino_data/user_prices.csv': strToU8('Wine,Price\nA,10'),
    'vivino_data/full_wine_list.csv': strToU8('Winery,Wine name,Scan date,Scan/Review Location,Your rating\nCatena,Malbec,2024-05-01,Home,4.5'),
    '__MACOSX/vivino_data/._full_wine_list.csv': strToU8('junk'),
  })
  const read = await files.readImportFile(zip, 'vivino.zip')
  assert.deepEqual(read.table, [
    ['Winery', 'Wine name', 'Scan date', 'Scan/Review Location', 'Your rating'],
    ['Catena', 'Malbec', '2024-05-01', 'Home', '4.5'],
  ])
  assert.equal(lib.parseWineTable(read.table, [], opts).preview.source, 'vivino')
  // With only titles anyone might type it counts as a spreadsheet (#872), and scores the same.
  const { preview } = lib.parseWineTable([['Winery', 'Wine name', 'Your rating'], ['Catena', 'Malbec', '4.5']], [], opts)
  assert.deepEqual([preview.source, preview.wines[0].ratingEnjoyment], ['spreadsheet', 9])
})

test('in any other zip, picks the file that has wines and ratings', async () => {
  const zip = zipSync({
    'a-notes.csv': strToU8('Date,Text\n2024-01-01,' + 'long text '.repeat(50)),
    'b-wines.csv': strToU8('Wine,Rating\nA,8'),
  })
  const read = await files.readImportFile(zip, 'export.zip')
  assert.deepEqual(read.table, [['Wine', 'Rating'], ['A', '8']])
})

test('says how to export a Numbers file instead of failing on it', async () => {
  const numbers = zipSync({ 'Index/Document.iwa': new Uint8Array([1, 2, 3]) })
  assert.deepEqual(await files.readImportFile(numbers, 'Wines.numbers'), { ok: false, error: 'numbers_file' })
  assert.deepEqual(await files.readImportFile(numbers, 'Wines'), { ok: false, error: 'numbers_file' })
})

test('plain CSV still reads as before', async () => {
  const read = await files.readImportFile(strToU8('Wine,Rating\nA,8'), 'list.csv')
  assert.deepEqual(read, { ok: true, table: [['Wine', 'Rating'], ['A', '8']], format: 'csv' })
})

test('works out unfamiliar columns from what is in them', () => {
  const table = [
    ['Purchased', 'Thing I drank', 'Out of 10', 'Cost'],
    ['2023', 'Domaine Tempier Bandol Rosé', '8.5', '$45'],
    ['2021', 'Ridge Geyserville', '9', '$40'],
    ['2022', 'Catena Malbec', '7', '$20'],
  ]
  const parsed = lib.parseWineTable(table, [], opts)
  assert.equal(parsed.ok, true)
  assert.deepEqual(
    parsed.preview.wines.map((w: { name: string; ratingEnjoyment: number }) => [w.name, w.ratingEnjoyment]),
    [
      ['Domaine Tempier Bandol Rosé', 8.5],
      ['Ridge Geyserville', 9],
      ['Catena Malbec', 7],
    ],
  )
})

test('asks about a list with no header row, and keeps its first row', () => {
  for (const first of ['9', '★★★★½']) {
    const table = [['Barolo Cannubi', first], ['Sancerre', '8'], ['Rioja', '7']]
    if (first !== '9') table.splice(1, 2, ['Sancerre', '★★★★'], ['Rioja', '★★★½'])
    const asked = lib.parseWineTable(table, [], opts)
    assert.equal(asked.error, 'pick_columns')
    assert.deepEqual([asked.choice.name, asked.choice.rating], [0, 1])
    assert.deepEqual(asked.choice.labels, ['Column A', 'Column B'])
    const answered = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 1 } })
    assert.deepEqual(answered.preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment), [9, 8, 7])
  }
})

test('a column picked from its contents needs a title that suggests ratings, or is asked about (#879)', () => {
  const table = (title: string, values: string[]) => [['Wine', title], ...values.map((value, i) => [`Hill Block ${'ABC'[i]}`, value])]
  for (const title of ['Quantity', 'Bin', '', '10']) {
    const asked = lib.parseWineTable(table(title, ['3', '1', '6']), [], opts)
    assert.equal(asked.error, 'pick_columns', title)
    assert.deepEqual([asked.choice.name, asked.choice.rating], [0, 1], title)
  }
  for (const title of ['Out of 10', 'Mine /10', 'Wine points']) {
    assert.equal(lib.parseWineTable(table(title, ['3', '1', '6']), [], opts).ok, true, title)
  }
  // Star symbols are found too, under either kind of title.
  const stars = ['★★★★☆', '★★★½', '⭐⭐⭐']
  assert.deepEqual(
    lib.parseWineTable(table('How many stars', stars), [], opts).preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment),
    [8, 7, 6],
  )
  const asked = lib.parseWineTable(table('Verdict', stars), [], opts)
  assert.equal(asked.error, 'pick_columns')
  assert.equal(asked.choice.rating, 1)
})

test('asks which column is which when the contents leave two choices, then uses the answer', () => {
  const table = [
    ['Col1', 'Col2', 'Col3', 'Col4'],
    ['Malbec', 'Catena Zapata', '8', '7'],
    ['Barolo', 'Giacomo Conterno', '9', '6'],
  ]
  const asked = lib.parseWineTable(table, [], opts)
  assert.equal(asked.ok, false)
  assert.equal(asked.error, 'pick_columns')
  assert.deepEqual(asked.choice.labels, ['Col1', 'Col2', 'Col3', 'Col4'])
  assert.deepEqual(asked.choice.examples[0], ['Malbec', 'Barolo'])

  const answered = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 3 } })
  assert.equal(answered.ok, true)
  assert.deepEqual(
    answered.preview.wines.map((w: { name: string; ratingEnjoyment: number }) => [w.name, w.ratingEnjoyment]),
    [
      ['Malbec', 7],
      ['Barolo', 6],
    ],
  )
})

test('more column titles are recognised without guessing', () => {
  assert.equal(lib.looksLikeWineTable([['Bottle', 'Stars']]), true)
  assert.equal(lib.looksLikeWineTable([['Cuvée', 'Grade']]), true)
})
