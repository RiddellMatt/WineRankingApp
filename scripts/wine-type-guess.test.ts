import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const { guessWineType } = await server.ssrLoadModule('/src/lib/wineTypeGuess.ts')

test.after(async () => {
  await server.close()
})

test('sparkling styles are recognised from the name', () => {
  assert.equal(guessWineType('La Marca Prosecco'), 'Sparkling')
  assert.equal(guessWineType('Veuve Clicquot Brut'), 'Sparkling')
  assert.equal(guessWineType('Brut Rosé'), 'Sparkling')
  assert.equal(guessWineType('Blanc de Noirs'), 'Sparkling')
})

test('colour words and grapes decide still wines', () => {
  assert.equal(guessWineType('Cloudy Bay Sauvignon Blanc'), 'White')
  assert.equal(guessWineType('Meiomi Pinot Noir'), 'Red')
  assert.equal(guessWineType('Whispering Angel Rosé'), 'Rosé')
  assert.equal(guessWineType('Beringer White Zinfandel'), 'Rosé')
  assert.equal(guessWineType('Rioja Blanco'), 'White')
})

test('appellations stand in for the grape', () => {
  assert.equal(guessWineType('Henri Bourgeois Sancerre'), 'White')
  assert.equal(guessWineType('Barolo Riserva'), 'Red')
  assert.equal(guessWineType('', '', '', 'Chablis'), 'White')
})

test('fortified and dessert wines', () => {
  assert.equal(guessWineType("Graham's 10 Year Tawny"), 'Fortified')
  assert.equal(guessWineType('Late Harvest Riesling'), 'Dessert')
})

test('words that only contain a style are not matched', () => {
  assert.equal(guessWineType('Newport Vineyards'), undefined)
  assert.equal(guessWineType('Cavallotto'), undefined)
  assert.equal(guessWineType('Opus One'), undefined)
  assert.equal(guessWineType(''), undefined)
})
