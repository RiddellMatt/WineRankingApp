/**
 * The people, wines and wine list in the store screenshots (#514).
 *
 * Every producer, bar and person is invented; grapes, regions and appellations
 * are real. Each invented name was searched once on 2026-12-23 and nothing of
 * that name came up (INVENTED below). Add a name here only after the same search.
 *
 * It's a free account: 17 of 20 wines, so no limit card, and AI scans left.
 * The wine list scan alone is taken as a Pro account with the same wines (`pro`).
 * The harness answers the app's requests from `routes()`; the app itself works
 * out the ranking, the match percentages, the reasons and the country stamps.
 */
import { NOW, USER_ID } from '../harness/backend.mjs'

const DAY = 86_400_000

/** Every invented name a screenshot can show. `npm test` checks that nothing else gets in. */
export const INVENTED = {
  producers: [
    'Adega Mareluz', 'Alderquill', 'Bastide Cigalune', 'Bindarrow Creek', 'Bodegas Arrumero', 'Cascina Belfiorita',
    'Cascina Ormevento', 'Clos Vernadelle', 'Contrada Fiammula', 'Domaine Quillaudre', 'Finca Olvarenda', 'Kloofwinden',
    'Maison Aubrelle', 'Pellharrow', 'Podere Valtorrina', 'Quinta do Sarilhal', 'Tamsin Hollow', 'Tarnfeather',
    'Tenuta Morvelle', 'Wairunga Point', 'Weingut Falkentritt',
  ],
  places: ['Lantern & Quill', 'Trattoria Ombrevia'],
  /** First names only, so nobody real is named. */
  people: ['Ellis', 'Maren', 'Theo', 'Anouk'],
}

const FRIENDS = [
  { id: '33333333-3333-4333-8333-333333333331', name: 'Maren' },
  { id: '33333333-3333-4333-8333-333333333332', name: 'Theo' },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Anouk' },
]
const [MAREN, THEO, ANOUK] = FRIENDS

/** The wine whose details shot 4 opens. */
export const DETAIL_WINE = 'Barolo'

/**
 * What two wines say on one size only. Shot 4's sheet is as tall as what it
 * says, and has to fill the tallest screen; in shot 2 a name on two lines puts
 * the picture's bottom edge between two wines instead of through one, and each
 * iPhone needs a name of its own length for that.
 */
const BY_SET = {
  'ios-6.3': { 'Riesling Kabinett': { name: 'Riesling Kabinett Trocken Alte Reben' } },
  'ios-6.9': {
    [DETAIL_WINE]: {
      notes: 'Rose, dried cherry and a little tar. Opened up after an hour in the glass, and was even better with the mushroom risotto. Worth buying again for the next birthday.',
    },
    'Riesling Kabinett': { name: 'Riesling Kabinett Halbtrocken Alte Reben' },
  },
}

