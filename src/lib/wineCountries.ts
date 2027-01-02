/**
 * Which country a wine's region means (#1050). Stats, the Passport, the badges, the
 * challenge and the year recap all read it from here, so they can't disagree.
 *
 * The rule: find every name below in the region, the longest at each spot, and take the first step that answers.
 *   1. A country, or a state or province of one. Two that name different countries settle nothing: no country.
 *   2. A wine region. If they disagree, the longest name wins.
 *   3. A postal code at the end, after a comma: "Hood River, OR". One that disagrees with step 2 ("Vienna, VA") leaves no country.
 *   4. "Georgia", which is the country unless something above named another place, and "Victoria", which is Australia.
 * No country is better than a wrong one, so a name that could be two places is left out.
 *
 * Names are written as `fold` leaves them: small letters, no accents, a space for other punctuation.
 */
interface CountryNames {
  /** Names of the country, and of its states or provinces when they are on labels. */
  country: string
  regions?: string
}

const COUNTRIES: Record<string, CountryNames> = {
  Albania: { country: 'albania' },
  Algeria: { country: 'algeria' },
  Argentina: {
    country: 'argentina',
    regions: `mendoza, uco valley, valle de uco, lujan de cuyo, maipu, agrelo, gualtallary, tupungato, perdriel, vistalba, salta,
      cafayate, calchaqui, catamarca, famatina, patagonia, rio negro, rio colorado, neuquen, chubut, pedernal`,
  },
  Armenia: { country: 'armenia', regions: 'vayots dzor, areni' },
  Australia: {
    country: 'australia, new south wales, nsw, queensland, tasmania',
    regions: `barossa, eden valley, clare valley, coonawarra, mclaren vale, adelaide hills, limestone coast, langhorne creek,
      padthaway, wrattonbully, riverland, riverina, fleurieu, kangaroo island, hunter valley, mudgee, hilltops, tumbarumba,
      canberra district, yarra valley, mornington peninsula, geelong, heathcote, bendigo, beechworth, king valley,
      goulburn valley, nagambie lakes, macedon ranges, gippsland, rutherglen, strathbogie ranges, alpine valleys,
      margaret river, great southern, frankland river, swan valley, geographe, pemberton, granite belt, turkey flat, cowra,
      perth hills, swan hill, murray darling, currency creek, mount benson, king island, tamar valley, coal river valley, prosecco victoria`,
  },
  Austria: {
    country: 'austria, osterreich, niederosterreich',
    regions: `wachau, kamptal, kremstal, traisental, wagram, weinviertel, carnuntum, thermenregion, burgenland, mittelburgenland,
      neusiedlersee, leithaberg, steiermark, sudsteiermark, styria, wien, vienna`,
  },
  Azerbaijan: { country: 'azerbaijan' },
  Belgium: { country: 'belgium' },
  Bolivia: { country: 'bolivia', regions: 'tarija' },
  'Bosnia and Herzegovina': { country: 'bosnia, herzegovina, bosnia and herzegovina' },
  Brazil: {
    country: 'brazil, brasil',
    regions: `porto alegre, serra gaucha, vale dos vinhedos, campanha gaucha, campos de cima da serra, santa catarina,
      bento goncalves`,
  },
  Bulgaria: { country: 'bulgaria', regions: 'thracian valley, thracian lowlands, plovdiv' },
  Canada: {
    country: 'canada, british columbia, ontario, quebec, nova scotia',
    regions: `okanagan, similkameen, kelowna, naramata, vancouver island, niagara peninsula, niagara on the lake,
      prince edward county, lake erie north shore, annapolis valley`,
  },
  Chile: {
    country: 'chile',
    regions: `maipo, colchagua, casablanca, cachapoal, rapel, aconcagua, curico, maule, itata, bio bio, malleco, leyda, limari,
      elqui, choapa, apalta, peumo, puente alto, valle central, huasco, atacama, cauquenes, marchigue, lolol, concha y toro`,
  },
  China: { country: 'china', regions: 'ningxia, shandong, xinjiang, yunnan' },
  Croatia: { country: 'croatia, hrvatska', regions: 'dalmatia, peljesac, hvar, slavonia, plesivica' },
  Cyprus: { country: 'cyprus', regions: 'commandaria' },
  'Czech Republic': { country: 'czech republic, czechia', regions: 'moravia' },
  Denmark: { country: 'denmark' },
  Egypt: { country: 'egypt' },
  Ethiopia: { country: 'ethiopia' },
  France: {
    country: 'france',
    regions: `bordeaux, medoc, haut medoc, margaux, pauillac, saint estephe, st estephe, saint julien, st julien, listrac, moulis,
      saint emilion, st emilion, pomerol, lalande de pomerol, fronsac, canon fronsac, castillon, blaye, cotes de bourg,
      entre deux mers, graves, pessac, pessac leognan, sauternes, barsac, cadillac, loupiac, burgundy, bourgogne, chablis,
      auxerre, irancy, cote d or, cote de nuits, cote de beaune, hautes cotes, marsannay, fixin, gevrey, gevrey chambertin,
      chambertin, morey saint denis, morey st denis, chambolle musigny, vougeot, vosne romanee, nuits saint georges,
      nuits st georges, corton, aloxe corton, pernand vergelesses, savigny les beaune, beaune, pommard, volnay, monthelie,
      auxey duresses, meursault, montrachet, puligny montrachet, chassagne montrachet, saint aubin, st aubin, santenay,
      maranges, cote chalonnaise, rully, mercurey, givry, montagny, macon, maconnais, pouilly fuisse, saint veran, st veran,
      vire clesse, cremant, beaujolais, brouilly, chenas, chiroubles, fleurie, julienas, morgon, moulin a vent, regnie,
      saint amour, st amour, champagne, reims, epernay, cote des blancs, loire, sancerre, pouilly fume, menetou salon,
      reuilly, vouvray, montlouis, touraine, chinon, bourgueil, saumur, anjou, savennieres, coteaux du layon,
      quarts de chaume, cheverny, muscadet, sevre et maine, maine et loire, rhone, cote rotie, condrieu, saint joseph,
      st joseph, hermitage, crozes hermitage, cornas, saint peray, st peray, chateauneuf du pape, chateauneuf, gigondas,
      vacqueyras, rasteau, cairanne, lirac, tavel, beaumes de venise, ventoux, luberon, costieres de nimes, alsace, jura,
      arbois, savoie, savoy, bugey, lorraine, provence, bandol, cassis, coteaux varois, corsica, corse, patrimonio,
      porto vecchio, languedoc, pays d oc, roussillon, corbieres, minervois, fitou, limoux, faugeres, saint chinian,
      st chinian, pic saint loup, pic st loup, picpoul de pinet, banyuls, maury, collioure, cahors, madiran, jurancon,
      gaillac, bergerac, monbazillac, fronton, buzet, irouleguy, gascogne, gascony, cotes du marmandais, cotes de duras,
      marcillac, tursan, ladoix, bouzeron, saint bris, coteaux bourguignons, lussac, puisseguin, sainte croix du mont,
      cerons, jasnieres, bonnezeaux, coteaux du giennois, vinsobres, grignan les adhemar, duche d uzes, la clape,
      terrasses du larzac, cabardes, malepere, cotes catalanes, pays d herault, bellet, ajaccio`,
  },
  // Only what can't be the US state: see "Georgia" in step 4.
  Georgia: {
    country: 'republic of georgia, sakartvelo',
    regions: 'kakheti, kartli, imereti, tbilisi, telavi, mukuzani, kindzmarauli, khvanchkara, tsinandali, napareuli',
  },
  Germany: {
    country: 'germany, deutschland',
    regions: `mosel, saar, ruwer, rheingau, rheinhessen, pfalz, palatinate, nahe, ahr, mittelrhein, baden, wurttemberg, franken,
      franconia, hessische bergstrasse, saale unstrut, sachsen, ortenau, kaiserstuhl, bernkastel`,
  },
  Greece: {
    country: 'greece, hellas',
    regions: `santorini, nemea, naoussa, amyndeon, amyntaio, goumenissa, peloponnese, mantinia, mantineia, crete, cephalonia,
      kefalonia, samos, rapsani, epanomi, porto carras, patras, lemnos, zitsa`,
  },
  Hungary: {
    country: 'hungary',
    regions: 'tokaj, tokaji, eger, villany, szekszard, balaton, badacsony, somlo, sopron, matra, neszmely, kunsag',
  },
  India: { country: 'india', regions: 'nashik' },
  Israel: { country: 'israel', regions: 'galilee, judean hills, negev' },
  Italy: {
    country: 'italy, italia',
    regions: `piedmont, piemonte, barolo, barbaresco, langhe, roero, gavi, asti, d asti, d alba, monferrato, gattinara, ghemme,
      colli tortonesi, tuscany, toscana, chianti, brunello, montalcino, montepulciano, bolgheri, maremma, scansano,
      carmignano, san gimignano, veneto, prosecco, conegliano, valdobbiadene, asolo, soave, valpolicella, amarone,
      bardolino, custoza, lugana, delle venezie, verona, sicily, sicilia, etna, marsala, pantelleria, menfi, vittoria, noto,
      abruzzo, molise, puglia, apulia, salento, manduria, campania, taurasi, irpinia, greco di tufo, fiano di avellino,
      basilicata, vulture, calabria, ciro, friuli, collio, colli orientali, carso, isonzo, venezia giulia, lombardy,
      lombardia, franciacorta, valtellina, oltrepo pavese, trentino, trento, trentodoc, alto adige, sudtirol, south tyrol,
      emilia romagna, emilia, romagna, lambrusco, liguria, cinque terre, umbria, montefalco, orvieto, torgiano, marche,
      castelli di jesi, conero, lazio, frascati, sardinia, sardegna, gallura, valle d aosta, aosta valley, vino nobile,
      ripasso, rosso piceno, terre siciliane, sant antimo, nizza, bolzano, colli euganei, breganze, gambellara, teroldego`,
  },
  Japan: { country: 'japan', regions: 'yamanashi, nagano, hokkaido' },
  Kosovo: { country: 'kosovo' },
  Lebanon: { country: 'lebanon, liban', regions: 'bekaa, beqaa, beka valley, batroun' },
  Luxembourg: { country: 'luxembourg' },
  Malta: { country: 'malta' },
  Mexico: {
    country: 'mexico, baja california, baja california sur, queretaro, coahuila',
    regions: 'valle de guadalupe, guadalupe valley, ensenada, valle de parras, parras valley',
  },
  Moldova: { country: 'moldova', regions: 'purcari, cricova' },
  Montenegro: { country: 'montenegro' },
  Morocco: { country: 'morocco', regions: 'meknes' },
  Netherlands: { country: 'netherlands, holland' },
  'New Zealand': {
    country: 'new zealand, aotearoa',
    regions: `marlborough, wairau valley, awatere valley, central otago, otago, waitaki valley, hawkes bay, gimblett gravels,
      gisborne, wairarapa, martinborough, nelson, north canterbury, waipara, waiheke, kumeu, auckland, kapiti, waikato,
      gibbston, wanaka`,
  },
  'North Macedonia': { country: 'north macedonia', regions: 'tikves' },
  Peru: { country: 'peru' },
  Poland: { country: 'poland' },
  Portugal: {
    country: 'portugal',
    regions: `douro, porto, vinho verde, minho, dao, bairrada, palmela, ribatejo, encostas de aire, beira interior, tras os montes,
      lisboa, lisbon, colares, tejo, setubal, alentejo, alentejano, portalegre, algarve, madeira, azores, acores`,
  },
  Romania: { country: 'romania', regions: 'dealu mare, transylvania, murfatlar, cotnari, recas, vrancea, alba iulia' },
  Russia: { country: 'russia' },
  Serbia: { country: 'serbia', regions: 'fruska gora' },
  Slovakia: { country: 'slovakia' },
  Slovenia: { country: 'slovenia', regions: 'goriska brda, brda, vipava, primorska, stajerska, podravje' },
  'South Africa': {
    country: 'south africa, western cape',
    regions: `stellenbosch, swartland, paarl, franschhoek, constantia, durbanville, cape town, walker bay, hemel en aarde, overberg,
      bot river, robertson, breedekloof, tulbagh, simonsberg, klein karoo, olifants river, citrusdal, cederberg,
      piekenierskloof, cape agulhas, hermanus, helderberg, northern cape`,
  },
  Spain: {
    country: 'spain, espana',
    regions: `rioja, navarra, navarre, baja montana, aragon, somontano, campo de borja, calatayud, carinena, catalonia, catalunya,
      cataluna, priorat, montsant, terra alta, costers del segre, conca de barbera, penedes, cava, emporda, alella,
      tarragona, castilla y leon, castilla, castile, ribera del duero, rueda, toro, cigales, arribes, bierzo, galicia,
      rias baixas, ribeiro, ribeira sacra, valdeorras, monterrei, txakoli, txakolina, la mancha, valdepenas, manchuela,
      almansa, jumilla, yecla, bullas, murcia, valencia, utiel requena, alicante, madrid, gredos, extremadura,
      ribera del guadiana, andalusia, andalucia, jerez, sherry, manzanilla, sanlucar, montilla, malaga, mallorca, majorca,
      binissalem, canary islands, canarias, tenerife, lanzarote, la palma, mentrida, pla de bages, ribera del jucar,
      condado de huelva, sierra de salamanca, ucles, pla i llevant, tierra de leon, priorato, euskadi`,
  },
  Sweden: { country: 'sweden' },
  Switzerland: {
    country: 'switzerland, schweiz, suisse, svizzera',
    regions: `valais, vaud, lavaux, ticino, neuchatel, aargau, graubunden, thurgau`,
  },
  Syria: { country: 'syria' },
  Thailand: { country: 'thailand' },
  Tunisia: { country: 'tunisia' },
  Turkey: { country: 'turkey, turkiye', regions: 'anatolia, cappadocia' },
  Ukraine: { country: 'ukraine' },
  'United Kingdom': {
    country: 'united kingdom, uk, great britain, england, wales, scotland',
    regions: 'sussex, kent, hampshire',
  },
  'United States': {
    country: `united states, united states of america, usa, us, america,
      alabama, alaska, arizona, arkansas, california, colorado, connecticut, delaware, florida, hawaii, idaho, illinois, indiana,
      iowa, kansas, kentucky, louisiana, maine, maryland, massachusetts, michigan, minnesota, mississippi, missouri, montana,
      nebraska, nevada, new hampshire, new jersey, new mexico, new york, north carolina, north dakota, ohio, oklahoma, oregon,
      pennsylvania, rhode island, south carolina, south dakota, tennessee, texas, utah, vermont, virginia, washington,
      west virginia, wisconsin, wyoming, district of columbia,
      state of georgia, county georgia, north georgia, atlanta georgia, athens georgia, augusta georgia, macon georgia`,
    regions: `napa, napa valley, oakville, rutherford, st helena, saint helena, stags leap, howell mountain, mount veeder,
      spring mountain, diamond mountain, atlas peak, calistoga, yountville, coombsville, carneros, los carneros, sonoma,
      russian river, alexander valley, dry creek valley, dry creek, sonoma coast, petaluma gap, rockpile, moon mountain,
      oak knoll, knights valley, chalk hill, bennett valley, fort ross, mendocino, anderson valley, lake county,
      north coast, lodi, clarksburg, fiddletown, alisos canyon, sierra foothills, amador, el dorado county, livermore,
      contra costa, suisun valley, santa cruz mountains, santa clara valley, central coast, monterey, carmel valley,
      santa lucia highlands, arroyo seco, chalone, san benito, paso robles, adelaida district, san luis obispo, edna valley,
      arroyo grande, santa barbara, santa maria valley, santa ynez, sta rita hills, santa rita hills, ballard canyon,
      happy canyon, temecula, cucamonga, malibu, san diego, willamette, willamette valley, dundee hills, eola amity hills,
      chehalem mountains, yamhill carlton, ribbon ridge, mcminnville, van duzer, umpqua valley, rogue valley,
      applegate valley, columbia gorge, snake river valley, columbia valley, yakima, walla walla, red mountain,
      horse heaven hills, wahluke slope, rattlesnake hills, snipes mountain, ancient lakes, royal slope, lake chelan,
      puget sound, woodinville, candy mountain, naches heights, yadkin valley, finger lakes, seneca lake, cayuga lake,
      keuka lake, long island, hudson river, hudson valley, lake erie, shenandoah valley, leelanau, old mission peninsula,
      verde valley, willcox, sonoita, atlanta, savannah, dahlonega, ellijay, blairsville`,
  },
  Uruguay: { country: 'uruguay', regions: 'canelones, maldonado, garzon, montevideo' },
}

