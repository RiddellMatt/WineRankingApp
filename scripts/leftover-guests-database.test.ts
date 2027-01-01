import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cleanGuestPhotos } from '../supabase/functions/_shared/guestPhotoCleanup.ts'
import { deleteLeftoverGuests, deletesLeftoverGuests, leftoverCounts } from '../supabase/functions/_shared/leftoverGuests.ts'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #1030: a guest account is deleted 30 days after all its wines were brought
 * into another account, and never while it may hold the only copy of anything.
 *
 * A real Postgres (PGlite, in memory) with every migration, and the real code of
 * the daily job, with a storage API and an account API that work on that database.
 * The auth and storage schemas are stand-ins, and there is one connection.
 */

const MIGRATION = '20270114_leftover_guests.sql'
const SQL = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
const GUEST = id(1)
const ACCOUNT = id(2)
const STRANGER = id(3)
const GUEST_2 = id(4)
const HOST = 'https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/wine-photos'
const file = (owner: string, wine: number, photo: number) => `${owner}/${id(wine)}/${id(photo)}.jpg`
const at = (path: string) => `${HOST}/${path}`

const db = await PGlite.create()
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
test.after(() => db.close())

async function as<T>(who: string | null, run: () => Promise<T>, role = 'authenticated'): Promise<T> {
  await db.exec(`select set_config('request.jwt.claims', '${who ? JSON.stringify({ sub: who }) : ''}', false); set role ${role};`)
  try {
    return await run()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`)
  }
}
const one = async <T>(sql: string, params: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0] as T
const ask = (guest: string) => as(guest, () => one<string>('select public.request_guest_move_ticket($1)', [guest]))
const handIn = (account: string, ticket: string) => as(account, () => one<boolean>('select public.hand_in_guest_move($1, $2)', [account, ticket]))
const finish = (account: string, ticket: string) => as(account, () => one<boolean>('select public.finish_guest_move($1, $2)', [account, ticket]))

async function person(who: string, guest: boolean) {
  await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [who, guest ? null : `${who}@example.com`, guest])
  await db.query(`insert into auth.sessions (user_id, created_at, refreshed_at) values ($1, now() - interval '50 days', now() at time zone 'UTC' - interval '45 days')`, [who])
}
interface Bottle { name?: string; winery?: string; vintage?: number | null; rating?: number; status?: string; added?: number; notes?: string; photos?: string[]; created?: string }
const wine = (owner: string, n: number, { name = 'Barolo', winery = 'Vietti', vintage = 2019, rating = 8, status = 'tried', added = 1000, notes = '', photos = [], created }: Bottle = {}) =>
  db.query(
    `insert into public.wines (id, user_id, name, winery, vintage, type, rating, rating_enjoyment, status, added_at, notes, photo_urls, created_at, updated_at) values ($1, $2, $3, $4, $5, 'Red', $6, $6, $7, $8, $9, $10, now() - $11::interval, now() - $11::interval)`,
    // A guest's wines are older than the hand-in, and an account's rows are made now, after the ticket.
    [id(n), owner, name, winery, vintage, rating, status, added, notes, photos.map(at), created ?? (owner === ACCOUNT || owner === STRANGER ? '0 days' : '60 days')],
  )
/** A change that was there before the hand-in: the database doesn't note it as one made since. */
async function earlier(sql: string, params: unknown[] = []) {
  await db.exec('set session_replication_role = replica')
  try {
    await db.query(sql, params)
  } finally {
    await db.exec('set session_replication_role = origin')
  }
}
const stored = (path: string, bucket = 'wine-photos', age = '60 days') =>
  db.query(`insert into storage.objects (bucket_id, name, created_at, updated_at) values ($1, $2, now() - $3::interval, now() - $3::interval)`, [bucket, path, age])
const files = async () => (await db.query<{ path: string }>(`select bucket_id || '/' || name as path from storage.objects order by 1`)).rows.map((row) => row.path)
const exists = (who: string) => one<boolean>('select exists (select 1 from auth.users where id = $1)', [who])
const age = (days: number) => db.query(`update private.guest_photo_moves set created_at = now() - make_interval(days => $1), handed_in_at = now() - make_interval(days => $1), copied_at = now() - make_interval(days => $1) where account_id is not null`, [days])

/** Runs before the server answers, and may throw or answer itself. */
let before: (what: string) => unknown
const done: string[] = []
const admin = {
  rpc: async (name: string, args: Record<string, unknown>) => {
    try {
      await before(`${name} ${args.for_guest ?? ''}`.trim())
      const call = name === 'leftover_guests' ? ['select public.leftover_guests($1, $2)', [args.for_guest, args.most]] : ['select public.guest_photo_cleanup($1, $2)', [args.for_account, args.max_files]]
      return { data: await as(null, () => one(call[0] as string, call[1] as unknown[]), 'service_role'), error: null }
    } catch (error) {
      return { data: null, error }
    }
  },
  storage: {
    from: (bucket: string) => ({
      list: async (folder: string, { limit }: { limit: number }) => {
        const { rows } = await db.query<{ name: string; id: string | null }>(
          `select split_part(substr(name, length($2) + 2), '/', 1) as name, case when bool_or(substr(name, length($2) + 2) like '%/%') then null else min(id::text) end as id
           from storage.objects where bucket_id = $1 and name like $2 || '/%' group by 1 order by 1 limit $3`, [bucket, folder, limit])
        return { data: rows, error: null }
      },
      remove: async (paths: string[]) => {
        try {
          await before(`remove ${bucket}`)
        } catch (error) {
          return { data: null, error }
        }
        done.push(`files ${bucket}`)
        const { rows } = await db.query('delete from storage.objects where bucket_id = $1 and name = any ($2) returning name', [bucket, paths])
        return { data: rows, error: null }
      },
    }),
  },
  auth: {
    admin: {
      deleteUser: async (who: string) => {
        try {
          await before('account')
        } catch (error) {
          return { data: null, error }
        }
        done.push('account')
        await db.query('delete from auth.users where id = $1', [who])
        return { data: null, error: null }
      },
    },
  },
}
const run = (live = true) => deleteLeftoverGuests(admin as never, live)
const clean = () => cleanGuestPhotos(admin as never, 10)
const NOTHING = { dryRun: false, due: 0, deleted: 0, kept: {}, failed: {} }
const DELETED = { ...NOTHING, due: 1, deleted: 1 }
const KEPT = (why: string) => ({ ...NOTHING, kept: { [why]: 1 } })

const P1 = file(GUEST, 11, 21)
const OWN1 = file(ACCOUNT, 111, 21)
/** What the guest has: a wine with a photo, a rated one with a note, one on the wishlist. */
const PHOTO: Bottle = { name: 'Barolo', added: 1000 }
const NOTED: Bottle = { name: 'Chinon', winery: 'Baudry', vintage: null, rating: 9, added: 2000, notes: ' Cherry, and smoke\n' }
const WISHED: Bottle = { name: 'Sancerre', winery: 'Vacheron', vintage: 2022, rating: 0, status: 'wishlist', added: 3000 }

/** A guest whose three wines were all brought into the account 31 days ago: nothing stands in the way. */
async function moved(days = 31) {
  before = () => undefined
  done.length = 0
  await db.exec('delete from auth.users; delete from storage.objects; delete from private.guest_photo_moves;')
  await person(GUEST, true)
  await person(ACCOUNT, false)
  await person(STRANGER, false)
  await stored(P1)
  await stored(`${GUEST}/old.jpg`, 'avatars')
  await stored(`${GUEST}/scan.jpg`, 'ai-scan-uploads')
  await stored(`${GUEST}/card.png`, 'share-cards')
  await stored(OWN1)
  await stored(file(STRANGER, 51, 61))
  await wine(GUEST, 11, { ...PHOTO, photos: [P1] })
  await wine(GUEST, 12, NOTED)
  await wine(GUEST, 13, WISHED)
  // Theirs from before.
  await wine(ACCOUNT, 120, { name: 'Rioja', added: 5, created: '90 days' })
  // The ticket first, then the account's rows, as in the app.
  const ticket = await ask(GUEST)
  await wine(ACCOUNT, 111, { ...PHOTO, photos: [OWN1] })
  await wine(ACCOUNT, 112, NOTED)
  await wine(ACCOUNT, 113, WISHED)
  assert.equal(await handIn(ACCOUNT, ticket), true)
  assert.equal(await finish(ACCOUNT, ticket), true)
  await age(days)
  return ticket
}
const snapshot = () => one<string>(`select jsonb_build_array(
  (select jsonb_agg(to_jsonb(u) order by u.id) from auth.users u), (select jsonb_agg(to_jsonb(w) order by w.id) from public.wines w),
  (select jsonb_agg(to_jsonb(o) order by o.id) from storage.objects o))::text`)

test('30 days on, with every wine in the account, the guest goes: files in all four buckets, then the account, and nothing of anyone else’s', async () => {
  await moved()
  const others = () => one<string>(`select jsonb_agg(to_jsonb(w) order by w.id)::text from public.wines w where user_id <> $1`, [GUEST])
  const theirs = await others()
  assert.deepEqual(await run(), DELETED)
  assert.equal(await exists(GUEST), false)
  assert.deepEqual(done, ['files avatars', 'files wine-photos', 'files ai-scan-uploads', 'files share-cards', 'account'])
  assert.deepEqual(await files(), [OWN1, file(STRANGER, 51, 61)].map((path) => `wine-photos/${path}`))
  assert.equal(await one('select count(*)::int from public.wines where user_id = $1', [GUEST]), 0)
  assert.equal(await others(), theirs)
  assert.equal(await exists(ACCOUNT) && await exists(STRANGER), true)
  // A second run has nothing to do.
  const after = await snapshot()
  done.length = 0
  assert.deepEqual(await run(), NOTHING)
  assert.deepEqual(done, [])
  assert.equal(await snapshot(), after)
})

test('a guest without photos goes too, and so does one whose wines all had been removed', async () => {
  await moved()
  await earlier(`update public.wines set photo_urls = '{}' where user_id in ($1, $2)`, [GUEST, ACCOUNT])
  assert.deepEqual(await run(), DELETED)
  await moved()
  await db.query('delete from public.wines where user_id = $1', [GUEST])
  assert.deepEqual(await run(), DELETED)
})

test('a dry run is what happens unless the setting is exactly "on": it counts, and deletes nothing', async () => {
  for (const setting of [undefined, '', ' ', 'ON', 'On', ' on', 'on ', 'true', '1', 'yes', 'off', 'onn']) assert.equal(deletesLeftoverGuests(setting), false, String(setting))
  assert.equal(deletesLeftoverGuests('on'), true)
  await moved()
  const all = await snapshot()
  assert.deepEqual(await run(false), { ...NOTHING, dryRun: true, due: 1 })
  assert.deepEqual(await deleteLeftoverGuests(admin as never, undefined as never), { ...NOTHING, dryRun: true, due: 1 })
  assert.equal(await snapshot(), all)
  assert.deepEqual(done, [])
  // Nothing was used up: once it is on, the same guest goes.
  assert.deepEqual(await run(), DELETED)
})

/**
 * Each case: why the guest is kept, what happened, and the lines of the migration
 * that hold the rule, with what stands there without it. Every case is tried twice:
 * with the rule the guest stays, and without it, it would be deleted. So no case
 * passes because of another rule.
 */
const cut = (from: string, to: string): [string, string] => [from, to]
const rule = (why: string) => cut(`return '${why}';`, 'null;')
const CHANGED = cut('    or exists (select 1 from public.wines w where w.user_id = guest and greatest(w.created_at, w.updated_at) > move.handed_in_at)\n', '')
const WINE_RULES: Record<string, [string, string]> = {
  name: cut('      and w.name = g.name\n', ''),
  winery: cut('      and w.winery = g.winery\n', ''),
  vintage: cut('      and coalesce(w.vintage, -1) = coalesce(g.vintage, -1)\n', ''),
  status: cut('      and w.status = g.status\n', ''),
  added: cut('      and w.added_at = g.added_at\n', ''),
  since: cut('      and w.created_at >= move.created_at\n', ''),
  sinceChange: cut('      and w.created_at >= greatest(g.created_at, g.updated_at)\n', ''),
  score: cut('coalesce(w.rating_enjoyment, w.rating) = coalesce(g.rating_enjoyment, g.rating)\n', 'true\n'),
  value: cut('coalesce(w.rating_value, 0) = coalesce(g.rating_value, 0)', 'true'),
  again: cut('coalesce(w.rating_buy_again, 0) = coalesce(g.rating_buy_again, 0)', 'true'),
  price: cut('round(coalesce(w.price, 0), 2) = round(coalesce(g.price, 0), 2)', 'true'),
  glass: cut('coalesce(w.glass_price, 0) = coalesce(g.glass_price, 0)', 'true'),
  triedOn: cut('w.tried_on is not distinct from g.tried_on', 'true'),
  pours: cut('w.pours = g.pours', 'true'),
  rated: cut('      and (not coalesce(g.rating_enjoyment, g.rating) > 0 or coalesce(w.rating_enjoyment, w.rating) > 0)\n', ''),
  note: cut("      and (btrim(g.notes, blank) = '' or strpos(w.notes, btrim(g.notes, blank)) > 0)\n", ''),
  once: cut('    where fit.id <> all (taken)\n', ''),
  photos: cut('      ) as copied\n', '      ) or true as copied\n'),
  shown: cut(/ {8}where not exists \(\n {12}select 1 from unnest\(w\.photo_urls\)[\s\S]*?\n {10}\)\n {10}or not exists/.exec(SQL)![0], '        where not exists'),
  stored: cut(/ {10}or not exists \(\n {12}select 1 from storage\.objects o[\s\S]*?\n {10}\)\n/.exec(SQL)![0], ''),
  missing: cut("return case when brought.fits is null and brought.without_photos then 'photo_missing' else 'wine_missing' end;", 'null;'),
}
const change = (sql: string, ...params: unknown[]) => () => db.query(sql, params)
type Keep = [name: string, why: string, rule: [string, string], happens: () => Promise<unknown>]
/** The ticket is 60 days old, the account's row 50, and the move 40. */
async function qaTimes() {
  await age(40)
  await db.query(`update private.guest_photo_moves set created_at = now() - interval '60 days'`)
  await earlier(`update public.wines set created_at = now() - interval '50 days', updated_at = now() - interval '50 days' where id = $1`, [id(112)])
}
const KEEPS: Keep[] = [
  ['the photos were copied 6 days ago', 'too_soon', cut("move.copied_at <= now() - interval '7 days'", 'true'), change(`update private.guest_photo_moves set copied_at = now() - interval '6 days 23 hours'`)],
  ['the account never said its photos are copied', 'too_soon', cut("move.copied_at <= now() - interval '7 days'", 'true'), change('update private.guest_photo_moves set copied_at = null')],
  ['a new sign-in since', 'used', rule('used'), change(`insert into auth.sessions (user_id, created_at) values ($1, now() - interval '1 day')`, GUEST)],
  ['a renewed sign-in since', 'used', rule('used'), change(`update auth.sessions set refreshed_at = now() at time zone 'UTC' - interval '30 days' where user_id = $1`, GUEST)],
  ['a new photo since', 'used', rule('used'), () => stored(file(GUEST, 14, 24), 'wine-photos', '2 days')],
  ['Pro', 'pro', rule('pro'), change('update public.profiles set is_pro = true where id = $1', GUEST)],
  ['Pro until next week', 'pro', rule('pro'), change(`update public.profiles set pro_until = now() + interval '7 days' where id = $1`, GUEST)],
  ['no profile to tell', 'pro', rule('pro'), change('delete from public.profiles where id = $1', GUEST)],
  ['someone reported the guest', 'reported', cut('r.target_user_id in (guest, account)', 'r.target_user_id = account'), change(`insert into public.user_reports (reporter_id, target_user_id, reason) values ($1, $2, 'other')`, STRANGER, GUEST)],
  ['the guest reported someone', 'reported', cut(' or r.reporter_id = guest', ''), change(`insert into public.user_reports (reporter_id, target_user_id, reason) values ($1, $2, 'other')`, GUEST, STRANGER)],
  ['a report is about one of their wines', 'reported', cut('      or r.wine_id in (select w.id from public.wines w where w.user_id = guest)\n', ''), change(`insert into public.user_reports (reporter_id, target_user_id, wine_id, reason) values ($1, $2, $3, 'other')`, STRANGER, GUEST_2, id(11))],
  ['someone reported the account that took the wines', 'reported', cut('r.target_user_id in (guest, account)', 'r.target_user_id = guest'), change(`insert into public.user_reports (reporter_id, target_user_id, reason) values ($1, $2, 'other')`, STRANGER, ACCOUNT)],
  ['someone else’s wine shows a photo of the guest’s', 'photo_needed', rule('photo_needed'), () => wine(STRANGER, 71, { photos: [P1] })],
  ['a wine held back for Pro', 'wine_missing', WINE_RULES.missing, change('delete from public.wines where id = $1', id(112))],
  ['a wine held back for Pro, with the same bottle in the account from before', 'wine_missing', WINE_RULES.added, change('update public.wines set added_at = 7 where id = $1', id(112))],
  ['a wine held back for Pro, with the same one from the same imported file in the account from before', 'wine_missing', WINE_RULES.since, async () => {
    // A dated wine's "added" time comes from the file, so both accounts have the same one.
    await db.query('delete from public.wines where id = $1', [id(112)])
    await wine(ACCOUNT, 112, { ...NOTED, created: '40 days' })
  }],
  // In these two the account's row is newer than the change, so only "used" keeps them.
  ['a wine of theirs changed since: a price', 'used', CHANGED, async () => {
    await as(GUEST, () => db.query('update public.wines set price = 40, tried_on = current_date where id = $1', [id(11)]))
    await db.query('delete from public.wines where id = $1', [id(111)])
    await wine(ACCOUNT, 111, { ...PHOTO, photos: [OWN1] })
    await db.query('update public.wines set price = 40, tried_on = current_date where id = $1', [id(111)])
  }],
  ['a wine added since', 'used', CHANGED, async () => {
    const more: Bottle = { name: 'Fleurie', added: 4000 }
    await as(GUEST, () => wine(GUEST, 14, more))
    await wine(ACCOUNT, 114, more)
  }],
  ['their wine changed after the account’s row was made, under a ticket older than both', 'wine_missing', WINE_RULES.sinceChange, async () => {
    await qaTimes()
    await earlier(`update public.wines set purchased_at = 'Enoteca', updated_at = now() - interval '45 days' where id = $1`, [id(12)])
  }],
  ...([
    ['a score', 'score', 'rating = 6, rating_enjoyment = 6'],
    ['a value score', 'value', 'rating_value = 7'],
    ['a buy-again score', 'again', 'rating_buy_again = 7'],
    ['a price', 'price', 'price = 40'],
    ['a price by the glass', 'glass', 'glass_price = 14'],
    ['a tasting date', 'triedOn', `tried_on = '2026-11-02'`],
    ['a later tasting', 'pours', `pours = '[{"triedOn":"2026-11-02"}]'`],
  ] as const).map(([what, column, set]): Keep => [
    `the account’s row, unchanged since it was added, lacks ${what} of theirs`, 'wine_missing', WINE_RULES[column],
    () => earlier(`update public.wines set ${set} where id = $1`, [id(12)]),
  ]),
  ['the guest is banned', 'banned', rule('banned'), change(`update auth.users set banned_until = now() + interval '30 days' where id = $1`, GUEST)],
  ['the account that took the wines is banned', 'banned', rule('banned'), change(`update auth.users set banned_until = now() + interval '30 days' where id = $1`, ACCOUNT)],
  ['one wine declined, or removed from the account since', 'wine_missing', WINE_RULES.missing, change('delete from public.wines where id = $1', id(113))],
  ['a wine that is someone else’s now', 'wine_missing', cut('      on w.user_id = account\n', '      on true\n'), change('update public.wines set user_id = $1 where id = $2', STRANGER, id(113))],
  ['renamed in the account since', 'wine_missing', WINE_RULES.name, change(`update public.wines set name = 'Barolo Castiglione' where id = $1`, id(111))],
  ['another producer', 'wine_missing', WINE_RULES.winery, change(`update public.wines set winery = '' where id = $1`, id(111))],
  ['another vintage', 'wine_missing', WINE_RULES.vintage, change('update public.wines set vintage = 2020 where id = $1', id(111))],
  ['a vintage where there was none', 'wine_missing', WINE_RULES.vintage, change('update public.wines set vintage = 2020 where id = $1', id(112))],
  ['on the other list', 'wine_missing', WINE_RULES.status, change(`update public.wines set status = 'tried' where id = $1`, id(113))],
  ['the rating isn’t there', 'wine_missing', WINE_RULES.rated, change('update public.wines set rating = 0, rating_enjoyment = 0 where id = $1', id(112))],
  ['the note isn’t there', 'wine_missing', WINE_RULES.note, change(`update public.wines set notes = 'Cherry' where id = $1`, id(112))],
  ['two of the same, and one arrived', 'wine_missing', WINE_RULES.once, () => wine(GUEST, 14, NOTED)],
  ['a photo that wasn’t copied: the wine still has the old address', 'photo_missing', WINE_RULES.photos, async () => {
    await db.query('update public.wines set photo_urls = $1 where id = $2', [[], id(111)])
  }],
  ['a second photo that wasn’t copied', 'photo_missing', WINE_RULES.photos, () => earlier('update public.wines set photo_urls = photo_urls || $1 where id = $2', [[at(file(GUEST, 11, 22))], id(11)])],
  ['the copy’s file is gone', 'photo_missing', WINE_RULES.stored, change('delete from storage.objects where name = $1', OWN1)],
  ['the copy’s file is in another bucket', 'photo_missing', cut("where o.bucket_id = 'wine-photos' and o.name collate \"C\" = own.path", 'where o.name collate "C" = own.path'), change(`update storage.objects set bucket_id = 'avatars' where name = $1`, OWN1)],
  ['the file is there, and the wine doesn’t show it', 'photo_missing', WINE_RULES.shown, change('update public.wines set photo_urls = $1 where id = $2', [at(file(ACCOUNT, 111, 29))], id(111))],
  ['a photo address the app doesn’t write', 'photo_missing', WINE_RULES.photos, () => earlier(`update public.wines set photo_urls = $1 where id = $2`, [[at(`${GUEST}/${id(11)}/ABCDEF00-0000-4000-8000-000000000021.jpg`)], id(11)])],
]

/** The rules with one of them taken out. `part` may stand once only, or the wrong one could go. */
async function without(cuts: [string, string] | [string, string][], check: () => Promise<void>) {
  const body = SQL.slice(SQL.indexOf('create or replace function private.leftover_guest_kept'), SQL.indexOf('-- For the daily clean-scan-uploads.'))
  let less = body
  for (const [part, instead] of (typeof cuts[0] === 'string' ? [cuts] : cuts) as [string, string][]) {
    assert.equal(less.split(part).length, 2, `stands once: ${part}`)
    less = less.replace(part, () => instead)
  }
  await db.exec(less)
  try {
    await check()
  } finally {
    await db.exec(body)
  }
}
for (const [name, why, part, happens] of KEEPS) {
  test(`kept (${why}): ${name}`, async () => {
    const set = async () => {
      await moved()
      await person(GUEST_2, true)
      await happens()
    }
    await set()
    const all = await snapshot()
    assert.deepEqual(await run(), KEPT(why))
    assert.equal(await snapshot(), all)
    assert.deepEqual(done, [], 'no file was touched')
    await without(part, async () => {
      assert.deepEqual(await run(), DELETED, 'only this rule kept them')
    })
  })
}

test('kept (wine_missing): the ticket 60 days old, the account’s row 50, their change of score and price 45, the move 40', async () => {
  await moved()
  await qaTimes()
  await earlier(`update public.wines set rating = 6, rating_enjoyment = 6, price = 40, updated_at = now() - interval '45 days' where id = $1`, [id(12)])
  assert.deepEqual(await run(), KEPT('wine_missing'))
  // Two rules hold this one: either alone is enough.
  const either = [WINE_RULES.sinceChange, WINE_RULES.score, WINE_RULES.price]
  await without(WINE_RULES.sinceChange, async () => assert.deepEqual(await run(), KEPT('wine_missing')))
  await without(either.slice(1), async () => assert.deepEqual(await run(), KEPT('wine_missing')))
  await without(either, async () => assert.deepEqual(await run(), DELETED))
})

test('scores, price and dates that are the same in both let the guest go, and so does a row the person changed afterwards', async () => {
  const set = `set rating_value = 7, rating_buy_again = 6, price = 40.5, glass_price = 14, tried_on = '2026-11-02', pours = '[{"triedOn":"2026-12-01"}]'`
  await moved()
  await earlier(`update public.wines ${set} where id in ($1, $2)`, [id(12), id(112)])
  assert.deepEqual(await run(), DELETED)
  await moved()
  await db.query(`update public.wines ${set} where id = $1`, [id(112)])
  assert.deepEqual(await run(), DELETED)
})

test('kept (too_soon): handed in 29 days ago, in the list and when asked about that guest', async () => {
  await moved()
  await db.query(`update private.guest_photo_moves set handed_in_at = now() - interval '29 days 23 hours'`)
  const asked = () => one('select public.leftover_guests($1)', [GUEST])
  assert.deepEqual(await run(), KEPT('too_soon'))
  assert.deepEqual(await asked(), { due: [], kept: { too_soon: 1 } })
  await without(cut("move.handed_in_at <= now() - interval '30 days'", 'true'), async () => {
    assert.deepEqual(await asked(), { due: [GUEST], kept: {} })
    assert.deepEqual(await run(), KEPT('too_soon'), 'the list has the rule as well')
  })
})

test('kept (received): another guest’s wines came to this one, and that is still open', async () => {
  await moved()
  await person(GUEST_2, true)
  await db.query(`insert into private.guest_photo_moves (guest_id, ticket_hash, expires_at, account_id, handed_in_at) values ($1, 'x', now(), $2, now())`, [GUEST_2, GUEST])
  assert.deepEqual(await run(), { ...NOTHING, kept: { received: 1, too_soon: 1 } })
  await without(rule('received'), async () => assert.deepEqual(await run(), { ...DELETED, kept: { too_soon: 1 } }))
})

test('kept (no_account): the account that took the wines is gone', async () => {
  await moved()
  await db.query('delete from auth.users where id = $1', [ACCOUNT])
  assert.deepEqual(await run(), KEPT('no_account'))
  await without(rule('no_account'), async () => assert.deepEqual(await run(), KEPT('wine_missing'), 'its wines went with it, so that rule holds too'))
  // A guest with nothing at all is the one case only this rule keeps.
  await db.query('delete from public.wines where user_id = $1', [GUEST])
  assert.deepEqual(await run(), KEPT('no_account'))
  await without(rule('no_account'), async () => assert.deepEqual(await run(), DELETED))
})

test('kept (saved): a real account is never deleted, whichever of its two rules is there', async () => {
  await moved()
  await db.query('update auth.users set is_anonymous = false where id = $1', [GUEST])
  assert.deepEqual(await run(), KEPT('saved'))
  await without(rule('saved'), async () => assert.deepEqual(await run(), KEPT('used')))
  await without(rule('used'), async () => assert.deepEqual(await run(), KEPT('saved')))
})

test('no record, or a ticket that was never handed in: never looked at', async () => {
  await moved()
  await db.exec('delete from private.guest_photo_moves')
  assert.deepEqual(await run(), NOTHING)
  await ask(GUEST)
  await db.exec(`update private.guest_photo_moves set created_at = now() - interval '80 days', copied_at = now() - interval '80 days'`)
  assert.deepEqual(await run(), NOTHING)
  assert.equal(await exists(GUEST), true)
})

test('something that fails while a guest is checked keeps that one only', async () => {
  await moved()
  await second()
  await db.exec('alter function private.guest_left_behind(uuid, timestamptz) rename to guest_left_behind_;')
  await db.exec(`create function private.guest_left_behind(guest uuid, since timestamptz) returns boolean language plpgsql as $$
    begin if guest = '${GUEST}' then raise exception 'broken'; end if; return true; end $$`)
  try {
    assert.deepEqual(await run(), { ...DELETED, kept: { unreadable: 1 } })
  } finally {
    await db.exec('drop function private.guest_left_behind(uuid, timestamptz); alter function private.guest_left_behind_(uuid, timestamptz) rename to guest_left_behind;')
  }
  assert.deepEqual([await exists(GUEST), await exists(GUEST_2)], [true, false])
})

test('what may differ: the note grew, the wine was rated again, more photos, two of the same that both arrived', async () => {
  await moved()
  await db.query(`update public.wines set notes = 'Day one: Cherry, and smoke. Day two: better', rating = 3, rating_enjoyment = 3 where id = $1`, [id(112)])
  await db.query('update public.wines set photo_urls = $1 || photo_urls where id = $2', [[at(file(ACCOUNT, 111, 29))], id(111)])
  await wine(GUEST, 14, { ...NOTED, notes: '' })
  await wine(GUEST, 15, { ...NOTED, notes: 'Cherry' })
  await wine(ACCOUNT, 114, { ...NOTED, notes: 'Cherry pie' })
  await wine(ACCOUNT, 115, { ...NOTED, notes: '' })
  assert.deepEqual(await run(), DELETED)
})

/** Another guest whose one wine went to the account as well. */
async function second(n = 4, days = 40) {
  const guest = id(n)
  await db.query('update public.profiles set is_pro = true where id = $1', [ACCOUNT])
  await person(guest, true)
  await wine(guest, 1000 + n, { name: `Other ${n}`, added: 9000 + n })
  const ticket = await ask(guest)
  await wine(ACCOUNT, 2000 + n, { name: `Other ${n}`, added: 9000 + n })
  await handIn(ACCOUNT, ticket)
  await finish(ACCOUNT, ticket)
  await db.query(`update private.guest_photo_moves set created_at = now() - make_interval(days => $2), handed_in_at = now() - make_interval(days => $2), copied_at = now() - make_interval(days => $2) where guest_id = $1`, [guest, days])
}

test('two guests with the same bottle: one of theirs in the account doesn’t stand for both', async () => {
  await moved()
  await second()
  await wine(GUEST_2, 1100, { ...NOTED, added: 2001 })
  assert.deepEqual(await run(), { ...DELETED, kept: { wine_missing: 1 } })
  assert.deepEqual([await exists(GUEST), await exists(GUEST_2)], [false, true])
})

test('from guest to guest to account: both go, the second first while its wine still shows the first one’s photo', async () => {
  await moved()
  await person(GUEST_2, true)
  await wine(GUEST_2, 81, { ...PHOTO, photos: [P1] })
  const ticket = await ask(GUEST_2)
  // The account's own row for the second guest's wine, made after its ticket.
  await stored(file(ACCOUNT, 181, 21))
  await wine(ACCOUNT, 181, { ...PHOTO, photos: [file(ACCOUNT, 181, 21)] })
  await handIn(ACCOUNT, ticket)
  await finish(ACCOUNT, ticket)
  await age(31)
  assert.deepEqual(await run(), { ...DELETED, kept: { photo_needed: 1 } })
  assert.deepEqual([await exists(GUEST), await exists(GUEST_2)], [true, false])
  assert.deepEqual(await run(), DELETED)
  assert.deepEqual([await exists(GUEST), await exists(ACCOUNT)], [false, true])
})

for (const bucket of ['avatars', 'wine-photos', 'ai-scan-uploads', 'share-cards']) {
  test(`files that can’t be removed from ${bucket} leave the account, and the next day it goes`, async () => {
    await moved()
    before = (what) => {
      if (what === `remove ${bucket}`) throw new Error(`storage down for ${P1}`)
    }
    const failed = await run()
    assert.deepEqual(failed, { ...NOTHING, due: 1, failed: { files: 1 } })
    assert.deepEqual(leftoverCounts(failed!), { dry_run: false, due: 1, deleted: 0, failed_files: 1 })
    assert.ok(!done.includes('account'))
    assert.equal(await one('select count(*)::int from public.wines where user_id = $1', [GUEST]), 3)
    before = () => undefined
    assert.deepEqual(await run(), DELETED)
    assert.equal(await exists(GUEST), false)
  })
}

test('an account that can’t be deleted is tried again the next day, with every check', async () => {
  await moved()
  before = (what) => {
    if (what === 'account') throw new Error('down')
  }
  assert.deepEqual(await run(), { ...NOTHING, due: 1, failed: { account: 1 } })
  before = () => undefined
  await db.query('delete from public.wines where id = $1', [id(112)])
  assert.deepEqual(await run(), KEPT('wine_missing'), 'removed from the account meanwhile')
  await wine(ACCOUNT, 112, NOTED)
  assert.deepEqual(await run(), DELETED)
})

test('asked again right before the files go and right before the account goes', async () => {
  for (const [time, touched] of [[1, false], [2, true]] as const) {
    await moved()
    let asked = 0
    before = async (what) => {
      if (what === `leftover_guests ${GUEST}` && ++asked === time) await db.query(`insert into auth.sessions (user_id) values ($1)`, [GUEST])
    }
    assert.deepEqual(await run(), { ...NOTHING, due: 1, kept: { used: 1 } })
    assert.equal(done.length > 0, touched)
    assert.ok(!done.includes('account'))
    assert.equal(await exists(GUEST), true)
  }
  // No answer then is a no.
  await moved()
  before = (what) => {
    if (what === `leftover_guests ${GUEST}`) throw new Error('down')
  }
  assert.deepEqual(await run(), { ...NOTHING, due: 1, failed: { check: 1 } })
  assert.deepEqual(done, [])
})

test('at most 20 a run, and ones that fail hold up nobody else', async () => {
  await moved()
  for (let n = 300; n < 325; n++) await second(n)
  const left = () => one<number>('select count(*)::int from auth.users where is_anonymous')
  assert.equal(await left(), 26)
  before = (what) => {
    if (what === 'account') throw new Error('down')
  }
  assert.deepEqual(await run(), { ...NOTHING, due: 20, failed: { account: 20 } })
  before = () => undefined
  const tried = new Set((await db.query<{ guest_id: string }>('select guest_id from private.guest_photo_moves where deletion_checked_at is not null')).rows.map((row) => row.guest_id))
  assert.equal(tried.size, 20)
  assert.deepEqual(await run(), { ...NOTHING, due: 20, deleted: 20 })
  assert.equal(await left(), 6)
  const rest = (await db.query<{ id: string }>('select id from auth.users where is_anonymous')).rows
  assert.ok(rest.every((row) => tried.has(row.id)), 'the ones not tried yet went first')
  // One fails, the others go.
  let calls = 0
  before = (what) => {
    if (what === 'account' && ++calls === 1) throw new Error('down')
  }
  assert.deepEqual(await run(), { ...NOTHING, due: 6, deleted: 5, failed: { account: 1 } })
})

test('the daily photo clean-up keeps the record once the photos are gone, and the guest goes on day 30', async () => {
  await moved(10)
  assert.equal((await clean()).removed, 1)
  assert.equal((await clean()).removed, 0)
  assert.equal(await one('select count(*)::int from private.guest_photo_moves where emptied_at is not null'), 1)
  assert.deepEqual(await run(), KEPT('too_soon'))
  await age(31)
  assert.deepEqual(await clean(), { removed: 0, kept: 0, errors: [] })
  assert.deepEqual(await run(), DELETED)
  assert.equal(await one('select count(*)::int from private.guest_photo_moves'), 0)
})

test('a guest used after their photos went is forgotten by the clean-up for good', async () => {
  await moved(10)
  await clean()
  await clean()
  await db.query(`insert into auth.sessions (user_id) values ($1)`, [GUEST])
  await db.exec(`update private.guest_photo_moves set checked_at = checked_at - interval '1 day'`)
  assert.equal((await clean()).kept, 1)
  await db.query('delete from auth.sessions')
  await age(31)
  assert.deepEqual(await run(), NOTHING)
  assert.equal(await exists(GUEST), true)
})

test('records without photos left don’t keep the clean-up busy', async () => {
  await moved(10)
  for (let n = 300; n < 360; n++) await second(n, 10)
  await clean()
  let calls = 0
  before = () => void calls++
  await clean()
  assert.equal(calls, 1)
})

test('the record of a move goes once the account and the photos are gone, and the guest stays', async () => {
  await moved(10)
  const records = () => one<number>('select count(*)::int from private.guest_photo_moves where account_id = $1', [ACCOUNT])
  await db.query('delete from auth.users where id = $1', [ACCOUNT])
  // The first run lists the guest's photos, and the record stays while one is there.
  assert.equal((await clean()).removed, 1)
  await db.exec(`update private.guest_photo_moves set checked_at = checked_at - interval '1 day'`)
  await clean()
  assert.equal(await records(), 0)
  await age(31)
  assert.deepEqual(await run(), NOTHING)
  assert.equal(await exists(GUEST), true)
})

test('a record of a guest whose photos went earlier goes too when the account is deleted', async () => {
  await moved(10)
  await clean()
  await clean()
  assert.equal(await one('select count(*)::int from private.guest_photo_moves where emptied_at is not null'), 1)
  await db.query('delete from auth.users where id = $1', [ACCOUNT])
  await db.exec(`update private.guest_photo_moves set checked_at = checked_at - interval '1 day'`)
  await clean()
  assert.equal(await one('select count(*)::int from private.guest_photo_moves'), 0)
  assert.equal(await exists(GUEST), true)
})

for (const [who, banned] of [['the guest', GUEST], ['the account that took the wines', ACCOUNT]]) {
  test(`no photo is cleaned up while ${who} is banned`, async () => {
    await moved(10)
    const all = await files()
    await db.query(`update auth.users set banned_until = now() + interval '30 days' where id = $1`, [banned])
    assert.equal((await clean()).removed, 0)
    assert.deepEqual(await files(), all)
    // Once the ban is over, as before.
    await db.query(`update auth.users set banned_until = now() - interval '1 minute' where id = $1`, [banned])
    assert.equal((await clean()).removed, 1)
  })
}

test('the app can’t set or backdate when a wine was added, and every change of one is noted', async () => {
  await moved()
  const times = () => one<string>(`select concat_ws(' ', (created_at > now() - interval '1 minute')::text, (updated_at > now() - interval '1 minute')::text) from public.wines where id = $1`, [id(70)])
  const old = `now() - interval '90 days'`
  await as(GUEST, () => db.query(`insert into public.wines (id, user_id, name, type, rating, added_at, created_at, updated_at) values ($1, $2, 'Gamay', 'Red', 7, 1, ${old}, ${old})`, [id(70), GUEST]))
  assert.equal(await times(), 'true true')
  await earlier(`update public.wines set created_at = ${old}, updated_at = ${old} where id = $1`, [id(70)])
  // The save the app makes: an upsert, which leaves both columns out.
  await as(GUEST, () => db.query(`insert into public.wines (id, user_id, name, type, rating, added_at) values ($1, $2, 'Gamay', 'Red', 7, 1) on conflict (id) do update set name = excluded.name`, [id(70), GUEST]))
  assert.equal(await times(), 'false true')
  await earlier(`update public.wines set updated_at = ${old} where id = $1`, [id(70)])
  await as(GUEST, () => db.query(`update public.wines set created_at = now(), updated_at = ${old} where id = $1`, [id(70)]))
  assert.equal(await times(), 'false true')
})

test('the links a guest shared stop with the account', async () => {
  await moved()
  await db.query(`insert into public.wine_shares (id, user_id, wine_name, score_label, image_path) values ($1, $2, 'Barolo', '8', $3)`, [id(900), GUEST, `${GUEST}/card.png`])
  await db.query(`insert into public.top_list_shares (id, user_id, title, items) values ($1, $2, 'Top', '[{"name":"Barolo"}]')`, [id(901), GUEST])
  assert.deepEqual(await run(), DELETED)
  assert.equal(await one('select (select count(*) from public.wine_shares)::int + (select count(*) from public.top_list_shares)::int'), 0)
  assert.ok(!(await files()).some((path) => path.startsWith('share-cards/')))
})

test('files kept as evidence stay', async () => {
  await moved()
  const held = `${id(800)}/files/abc.jpg`
  await stored(held, 'evidence')
  assert.deepEqual(await run(), DELETED)
  assert.ok((await files()).includes(`evidence/${held}`))
})

test('without the migration nothing happens, and an odd or missing answer deletes nothing', async () => {
  await moved()
  const answers = (data: unknown, error: unknown = null) => deleteLeftoverGuests({ ...admin, rpc: async () => ({ data, error }) } as never, true)
  assert.equal(await answers(null, { code: 'PGRST202', message: 'no such function' }), null)
  for (const odd of [null, {}, [], { due: null, kept: {} }, { due: [''], kept: {} }, { due: ['..'], kept: {} }, { due: [GUEST, null], kept: {} }, { due: GUEST, kept: {} }, { due: [GUEST] }]) {
    assert.deepEqual(await answers(odd), { ...NOTHING, failed: { list: 1 } }, JSON.stringify(odd))
  }
  // A list that names someone else when asked about one guest.
  const other = { ...admin, rpc: async (_: string, args: { for_guest: string | null }) => ({ data: { due: args.for_guest ? [STRANGER] : [GUEST], kept: {} }, error: null }) }
  assert.deepEqual(await deleteLeftoverGuests(other as never, true), { ...NOTHING, due: 1 })
  assert.deepEqual(done, [])
})

test('no app role can ask which guests are due', async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.equal(await one(`select has_function_privilege($1, 'public.leftover_guests(uuid, integer)', 'execute')`, [role]), role === 'service_role')
    assert.equal(await one(`select has_function_privilege($1, 'private.leftover_guest_kept(private.guest_photo_moves)', 'execute')`, [role]), false)
  }
  await assert.rejects(as(STRANGER, () => one('select public.leftover_guests()')), /permission denied/)
})

test('the check in the file, running it twice, and the undo', async () => {
  const start = SQL.indexOf('--   select (select count(*) from information_schema')
  const end = SQL.indexOf("proname = 'leftover_guest_kept');")
  const check = SQL.slice(start, end + 33).split('\n').map((line) => line.slice(5)).join('\n')
  const fresh = await PGlite.create()
  for (const { sql } of schemaFiles('20270112_guest_photo_moves.sql')) await fresh.exec(sql)
  const state = async () => (await fresh.query(check)).rows[0]
  const rules = async () => (await fresh.query(RULES_SQL)).rows
  const rulesBefore = await rules()
  const none = { columns: 0, functions: 1, private_functions: 0, open_to_app_users: 0, without_empty_path: 0, keeps_record: false, stamps_wine_times: 0 }
  assert.deepEqual(await state(), none)
  await fresh.exec(SQL)
  const applied = await rules()
  assert.deepEqual(await state(), { columns: 2, functions: 2, private_functions: 1, open_to_app_users: 0, without_empty_path: 0, keeps_record: true, stamps_wine_times: 1 })
  await fresh.exec(SQL)
  assert.deepEqual(await rules(), applied)
  const earlier = readFileSync(`${DIR}/20270112_guest_photo_moves.sql`, 'utf8')
  await fresh.exec(earlier.slice(earlier.indexOf('create or replace function public.guest_photo_cleanup'), earlier.indexOf('revoke all on function private.guest_left_behind')))
  await fresh.exec(undoOf(MIGRATION))
  assert.deepEqual(await state(), none)
  assert.deepEqual(await rules(), rulesBefore)
  await fresh.close()
})