/** name, producer, vintage, type, grape, region, bottle price, taste score, days since it was logged, then anything extra */
const CELLAR = [
  ["Dolcetto d'Alba", 'Tenuta Morvelle', 2021, 'Red', 'Dolcetto', 'Piedmont, Italy', 29, 8.25, 2],
  [DETAIL_WINE, 'Cascina Ormevento', 2019, 'Red', 'Nebbiolo', 'Piedmont, Italy', 78, 9.5, 5, {
    rating_value: 9,
    notes: 'Rose, dried cherry and a little tar.',
    purchased_at: 'Trattoria Ombrevia, Chicago, Illinois',
    // Also what makes the sheet's last whole line meet its footer.
    with_friend_ids: [MAREN.id],
    tasting_tags: ['floral', 'earthy'],
  }],
  ['Pinot Noir', 'Tamsin Hollow', 2021, 'Red', 'Pinot Noir', 'Sonoma, California', 46, 9.5, 12, { purchased_at: 'Lantern & Quill, San Francisco, California' }],
  ['Brut Réserve', 'Maison Aubrelle', null, 'Sparkling', 'Champagne Blend', 'Champagne, France', 58, 9, 19],
  ['Rioja Reserva', 'Bodegas Arrumero', 2017, 'Red', 'Tempranillo', 'Rioja, Spain', 34, 8.75, 26],
  ['Riesling Kabinett', 'Weingut Falkentritt', 2022, 'White', 'Riesling', 'Mosel, Germany', 26, 8.5, 34],
  ['Chablis', 'Domaine Quillaudre', 2022, 'White', 'Chardonnay', 'Burgundy, France', 36, 8.5, 41],
  ['Rosso di Montalcino', 'Podere Valtorrina', 2021, 'Red', 'Sangiovese', 'Tuscany, Italy', 33, 8.25, 48],
  ['Bourgogne Aligoté', 'Domaine Quillaudre', 2021, 'White', 'Aligoté', 'Burgundy, France', 27, 8, 55],
  ['Malbec', 'Finca Olvarenda', 2021, 'Red', 'Malbec', 'Mendoza, Argentina', 22, 8, 62],
  ['Chianti Classico', 'Podere Valtorrina', 2020, 'Red', 'Sangiovese', 'Tuscany, Italy', 29, 7.75, 70],
  ["Barbera d'Alba", 'Cascina Ormevento', 2022, 'Red', 'Barbera', 'Piedmont, Italy', 24, 7.75, 77],
  ['Sauvignon Blanc', 'Wairunga Point', 2023, 'White', 'Sauvignon Blanc', 'Marlborough, New Zealand', 19, 7.75, 84],
  ['Douro Tinto', 'Quinta do Sarilhal', 2020, 'Red', 'Touriga Nacional', 'Douro, Portugal', 24, 7.5, 92],
  ['Mâcon Rouge', 'Domaine Quillaudre', 2022, 'Red', 'Gamay', 'Burgundy, France', 23, 7.5, 99],
  ['Riesling', 'Bindarrow Creek', 2021, 'White', 'Riesling', 'Clare Valley, Australia', 24, 7.25, 106],
  ['Vermentino', 'Podere Valtorrina', 2023, 'White', 'Vermentino', 'Tuscany, Italy', 21, 7, 113],
]
/** Regions with three wines above, which is what earns a region's stamp; the server already has them. */
export const COMPLETED_REGIONS = ['burgundy', 'piedmont', 'tuscany']

/**
 * What friends logged. None is by a producer on the wine list, or the same grape
 * from the same place, so shot 1's cards speak only about the person's own taste.
 * The days end in a half hour: a slow run never tips "2h ago" into the next hour.
 */
const FRIEND_WINES = [
  [MAREN, ['Etna Rosso', 'Contrada Fiammula', 2021, 'Red', 'Nerello Mascalese', 'Sicily, Italy', 38, 9.25, 2.5 / 24]],
  [THEO, ['Cabernet Sauvignon', 'Pellharrow', 2019, 'Red', 'Cabernet Sauvignon', 'Napa Valley, California', 72, 8.75, 5.5 / 24]],
  [ANOUK, ['Albariño', 'Adega Mareluz', 2023, 'White', 'Albariño', 'Rías Baixas, Spain', 24, 8.5, 20.5 / 24]],
  [MAREN, ['Provence Rosé', 'Bastide Cigalune', 2023, 'Rosé', 'Grenache', 'Provence, France', 18, 8, 30.5 / 24]],
  [THEO, ['Pinot Noir', 'Tarnfeather', 2020, 'Red', 'Pinot Noir', 'Central Otago, New Zealand', 44, 9, 52.5 / 24]],
  [ANOUK, ['Chenin Blanc', 'Kloofwinden', 2022, 'White', 'Chenin Blanc', 'Stellenbosch, South Africa', 21, 8.25, 76.5 / 24]],
  [MAREN, ['Riesling Kabinett', 'Weingut Falkentritt', 2022, 'White', 'Riesling', 'Mosel, Germany', 26, 8.75, 100.5 / 24]],
  [THEO, ['Brut Champagne', 'Maison Aubrelle', null, 'Sparkling', 'Champagne Blend', 'Champagne, France', 58, 9, 124.5 / 24]],
]

/**
 * Maren's older wines, under the feed: with them she is ahead of the person on
 * the passport's "Among friends" card, so no shot says the person leads anyone.
 * name, producer, vintage, type, grape, region, then where she drank it.
 */
