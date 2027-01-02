/**
 * Which country a wine's region means (#1050). Stats, the Passport, the badges, the
 * challenge and the year recap all read it from here, so they can't disagree.
 *
 * The rule: find every name below in the region, the longest at each spot. Each can mean one or more countries.
 * The answer is the one country they all can mean; if there is none, the region has no country.
 *   - A name that is also a grape or a style ("Prosecco, Barossa") counts only when no place is named.
 *   - A name that can mean several countries is the first of them when nothing else settles it: "Georgia", "Victoria".
 *   - A US state or a postal code counts only as a whole part between commas, or at the end.
 *   - After "imported by", the US and the UK are the importer's address.
 * No country is better than a wrong one, so an unclear name is left out.
 *
 * Names are written as `fold` leaves them: small letters, no accents, a space for other punctuation.
 */
interface CountryNames {
  places: string
  /** Also a grape or a style of wine made elsewhere. */
  styles?: string
  /** Ordinary words or parts of an address too, so they count only where a place would stand. */
  states?: string
}

const COUNTRIES: Record<string, CountryNames> = {
  Albania: { places: 'albania' },
  Algeria: { places: 'algeria' },
  Argentina: {
    places: `argentina, mendoza, uco valley, valle de uco, lujan de cuyo, maipu, agrelo, gualtallary, tupungato, perdriel,
      vistalba, salta, cafayate, calchaqui, catamarca, famatina, patagonia, rio negro, rio colorado, neuquen, chubut,
      pedernal`,
  },
  Armenia: {
    places: 'armenia, vayots dzor',
    styles: 'areni',
  },
  Australia: {
    places: `australia, victoria, new south wales, nsw, queensland, tasmania, barossa, eden valley, clare valley, coonawarra,
      mclaren vale, adelaide hills, limestone coast, langhorne creek, padthaway, wrattonbully, riverland, riverina,
      fleurieu, kangaroo island, hunter valley, mudgee, hilltops, tumbarumba, canberra district, yarra valley,
      mornington peninsula, geelong, heathcote, bendigo, beechworth, king valley, goulburn valley, nagambie lakes,
      macedon ranges, gippsland, rutherglen, strathbogie ranges, alpine valleys, margaret river, great southern,
      frankland river, swan valley, geographe, pemberton, granite belt, turkey flat, cowra, perth hills, swan hill,
      murray darling, currency creek, mount benson, king island, tamar valley, coal river valley, mount barker,
      porongurup, perth, adelaide, manjimup, swan district, ferguson valley`,
  },
  Austria: {
    places: `austria, osterreich, niederosterreich, wachau, kamptal, kremstal, traisental, wagram, weinviertel, carnuntum,
      thermenregion, burgenland, mittelburgenland, neusiedlersee, leithaberg, steiermark, sudsteiermark, styria, wien,
      vienna`,
  },
  Azerbaijan: { places: 'azerbaijan' },
  Belgium: { places: 'belgium' },
  Bolivia: { places: 'bolivia, tarija' },
  'Bosnia and Herzegovina': { places: 'bosnia, herzegovina, bosnia and herzegovina' },
  Brazil: {
    places: `brazil, brasil, porto alegre, serra gaucha, vale dos vinhedos, campanha gaucha, campos de cima da serra,
      santa catarina, bento goncalves`,
  },
  Bulgaria: { places: 'bulgaria, thracian valley, thracian lowlands, plovdiv' },
  Canada: {
    places: `canada, british columbia, ontario, quebec, nova scotia, okanagan, similkameen, kelowna, naramata, vancouver island,
      niagara peninsula, niagara on the lake, prince edward county, lake erie north shore, annapolis valley, cowichan valley`,
  },
  Chile: {
    places: `chile, maipo, colchagua, casablanca, cachapoal, rapel, aconcagua, curico, maule, itata, bio bio, malleco, leyda,
      limari, elqui, choapa, apalta, peumo, puente alto, valle central, huasco, atacama, cauquenes, marchigue, lolol,
      concha y toro`,
  },
  China: { places: 'china, ningxia, shandong, xinjiang, yunnan' },
  Croatia: { places: 'croatia, hrvatska, dalmatia, peljesac, hvar, slavonia, plesivica' },
  Cyprus: { places: 'cyprus, commandaria' },
  'Czech Republic': { places: 'czech republic, czechia, moravia' },
  Denmark: { places: 'denmark' },
  Egypt: { places: 'egypt' },
  Ethiopia: { places: 'ethiopia' },
  France: {
    places: `france, medoc, haut medoc, margaux, pauillac, saint estephe, st estephe, saint julien, st julien, listrac, moulis,
      saint emilion, st emilion, pomerol, lalande de pomerol, fronsac, canon fronsac, castillon, blaye,
      cotes de bourg, entre deux mers, graves, pessac, pessac leognan, barsac, cadillac, loupiac, auxerre, irancy,
      cote d or, cote de nuits, cote de beaune, hautes cotes, marsannay, fixin, gevrey, gevrey chambertin, chambertin,
      morey saint denis, morey st denis, chambolle musigny, vougeot, vosne romanee, nuits saint georges,
      nuits st georges, corton, aloxe corton, pernand vergelesses, savigny les beaune, beaune, pommard, volnay,
      monthelie, auxey duresses, meursault, montrachet, puligny montrachet, chassagne montrachet, saint aubin,
      st aubin, santenay, maranges, cote chalonnaise, rully, mercurey, givry, montagny, macon, maconnais,
      pouilly fuisse, saint veran, st veran, vire clesse, brouilly, chenas, chiroubles, fleurie, julienas, morgon,
      moulin a vent, regnie, saint amour, st amour, reims, epernay, cote des blancs, loire, sancerre, pouilly fume,
      menetou salon, reuilly, vouvray, montlouis, touraine, chinon, bourgueil, saumur, anjou, savennieres,
      coteaux du layon, quarts de chaume, cheverny, sevre et maine, maine et loire, cote rotie, condrieu,
      saint joseph, st joseph, crozes hermitage, cornas, saint peray, st peray, chateauneuf du pape, chateauneuf,
      gigondas, vacqueyras, rasteau, cairanne, lirac, tavel, beaumes de venise, ventoux, luberon, costieres de nimes,
      alsace, jura, arbois, savoie, savoy, bugey, lorraine, bandol, cassis, coteaux varois, corsica, corse,
      patrimonio, porto vecchio, languedoc, pays d oc, roussillon, corbieres, minervois, fitou, limoux, faugeres,
      saint chinian, st chinian, pic saint loup, pic st loup, picpoul de pinet, banyuls, maury, collioure, cahors,
      madiran, jurancon, gaillac, bergerac, monbazillac, fronton, buzet, irouleguy, gascogne, gascony,
      cotes du marmandais, cotes de duras, marcillac, tursan, ladoix, bouzeron, saint bris, coteaux bourguignons,
      lussac, puisseguin, sainte croix du mont, cerons, jasnieres, bonnezeaux, coteaux du giennois, vinsobres,
      grignan les adhemar, duche d uzes, la clape, terrasses du larzac, cabardes, malepere, cotes catalanes,
      pays d herault, bellet, ajaccio`,
    styles: `bordeaux, burgundy, bourgogne, champagne, chablis, beaujolais, rhone, provence, hermitage, cremant, sauternes,
      muscadet, melon de bourgogne`,
  },
  Georgia: {
    places: `georgia, republic of georgia, sakartvelo, kakheti, kartli, imereti, tbilisi, telavi, mukuzani, kindzmarauli,
      khvanchkara, tsinandali, napareuli`,
  },
  Germany: {
    places: `germany, deutschland, mosel, saar, ruwer, rheingau, rheinhessen, pfalz, palatinate, nahe, ahr, mittelrhein, baden,
      wurttemberg, franken, franconia, hessische bergstrasse, saale unstrut, sachsen, ortenau, kaiserstuhl, bernkastel`,
  },
  Greece: {
    places: `greece, hellas, santorini, nemea, naoussa, amyndeon, amyntaio, goumenissa, peloponnese, mantinia, mantineia, crete,
      cephalonia, kefalonia, samos, rapsani, epanomi, porto carras, patras, lemnos, zitsa, athens`,
  },
  Hungary: {
    places: 'hungary, eger, villany, szekszard, balaton, badacsony, somlo, sopron, matra, neszmely, kunsag',
    styles: 'tokaj, tokaji',
  },
  India: { places: 'india, nashik' },
  Israel: { places: 'israel, galilee, judean hills, negev' },
  Italy: {
    places: `italy, italia, piedmont, piemonte, barolo, barbaresco, langhe, roero, gavi, d asti, d alba, monferrato, gattinara,
      ghemme, colli tortonesi, tuscany, toscana, montalcino, bolgheri, maremma, scansano, carmignano, san gimignano,
      veneto, conegliano, valdobbiadene, asolo, valpolicella, bardolino, custoza, lugana, delle venezie, verona,
      sicily, sicilia, etna, pantelleria, menfi, vittoria, noto, abruzzo, molise, puglia, apulia, salento, manduria,
      campania, taurasi, irpinia, greco di tufo, fiano di avellino, basilicata, vulture, calabria, ciro, friuli,
      collio, colli orientali, carso, isonzo, venezia giulia, lombardy, lombardia, franciacorta, valtellina,
      oltrepo pavese, trentino, trento, trentodoc, alto adige, sudtirol, south tyrol, emilia romagna, emilia, romagna,
      liguria, cinque terre, umbria, montefalco, orvieto, torgiano, marche, castelli di jesi, conero, lazio, frascati,
      sardinia, sardegna, gallura, valle d aosta, aosta valley, vino nobile, rosso piceno, terre siciliane,
      sant antimo, nizza, bolzano, colli euganei, breganze, gambellara, cagliari, cagliari ca, oristano, oristano or,
      modena, modena mo, lambrusco mo, palermo, camporeale, viterbo, montefiascone, serdiana`,
    styles: 'montepulciano, prosecco, lambrusco, chianti, brunello, amarone, ripasso, marsala, asti, soave, teroldego',
  },
  Japan: { places: 'japan, yamanashi, nagano, hokkaido' },
  Kosovo: { places: 'kosovo' },
  Lebanon: { places: 'lebanon, liban, bekaa, beqaa, beka valley, batroun' },
  Luxembourg: { places: 'luxembourg' },
  Malta: { places: 'malta' },
  Mexico: {
    places: `mexico, baja california, baja california sur, queretaro, coahuila, valle de guadalupe, guadalupe valley, ensenada,
      valle de parras, parras valley, san antonio de las minas, ojos negros, tecate`,
  },
  Moldova: { places: 'moldova, purcari, cricova' },
  Montenegro: { places: 'montenegro' },
  Morocco: { places: 'morocco, meknes' },
  Netherlands: { places: 'netherlands, holland' },
  'New Zealand': {
    places: `new zealand, aotearoa, marlborough, wairau valley, awatere valley, central otago, otago, waitaki valley, hawkes bay,
      hawke s bay, gimblett gravels, gisborne, wairarapa, martinborough, nelson, north canterbury, waipara, waiheke,
      kumeu, auckland, kapiti, waikato, gibbston, wanaka`,
  },
  'North Macedonia': { places: 'north macedonia, tikves' },
  Peru: { places: 'peru' },
  Poland: { places: 'poland' },
  Portugal: {
    places: `portugal, douro, minho, dao, bairrada, palmela, ribatejo, encostas de aire, beira interior, tras os montes, lisboa,
      lisbon, colares, tejo, setubal, alentejo, alentejano, portalegre, algarve, azores, acores`,
    styles: 'porto, madeira, vinho verde',
  },
  Romania: { places: 'romania, dealu mare, transylvania, murfatlar, cotnari, recas, vrancea, alba iulia' },
  Russia: { places: 'russia' },
  Serbia: { places: 'serbia, fruska gora' },
  Slovakia: { places: 'slovakia' },
  Slovenia: { places: 'slovenia, goriska brda, brda, vipava, primorska, stajerska, podravje' },
  'South Africa': {
    places: `south africa, western cape, stellenbosch, swartland, paarl, franschhoek, constantia, durbanville, cape town,
      walker bay, hemel en aarde, overberg, bot river, robertson, breedekloof, tulbagh, simonsberg, klein karoo,
      olifants river, citrusdal, cederberg, piekenierskloof, cape agulhas, hermanus, helderberg, northern cape`,
  },
  Spain: {
    places: `spain, espana, rioja, la rioja, navarra, navarre, baja montana, aragon, somontano, campo de borja, calatayud, catalonia,
      catalunya, cataluna, priorat, montsant, terra alta, costers del segre, conca de barbera, penedes, emporda,
      alella, tarragona, castilla y leon, castilla, castile, ribera del duero, rueda, toro, cigales, arribes, bierzo,
      galicia, rias baixas, ribeiro, ribeira sacra, valdeorras, monterrei, la mancha, valdepenas, manchuela, almansa,
      jumilla, yecla, bullas, murcia, valencia, utiel requena, madrid, gredos, extremadura, ribera del guadiana,
      andalusia, andalucia, jerez, sanlucar, montilla, malaga, mallorca, majorca, binissalem, canary islands,
      canarias, tenerife, lanzarote, la palma, mentrida, pla de bages, ribera del jucar, condado de huelva,
      sierra de salamanca, ucles, pla i llevant, tierra de leon, priorato, euskadi`,
    styles: 'cava, sherry, manzanilla, alicante, carinena, txakoli, txakolina',
  },
  Sweden: { places: 'sweden' },
  Switzerland: {
    places: 'switzerland, schweiz, suisse, svizzera, valais, vaud, lavaux, ticino, neuchatel, aargau, graubunden, thurgau',
  },
  Syria: { places: 'syria' },
  Thailand: { places: 'thailand' },
  Tunisia: { places: 'tunisia' },
  Turkey: { places: 'turkey, turkiye, anatolia, cappadocia' },
  Ukraine: { places: 'ukraine' },
  'United Kingdom': {
    places: 'united kingdom, uk, great britain, england, wales, scotland, sussex, kent, hampshire',
  },
  'United States': {
    places: `united states, united states of america, usa, america, state of georgia, county georgia, north georgia,
      california champagne, california burgundy, california chablis, california sherry, napa, napa valley, oakville,
      rutherford, st helena, saint helena, stags leap, stag s leap, howell mountain, mount veeder, spring mountain,
      diamond mountain, atlas peak, calistoga, yountville, coombsville, carneros, los carneros, sonoma, russian river,
      alexander valley, dry creek valley, dry creek, sonoma coast, petaluma gap, rockpile, moon mountain, oak knoll,
      knights valley, chalk hill, bennett valley, fort ross, mendocino, anderson valley, lake county, north coast,
      lodi, clarksburg, fiddletown, alisos canyon, sierra foothills, amador, el dorado county, livermore,
      contra costa, suisun valley, santa cruz mountains, santa clara valley, central coast, monterey, carmel valley,
      santa lucia highlands, arroyo seco, chalone, san benito, paso robles, adelaida district, san luis obispo,
      edna valley, arroyo grande, santa barbara, santa maria valley, santa ynez, sta rita hills, santa rita hills,
      ballard canyon, happy canyon, temecula, cucamonga, malibu, san diego, willamette, willamette valley,
      dundee hills, eola amity hills, chehalem mountains, yamhill carlton, ribbon ridge, mcminnville, van duzer,
      umpqua valley, rogue valley, applegate valley, columbia gorge, snake river valley, columbia valley, yakima,
      walla walla, red mountain, horse heaven hills, wahluke slope, rattlesnake hills, snipes mountain, ancient lakes,
      royal slope, lake chelan, puget sound, woodinville, candy mountain, naches heights, yadkin valley, finger lakes,
      seneca lake, cayuga lake, keuka lake, long island, hudson river, hudson valley, lake erie, shenandoah valley,
      leelanau, old mission peninsula, verde valley, willcox, sonoita, atlanta, savannah, dahlonega, ellijay,
      blairsville, augusta, virginia piedmont, texas hill country, texas high plains, lake michigan, indiana uplands,
      delaware valley`,
    states: `us, washington state, new york state, alabama, alaska, arizona, arkansas, california, colorado, connecticut, delaware,
      florida, hawaii, idaho, illinois, indiana, iowa, kansas, kentucky, louisiana, maine, maryland, massachusetts,
      michigan, minnesota, mississippi, missouri, montana, nebraska, nevada, new hampshire, new jersey, new mexico,
      new york, north carolina, north dakota, ohio, oklahoma, oregon, pennsylvania, rhode island, south carolina,
      south dakota, tennessee, texas, utah, vermont, virginia, washington, west virginia, wisconsin, wyoming,
      district of columbia`,
  },
  Uruguay: { places: 'uruguay, canelones, maldonado, garzon, montevideo' },
}

