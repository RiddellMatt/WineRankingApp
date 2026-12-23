import { REGIONS, VARIETALS } from '../scanner'

/**
 * The words the on-device menu reader (`parseMenuWines`) uses to tell a wine
 * from a heading, a cocktail, a dish or a notice. All matching is done on
 * folded text: lower case, no accents, straight apostrophes.
 */

export function foldText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’`´]/g, "'")
    .toLowerCase()
}

/** Folded words, without sizes, numbers or punctuation. */
export function foldedWords(text: string): string[] {
  return foldText(text).replace(/\d+(?:[.,]\d+)?\s*(?:ml|cl|oz|l)?\b/g, ' ').match(/[\p{L}]+/gu) ?? []
}

const words = (list: string) => list.trim().split(/\s+/)
const phrases = (list: string) => new RegExp(String.raw`(?:^|[^\p{L}\p{N}])(?:${list.trim().replace(/\s*\n\s*/g, '')})(?![\p{L}\p{N}])`, 'u')

const GRAPES_AND_PLACES = [...VARIETALS.map(([grape]) => grape), ...REGIONS].map(foldText)

/** Pour sizes, column labels and joining words: they say nothing about what is listed. */
const FORMAT_WORDS = new Set(words(`
  a an and at all by de des du di del della d et e of or other our the with
  glass glasses gls bottle bottles btl btls half halves full split splits carafe carafes magnum magnums large format
  ounce ounces oz ml cl pour pours price list menu selection selections page
  verre bouteille bouteilles demi copa copas botella botellas calice bottiglia
  premium house imported new old world interesting featured sommelier sommeliers choice s
  up liter liters litre litres varieties variety based rest from including sans alcool
`))

const COLOUR_WORDS = words(`
  wine wines vin vins vino vinos vini white whites red reds rose roses rosado rosato pink orange amber
  blanc blancs blanche rouge rouges blanco blancos tinto tintos bianco bianchi rosso rossi
  bubbles bubble bubbly bulles sparkling champagnes still dessert sweet fortified natural skin contact funky stuff corkage
  pinot cabernet sauvignon blend blends varietal varietals coravin ports sherries
`)

const PLACE_WORDS = words(`
  france french italy italian spain spanish portuguese germany german austria austrian greece greek hungary
  california oregon washington american usa us united states kingdom america england english
  australia australian zealand argentina argentinian chile chilean africa african canada canadian mexico mexican lebanon lebanese israel
  georgia georgian croatia croatian slovenia slovenian swiss switzerland china chinese japan japanese europe european balkans
  south north east west southern northern eastern western central coast county valley international regional
  mediterranee mediterranean hautes igp aoc doc docg
  la le les l vallee southwest sud ouest jura savoie corse corsica roussillon etrangers moelleux fortifies sakes
  cote cotes nuits beaune maconnais chalonnaise village villages cru grand premier er classico superiore reserve
`)

/** Words that make a wine heading ("Whites – Chardonnay") on their own. */
const WINE_HEADING_WORDS = new Set([...COLOUR_WORDS, ...GRAPES_AND_PLACES.flatMap((phrase) => phrase.match(/\p{L}{4,}/gu) ?? [])])

const HEADING_WORDS = new Set([
  ...FORMAT_WORDS,
  ...WINE_HEADING_WORDS,
  ...PLACE_WORDS,
  ...GRAPES_AND_PLACES.flatMap((phrase) => phrase.match(/\p{L}+/gu) ?? []),
])

/** Only a size, a colour or a column label: "Half Bottle", "White". Never a wine, even with a year. */
export function isFormatOnly(name: string): boolean {
  return foldedWords(name).every((word) => FORMAT_WORDS.has(word) || COLOUR_WORDS.includes(word))
}

/** Only grapes, places, colours and sizes, or "Domestic …": a heading or a contents line, unless it has a year. */
export function isHeadingOnly(name: string): boolean {
  return /^(?:domestic|imported|regional|other)\b/i.test(name) || foldedWords(name).every((word) => HEADING_WORDS.has(word))
}

const DRINK_OR_FOOD_HEADING = new Set(words(`
  cocktail cocktails mocktail mocktails martinis margaritas spritzes beer beers draft drafts draught cider ciders
  spirits whiskey whiskeys whisky whiskies bourbon bourbons scotch tequila mezcal vodka gin rum cognac liqueurs cordials digestifs
  sake soju seltzers soda sodas juices coffee tea teas espresso waters lemonade alcoholic refreshments
  foods starters appetizer appetizers appetisers antipasti plates entrees salads soups
  snacks bites shareables desserts dolci cheeses pizza pizzas pastas sandwiches burgers seafood
  breakfast brunch lunch dinner supper bieres fromages
  taps cans brews lagers ales libations mules tapas sweets