const MAREN_EARLIER = [
  ['Grenache', 'Pellharrow', 2020, 'Red', 'Grenache', 'Paso Robles, California', 'Lantern & Quill, San Francisco, California'],
  ['Cinsault', 'Kloofwinden', 2021, 'Red', 'Cinsault', 'Stellenbosch, South Africa', 'Trattoria Ombrevia, Chicago, Illinois'],
  ['Godello', 'Adega Mareluz', 2022, 'White', 'Godello', 'Valdeorras, Spain'],
  ['Loureiro', 'Adega Mareluz', 2023, 'White', 'Loureiro', 'Vinho Verde, Portugal'],
  ['Bonarda', 'Bodegas Arrumero', 2021, 'Red', 'Bonarda', 'Mendoza, Argentina'],
  ['Semillon', 'Bindarrow Creek', 2020, 'White', 'Semillon', 'Hunter Valley, Australia'],
  ['Syrah', 'Tarnfeather', 2020, 'Red', 'Syrah', "Hawke's Bay, New Zealand"],
  ['Frappato', 'Contrada Fiammula', 2022, 'Red', 'Frappato', 'Sicily, Italy'],
  // As many Italian reds as the person, or the card says the person leads on those.
  ['Perricone', 'Contrada Fiammula', 2021, 'Red', 'Perricone', 'Sicily, Italy'],
  ["Nero d'Avola", 'Contrada Fiammula', 2021, 'Red', "Nero d'Avola", 'Sicily, Italy'],
  ['Cannonau', 'Podere Valtorrina', 2021, 'Red', 'Grenache', 'Sardinia, Italy'],
  ['Morellino', 'Podere Valtorrina', 2022, 'Red', 'Sangiovese', 'Maremma, Tuscany, Italy'],
  ['Grillo', 'Contrada Fiammula', 2023, 'White', 'Grillo', 'Sicily, Italy'],
  ['Picpoul', 'Bastide Cigalune', 2023, 'White', 'Picpoul', 'Languedoc, France'],
  ['Silvaner', 'Weingut Falkentritt', 2022, 'White', 'Silvaner', 'Franken, Germany'],
  ['Blanc de Blancs', 'Maison Aubrelle', null, 'Sparkling', 'Chardonnay', 'Champagne, France'],
  ['Zinfandel', 'Pellharrow', 2019, 'Red', 'Zinfandel', 'Lodi, California'],
  ['Pinotage', 'Kloofwinden', 2020, 'Red', 'Pinotage', 'Swartland, South Africa'],
  ['Mencía', 'Adega Mareluz', 2021, 'Red', 'Mencía', 'Bierzo, Spain'],
  ['Pinot Gris', 'Tarnfeather', 2022, 'White', 'Pinot Gris', 'Marlborough, New Zealand'],
]

/** Saved from the friends' posts, so the feed shows one as "Saved". */
const WISHLIST = [
  ['Cabernet Sauvignon', 'Pellharrow', 2019, 'Red', 'Cabernet Sauvignon', 'Napa Valley, California', 72, 0, 0.1, { status: 'wishlist', tried_on: null }],
  ['Pinot Noir', 'Tarnfeather', 2020, 'Red', 'Pinot Noir', 'Central Otago, New Zealand', 44, 0, 2, { status: 'wishlist', tried_on: null }],
]

/** The wine list that was "photographed", in the shape scan-menu returns: these five fields and nothing else. */
export const MENU = [
  { vintage: '2023', winery: 'Clos Vernadelle', name: 'Sancerre', price: '$52', description: 'Sauvignon Blanc, Loire' },
  { vintage: '2022', winery: 'Domaine Quillaudre', name: 'Chablis', price: '$66', description: 'Chardonnay, Burgundy' },
  { vintage: 'NV', winery: 'Alderquill', name: 'Pinot Noir', price: '$64', description: 'Sonoma Coast' },
  { vintage: '2020', winery: 'Cascina Belfiorita', name: 'Barbaresco', price: '$88', description: 'Nebbiolo, Piedmont' },
  { vintage: '2021', winery: 'Finca Olvarenda', name: 'Malbec', price: '$48', description: 'Mendoza' },
  { vintage: '2020', winery: 'Quinta do Sarilhal', name: 'Douro Reserva', price: '$58', description: 'Touriga Nacional, Douro' },
]
/** One scan is counted as used. SCANS_LEFT is what the Pro account's wine list scan answers with: one of the month's 30 gone. */
const SCANS_USED = 1
export const SCANS_LEFT = 29

/** [reactor, index in FRIEND_WINES, reaction]. No 'cheers': its glasses stay the app's small unused button, not something a friend did (4+ rule for store images). */
const REACTIONS = [
  [THEO.id, 0, 'fire'], [ANOUK.id, 0, 'fire'], [USER_ID, 0, 'fire'], [MAREN.id, 1, 'nice'],
  [MAREN.id, 2, 'nice'], [THEO.id, 2, 'fire'], [ANOUK.id, 4, 'nice'], [USER_ID, 4, 'nice'],
]