/** Names that hold another name but don't mean it, and settle nothing themselves. "New York, NY" is an address. */
const NOT_A_PLACE = `south america, north america, latin america, central america, new england, sierra nevada, lake ontario, california road,
  bordeaux blend, rhone blend, champagne blend, alicante bouschet, new york ny`

/** Names above that are places in other countries too. */
const ALSO_IN: Record<string, string> = {
  Argentina: 'la rioja, victoria',
  Australia: 'denmark, central coast, north coast, augusta, kent, virginia',
  Austria: 'baden, sudtirol',
  Canada: 'victoria, nelson, pemberton, lake erie, columbia valley',
  Chile: 'maipu, patagonia, rio negro, victoria',
  France: 'maine',
  Italy: 'lodi',
  Morocco: 'casablanca',
  'New Zealand': 'montana, bendigo',
  Slovakia: 'tokaj',
  'South Africa': 'virginia',
  Switzerland: 'baden, jura',
  'United States': `georgia, victoria, athens, macon, piedmont, vienna, verona, valencia, lebanon, mexico, holland, kent, sussex,
    nelson, lisbon, moravia, patagonia, st joseph, saint joseph`,
  Uruguay: 'rio negro',
}

/**
 * Postal codes, by the countries they can mean. One that starts with `?` can rule a country out but never gives one alone.
 * Left out: LA and NV (non-vintage), which are words on labels.
 */
