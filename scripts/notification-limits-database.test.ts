import { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { BLOCKED_BY_OWNER, BLOCKED_OWNER, DIR, FRIEND, GUEST, id, OWNER, PEOPLE_SQL, RULES_SQL, schemaFiles, undoOf } from './support/friends-database.ts'
import { missingPrograms, startApi, token } from './support/postgrest.ts'

/**
 * Issue #614: limits on notices one person sends another, and on friend
 * requests waiting for an answer.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and the
 * migrations, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth schema is a stand-in, and no push is sent. What only
 * many requests at once can show runs on a real Postgres and PostgREST, at the end.
 */

const MIGRATION = '20270107_notification_limits.sql'
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

const SENDER = id(20)
const OTHER_SENDER = id(21)
/** Accepted friends of both senders, each with 25 wines. */
const friends = Array.from({ length: 8 }, (_, n) => id(100 + n))
/** Nobody's friends. */
const strangers = Array.from({ length: 60 }, (_, n) => id(200 + n))
const wineOf = (person: string, n = 0) => id(Number(person.slice(-3)) * 1000 + n)
const BADGE = id(301)
const wines = (person: string, count: number) =>
  `insert into public.wines (id, user_id, name, type, rating, added_at)
    select ('00000000-0000-4000-8000-' || lpad((${Number(person.slice(-3)) * 1000} + n)::text, 12, '0'))::uuid, '${person}', 'Wine ' || n, 'Red', 8, 1798000000000
    from generate_series(0, ${count - 1}) as n;`

const SETUP_SQL = [
  PEOPLE_SQL,
  ...[SENDER, OTHER_SENDER, ...friends, ...strangers].map((person) => `insert into auth.users (id, email, raw_user_meta_data) values ('${person}', 'someone${Number(person.slice(-3))}@example.com', '{"display_name":"Name ${Number(person.slice(-3))}"}');`),
  'update public.profiles set is_pro = true;',
  ...friends.flatMap((friend) => [SENDER, OTHER_SENDER].map((sender) => `insert into public.friendships (requester_id, addressee_id, status) values ('${sender}', '${friend}', 'accepted');`)),
  ...[...friends, SENDER].map((person) => wines(person, 25)),
  ...[OWNER, FRIEND, BLOCKED_BY_OWNER, BLOCKED_OWNER].map((person) => wines(person, 1)),
  // Written by the server, so the check that a badge is earned doesn't apply.
  `insert into public.activity_events (id, user_id, event_type, payload) values ('${BADGE}', '${friends[0]}', 'badge_unlock', '{"badge_id":"globetrotter","badge_title":"Globetrotter","badge_icon":"🌍","tier":"gold"}');`,
  // Setting up sent some; only what the tests send is counted.
  'delete from public.notifications;',
].join('\n')

async function database(state: 'before' | 'latest'): Promise<PGlite> {
  const db = await PGlite.create()
  for (const { name, sql } of schemaFiles()) {
    if (state === 'before' && /^\d/.test(name) && name >= MIGRATION) continue
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
  await db.exec(SETUP_SQL)
  return db
}

const before = await database('before')
const latest = await database('latest')
test.after(() => Promise.all([before.close(), latest.close()]))
/** Each test starts with no notices, reactions, tags or requests, and the same friends. */
test.afterEach(async () => {
  for (const db of [before, latest]) {
    await db.exec(`
      update public.wines set with_friend_ids = '{}' where with_friend_ids <> '{}';
      delete from public.activity_reactions; delete from public.activity_milestone_reactions;
      delete from public.activity_events where id <> '${BADGE}';
      delete from public.friendships where requester_id = any (array['${strangers.join("','")}']::uuid[]) or addressee_id = any (array['${strangers.join("','")}']::uuid[]);
      delete from public.notifications;
    `)
  }
})

/** One request by this person's app: how many rows it wrote. */
async function as(db: PGlite, person: string, sql: string, params: unknown[] = []): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    return (await tx.query(sql, params)).affectedRows ?? 0
  })
}

/** What the data API makes of the app's requests. */
const react = (db: PGlite, person: string, wine = wineOf(person), reaction = 'cheers', sender = SENDER, event = 'logged') =>
  as(db, sender, `insert into public.activity_reactions (reactor_id, target_user_id, target_wine_id, event_type, reaction_type) values ($1, $2, $3, $4, $5)
    on conflict (reactor_id, target_user_id, target_wine_id, event_type) do update set reaction_type = excluded.reaction_type`, [sender, person, wine, event, reaction])
