import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cleanGuestPhotos } from '../supabase/functions/_shared/guestPhotoCleanup.ts'
import { DIR, id, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'

/**
 * Issue #947: after a guest's wines went to another account, the photo files left
 * in the guest's folder are removed once nothing needs them, and no others.
 *
 * A real Postgres (PGlite, in memory) with every migration, asked as the app asks:
 * the `authenticated` role with the person's id in the token. The real clean-up
 * runs on it, with a storage API that deletes the rows of storage.objects. The
 * auth and storage schemas are stand-ins, and there is one connection.
 */

const MIGRATION = '20270112_guest_photo_moves.sql'
const FUNCTIONS = ['request_guest_move_ticket(uuid)', 'hand_in_guest_move(uuid, text)', 'finish_guest_move(uuid, text)', 'guest_photo_cleanup(uuid, integer)']
const GUEST = id(1)
const ACCOUNT = id(2)
const STRANGER = id(3)
const GUEST_2 = id(4)
const HOST = 'https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/wine-photos'
const file = (owner: string, wine: number, photo: number) => `${owner}/${id(wine)}/${id(photo)}.jpg`

const db = await PGlite.create()
for (const { name, sql } of schemaFiles()) {
  await db.exec(sql).catch((error: Error) => {
    throw new Error(`${name} doesn't run: ${error.message}`)
  })
}
test.after(() => db.close())

async function as<T>(person: string | null, run: () => Promise<T>, role = 'authenticated'): Promise<T> {
  await db.exec(`select set_config('request.jwt.claims', '${person ? JSON.stringify({ sub: person }) : ''}', false); set role ${role};`)
  try {
    return await run()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`)
  }
}
const one = async <T>(sql: string, params: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0] as T
const ask = (guest: string, by = guest) => as(by, () => one<string | null>('select public.request_guest_move_ticket($1)', [guest]))
const handIn = (account: string, ticket: string | null, by = account) => as(by, () => one<boolean | null>('select public.hand_in_guest_move($1, $2)', [account, ticket]))
const finish = (account: string, ticket: string, by = account) => as(by, () => one<boolean | null>('select public.finish_guest_move($1, $2)', [account, ticket]))

async function person(who: string, guest: boolean) {
  await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [who, guest ? null : `${who}@example.com`, guest])
  await db.query(`insert into auth.sessions (user_id, created_at, refreshed_at) values ($1, now() - interval '3 days', now() at time zone 'UTC' - interval '2 hours')`, [who])
}
const wine = (owner: string, n: number, photos: string[]) =>
  db.query(`insert into public.wines (id, user_id, name, type, rating, status, added_at, photo_urls) values ($1, $2, 'Wine', 'Red', 8, 'tried', 1, $3)`, [id(n), owner, photos.map((path) => `${HOST}/${path}`)])
const stored = (path: string, age = '2 days') =>
  db.query(`insert into storage.objects (bucket_id, name, created_at, updated_at) values ('wine-photos', $1, now() - $2::interval, now() - $2::interval)`, [path, age])
const files = async () => (await db.query<{ name: string }>('select name from storage.objects order by name')).rows.map((row) => row.name)
const moves = () => one<number>('select count(*)::int from private.guest_photo_moves')
const deleteAccount = (who: string) => db.query('delete from auth.users where id = $1', [who])
/** As if the account had said "copied" more than a week ago. */
const weekLater = () => db.exec(`update private.guest_photo_moves set copied_at = copied_at - interval '8 days'`)

let refuse = false
const admin = {
  rpc: async (_name: string, args: { for_account: string | null; max_files: number }) => {
    try {
      return { data: await as(null, () => one('select public.guest_photo_cleanup($1, $2)', [args.for_account, args.max_files]), 'service_role'), error: null }
    } catch (error) {
      return { data: null, error }
    }
  },
  storage: {
    from: (bucket: string) => ({
      remove: async (paths: string[]) => {
        if (refuse) return { data: null, error: new Error('storage down') }
        const { rows } = await db.query('delete from storage.objects where bucket_id = $1 and name = any ($2) returning name', [bucket, paths])
        return { data: rows, error: null }
      },
    }),
  },
}
const clean = (account?: string, rounds = 5) => cleanGuestPhotos(admin as never, rounds, account)

const F1 = file(GUEST, 11, 21)
const F2 = file(GUEST, 12, 22)
/** A guest with two wines and a photo each, both taken over by the account under new ids. */
async function moved() {
  refuse = false
  await db.exec('delete from auth.users; delete from storage.objects; delete from private.guest_photo_moves;')
  await person(GUEST, true)
  await person(ACCOUNT, false)
  await person(STRANGER, false)
  for (const path of [F1, F2, file(ACCOUNT, 31, 41)]) await stored(path)
  await wine(GUEST, 11, [F1])
  await wine(GUEST, 12, [F2])
  const ticket = (await ask(GUEST))!
  assert.match(ticket, /^[0-9a-f]{64}$/)
  await wine(ACCOUNT, 111, [F1])
  await wine(ACCOUNT, 112, [F2])
  return ticket
}
const OTHERS = [file(ACCOUNT, 31, 41)]
const ALL = [F1, F2, ...OTHERS]

test('the account is deleted: the files of the guest whose wines it took go, and nobody else’s', async () => {
  const ticket = await moved()
  assert.equal(await handIn(ACCOUNT, ticket), true)
  await stored(file(STRANGER, 51, 61))
  await deleteAccount(ACCOUNT)
  assert.deepEqual(await clean(ACCOUNT), { removed: 2, kept: 0, errors: [] })
  assert.deepEqual(await files(), [...OTHERS, file(STRANGER, 51, 61)])
  assert.equal(await one('select count(*)::int from public.wines where user_id = $1', [GUEST]), 2, 'the guest’s wines stay')
  assert.equal(await one('select count(*)::int from auth.users where id = $1', [GUEST]), 1, 'and so does the guest')
  await clean()
  assert.equal(await one('select count(*)::int from private.guest_photo_moves'), 0, 'the account and the photos are gone, and so is the record with its ID')
})

test('a photo or wine removed from the account: its file goes a week after the copying is done, not before', async () => {
  const ticket = await moved()
  await handIn(ACCOUNT, ticket)
  await db.query('delete from public.wines where id = $1', [id(111)])
  assert.deepEqual(await clean(), { removed: 0, kept: 0, errors: [] })
  assert.equal(await finish(ACCOUNT, ticket), true)
  assert.deepEqual(await clean(), { removed: 0, kept: 0, errors: [] })
  assert.deepEqual(await files(), ALL)
  await weekLater()
  assert.equal(await finish(ACCOUNT, ticket), true, 'said twice, the first time counts')
  assert.deepEqual(await clean(), { removed: 1, kept: 0, errors: [] })
  assert.deepEqual(await files(), [F2, ...OTHERS], 'the account’s other wine still names the second file')
  await db.query('update public.wines set photo_urls = $1 where id = $2', [[`${HOST}/${file(ACCOUNT, 112, 22)}`], id(112)])
  assert.equal((await clean()).removed, 1)
})

/** Each is tried with the account deleted and with its copying long done: nothing of the guest's may go. */
const REFUSALS: [string, (ticket: string) => Promise<unknown>][] = [
  ['no ticket', async () => {
    assert.equal(await handIn(ACCOUNT, null), false)
    assert.equal(await handIn(ACCOUNT, ''), false)
    assert.equal(await handIn(ACCOUNT, 'f'.repeat(64)), false)
  }],
  ['the hash in place of the ticket', async () => {
    assert.equal(await handIn(ACCOUNT, await one<string>(`select encode(ticket_hash, 'hex') from private.guest_photo_moves`)), false)
  }],
  ['an expired ticket', async (ticket) => {
    await db.exec(`update private.guest_photo_moves set expires_at = now()`)
    assert.equal(await handIn(ACCOUNT, ticket), false)
  }],
  ['a guest who saved their account before the hand-in', async (ticket) => {
    await db.query('update auth.users set is_anonymous = false where id = $1', [GUEST])
    assert.equal(await handIn(ACCOUNT, ticket), false)
  }],
  ['a guest who saved their account after it', async (ticket) => {
    assert.equal(await handIn(ACCOUNT, ticket), true)
    await db.query('update auth.users set is_anonymous = false where id = $1', [GUEST])
  }],
  ['a guest used again: their sign-in was renewed', async (ticket) => {
    assert.equal(await handIn(ACCOUNT, ticket), true)
    await db.query(`update auth.sessions set refreshed_at = now() at time zone 'UTC' + interval '1 minute' where user_id = $1`, [GUEST])
  }],
  ['a guest used again: a new photo', async (ticket) => {
    assert.equal(await handIn(ACCOUNT, ticket), true)
    await stored(file(GUEST, 13, 23), '-1 minute')
  }],
  ['a guest used again: they asked for a new ticket', async (ticket) => {
    assert.equal(await handIn(ACCOUNT, ticket), true)
    assert.ok(await ask(GUEST))
  }],
  ['someone else signed in by the time the ticket arrives', async (ticket) => {
    assert.equal(await handIn(ACCOUNT, ticket, STRANGER), null)
    assert.equal(await finish(ACCOUNT, ticket, STRANGER), null)
  }],
]
for (const [name, happens] of REFUSALS) {
  test(`nothing goes: ${name}`, async () => {
    for (const deleted of [true, false]) {
      await happens(await moved())
      await db.exec(`update private.guest_photo_moves set copied_at = now()`)
      await weekLater()
      if (deleted) await deleteAccount(ACCOUNT)
      else await db.query('delete from public.wines where user_id = $1', [ACCOUNT])
      const before = await files()
      assert.equal((await clean(deleted ? ACCOUNT : undefined)).removed, 0)
      assert.equal((await clean()).removed, 0)
      assert.deepEqual(await files(), before)
    }
  })
}

test('a used ticket, or someone else’s, does nothing for a second account', async () => {
  const ticket = await moved()
  assert.equal(await handIn(ACCOUNT, ticket), true)
  assert.equal(await handIn(STRANGER, ticket), false)
  assert.equal(await finish(STRANGER, ticket), false)
  assert.equal(await handIn(ACCOUNT, ticket), true, 'the same account again: its answer may have got lost')
  await deleteAccount(STRANGER)
  assert.equal((await clean(STRANGER)).removed, 0)
  assert.equal((await clean()).removed, 0)
  assert.deepEqual(await files(), ALL)
})

test('another account’s wine with the same photo changes nothing by itself', async () => {
  await moved()
  await wine(STRANGER, 71, [F1, F2])
  await deleteAccount(STRANGER)
  assert.equal((await clean(STRANGER)).removed, 0)
  assert.equal((await clean()).removed, 0)
  assert.deepEqual(await files(), ALL)
})

test('only a guest gets a ticket, only for themselves, and can’t hand it in themselves', async () => {
  const ticket = await moved()
  assert.equal(await ask(ACCOUNT), null)
  assert.equal(await ask(GUEST, ACCOUNT), null)
  assert.equal(await handIn(GUEST, ticket), false)
  assert.equal(await finish(ACCOUNT, ticket), false, 'not handed in')
})

test('another account’s wine keeps the file, also after the account is deleted', async () => {
  const ticket = await moved()
  await handIn(ACCOUNT, ticket)
  await wine(STRANGER, 71, [F1])
  await deleteAccount(ACCOUNT)
  assert.equal((await clean(ACCOUNT)).removed, 1)
  assert.deepEqual(await files(), [F1, ...OTHERS])
  await db.query('delete from public.wines where user_id = $1', [STRANGER])
  assert.equal((await clean()).removed, 1, 'and once that wine is gone, the daily job takes it')
})

test('an upload no wine names waits a day', async () => {
  const ticket = await moved()
  const fresh = file(GUEST, 14, 24)
  await stored(fresh, '1 hour')
  await handIn(ACCOUNT, ticket)
  // The upload is from before the hand-in, so it doesn't count as the guest being used again.
  await deleteAccount(ACCOUNT)
  assert.equal((await clean(ACCOUNT)).removed, 2)
  assert.deepEqual(await files(), [fresh, ...OTHERS])
  await db.query(`update storage.objects set created_at = created_at - interval '1 day' where name = $1`, [fresh])
  assert.equal((await clean()).removed, 1)
})

test('only exact photo paths in that guest’s folder', async () => {
  const ticket = await moved()
  const odd = [
    `${GUEST}/a.jpg`, `${GUEST}/${id(11)}/a.jpg`, `${GUEST}/${id(11)}/${id(21)}.png`, `${GUEST}/${id(11)}/x/${id(21)}.jpg`, `${GUEST}/../${id(11)}/${id(21)}.jpg`,
    `${GUEST}x/${id(11)}/${id(21)}.jpg`, `x${GUEST}/${id(11)}/${id(21)}.jpg`, `${GUEST}/${id(11)}/${id(21)}.jpg/x`, `${GUEST}/${id(11)}/${id(21)}.jpg\nx`, file(STRANGER, 11, 21),
  ]
  for (const path of odd) await stored(path)
  await db.query(`insert into storage.objects (bucket_id, name, created_at) values ('avatars', $1, now() - interval '9 days')`, [F1])
  await handIn(ACCOUNT, ticket)
  await deleteAccount(ACCOUNT)
  assert.equal((await clean(ACCOUNT)).removed, 2)
  assert.deepEqual((await files()).sort(), [...odd, F1, ...OTHERS].sort())
})

test('from guest to guest to account: the last one has all of it', async () => {
  const first = await moved()
  await person(GUEST_2, true)
  assert.equal(await handIn(GUEST_2, first), true)
  const theirs = file(GUEST_2, 81, 91)
  await stored(theirs)
  await wine(GUEST_2, 81, [theirs, F1])
  const second = (await ask(GUEST_2))!
  assert.equal(await handIn(ACCOUNT, second), true)
  assert.equal(await handIn(ACCOUNT, first), true)
  await deleteAccount(ACCOUNT)
  assert.equal((await clean(ACCOUNT)).removed, 3)
  assert.deepEqual(await files(), OTHERS)
})

test('a storage failure is reported, and the next day’s job does it', async () => {
  const ticket = await moved()
  await handIn(ACCOUNT, ticket)
  await deleteAccount(ACCOUNT)
  refuse = true
  assert.deepEqual(await clean(ACCOUNT), { removed: 0, kept: 0, errors: ['storage down', 'storage down'] })
  assert.equal(await moves(), 1)
  refuse = false
  assert.equal((await clean()).removed, 2)
})

test('many files go in calls of 100, and a deletion does at most its rounds', async () => {
  const ticket = await moved()
  await db.query(`insert into storage.objects (bucket_id, name, created_at, updated_at)
    select 'wine-photos', $1 || '/' || gen_random_uuid() || '/' || gen_random_uuid() || '.jpg', now() - interval '3 days', now() - interval '3 days' from generate_series(1, 250)`, [GUEST])
  await handIn(ACCOUNT, ticket)
  await deleteAccount(ACCOUNT)
  assert.equal((await clean(ACCOUNT, 2)).removed, 200)
  assert.equal((await clean()).removed, 52)
})

test('a guest keeps two unused tickets, and either works', async () => {
  const first = await moved()
  const second = (await ask(GUEST))!
  const third = (await ask(GUEST))!
  const fourth = (await ask(GUEST))!
  assert.equal(await moves(), 3)
  assert.equal(await handIn(ACCOUNT, first), false)
  assert.equal(await handIn(ACCOUNT, third), true)
  assert.equal(await moves(), 1)
  for (const ticket of [second, fourth]) assert.equal(await handIn(STRANGER, ticket), false)
  assert.equal(await one(`select count(*)::int from private.guest_photo_moves m where to_jsonb(m)::text like '%' || $1 || '%'`, [third]), 0, 'only a hash is kept')
})

test('the guest is deleted: the record goes with them', async () => {
  const ticket = await moved()
  await handIn(ACCOUNT, ticket)
  await deleteAccount(GUEST)
  assert.equal(await moves(), 0)
})

test('no app role can read the table or call what is not theirs', async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const right of ['select', 'insert', 'update', 'delete']) assert.equal(await one(`select has_table_privilege($1, 'private.guest_photo_moves', $2)`, [role, right]), false, `${role} ${right}`)
    assert.equal(await one(`select has_function_privilege($1, 'private.guest_left_behind(uuid, timestamptz)', 'execute')`, [role]), false)
    for (const fn of FUNCTIONS) {
      const may = fn.startsWith('guest_photo_cleanup') ? role === 'service_role' : role === 'authenticated'
      assert.equal(await one(`select has_function_privilege($1, 'public.${fn}', 'execute')`, [role]), may, `${role} ${fn}`)
    }
  }
  await assert.rejects(as(STRANGER, () => one('select public.guest_photo_cleanup()')), /permission denied/)
  await assert.rejects(as(null, () => one('select public.hand_in_guest_move($1, $2)', [ACCOUNT, 'x']), 'anon'), /permission denied/)
})

test('without the migration, or with the database down, the clean-up is quiet or reports, and never throws', async () => {
  const answers = (error: unknown) => ({ ...admin, rpc: async () => ({ data: null, error }) })
  assert.deepEqual(await cleanGuestPhotos(answers({ code: 'PGRST202', message: 'no function' }) as never, 5), { removed: 0, kept: 0, errors: [] })
  assert.deepEqual(await cleanGuestPhotos(answers({ message: 'down' }) as never, 5), { removed: 0, kept: 0, errors: ['down', 'down'] })
})

test('changing only a wine’s photos works in a full free cellar and touches nothing else (criterion 12)', async () => {
  await moved()
  await db.query('update public.profiles set is_pro = true where id = $1', [ACCOUNT])
  for (let n = 200; n < 225; n++) await wine(ACCOUNT, n, [])
  await db.query('update public.profiles set is_pro = false where id = $1', [ACCOUNT])
  // updated_at aside: 20270114_leftover_guests.sql notes every change there.
  const rest = () => one<string>(`select jsonb_build_array(
    (select jsonb_agg(to_jsonb(w) - 'photo_urls' - 'updated_at' order by w.id) from public.wines w), (select count(*) from public.notifications),
    (select count(*) from public.activity_events), (select jsonb_agg(to_jsonb(p) order by p.id) from public.profiles p))::text`)
  const before = await rest()
  const own = `${HOST}/${file(ACCOUNT, 111, 21)}`
  const replace = (old: string) =>
    as(ACCOUNT, async () => (await db.query('update public.wines set photo_urls = $1 where user_id = $2 and id = $3 and photo_urls = $4 returning id', [[own], ACCOUNT, id(111), [old]])).rows.length)
  assert.equal(await replace(`${HOST}/${F1}`), 1)
  assert.equal(await replace(`${HOST}/${F1}`), 0, 'only while the photos are what they were')
  assert.equal(await rest(), before)
})

test('the check in the file, running it twice, and the undo', async () => {
  const text = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const check = text.slice(text.indexOf('--   select to_regclass'), text.indexOf("'guest_photo_cleanup');") + 25).split('\n').map((line) => line.slice(5)).join('\n')
  const fresh = await PGlite.create()
  for (const { sql } of schemaFiles('20270110_activity_guard_lock.sql')) await fresh.exec(sql)
  const state = async () => (await fresh.query(check)).rows[0]
  const rules = async () => (await fresh.query(RULES_SQL)).rows
  const before = await rules()
  const none = { table: false, rls: null, grants: 0, functions: 0, open_to_signed_out: 0, open_to_signed_in: 0, without_empty_path: 0 }
  assert.deepEqual(await state(), none)
  await fresh.exec(text)
  const applied = await rules()
  const after = { table: true, rls: true, grants: 0, functions: 4, open_to_signed_out: 0, open_to_signed_in: 3, without_empty_path: 0 }
  assert.deepEqual(await state(), after)
  await fresh.exec(text)
  assert.deepEqual(await rules(), applied)
  await fresh.exec(undoOf(MIGRATION))
  assert.deepEqual(await state(), none)
  assert.deepEqual(await rules(), before)
  await fresh.close()
})