const CODES: Record<string, string> = {
  'United States': 'az, co, ga, ia, id, ks, ky, mi, mo, nc, nh, nj, nm, ny, oh, ok, or, ri, tx, ut, va, vt, wi, wv',
  'United States, Canada': 'ca',
  'United States, Australia': 'wa',
  'United States, Italy': 'pa',
  'Canada, Mexico': 'bc',
  Canada: 'on, qc',
  Australia: 'vic, qld, tas',
  '?, United States, Albania': 'al',
  '?, United States, Argentina': 'ar',
  '?, United States, Brazil': 'sc, ms',
  '?, United States, Germany': 'de',
  '?, United States, India': 'in',
  '?, United States, Israel': 'il',
  '?, United States, Italy': 'ct',
  '?, United States, Malta': 'mt',
  '?, United States, Moldova': 'md',
  '?, United States, Montenegro': 'me',
  '?, United States, Morocco': 'ma',
  '?, United States, Switzerland': 'ne',
  '?, United States, Tunisia': 'tn',
}

const names = (list: string) => list.split(',').map((name) => name.trim())

interface Name {
  kind: 'place' | 'style' | 'state' | 'nothing'
  /** The first is the answer when nothing settles it. */
  countries: string[]
}
const NAMES = new Map<string, Name>(names(NOT_A_PLACE).map((name) => [name, { kind: 'nothing', countries: [] }]))
for (const [country, { places, styles, states }] of Object.entries(COUNTRIES)) {
  for (const name of names(places)) NAMES.set(name, { kind: 'place', countries: [country] })
  if (styles) for (const name of names(styles)) NAMES.set(name, { kind: 'style', countries: [country] })
  if (states) for (const name of names(states)) NAMES.set(name, { kind: 'state', countries: [country] })
}
for (const [country, also] of Object.entries(ALSO_IN)) for (const name of names(also)) NAMES.get(name)!.countries.push(country)
const CODE_COUNTRIES = new Map(Object.entries(CODES).flatMap(([countries, codes]) => names(codes).map((code) => [code, names(countries)] as const)))
const LONGEST = Math.max(...[...NAMES.keys()].map((name) => name.split(' ').length))