const wineId = (kind, n) => `${String(kind).repeat(8)}-0000-4000-8000-${String(n + 1).padStart(12, '0')}`

function wineRow(kind, n, userId, [name, winery, vintage, type, varietal, region, price, score, daysAgo, extra = {}]) {
  const at = NOW - daysAgo * DAY
  return {
    id: wineId(kind, n), user_id: userId, name, winery, vintage, type, varietal, region,
    price, glass_price: null, bottle_price: price, rating: score, rating_enjoyment: score, rating_value: null, rating_buy_again: null, rating_scale: 10,
    notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [], purchased_at: '',
    tried_on: new Date(at).toISOString().slice(0, 10), pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status: 'tried', added_at: at,
    ...extra,
  }
}

// The email doesn't start with just the name, or the app asks the person to choose one (`namePrompt.ts`).
const profileRow = (id, name) => ({
  id, display_name: name, email: `${name.toLowerCase()}.sample@example.com`, avatar_url: null, is_pro: false, pro_until: null, bonus_pro_days: 0,
  ranking_preference: 'balanced', referral_code: 'ELLIS514', referral_status: null, qualified_referral_count: 0, bonus_menu_scans: 0, taste_prior: null,
})

/** The ids a filter such as `eq.<id>` or `in.(<id>,<id>)` asks for. */
const wanted = (request, column) => (request.url.searchParams.get(column) ?? '').match(/[0-9a-f-]{36}/g) ?? []
const answer = (rows) => ({ status: 200, headers: { 'content-range': `*/${rows.length}` }, body: rows })

/** Answers for the harness's `routes` option. `set` is a store size, for what BY_SET changes there. */
export function routes(set, { pro = false } = {}) {
  const wines = [
    ...CELLAR.map((wine, n) => ({ ...wineRow(5, n, USER_ID, wine), ...BY_SET[set]?.[wine[0]] })),
    ...WISHLIST.map((wine, n) => wineRow(4, n, USER_ID, wine)),
    ...FRIEND_WINES.map(([friend, wine], n) => wineRow(6, n, friend.id, wine)),
    ...MAREN_EARLIER.map(([name, winery, vintage, type, grape, region, place = ''], n) =>
      wineRow(3, n, MAREN.id, [name, winery, vintage, type, grape, region, 24, 8, 20 + n * 6, { purchased_at: place }])),
  ].sort((a, b) => b.added_at - a.added_at)
  const profiles = [{ ...profileRow(USER_ID, INVENTED.people[0]), is_pro: pro }, ...FRIENDS.map(({ id, name }) => profileRow(id, name))]
  const since = new Date(NOW - 150 * DAY).toISOString()
  const reactions = REACTIONS.map(([reactor, n, type], i) => ({
    id: wineId(8, i), reactor_id: reactor, target_user_id: FRIEND_WINES[n][0].id, target_wine_id: wineId(6, n), event_type: 'logged', reaction_type: type, created_at: since,
  }))
  return {
    'GET /rest/v1/wines': (request) => answer(wines.filter((wine) => wanted(request, 'user_id').includes(wine.user_id))),
    'GET /rest/v1/profiles': (request) => answer(profiles.filter((profile) => wanted(request, 'id').includes(profile.id))),
    // Friends' names come from here since 20261226; the profiles table now answers only for your own row.
    'POST /rest/v1/rpc/friend_profiles': ({ body }) => answer(profiles.filter((profile) => body.ids.includes(profile.id)).map(({ id, display_name, avatar_url, taste_prior }) => ({ id, display_name, avatar_url, taste_prior }))),
    'GET /rest/v1/friendships': () => answer(FRIENDS.map(({ id }, n) => ({ id: wineId(7, n), requester_id: id, addressee_id: USER_ID, status: 'accepted', created_at: since }))),
    'GET /rest/v1/activity_reactions': (request) => answer(reactions.filter((row) => wanted(request, 'target_wine_id').includes(row.target_wine_id))),
    'GET /rest/v1/user_journey_completions': (request) => answer(wanted(request, 'user_id').includes(USER_ID) ? COMPLETED_REGIONS.map((id) => ({ user_id: USER_ID, journey_id: id })) : []),
    'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, headers: { 'content-range': `*/${SCANS_USED}` }, body: '' }),
    'POST /functions/v1/scan-menu': { wines: MENU, remaining: SCANS_LEFT },
  }
}