`))

/** The same, but also found in producers' names ("Les Mains Rouges"), so only in a heading of one or two words. */
const SHORT_HEADING = new Set(words('spirit soft juice water proof food starter main mains entree sides salad soup cheese pasta raw grill kitchen happy plats'))

/** Headings made of everyday words, so only when they are the whole line. */
const OTHER_SECTION =
  /^(?:the |our |from the |from our |chef'?s? |house )*(?:on tap|tap|bottled|bottles? (?:and|&) cans?|local craft|craft|classics|(?:mixed|signature|specialty|speciality|house|soft|hot|cold) drinks|to share|sharing|for the table|sea|land (?:and|&) sea|garden|(?:first|second|main|next) courses?|specials|sweet (?:endings?|treats?|things)|something sweet|(?:the )?sweet (?:side|tooth))$/

/**
 * More headings of a restaurant menu that aren't wine. They count only when the
 * whole line is made of them and the words around them, so a producer on a line
 * of its own ("Oyster Bay", "Stags Leap") isn't one of them. Words that also
 * head wines stay out: port, sherry, madeira, champagne, sparkling, rose,
 * bubbles, dessert wine, fortified, sweet wines, reserve, cellar, flights,
 * pours. ("Happy Hour" does end the section: "hour" is in SHORT_HEADING.)
 * A heading the reader doesn't know also stops names alone being read as wines
 * (`isUnknownHeading` in menuMatch.ts).
 */
const MENU_SECTION_WORDS = words(`
  charcuterie salumi affettati cheeses? formaggi formaggio boards? toasts? bruschett[ae] flatbreads? pizzas?|pizze
  antipasto primi secondi contorni insalat[ae] zuppe paste panini risottos? viandes poissons
  meze mezze pintxos raciones antojitos tacos? quesadillas? burritos? enchiladas?
  sushi sashimi nigiri maki rolls ramen noodles? dumplings? buns
  caviar crudos? ceviches? tartares? oysters? shellfish crustacea
  nibbles bites handhelds? sammies subs wraps bowls
  greens vegetables veggies vegetarian vegan meats? poultry steaks? chops
  rotisserie feasts?
  accompaniments sauces toppings enhancements extras pastry pastries bakery breads? cakes gelato
  kids children childrens
  merchandise merch retail apparel gifts? provisions pantry
  amari amaro grappa brandy brandies armagnac calvados absinthe aquavit baijiu vermouths? agave anejo reposado
  aperitifs? aperitivo aperitivi digestivi digestivo
  highballs shots slushies frozen smoothies shakes cocoa kombucha tonics mixers
  non na temperance beverages? bevande birre cervezas