/** Names that hold another name but don't mean it, and settle nothing themselves. */
const NOT_A_COUNTRY = `south america, north america, latin america, central america, new england, sierra nevada, lake ontario, california road,
  bordeaux blend, rhone blend, champagne blend`

/**
 * Postal codes, read only at the end after a comma. Left out: the ones that are also a wine country's code
 * (AR, DE, IL, IN, MA, MD, ME, MT, TN...), LA, NV (non-vintage) and CT (Etna's province).
 */
const CODES: Record<string, string> = {
  'United States': 'az, ca, co, ga, ia, id, ks, ky, mi, mo, nc, nh, nj, nm, ny, oh, ok, or, pa, ri, tx, ut, va, vt, wa, wi, wv',
  Canada: 'bc, on, qc',
  Australia: 'vic, qld, tas',
}

/** What else a code can mean after a region there: "Okanagan, CA", "Margaret River, WA". */
const ALSO: Record<string, string> = { ca: 'Canada', wa: 'Australia' }

const UNSETTLED = new Map([['georgia', 'Georgia'], ['victoria', 'Australia']])

const names = (list: string) => list.split(',').map((name) => name.trim())

/** 1 and 2 are the steps above; 0 is a name that only hides the one inside it. */
const NAMES = new Map<string, { country: string; step: 0 | 1 | 2 }>(names(NOT_A_COUNTRY).map((name) => [name, { country: '', step: 0 }]))
for (const [country, { country: own, regions }] of Object.entries(COUNTRIES)) {
  for (const name of names(own)) NAMES.set(name, { country, step: 1 })
  if (regions) for (const name of names(regions)) NAMES.set(name, { country, step: 2 })
}
const CODE_COUNTRY = new Map(Object.entries(CODES).flatMap(([country, codes]) => names(codes).map((code) => [code, country] as const)))
const LONGEST = Math.max(...[...NAMES.keys()].map((name) => name.split(' ').length))

