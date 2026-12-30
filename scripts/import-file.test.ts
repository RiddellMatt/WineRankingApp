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
  // In a file with titles nothing is picked for them; a "10" over numbers is a list without titles.
  for (const [title, filled] of [['Verdict', 'none'], ['Body', 'none'], ['', 'none'], ['10', 1]] as const) {
    const asked = lib.parseWineTable(table(title, ['3', '1', '6']), [], opts)
    assert.equal(asked.error, 'pick_columns', title)
    assert.deepEqual([asked.choice.name, asked.choice.rating], [0, filled], title)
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
  // Stars say what they are out of: under another title they stay filled in, and are asked about (#939).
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

test('a list without titles never loses its first wine (#879)', () => {
  const rows: [string, string[], number, [number, number]][] = [
    ['92 points', ['88', '92', '85'], 4, [0, 0]],
    ['4 stars', ['4', '3', '5'], 4, [0, 0]],
    ['90+', ['88', '92', '85'], 4, [0, 0]],
    ['92 points', ['88 points', '90 pts'], 3, [0, 0]],
    ['****', ['***', '**'], 3, [0, 0]],
    ['', ['88', '92'], 2, [1, 0]],
    ['NR', ['88', '92'], 2, [1, 0]],
    ['A-', ['8', '9'], 2, [0, 1]],
  ]
  for (const [first, others, wines, leftOut] of rows) {
    const table = [['Hill Block', first], ...others.map((rating, i) => [`Creek Bend ${i}`, rating])]
    const asked = lib.parseWineTable(table, [], opts)
    assert.equal(asked.error, 'pick_columns', first)
    assert.equal(asked.choice.examples[0][0], 'Hill Block', first)
    assert.deepEqual([asked.choice.nameGuessed, asked.choice.ratingGuessed], [true, true], first)
    const { preview } = lib.parseWineTable(table, [], { ...opts, columns: { name: 0, rating: 1 } })
    assert.equal(preview.wines.length, wines, first)
    assert.deepEqual([preview.unrated, preview.unreadable], leftOut, first)
  }
  // Titles stay titles.
  for (const titles of [['Wine', '5 points'], ['Wine', ''], ['Drink', '5 star rating'], ['Drink', '2026']]) {
    const answered = lib.parseWineTable([titles, ['Hill Block', '4'], ['Creek Bend', '3']], [], { ...opts, columns: { name: 0, rating: 1 } })
    assert.deepEqual([answered.preview.wines.length, answered.preview.unrated, answered.preview.unreadable], [2, 0, 0], titles.join())
  }
})

test('scores with their own scale are found in a column with any title (#879)', () => {
  for (const values of [['18/20', '14/20'], ['****', '***'], ['4 stars', '3.5 stars'], ['8 out of 10', '9/10']]) {
    const table = (title: string) => [['Wine', title], ...values.map((value, i) => [`Hill Block ${i}`, value])]
    const asked = lib.parseWineTable(table('Verdict'), [], opts)
    assert.equal(asked.error, 'pick_columns', values[0])
    assert.deepEqual([asked.choice.name, asked.choice.rating, asked.choice.nameGuessed, asked.choice.ratingGuessed], [0, 1, false, true])
    assert.equal(lib.parseWineTable(table('How many points'), [], opts).preview.wines.length, 2, values[0])
  }
  assert.deepEqual(
    lib.parseWineTable([['Wine', 'Out of 20'], ['A', '18/20'], ['B', '14/20']], [], opts).preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment),
    [9, 7],
  )
})

test('a scale in a title makes it the rating only with a rating word, or alone (#879)', () => {
  const file = (title: string, other?: string) =>
    [['Wine', title, ...(other ? [other] : [])], ...[['2', '8'], ['3', '9'], ['5', '6']].map((row, i) => [`Hill Block ${i}`, ...row.slice(0, other ? 2 : 1)])]
  const scales = ['Body (1-5)', 'Sweetness (1-5)', 'Oak (5)', 'Acidity 1-10', 'Oak (5 points)', 'Body /10', 'Tannin out of 5']
  for (const title of scales) {
    const asked = lib.parseWineTable(file(title), [], opts)
    assert.equal(asked.error, 'pick_columns', title)
    assert.deepEqual([asked.choice.name, asked.choice.rating, asked.choice.ratingGuessed], [0, 'none', false], title)
    assert.equal(lib.parseWineTable(file(title, 'Verdict'), [], opts).error, 'pick_columns', title)
    // A rating title in Italian wins too (#939).
    assert.deepEqual(lib.parseWineTable(file(title, 'Voto'), [], opts).preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment), [8, 9, 6], title)
    // A real rating title beside it wins.
    assert.deepEqual(lib.parseWineTable(file(title, 'Score (10)'), [], opts).preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment), [8, 9, 6], title)
  }
  // Once it is picked, its scale counts.
  const picked = lib.parseWineTable(file('Overall (10)'), [], { ...opts, columns: { name: 0, rating: 1 } })
  assert.deepEqual(picked.preview.wines.map((w: { ratingEnjoyment: number }) => w.ratingEnjoyment), [2, 3, 5])
  for (const title of ['Out of 20', '(1-5)', '1-10', '10 pt', '/100', 'Mine /10', 'My 5 points', 'Points (100)', 'Rating (1-5)', '5 star rating']) {
    assert.notEqual(lib.parseWineTable(file(title), [], opts).error, 'pick_columns', title)
  }
})