`)
const MENU_SECTION_PHRASES = [
  'hors d oeuvres', 'amuse bouches?', 'dim sum', 'butcher s block', 'garde manger', 'wood fired',
  'wood oven', 'from the oven', 'family style', 'add ons?', 'ice cream', 'little ones',
  'gift cards?', 'single malts?', 'zero proof', 'spirit free', 'free spirited', 'n a',
]

/** A whole line made of section names and the words menus put around them. */
const MENU_SECTION = (() => {
  const section = `(?:${[...MENU_SECTION_PHRASES, ...MENU_SECTION_WORDS].join('|')})`
  const around = '(?:the|our|a|from|for|to|of|on|and|menu|selections?|list|chef|s|house|local|fresh|small|large|bar|hot|cold|more)'
  return new RegExp(`^(?:${around} )*${section}(?: (?:${around}|${section}))*$`)
})()

/** "Dessert" on its own is food. "Dessert Wine" and "Dessert & Port" are not. */
const DESSERT_HEADING = new Set(words('dessert sweet the and our menu selection selections list after dinner'))

/** Column headings printed with a gap between letters ("V I NS BL A NC S"). */
const SPACED_HEADING = /^(?:vins?|wines?|by|the|glass|blancs?|rouges?|rose|white|red|champagnes?|sparkling)+$/

export type MenuHeading = 'wine' | 'other' | 'label'

/** What a line without a price or year introduces, or null when it isn't a heading. */
export function menuHeading(line: string): MenuHeading | null {
  const found = foldedWords(line)
  if (found.length === 0) return null
  if (found.length > 3 && found.filter((word) => word.length <= 2).length >= found.length / 2) {
    return SPACED_HEADING.test(found.join('')) ? 'wine' : null
  }
  const namesWine = found.some((word) => /^(?:wines?|vins?|vinos?|vini)$/.test(word))
  const named = found.filter((word) => !FORMAT_WORDS.has(word))
  const plain = foldText(line).replace(/[^\p{L}'&]+/gu, ' ').trim()
  if (
    !namesWine &&
    (OTHER_SECTION.test(plain) ||
      MENU_SECTION.test(found.join(' ')) ||
      (found.includes('dessert') && found.every((word) => DESSERT_HEADING.has(word))) ||
      (found.length <= 5 && found.some((word) => DRINK_OR_FOOD_HEADING.has(word))) ||
      (named.length <= 2 && named.some((word) => SHORT_HEADING.has(word))))
  ) {
    return 'other'
  }
  if (found.length > 8) return null
  if (namesWine && line === line.toUpperCase()) return 'wine'
  if (found.every((word) => HEADING_WORDS.has(word))) {
    const byTheGlass = /\bby the (?:glass|bottle)\b/.test(foldText(line))
    return byTheGlass || found.some((word) => WINE_HEADING_WORDS.has(word)) ? 'wine' : 'label'
  }
  return null
}

/** A wine list's title, not one of its sections: a contents page has one too. */
export function isListTitle(line: string): boolean {
  return foldedWords(line).every((word) => FORMAT_WORDS.has(word) || /^(?:wines?|vins?|vinos?|vini)$/.test(word)) && !/\bby the\b/i.test(line)
}

const COUNTRY = 'france|italy|spain|portugal|germany|austria|greece|hungary|georgia|usa|california|australia|new zealand|south africa|argentina|chile'

const WINE_WORDS = phrases(`
  ${[...new Set(GRAPES_AND_PLACES)].join('|')}|
  pinot|cabernet|sauvignon|rose|brut|extra dry|sparkling|spumante|frizzante|petillant|pet nat|skin contact|late harvest|tawny|
  blanc|blancs|rouge|blanco|tinto|rosso|bianco|cuvee|reserva|riserva|crianza|gran reserva|grand cru|premier cru|1er cru|
  chateau|domaine|vineyard|vineyards|winery|cellars|bodega|bodegas|tenuta|castello|cantina|weingut|
  napa|willamette|cotes|cote de|cotes de|meursault|montrachet|pouilly|macon|gevrey|chambolle|nuits|pommard|volnay|vouvray|chinon|saumur|
  st emilion|st estephe|saint estephe|st julien|pomerol|graves|chateauneuf|gigondas|vacqueyras|hermitage|crozes|cote rotie|condrieu|bandol|
  soave|gavi|barbaresco|montalcino|amarone|langhe|etna|franciacorta|gruner|savagnin|macabeo|rkatsiteli|weissburgunder|spatburgunder
`)

const COUNTRY_WORDS = phrases(COUNTRY)

/** Beer, spirits, cocktails and soft drinks. "Bourbon barrel" is a way of ageing wine. */
const DRINK_WORDS = phrases(`
  beer|beers|lager|ipa|ale|stout|pilsner|pilsener|hefeweizen|kolsch|saison|brewing|brewery|brewed|on tap|cider|hard seltzer|seltzer|
  corona|heineken|budweiser|bud light|coors|miller lite|modelo|guinness|peroni|stella artois|michelob|asahi|sapporo|
  gin|vodka|tequila|mezcal|rum|rhum|whiskey|whisky|bourbon(?! barrel)|scotch|rye|cognac|armagnac|brandy|calvados|grappa|absinthe|sake|soju|
  aperol|campari|lillet|vermouth|cointreau|chartreuse|fernet|amaro|limoncello|st germain|chambord|triple sec|curacao|elderflower|liqueur|lambic|lambics|frozen|
  cocktail|cocktails|mocktail|spritz|spritzer|negroni|margarita|mojito|daiquiri|old fashioned|mimosa|bellini|sangria|kir royale|frose|
  tonic|tonico|soda|bitters|syrup|infused|muddled|juice|puree|lemonade|kombucha|coke|cola|sprite|
  coffee|espresso|cappuccino|latte|tea|(?:still|mineral|bottled|coconut|spring|sparkling) water