/** Every country `countryOfRegion` can answer. */
export const WINE_COUNTRIES: readonly string[] = Object.keys(COUNTRIES)

/** "Hawke's Bay" is "hawkes bay", "U.S.A." is "usa", "Saint-Émilion" is "saint emilion". */
const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]s(?![\p{L}\p{N}])/gu, 's')
    .replace(/(^|[^\p{L}\p{N}])((?:\p{L}\.)+\p{L})(?![\p{L}\p{N}])/gu, (_, before, initials) => before + initials.replaceAll('.', ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function lookUp(region: string): string | null {
  const words = fold(region).split(' ')
  const sure = new Set<string>()
  let place = { country: '', length: 0 }
  for (let at = 0; at < words.length; ) {
    let size = Math.min(LONGEST, words.length - at)
    while (size > 0 && !NAMES.has(words.slice(at, at + size).join(' '))) size -= 1
    if (size > 0) {
      const name = words.slice(at, at + size).join(' ')
      const { country, step } = NAMES.get(name)!
      if (step === 1) sure.add(country)
      if (step === 2 && name.length > place.length) place = { country, length: name.length }
    }
    at += Math.max(size, 1)
  }
  if (sure.size > 0) return sure.size === 1 ? [...sure][0]! : null
  const code = region.includes(',') ? fold(region.slice(region.lastIndexOf(',') + 1)) : ''
  const coded = CODE_COUNTRY.get(code)
  if (place.country) return !coded || coded === place.country || ALSO[code] === place.country ? place.country : null
  return coded ?? words.map((word) => UNSETTLED.get(word)).find(Boolean) ?? null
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
