import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'
import { buildPushMessage, shouldSendPushForType } from '../supabase/functions/_shared/pushMessage.ts'
import {
  ASKED_OWNER,
  BLOCKED_BY_OWNER,
  BLOCKED_OWNER,
  DECLINED,
  DIR,
  FRIEND,
  id,
  OWNER,
  PEOPLE_SQL,
  RULES_SQL,
  schemaFiles,
  STRANGER,
  undoOf,
} from './support/friends-database.ts'

/**
 * Issue #622: a reaction to a friend's badge or journey sends one notice.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and every
 * migration, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth schema is a stand-in, and no push is sent.
 *
 * The repo's 2026-08-30 file makes an older trigger and function that
 * production doesn't have. They are dropped before this migration runs, so
 * these tests start where production is.
 */

const MIGRATION = '20261231_milestone_reaction_notifications.sql'
const TRIGGER = 'activity_milestone_reactions_notify'
const migration = () => readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
const MATCH_PRODUCTION = `
  drop trigger if exists ${TRIGGER} on public.activity_milestone_reactions;
  drop function if exists public.notify_activity_milestone_reaction();
`

const BADGE = id(101)
const JOURNEY = id(102)
const FRIENDS_BADGE = id(103)
const event = (eventId: string, person: string, type: string, payload: object) =>
  `insert into public.activity_events (id, user_id, event_type, payload) values ('${eventId}', '${person}', '${type}', '${JSON.stringify(payload)}');`
/** Written by the server, so the check that a badge is earned doesn't apply. */
const MILESTONES_SQL = [
  event(BADGE, OWNER, 'badge_unlock', { badge_id: 'globetrotter', badge_title: 'Globetrotter', badge_icon: '🌍', tier: 'gold' }),
  event(JOURNEY, OWNER, 'journey_complete', { journey_id: 'riesling', journey_title: 'Riesling Run', journey_icon: '🍇' }),
  event(FRIENDS_BADGE, FRIEND, 'badge_unlock', { badge_id: 'globetrotter', badge_title: 'Globetrotter', badge_icon: '🌍', tier: 'gold' }),
  // Those milestones told friends; only what reactions send is counted here.
  'delete from public.notifications;',
].join('\n')

/** `production`: everything before this migration, less what production lacks. `local`: with it. `applied`: production, then this migration alone. `latest`: production, then this migration and whatever came later. */
async function database(state: 'production' | 'local' | 'applied' | 'latest'): Promise<PGlite> {
  const db = await PGlite.create()
  const run = async (files: { name: string; sql: string }[]) => {
    for (const { name, sql } of files) {
      await db.exec(sql).catch((error: Error) => {
        throw new Error(`${name} doesn't run: ${error.message}`)
      })
    }
  }
  const files = schemaFiles()
  const isLater = ({ name }: { name: string }) => /^\d/.test(name) && name >= MIGRATION
  await run(files.filter((file) => !isLater(file)))
  if (state !== 'local') await db.exec(MATCH_PRODUCTION)
  if (state === 'applied') await run(files.filter(({ name }) => name === MIGRATION))
  if (state === 'latest') await run(files.filter(isLater))
  await db.exec(PEOPLE_SQL)
  await db.exec(MILESTONES_SQL)
  return db
}

/** One request by this person's app. `server`: on their behalf, past the policies, so only the function's own checks are left. */
async function as(db: PGlite, person: string, sql: string, params: unknown[] = [], server = false): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
    if (!server) await tx.exec('set local role authenticated')
    return (await tx.query(sql, params)).affectedRows ?? 0
  })
}

const INSERT = `insert into public.activity_milestone_reactions (reactor_id, target_user_id, milestone_event_id, reaction_type) values ($1, $2, $3, $4)`
/** What the data API makes of the app's upsert (toggleMilestoneReaction): every column sent is set. */
const UPSERT = `${INSERT} on conflict (reactor_id, milestone_event_id) do update set
  reactor_id = excluded.reactor_id, target_user_id = excluded.target_user_id,
  milestone_event_id = excluded.milestone_event_id, reaction_type = excluded.reaction_type`
const CHANGE = 'update public.activity_milestone_reactions set reaction_type = $3 where reactor_id = $1 and milestone_event_id = $2'
const REMOVE = 'delete from public.activity_milestone_reactions where reactor_id = $1 and milestone_event_id = $2'