const reactToBadge = (db: PGlite, reaction: string) =>
  as(db, SENDER, `insert into public.activity_milestone_reactions (reactor_id, target_user_id, milestone_event_id, reaction_type) values ($1, $2, $3, $4)
    on conflict (reactor_id, milestone_event_id) do update set reaction_type = excluded.reaction_type`, [SENDER, friends[0], BADGE, reaction])
const tag = (db: PGlite, people: string[], wine = wineOf(SENDER)) => as(db, SENDER, 'update public.wines set with_friend_ids = $2 where id = $1', [wine, people])
const ask = (db: PGlite, person: string, sender = SENDER) => as(db, sender, `insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [sender, person])
const answer = (db: PGlite, person: string, status = 'accepted') => as(db, person, 'update public.friendships set status = $3 where requester_id = $1 and addressee_id = $2', [SENDER, person, status])
const remove = (db: PGlite, person: string) => as(db, SENDER, 'delete from public.friendships where requester_id = $1 and addressee_id = $2', [SENDER, person])
/** Stored by the server, as the app's own write is once it passes the check that it is earned. */
const badge = (db: PGlite, tier: string, badgeId = 'first_pour') =>
  db.query(`insert into public.activity_events (user_id, event_type, payload) values ($1, 'badge_unlock', $2)`, [SENDER, JSON.stringify({ badge_id: badgeId, badge_title: 'First Pour', badge_icon: '🍷', tier })])
const journey = (db: PGlite, journeyId = 'riesling') =>
  db.query(`insert into public.activity_events (user_id, event_type, payload) values ($1, 'journey_complete', $2)`, [SENDER, JSON.stringify({ journey_id: journeyId, journey_title: 'Riesling Run', journey_icon: '🍇' })])
const invite = (db: PGlite, type: string, recipient: string) =>
  db.query(`insert into public.notifications (recipient_id, actor_id, type, payload) values ($1, $2, $3, '{"role":"referrer"}')`, [recipient, SENDER, type])

const hoursLater = (db: PGlite, hours: number) => db.query(`update public.notifications set created_at = created_at - make_interval(hours => $1)`, [hours])
const count = async (db: PGlite, where = 'true') => (await db.query<{ n: number }>(`select count(*)::int as n from public.notifications where ${where}`)).rows[0].n
const to = (person: string) => `recipient_id = '${person}'`

const [ANN, BEN] = friends

test('criterion 1: a repeat of each kind of notice within 24 hours adds no row, and what the person did is saved', async () => {
  const stored = async (sql: string) => (await latest.query<{ value: unknown }>(sql)).rows.map(({ value }) => value)

  await react(latest, ANN)
  assert.equal(await count(latest), 1)
  assert.equal(await react(latest, ANN, wineOf(ANN), 'fire'), 1)
  assert.deepEqual(await stored('select reaction_type as value from public.activity_reactions'), ['fire'])
  assert.equal(await as(latest, SENDER, 'delete from public.activity_reactions where reactor_id = $1', [SENDER]), 1)
  assert.equal(await react(latest, ANN), 1)
  assert.equal(await count(latest), 1, 'a reaction to a wine')

  await reactToBadge(latest, 'cheers')
  assert.equal(await count(latest), 2)
  assert.equal(await reactToBadge(latest, 'nice'), 1)
  assert.deepEqual(await stored('select reaction_type as value from public.activity_milestone_reactions'), ['nice'])
  assert.equal(await count(latest), 2, 'a reaction to a badge')

  await tag(latest, [BEN])
  assert.equal(await count(latest), 3)
  await tag(latest, [])
  assert.equal(await tag(latest, [BEN]), 1)
  assert.deepEqual(await stored(`select with_friend_ids as value from public.wines where id = '${wineOf(SENDER)}'`), [[BEN]])
  assert.equal(await count(latest), 3, '"tried with you"')

  const [person] = strangers
  for (let n = 0; n < 2; n++) {
    assert.equal(await ask(latest, person), 1)
    assert.equal(await answer(latest, person), 1)
    assert.equal(await count(latest), 5, 'one request and one answer')
    if (n === 0) assert.equal(await remove(latest, person), 1)
  }

  await badge(latest, 'silver')
  const all = await count(latest)
  assert.equal(all, 5 + friends.length + 1, 'every friend, the new one too')
  await badge(latest, 'silver')
  assert.equal(await count(latest), all, 'a badge')
  await journey(latest)
  assert.equal(await count(latest), all + friends.length + 1)
  await journey(latest)
  assert.equal(await count(latest), all + friends.length + 1, 'a journey')
})

test('criterion 1: another thing, recipient, sender or kind is not a repeat', async () => {
  await react(latest, ANN)
  await react(latest, ANN, wineOf(ANN, 1))
  await react(latest, ANN, wineOf(ANN), 'cheers', SENDER, 'saved_to_try')
  await react(latest, BEN)
  await react(latest, ANN, wineOf(ANN), 'cheers', OTHER_SENDER)
  await tag(latest, [ANN, BEN])
  await tag(latest, [ANN], wineOf(SENDER, 1))
  assert.equal(await count(latest), 8)
  await latest.exec('delete from public.notifications')
  await badge(latest, 'silver')
  await badge(latest, 'gold')
  await badge(latest, 'silver', 'globetrotter')
  await journey(latest)
  await journey(latest, 'chardonnay')
  assert.equal(await count(latest, to(ANN)), 5)
})

test('criterion 2: 20 notices from one person to one recipient, across kinds, invites aside', async () => {
  await invite(latest, 'referral_joined', ANN)
  for (let n = 0; n < 12; n++) await react(latest, ANN, wineOf(ANN, n))
  for (let n = 0; n < 6; n++) await tag(latest, [ANN], wineOf(SENDER, n))
  await badge(latest, 'silver')
  assert.equal(await count(latest, to(ANN)), 20)
  await journey(latest)
  assert.equal(await count(latest, to(ANN)), 21, '20, and the invite')

  // Every kind is past it now, and still works.
  assert.equal(await react(latest, ANN, wineOf(ANN, 20)), 1)
  assert.equal(await tag(latest, [ANN], wineOf(SENDER, 20)), 1)
  await badge(latest, 'gold')
  await journey(latest, 'chardonnay')
  assert.equal(await count(latest, to(ANN)), 21)
  assert.equal(await count(latest, to(BEN)), 4, 'the others still get theirs')

  await invite(latest, 'referral_qualified', ANN)
  assert.equal(await count(latest, to(ANN)), 22, 'an invite notice is never held back')
  await react(latest, ANN, wineOf(ANN), 'cheers', OTHER_SENDER)
  assert.equal(await count(latest, to(ANN)), 23, 'nor is one from someone else')
})

test('criterion 3: 20 friend request notices from one person in all, and every request is sent', async () => {
  for (const person of strangers.slice(0, 25)) assert.equal(await ask(latest, person), 1)
  assert.equal(await count(latest), 20)
  assert.equal((await latest.query(`select 1 from public.friendships where requester_id = '${SENDER}' and status = 'pending'`)).rows.length, 25)
  await ask(latest, strangers[24], OTHER_SENDER)
  assert.equal(await count(latest), 21, "someone else's request")
  await react(latest, ANN)
  assert.equal(await count(latest), 22, 'another kind')
})

test('criterion 3: 100 reaction and "tried with you" notices from one person in all', async () => {
  for (const friend of friends.slice(0, 6)) for (let n = 0; n < 15; n++) assert.equal(await react(latest, friend, wineOf(friend, n)), 1)
  assert.equal(await count(latest), 90)
  for (let n = 0; n < 8; n++) await tag(latest, friends.slice(6), wineOf(SENDER, n))
  assert.equal(await count(latest), 100, 'the two kinds together')
  assert.equal(await react(latest, ANN, wineOf(ANN, 20)), 1)
  assert.equal(await count(latest), 100)

  await badge(latest, 'silver')
  await ask(latest, strangers[0])
  assert.equal(await count(latest), 100 + friends.length + 1, 'the other kinds have their own limits')
  await react(latest, ANN, wineOf(ANN), 'cheers', OTHER_SENDER)
  assert.equal(await count(latest), 100 + friends.length + 2, 'and so does everyone else')
})

test('criterion 3: one recipient counts for at most their own limit in the totals', async () => {
  await latest.exec(`
    alter table public.notifications disable trigger notifications_limit;
    insert into public.notifications (recipient_id, actor_id, type, payload)
      select '${ANN}', '${SENDER}', kind, jsonb_build_object('wine_id', n) from generate_series(1, 150) n, unnest(array['friend_request', 'reaction']) kind;
    alter table public.notifications enable trigger notifications_limit;
  `)
  await react(latest, BEN)
  await ask(latest, strangers[0])
  assert.equal(await count(latest, `not ${to(ANN)}`), 2)
})

test('criterion 4: after 24 hours the same notices are sent again', async () => {
  const send = async () => {
    for (let n = 0; n < 21; n++) await react(latest, ANN, wineOf(ANN, n))
    for (const person of strangers.slice(0, 21)) await ask(latest, person)
    await latest.exec(`delete from public.friendships where requester_id = '${SENDER}' and status = 'pending'; delete from public.activity_reactions`)
  }
  await send()
  assert.equal(await count(latest), 40)
  await hoursLater(latest, 23)
  await send()
  assert.equal(await count(latest), 40, '23 hours later')
  await hoursLater(latest, 2)
  await send()
  assert.equal(await count(latest), 80, '25 hours later')
})

test('criterion 4: ordinary use sends exactly what it sent before', async () => {
  const sent = []
  for (const db of [before, latest]) {
    const [person] = strangers
    await ask(db, person)
    await answer(db, person)
    await react(db, ANN)
    await reactToBadge(db, 'cheers')
    await tag(db, [BEN])
    await badge(db, 'silver')
    await journey(db)
    const { rows } = await db.query(`select recipient_id, actor_id, type, payload - 'friendship_id' as payload, payload ? 'friendship_id' as about_friendship, read_at
      from public.notifications order by recipient_id, type, payload::text`)
    sent.push(rows)
  }
  assert.equal(sent[0].length, 2 + 2 + 1 + 2 * (friends.length + 1))
  assert.deepEqual(sent[1], sent[0])
})

const TOO_MANY = { code: 'PT429', message: 'You have a lot of requests waiting. Cancel some, then try again.' }

test('criterion 5: the 51st waiting request is refused; answered and cancelled ones leave room, and invites still work', async () => {
  for (const person of strangers.slice(0, 50)) assert.equal(await ask(latest, person), 1)
  const waiting = async () => (await latest.query(`select 1 from public.friendships where requester_id = '${SENDER}' and status = 'pending'`)).rows.length
  await assert.rejects(ask(latest, strangers[50]), TOO_MANY)
  assert.equal(await waiting(), 50)

  for (const [n, makeRoom] of [() => answer(latest, strangers[0]), () => answer(latest, strangers[1], 'declined'), () => remove(latest, strangers[2])].entries()) {
    assert.equal(await makeRoom(), 1)
    assert.equal(await ask(latest, strangers[50 + n]), 1)
    await assert.rejects(ask(latest, strangers[55]), TOO_MANY)
  }

  // Someone who joined with the sender's invite rates a wine: friends at once, and both are told.
  const invited = strangers[56]
  await latest.query(`update public.profiles set referred_by = $2, referral_status = 'pending', signup_device_id = 'a-phone' where id = $1`, [invited, SENDER])
  await latest.query(`insert into public.wines (user_id, name, type, rating, status, added_at) values ($1, 'Gavi', 'White', 8, 'tried', 1798000000000)`, [invited])
  assert.equal((await latest.query(`select 1 from public.friendships where requester_id = $1 and addressee_id = $2 and status = 'accepted'`, [SENDER, invited])).rows.length, 1)
  assert.equal(await count(latest, `type = 'referral_joined' and ${to(SENDER)}`), 1)
  assert.equal(await count(latest, `type = 'referral_qualified'`), 2)
  assert.equal(await waiting(), 50)
  // Requests from others are not theirs to cancel.
  assert.equal(await ask(latest, SENDER, strangers[58]), 1)
})

test('criterion 5: a request to someone who has since blocked the sender leaves room; blocking them yourself does not', async (t) => {
  t.after(() => latest.exec(`delete from public.user_blocks where blocker_id = any (array['${[SENDER, ...strangers].join("','")}']::uuid[])`))
  const block = (blocker: string, blocked: string) => latest.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [blocker, blocked])
  for (const person of strangers.slice(0, 50)) await ask(latest, person)

  // Blocked by the sender, so more can't be sent and then the block lifted.
  for (const person of strangers.slice(0, 5)) await block(SENDER, person)
  await assert.rejects(ask(latest, strangers[50]), TOO_MANY)
  await latest.query(`delete from public.user_blocks where blocker_id = $1`, [SENDER])
  await assert.rejects(ask(latest, strangers[50]), TOO_MANY)

  await block(strangers[0], SENDER)
  assert.equal(await ask(latest, strangers[50]), 1)
  await assert.rejects(ask(latest, strangers[51]), TOO_MANY)
})

test('criterion 5: at 50 waiting, asking someone already asked or already a friend is still the duplicate error', async () => {
  for (const person of strangers.slice(0, 50)) await ask(latest, person)
  await answer(latest, strangers[0])
  await ask(latest, strangers[50])
  await answer(latest, strangers[1], 'declined')
  await ask(latest, strangers[51])
  // Asked and waiting, friends, and turned down.
  for (const person of [strangers[2], strangers[0], ANN, strangers[1]]) await assert.rejects(ask(latest, person), { code: '23505' })
})

test("criterion 5: a request in someone else's name, or a guest's, is refused as before", async () => {
  for (const person of strangers.slice(0, 50)) await ask(latest, person)
  for (const db of [before, latest]) {
    await assert.rejects(as(db, OTHER_SENDER, `insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [SENDER, strangers[50]]), { code: '42501' })
    await assert.rejects(db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: GUEST, role: 'authenticated', is_anonymous: true })])
      await tx.exec('set local role authenticated')
      await tx.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'pending')`, [GUEST, strangers[50]])
    }), { code: '42501' })
  }
})

test('criterion 6: a blocked pair gets nothing, whoever blocked', async () => {
  for (const db of [before, latest]) {
    await db.transaction(async (tx) => {
      // The server's own write, on the owner's request.
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: OWNER, role: 'authenticated' })])
      await tx.query(`insert into public.activity_events (user_id, event_type, payload) values ($1, 'badge_unlock', '{"badge_id":"first_pour","tier":"gold"}')`, [OWNER])
    })
    assert.equal(await count(db, to(FRIEND)), 1, 'a friend gets it')
    for (const person of [BLOCKED_BY_OWNER, BLOCKED_OWNER]) {
      await as(db, OWNER, 'update public.wines set with_friend_ids = $2 where id = $1', [wineOf(OWNER), [person]])
      await assert.rejects(react(db, person, wineOf(person), 'cheers', OWNER), { code: '42501' })
      await assert.rejects(react(db, OWNER, wineOf(OWNER), 'cheers', person), { code: '42501' })
      await assert.rejects(ask(db, person, OWNER))
    }
    assert.equal(await count(db), 1)
  }
})

test('the migration only adds, runs twice, and its undo puts everything back', async () => {
  const rules = async () => (await before.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows
  const name = (rule: { kind: string; name: string }) => `${rule.kind} ${rule.name}`
  const old = await rules()
  await before.exec(migration())
  const now = await rules()
  const added = [
    'function private.limit_notifications()',
    'function private.limit_waiting_friend_requests()',
    'function private.notification_subject(text,jsonb)',
    'table notifications_actor_created_idx',
    'trigger friendships friendships_limit_waiting',
    'trigger notifications notifications_limit',
  ]
  assert.deepEqual(now.filter((rule) => !old.some((each) => name(each) === name(rule))).map(name).sort(), added)
  assert.deepEqual(now.filter((rule) => !added.includes(name(rule))), old)
  await before.exec(migration())
  assert.deepEqual(await rules(), now)

  const { rows } = await before.query(`select has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute') as app, prosecdef from pg_proc
    where pronamespace = 'private'::regnamespace and proname in ('notification_subject', 'limit_notifications', 'limit_waiting_friend_requests') order by proname`)
  assert.deepEqual(rows, [{ app: false, prosecdef: true }, { app: false, prosecdef: true }, { app: false, prosecdef: false }])

  await before.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(), old)
})

const skip = missingPrograms() && 'NOT RUN: the limits with many requests at once need Postgres and PostgREST (scripts/support/postgrest.ts)'

test('many at once stay within the limits, and the 51st request answers HTTP 429', { skip }, async (t) => {
  const api = await startApi([...schemaFiles().map(({ sql }) => sql), SETUP_SQL])
  t.after(() => api.stop())
  const app = createClient(api.url, token({ role: 'authenticated', sub: SENDER }), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  })
  const stored = (sql: string) => Number(api.sql(`select count(*) from ${sql}`))

  const asked = await Promise.all(strangers.map((addressee_id) => app.from('friendships').insert({ requester_id: SENDER, addressee_id, status: 'pending' }).select('id').single()))
  assert.equal(asked.filter(({ status }) => status === 201).length, 50)
  const refused = asked.filter(({ status }) => status !== 201)
  assert.equal(refused.length, 10)
  for (const { status, error } of refused) assert.deepEqual([status, error?.code, error?.message], [429, TOO_MANY.code, TOO_MANY.message])
  assert.equal(stored(`public.friendships where requester_id = '${SENDER}' and status = 'pending'`), 50)
  assert.equal(stored(`public.notifications where type = 'friend_request'`), 20)

  const reacted = await Promise.all(Array.from({ length: 25 }, (_, n) =>
    app.from('activity_reactions').insert({ reactor_id: SENDER, target_user_id: ANN, target_wine_id: wineOf(ANN, n), event_type: 'logged', reaction_type: 'cheers' })))
  assert.ok(reacted.every(({ status }) => status === 201))
  assert.equal(stored(`public.notifications where type = 'reaction'`), 20)
})