`)

/** Dishes and garnishes. Only counted without a year: a few wines are named after food. */
const FOOD_WORDS = phrases(`
  mussels?|clams?|octopus|fish|sirloin|ribeye|ribs?|filet|fillet|short rib|brisket|bacon|ham|prosciutto|sausage|meatballs?|
  braised|roasted|grilled|fried|seared|poached|smoked|marinated|glazed|glaze|crispy|baked|sauteed|whipped|pickled|stuffed|
  sauce|jus|vinaigrette|reduction|aioli|pesto|salsa|gravy|beurre|butternut|cheese|cheeses|burrata|mozzarella|parmesan|gruyere|ricotta|feta|
  bread|focaccia|crostini|fries|potato|potatoes|mushrooms?|truffle|spinach|tomato|tomatoes|garlic|onions?|kale|cabbage|slaw|sprouts|beans|
  greens|carrots?|beets?|squash|cauliflower|broccoli|eggplant|olives|nuts|almonds|hazelnuts?|walnuts?|egg|eggs|rice|polenta|gnocchi|
  ravioli|lasagna|sandwich|panini|tacos?|nachos|hummus|wings|fondue|platter|plate|
  tart|cake|cheesecake|brownie|cookies?|sorbet|gelato|ice cream|custard|pudding|panna cotta|tiramisu|creme brulee|caramel|vanilla|cinnamon|
  lemon|lime|grapefruit|strawberry|strawberries|raspberry|peach|pear|pineapple|mango|passionfruit|cucumber|mint|basil|ginger|honey
`)

/** Fees, hours, addresses, events and other sentences. */
const NOTICE_WORDS = phrases(`
  established|founded|since|voted|please|fee|fees|charge|charged|surcharge|service|gratuity|tax|taxes|taxe|vat|
  suite|open|hours?|happy hour|served|serving|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?|daily|
  call|tel|phone|ext|www|http|https|per (?:person|guest|bottle|glass|couple|table)|our|your|you|we|will|are|
  dinner|lunch|brunch|courses?|menu|party|parties|guests?|tickets?|reservations?|drafts?|pints?|prix