const react = (db: PGlite, reaction: string, eventId = BADGE, reactor = FRIEND, target = OWNER) => as(db, reactor, UPSERT, [reactor, target, eventId, reaction])

type Notice = { recipient_id: string; actor_id: string; type: string; payload: Record<string, unknown>; read_at: string | null }
/** Sorted by what they say: two made in the same instant have no order of their own. */
const notices = async (db: PGlite) =>
  (await db.query<Notice>(`select recipient_id, actor_id, type, payload, read_at from public.notifications
    order by payload ->> 'reaction_type', payload ->> 'milestone_event_id'`)).rows
/** A repeat within 24 hours sends nothing (#614, notification-limits-database.test.ts), so what was sent is made older. */
const aDayLater = (db: PGlite) => db.exec(`update public.notifications set created_at = created_at - interval '25 hours'`)
const reactions = async (db: PGlite) =>
  (await db.query<{ reactor_id: string; reaction_type: string }>('select reactor_id, reaction_type from public.activity_milestone_reactions order by reactor_id')).rows
const rules = async (db: PGlite) => (await db.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows

const notice = (payload: Record<string, unknown>): Notice => ({ recipient_id: OWNER, actor_id: FRIEND, type: 'reaction', payload, read_at: null })
const badgeNotice = (reaction: string) =>
  notice({ reaction_type: reaction, event_type: 'badge_unlock', milestone_event_id: BADGE, milestone_title: 'Globetrotter', wine_name: 'Globetrotter badge' })
const journeyNotice = (reaction: string) =>
  notice({ reaction_type: reaction, event_type: 'journey_complete', milestone_event_id: JOURNEY, milestone_title: 'Riesling Run', wine_name: 'Riesling Run journey' })

const production = await database('production')
const latest = await database('latest')
test.after(() => Promise.all([production.close(), latest.close()]))
/** Each test starts with no reactions, no notices and the same people. */
test.afterEach(async () => {
  for (const db of [production, latest]) await db.exec('delete from public.activity_milestone_reactions; delete from public.notifications;')
})

test('the bug: as production is, a reaction to a badge or journey is saved and sends nothing', async () => {
  assert.equal(await react(production, 'cheers'), 1)
  assert.equal(await react(production, 'cheers', JOURNEY), 1)
  assert.deepEqual(await notices(production), [])
})

for (const [what, eventId, expected] of [['badge', BADGE, badgeNotice], ['journey', JOURNEY, journeyNotice]] as const) {
  test(`criteria 3 and 4: a friend's reaction to a ${what} sends exactly one notice, with exactly this payload`, async () => {
    for (const reaction of ['cheers', 'fire', 'nice']) {
      assert.equal(await react(latest, reaction, eventId), 1)
      assert.deepEqual(await notices(latest), [expected(reaction)])
      await latest.exec('delete from public.activity_milestone_reactions; delete from public.notifications;')
    }
  })
}

test('criterion 4: with no title, or a blank one, the notice says "a badge" or "a journey"', async () => {
  let n = 200
  for (const [type, key, words] of [['badge_unlock', 'badge_title', 'a badge'], ['journey_complete', 'journey_title', 'a journey']]) {
    for (const payload of [{}, { [key]: null }, { [key]: '' }, { [key]: ' \t\n ' }]) {
      const eventId = id(n++)
      await latest.query('insert into public.activity_events (id, user_id, event_type, payload) values ($1, $2, $3, $4)', [eventId, OWNER, type, JSON.stringify(payload)])
      await latest.exec('delete from public.notifications')
      assert.equal(await react(latest, 'nice', eventId), 1)
      assert.deepEqual(await notices(latest), [notice({ reaction_type: 'nice', event_type: type, milestone_event_id: eventId, wine_name: words })], JSON.stringify(payload))
    }
  }
})

test('criterion 5: the bell and the push read the row, and open the Friends feed', async (t) => {
  await react(latest, 'cheers')
  const [row] = await notices(latest)
  assert.ok(row, 'there is a notice')

  const vite = await createServer({
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
    plugins: [{
      name: 'no-supabase',
      enforce: 'pre',
      load: (file) => (file.endsWith('/src/lib/supabase.ts') ? 'export const isSupabaseConfigured = false\nexport const getSupabase = () => { throw new Error("not used") }' : undefined),
    }],
  })
  t.after(() => vite.close())
  const { notificationMessage, notificationFriendsTab } = (await vite.ssrLoadModule('/src/lib/notificationsDb.ts')) as typeof import('../src/lib/notificationsDb.ts')
  const shown = {
    id: id(1),
    type: 'reaction' as const,
    actor: { id: row.actor_id, displayName: 'Sam' },
    payload: row.payload as unknown as import('../src/lib/notificationsDb.ts').ReactionNotificationPayload,
    readAt: row.read_at,
    createdAt: '2026-12-25T00:00:00Z',
  }
  const line = 'Sam reacted 🥂 to your Globetrotter badge'
  assert.equal(notificationMessage(shown), line)
  assert.equal(notificationFriendsTab(shown), 'feed')

  const push = buildPushMessage({ type: 'reaction', payload: row.payload, actorName: 'Sam' })
  assert.equal(push.body, line)
  assert.match(push.deepLink, /friends\?tab=feed$/)
  assert.equal(shouldSendPushForType('reaction', { enabled: true, reactions: false }), false)
})

test('criterion 6: a day later, changing a reaction sends another notice, removing it sends none, reacting again sends a new one', async () => {
  await react(latest, 'cheers')
  await aDayLater(latest)
  await react(latest, 'fire')
  const two = [badgeNotice('cheers'), badgeNotice('fire')]
  assert.deepEqual(await notices(latest), two)
  assert.equal(await as(latest, FRIEND, REMOVE, [FRIEND, BADGE]), 1)
  assert.deepEqual(await notices(latest), two)
  await aDayLater(latest)
  await react(latest, 'fire')
  assert.deepEqual(await notices(latest), [...two, badgeNotice('fire')])
})

const REFUSED = { code: '42501' }

test('criteria 7 and 9: a reaction the policies refuse is refused as before, and sends nothing', async () => {
  const cases: [string, string, string, string][] = [
    ['blocked by the owner', BLOCKED_BY_OWNER, OWNER, BADGE],
    ['blocked the owner', BLOCKED_OWNER, OWNER, BADGE],
    ['a stranger', STRANGER, OWNER, BADGE],
    ['a pending request', ASKED_OWNER, OWNER, BADGE],
    ['a declined request', DECLINED, OWNER, BADGE],
    ["an event that isn't the person's", FRIEND, OWNER, FRIENDS_BADGE],
  ]
  for (const db of [production, latest]) {
    for (const [who, reactor, target, eventId] of cases) await assert.rejects(react(db, 'cheers', eventId, reactor, target), REFUSED, who)
    await assert.rejects(react(db, 'cheers', BADGE, OWNER), REFUSED, 'their own')
    // Past the policies, the table itself refuses it.
    await assert.rejects(as(db, OWNER, INSERT, [OWNER, OWNER, BADGE, 'cheers'], true), { code: '23514' })
    assert.deepEqual(await reactions(db), [])
    assert.deepEqual(await notices(db), [])
  }
})

test('criteria 7 and 8: the function itself sends nothing for a block, someone who is not a friend, or an event that is not theirs, on insert and on update', async () => {
  const cases: [string, string, string][] = [
    ['blocked by the owner', BLOCKED_BY_OWNER, BADGE],
    ['blocked the owner', BLOCKED_OWNER, BADGE],
    ['a stranger', STRANGER, BADGE],
    ['a pending request', ASKED_OWNER, BADGE],
    ['a declined request', DECLINED, BADGE],
    ["an event that isn't the person's", FRIEND, FRIENDS_BADGE],
  ]
  for (const [who, reactor, eventId] of cases) {
    assert.equal(await as(latest, reactor, INSERT, [reactor, OWNER, eventId, 'cheers'], true), 1, who)
    assert.equal(await as(latest, reactor, CHANGE, [reactor, eventId, 'fire'], true), 1, who)
    assert.deepEqual(await notices(latest), [], who)
  }
  // The same two writes by a friend do send.
  await as(latest, FRIEND, INSERT, [FRIEND, OWNER, BADGE, 'cheers'], true)
  await aDayLater(latest)
  await as(latest, FRIEND, CHANGE, [FRIEND, BADGE, 'fire'], true)
  assert.deepEqual(await notices(latest), [badgeNotice('cheers'), badgeNotice('fire')])
})

test('criterion 8: an event of any other type sends nothing', async (t) => {
  const db = await database('latest')
  t.after(() => db.close())
  // The table allows only the two types today, and the notice to friends knows no other.
  await db.exec('alter table public.activity_events drop constraint activity_events_event_type_check; alter table public.activity_events disable trigger user')
  await db.exec(event(id(300), OWNER, 'something_else', { badge_title: 'Globetrotter' }))
  assert.equal(await as(db, FRIEND, INSERT, [FRIEND, OWNER, id(300), 'cheers'], true), 1)
  assert.deepEqual(await notices(db), [])
})

test('criteria 7 and 8: after a block or an ended friendship, changing an earlier reaction does what it did before, and sends nothing', async (t) => {
  const block = `insert into public.user_blocks (blocker_id, blocked_id) values ('${OWNER}', '${FRIEND}')`
  const unfriend = `delete from public.friendships where requester_id = '${OWNER}' and addressee_id = '${FRIEND}'`
  for (const [what, sql] of [['block', block], ['ended friendship', unfriend]]) {
    const outcomes = []
    // Only this migration on top of production, so the comparison measures #622 alone.
    for (const state of ['production', 'applied'] as const) {
      const db = await database(state)
      t.after(() => db.close())
      await react(db, 'cheers')
      await db.exec(sql)
      await db.exec('delete from public.notifications')
      const changed = await as(db, FRIEND, CHANGE, [FRIEND, BADGE, 'nice'])
      await assert.rejects(react(db, 'fire'), REFUSED, what)
      outcomes.push({ changed, stored: await reactions(db) })
      assert.deepEqual(await notices(db), [], what)
    }
    assert.deepEqual(outcomes[1], outcomes[0], what)
  }
})

test('criterion 1: the function is private, security definer, and only the server may execute it', async () => {
  const { rows } = await latest.query(`
    select prosecdef, proconfig,
      has_function_privilege('service_role', oid, 'execute') as server,
      has_function_privilege('authenticated', oid, 'execute') as signed_in,
      has_function_privilege('anon', oid, 'execute') as signed_out,
      exists (select 1 from aclexplode(proacl) where grantee = 0) as everyone,
      oid::regprocedure::text as name
    from pg_proc where proname = 'notify_activity_milestone_reaction'`)
  assert.deepEqual(rows, [{
    prosecdef: true, proconfig: ['search_path=public'], server: true, signed_in: false, signed_out: false, everyone: false,
    name: 'private.notify_activity_milestone_reaction()',
  }])
})

test('criteria 2, 9 and 10: it runs on both starting states and twice, changes no other rule, and its undo restores production', async (t) => {
  const [db, local] = [await database('production'), await database('local')]
  t.after(() => Promise.all([db.close(), local.close()]))
  const name = (rule: { kind: string; name: string }) => `${rule.kind} ${rule.name}`
  const added = ['function private.notify_activity_milestone_reaction()', `trigger activity_milestone_reactions ${TRIGGER}`]
  const before = await rules(db)
  assert.equal(before.some((rule) => name(rule).includes('milestone_reaction()') || rule.name.endsWith(TRIGGER)), false, 'production has neither')
  assert.ok((await rules(local)).some((rule) => name(rule) === 'function notify_activity_milestone_reaction()'), 'the local state has the old function')

  await db.exec(migration())
  const after = await rules(db)
  assert.deepEqual(after.filter((rule) => added.includes(name(rule))).map(name), added)
  assert.deepEqual(after.filter((rule) => !added.includes(name(rule))), before)
  const { is: trigger } = after.find((rule) => name(rule) === added[1])!
  assert.match(trigger, /AFTER INSERT OR UPDATE OF reaction_type ON public\.activity_milestone_reactions FOR EACH ROW WHEN \(\(pg_trigger_depth\(\) = 0\)\) EXECUTE FUNCTION private\.notify_activity_milestone_reaction\(\)/)

  await db.exec(migration())
  assert.deepEqual(await rules(db), after, 'a second run changes nothing')
  await local.exec(migration())
  assert.deepEqual(await rules(local), after, 'the local state ends the same')
  await react(local, 'cheers')
  assert.deepEqual(await notices(local), [badgeNotice('cheers')])

  await react(db, 'cheers')
  await db.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(db), before)
  await react(db, 'fire')
  assert.deepEqual(await notices(db), [badgeNotice('cheers')], 'the notice already sent stays, and no new one comes')

  await db.exec(migration())
  assert.deepEqual(await rules(db), after, 'it can be applied again')
})