/** Every country `countryOfRegion` can answer. */
export const WINE_COUNTRIES: readonly string[] = Object.keys(COUNTRIES)

/** "Hawke's Bay" is "hawke s bay", "U.S.A." is "usa", "Saint-Émilion" is "saint emilion". Spanish "montaña" is not Montana. */
const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/montan\u0303a/g, 'mountain')
    .replace(/\p{M}/gu, '')
    .replaceAll('ß', 'ss')
    .replace(/(^|[^\p{L}\p{N}])((?:\p{L}\.)+\p{L})(?![\p{L}\p{N}])/gu, (_, before, initials) => before + initials.replaceAll('.', ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** The one country all the names can mean. When several fit, the one each of them means first. */
function shared(found: string[][]): string | null {
  const [first = [], ...rest] = found
  const fits = first.filter((country) => country !== '?' && rest.every((countries) => countries.includes(country)))
  if (fits.length === 1 && rest.length > 0) return fits[0]!
  return fits.find((country) => found.every((countries) => countries[0] === country)) ?? null
}

function lookUp(region: string): string | null {
  // Words, and the part between commas, brackets, slashes or dashes each is in. A postcode or vintage is not a word here.
  const words: string[] = []
  const partOf: number[] = []
  region.split(/[,;|/()[\]\n，]|\s[-–—]\s/).forEach((part, index) => {
    for (const word of fold(part).split(' ')) {
      if (!/^\d*$/.test(word)) partOf[words.push(word) - 1] = index
    }
  })
  const places: string[][] = []
  const styles: string[][] = []
  let importer = false
  for (let at = 0; at < words.length; ) {
    let size = Math.min(LONGEST, words.length - at)
    while (size > 0 && !NAMES.has(words.slice(at, at + size).join(' '))) size -= 1
    const end = at + Math.max(size, 1)
    const wholePart = partOf[at - 1] !== partOf[at] && partOf[end] !== partOf[end - 1]
    let name = size > 0 ? NAMES.get(words.slice(at, end).join(' ')) : undefined
    if (name?.kind === 'state' && !wholePart && end < words.length) name = undefined
    const code = !name && at > 0 ? CODE_COUNTRIES.get(words[at]!) : undefined
    if (code && wholePart) name = { kind: 'place', countries: code }
    // With no comma ("Kent CT") it may be a word, as in "Clos d'Or", "D.O.Ca." or "Wine Co.": it can only rule a country out.
    else if (code && end === words.length && words[at - 1]!.length > 2 && words[at] !== 'co') name = { kind: 'place', countries: ['?', ...code] }

    if (/^(importers?|imports)$/.test(words[at]!) || (/^(imported|distributed)$/.test(words[at]!) && words[end] === 'by')) importer = true
    const address = importer && name?.countries.some((country) => country === 'United States' || country === 'United Kingdom')
    if (name && !address && name.kind !== 'nothing') (name.kind === 'style' ? styles : places).push(name.countries)
    at = end
  }
  return shared(places.length > 0 ? places : styles)
}

/** A cellar repeats its regions, and several screens ask about each wine. */
const known = new Map<string, string | null>()

export function countryOfRegion(region: string): string | null {
  let country = known.get(region)
  if (country === undefined) {
    country = lookUp(region)
    known.set(region, country)
  }
  return country
}