test('a first row that could be a wine or the titles is asked about (#879)', () => {
  const pick = { name: 0, rating: 1 }
  const rows = [['Creek Bend Vineyard', '4'], ['Old Oak Reserve', '3'], ['Elm Tree Cuvee', '5']]
  const scores = (table: string[][], columns: object) =>
    lib.parseWineTable(table, [], { ...opts, columns }).preview.wines.map((w: { name: string; ratingEnjoyment: number }) => [w.name, w.ratingEnjoyment])
  const named = (values: number[]) => rows.map(([name], i) => [name, values[i]])
  for (const [title, asTitles, first] of [
    ['10 pt', [4, 3, 5], 10], ['10 = best', [8, 6, 10], 10], ['10 max', [8, 6, 10], 10], ['5 stars', [8, 6, 10], 10], ['5-point', [8, 6, 10], 10],
    ['5 point system', [8, 6, 10], 10], ['5 ★', [8, 6, 10], 10], ['4 point', [8, 6, 10], 8],
  ] as [string, number[], number][]) {
    const table = [['Drink', title], ...rows]
    const asked = lib.parseWineTable(table, [], opts)
    assert.equal(asked.error, 'pick_columns', title)
    assert.equal(asked.choice.firstRowUnclear[1], true, title)
    assert.deepEqual([asked.choice.examples[0][0], asked.choice.examples[1][0]], ['Drink', title])
    // Without an answer it asks again: neither a wine too many nor one lost.
    assert.equal(lib.parseWineTable(table, [], { ...opts, columns: pick }).error, 'pick_columns', title)
    assert.deepEqual(scores(table, { ...pick, firstRow: 'titles' }), named(asTitles), title)
    const asWine = scores(table, { ...pick, firstRow: 'wine' })
    assert.equal(asWine.length, 4, title)
    assert.deepEqual(asWine[0], ['Drink', first], title)
  }
  // Clear ones aren't asked about, whatever the answer says.
  for (const [first, unclear] of [['92 points', false], ['4 stars', false], ['90+', false], ['9/10, lovely', false], ['5 star rating', false], ['2026', false]]) {
    assert.equal(lib.parseWineTable([['Hill Block', first], ...rows], [], opts).choice?.firstRowUnclear[1] ?? false, unclear, String(first))
  }
  // With a title we know, "1-5" is one too.
  assert.deepEqual(scores([['Wine', '1-5'], ...rows], pick), named([8, 6, 10]))
})

test('only whole rating words make a title a rating title (#879)', () => {
  const asks = (title: string) => !lib.parseWineTable([['Wine', title], ['Hill Block', '8'], ['Creek Bend', '10']], [], opts).ok
  for (const title of ['Serving temperature', 'Market value', 'Duration', 'Start', 'Remarks']) assert.equal(asks(title), true, title)
  const words = ['Star rating', 'Stars (mine)', 'My ratings', 'WineRating', 'winescore', 'my_score', 'Scored', 'Points given', 'Pts.', 'Final grade', 'Marks', 'How much I liked it', 'How I rate it']
  for (const title of words) assert.equal(asks(title), false, title)
})

test('an Excel price with three decimals is a price, not thousands (#879)', async () => {
  const cell = (ref: string, value: string | number) =>
    typeof value === 'number' ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
  const rows = [['Wine', 'Rating', 'Price'], ['Hill Block', 8, 24.125], ['Creek Bend', 9, '24.125']]
  const read = await files.readImportFile(zipSync({
    'xl/workbook.xml': strToU8('<workbook/>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cell('ABC'[c] + (r + 1), value)).join('')}</row>`).join('')}</sheetData></worksheet>`),
  }), 'cellar.xlsx')
  const { preview } = lib.parseWineTable(read.table, [], opts)
  // Typed as text, it could still be 24125.
  assert.deepEqual([preview.wines.map((w: { price: number }) => w.price), preview.unreadPrices.length], [[24.13, null], 1])
})