`)

/** A tasting set, not one wine ("Feature Flight 30"). Only counted without a year. */
const FLIGHT_WORDS = phrases('flight|flights|tasting|pairing|supplement')

export const saysWine = (name: string) => WINE_WORDS.test(foldText(name))
export const saysCountry = (name: string) => COUNTRY_WORDS.test(foldText(name))
export const saysNotice = (name: string) => NOTICE_WORDS.test(foldText(name))
export const saysOtherDrink = (name: string) => DRINK_WORDS.test(foldText(name))
export const saysFoodOrFlight = (name: string) => FOOD_WORDS.test(foldText(name)) || FLIGHT_WORDS.test(foldText(name))

/** Grapes, the way a producer's own name ends in one ("Honey Moon Viognier"). Not the ones also used as an ingredient. */
const GRAPE = [
  ...VARIETALS.map(([grape]) => foldText(grape)).filter(
    (grape) => !/^(?:prosecco|champagne|cava|ros[aeé].*|port|sherry|madeira|sauternes|marsala|pecorino)$/.test(grape),
  ),
  'pinot',
  'cabernet',
]
const GRAPE_WORDS = phrases(GRAPE.join('|'))
const ANY_GRAPE_WORDS = phrases([...VARIETALS.map(([grape]) => foldText(grape)), 'pinot', 'cabernet'].join('|'))

/** The name prints a grape or a style sold like one ("Prosecco", "Rosé"). */
const saysGrape = (name: string) => ANY_GRAPE_WORDS.test(foldText(name))

/** A name that is only a grape or an appellation ("Merlot", "Chianti Classico"), not a colour or a group ("Merlot Blends"). */
export const isKindOfWine = (name: string) =>
  isHeadingOnly(name) &&
  (saysGrape(name) || (saysWine(name) && !isFormatOnly(name))) &&
  !/^(?:domestic|imported|regional|other)\b|\b(?:blends|varietals|varieties|wines?|selections?)\b|&/i.test(name)

/** "House Red": what a casual list calls its cheapest pour. */
export const isHouseWine = (name: string) =>
  /^house (?:red|white|rose|sparkling|bubbles|blend)(?: (?:wine|blend))?$/.test(foldText(name).trim())

/** Food and notice words that producers also use: "Bread & Butter", "Open Claim", "Our Daily Red". */
const PRODUCER_WORDS = /^(?:bread|honey|peach|pear|lemon|lime|ginger|vanilla|mint|basil|truffle|walnut|olives|open|our|daily|call|we|you|your|party)$/

/**
 * The name without a producer's food or notice words: those before a grape, in
 * the same stretch of capitalised words. "Riesling Sorbet", "Peach, Moscato"
 * and "Try our Malbec" keep theirs.
 */
export function withoutProducerWords(name: string): string {
  const [first = '', ...rest] = name.split(',')
  const grape = foldText(first).match(GRAPE_WORDS)
  if (!grape) return name
  const count = foldText(first).slice(0, grape.index! + 1).split(/\s+/).filter(Boolean).length
  const all = first.trim().split(/\s+/)
  const producer = all.slice(0, count)
  if (producer.some((word) => /^\p{Ll}/u.test(word) && !/^(?:of|the|and|de|la|le|di|du)$/.test(word))) return name
  return [[...producer.filter((word) => !PRODUCER_WORDS.test(foldText(word))), ...all.slice(count)].join(' '), ...rest].join(',')
}

/** US states and countries as lists shorten them, in capitals only. */
const PLACE_CODE = new RegExp(
  `(?:^|[\\s,(])(?:${words(`
    CA OR WA NY VA VT TX MI ID CO AZ NM PA NC MO
    US USA FR FRA IT ITA ES SP ESP PT PRT DE DEU GER GRM AT AUT GR GRC UK GB AU AUS NZ NZL ZA ZAF SA AR ARG CL CHL
    HU HUN HR HRV CZ CZE SI SVN SK SVK GE GEO CH CHE LB LBN IL ISR UY URY MX MEX RO BG
  `).join('|')})\\)?$`,
)
const PLACE_NAME_WORDS = new Set([
  ...PLACE_WORDS,
  ...REGIONS.flatMap((region) => foldText(region).match(/\p{L}+/gu) ?? []),
  ...words('champagne de di du del della d the of and'),
])
/** Places too broad to be a wine's name, unlike "Barolo" or "Chianti Classico". */
const BROAD_PLACE =
  /\b(?:valley|coast|county|hills|mountains?|california|oregon|washington|napa|sonoma|piedmont|tuscany|sicily|lombardy|veneto|loire|rhone|burgundy|provence|mediterranee|mosel|marlborough|mendoza|barossa)\b/
const PLACE_STYLE = /\s+(?:sparkling|pet[- ]nat|ros[eé]|skin contact|orange|red|white|still)$/i

/** Words of a producer's name that `saysWine` counts. They don't name the wine. */
const PRODUCER_KIND = /\b(?:chateau|domaine|vineyards?|winery|cellars|bodegas?|tenuta|castello|cantina|weingut)\b/g

/**
 * Only where a wine is from: "CA", "Napa Valley, CA", "Champagne (France)",
 * "Moravia CZ pet nat". When `before` already names a wine, an appellation or an
 * unknown word next to a country is a place too. When it doesn't, "Barolo" is the wine.
 */
export function isPlaceOnly(text: string, before: string): boolean {
  const place = text.trim().replace(PLACE_STYLE, '')
  const folded = foldText(place)
  const afterWine = saysWine(foldText(before).replace(PRODUCER_KIND, ' ')) || /[’'”"]$/.test(before.trim())
  const country = PLACE_CODE.test(place) || new RegExp(String.raw`(?:^|[\s,(])(?:${COUNTRY})\)?$`).test(folded)
  const rest = foldedWords(place.replace(PLACE_CODE, ''))
  if (rest.every((word) => PLACE_NAME_WORDS.has(word))) {
    if (rest.length === 0 || afterWine || PLACE_CODE.test(place)) return true
    return (BROAD_PLACE.test(folded) && !/\b(?:cotes?|coteaux)\b/.test(folded)) || new RegExp(`^(?:${COUNTRY})$`).test(folded)
  }
  if (GRAPE_WORDS.test(folded) || !country) return false
  const parts = place.split(',').filter((part) => part.trim())
  if (parts.length === 1 && PLACE_CODE.test(place)) return true
  return (afterWine && place.split(/\s+/).length <= 6) || (parts.length === 2 && BROAD_PLACE.test(folded))
}

/** Only a grape, a place or a style: it says what a wine is, never who made it. */
export const isWineKindOnly = (text: string) => foldedWords(text).length > 0 && foldedWords(text).every((word) => HEADING_WORDS.has(word))

/** Two-letter codes are read in capitals only: "de" and "la" are parts of names. */
const PLACE_ENDS = [
  new RegExp(String.raw`,\s*(?:${COUNTRY})\s+(?=\p{L})`, 'giu'),
  /,\s*(?:FR|IT|ES|SP|AT|PT|US|USA|CA|WA|NZ|AU|ZA|AR|CL|GR|HU)\s+(?=\p{L})/gu,
]

/**
 * A place that ends an entry ("…, France") with another name straight after
 * it: the camera read across two columns, and the price belongs to the second.
 */
export function runsIntoNextColumn(name: string): boolean {
  return PLACE_ENDS.some((pattern) =>
    [...name.matchAll(pattern)].some((place) => !isHeadingOnly(name.slice(place.index + place[0].length))),
  )
}
