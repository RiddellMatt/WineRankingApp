import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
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
 * Issue #692: the rules for reactions hold however a reaction is written, on
 * both reaction tables.
 *
 * A real Postgres (PGlite, in memory) with supabase/schema.sql and the
 * migrations, asked as the app asks: the `authenticated` role with the person's
 * id in the token. The auth schema is a stand-in, and no push is sent.
 *
 * The person reacting is FRIEND. The others are named by what they are to the
 * owner in the shared set-up, and FRIEND gets the same ties to them here.
 */

const MIGRATION = '20270102_reaction_write_rules.sql'
/** Another friend of the owner's, who can see FRIEND's reactions to the owner. */
const OTHER_FRIEND = id(10)

const PEOPLE = [OWNER, FRIEND, ASKED_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER]
const number = (person: string) => Number(person.slice(-3))
const wineOf = (person: string) => id(200 + number(person))
const badgeOf = (person: string) => id(300 + number(person))
const JOURNEY = id(400)
const befriend = (from: string, to: string, status = 'accepted') =>
  `insert into public.friendships (requester_id, addressee_id, status) values ('${from}', '${to}', '${status}');`
const block = (from: string, to: string) => `insert into public.user_blocks (blocker_id, blocked_id) values ('${from}', '${to}');`
/** Written by the server, so the check that a badge is earned doesn't apply. */
const milestone = (eventId: string, person: string, type: string, payload: object) =>
  `insert into public.activity_events (id, user_id, event_type, payload) values ('${eventId}', '${person}', '${type}', '${JSON.stringify(payload)}');`

const SETUP_SQL = [
  PEOPLE_SQL,
  `insert into auth.users (id, email, raw_user_meta_data) values ('${OTHER_FRIEND}', 'person10@example.com', '{"display_name":"Name 10"}');`,
  befriend(OWNER, OTHER_FRIEND),
  befriend(FRIEND, ASKED_OWNER, 'pending'),
  befriend(FRIEND, DECLINED, 'declined'),
  befriend(FRIEND, BLOCKED_BY_OWNER),
  befriend(FRIEND, BLOCKED_OWNER),
  block(FRIEND, BLOCKED_BY_OWNER),
  block(BLOCKED_OWNER, FRIEND),
  ...PEOPLE.flatMap((person) => [
    `insert into public.wines (id, user_id, name, type, rating, added_at) values ('${wineOf(person)}', '${person}', 'Wine ${number(person)}', 'Red', 8, 1798000000000);`,
    milestone(badgeOf(person), person, 'badge_unlock', { badge_title: 'Globetrotter' }),
  ]),
  milestone(JOURNEY, OWNER, 'journey_complete', { journey_title: 'Riesling Run' }),
  // Those milestones told friends; only what reactions send is counted here.
  'delete from public.notifications;',
].join('\n')

const run = async (db: PGlite, files: { name: string; sql: string }[]) => {
  for (const { name, sql } of files) {
    await db.exec(sql).catch((error: Error) => {
      throw new Error(`${name} doesn't run: ${error.message}`)
    })
  }
}

async function database(state: 'before' | 'latest'): Promise<PGlite> {
  const db = await PGlite.create()
  await run(db, schemaFiles().filter(({ name }) => state === 'latest' || !/^\d/.test(name) || name < MIGRATION))
  await db.exec(SETUP_SQL)
  return db
}

/** One request by this person's app: how many rows it wrote, or the refusal's code. */
async function as(db: PGlite, person: string, sql: string, params: unknown[]): Promise<number | string> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: person, role: 'authenticated' })])
    await tx.exec('set local role authenticated')
    return (await tx.query(sql, params)).affectedRows ?? 0
  }).catch((error: { code?: string }) => {
    if (!error.code) throw error
    return error.code
  })
}

type Row = { reactor_id: string; target_user_id: string; thing: string; reaction_type: string }

/** The two tables. `UPSERT` is what the data API makes of the app's upsert: every column sent is set. */
const TABLES = [
  {
    table: 'activity_reactions',
    thing: 'target_wine_id',
    conflict: 'reactor_id, target_user_id, target_wine_id, event_type',
    columns: ['reactor_id', 'target_user_id', 'target_wine_id', 'event_type', 'reaction_type'],
    what: 'a wine',
    of: wineOf,
    notices: [{
      thing: wineOf(OWNER),
      payload: (reaction: string) => ({ reaction_type: reaction, wine_id: wineOf(OWNER), wine_name: 'Wine 1', event_type: 'logged' }),
    }],
  },
  {
    table: 'activity_milestone_reactions',
    thing: 'milestone_event_id',
    conflict: 'reactor_id, milestone_event_id',
    columns: ['reactor_id', 'target_user_id', 'milestone_event_id', 'reaction_type'],
    what: 'a milestone',
    of: badgeOf,
    notices: [
      {
        thing: badgeOf(OWNER),
        payload: (reaction: string) => ({ reaction_type: reaction, event_type: 'badge_unlock', milestone_event_id: badgeOf(OWNER), milestone_title: 'Globetrotter', wine_name: 'Globetrotter badge' }),
      },
      {
        thing: JOURNEY,
        payload: (reaction: string) => ({ reaction_type: reaction, event_type: 'journey_complete', milestone_event_id: JOURNEY, milestone_title: 'Riesling Run', wine_name: 'Riesling Run journey' }),
      },
    ],
  },
].map((entry) => {
  const { table, thing, columns, conflict } = entry
  const INSERT = `insert into public.${table} (${columns.join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`
  const UPSERT = `${INSERT} on conflict (${conflict}) do update set ${columns.map((column) => `${column} = excluded.${column}`).join(', ')}`
  const values = (reactor: string, target: string, about: string, reaction: string) =>
    columns.length === 5 ? [reactor, target, about, 'logged', reaction] : [reactor, target, about, reaction]
  return {
    ...entry,
    insert: (db: PGlite, by: string, reactor: string, target: string, about: string) => as(db, by, INSERT, values(reactor, target, about, 'nice')),
    /** What the app sends to react, and to change a reaction. */
    react: (db: PGlite, reaction: string, about = entry.of(OWNER), reactor = FRIEND, target = OWNER) =>
      as(db, reactor, UPSERT, values(reactor, target, about, reaction)),
    /** A plain update of FRIEND's reaction. */
    change: (db: PGlite, by: string, set: Partial<Row>) => {
      const names = Object.keys(set) as (keyof Row)[]
      return as(db, by, `update public.${table} set ${names.map((name, i) => `${name === 'thing' ? thing : name} = $${i + 2}`).join(', ')} where reactor_id = $1`, [FRIEND, ...names.map((name) => set[name])])
    },
    /** An update with no filter: it takes in every row the person may write. */
    changeAll: (db: PGlite, by: string, set: Partial<Row>) => {
      const names = Object.keys(set) as (keyof Row)[]
      return as(db, by, `update public.${table} set ${names.map((name, i) => `${name === 'thing' ? thing : name} = $${i + 1}`).join(', ')}`, names.map((name) => set[name]))
    },
    remove: (db: PGlite, by: string) => as(db, by, `delete from public.${table} where reactor_id = $1 and ${thing} = $2`, [FRIEND, entry.of(OWNER)]),
    rows: async (db: PGlite) => (await db.query<Row>(`select reactor_id, target_user_id, ${thing} as thing, reaction_type from public.${table}`)).rows,
  }
})

/** Sorted by what they say: two made in the same instant have no order of their own. */
const notices = async (db: PGlite) =>
  (await db.query(`select recipient_id, actor_id, type, payload from public.notifications
    order by payload ->> 'reaction_type', payload ->> 'wine_id', payload ->> 'milestone_event_id'`)).rows
/** A repeat within 24 hours sends nothing (#614, notification-limits-database.test.ts), so what was sent is made older. */
const aDayLater = (db: PGlite) => db.exec(`update public.notifications set created_at = created_at - interval '25 hours'`)
const noNotices = (db: PGlite) => db.exec('delete from public.notifications')
const rules = async (db: PGlite) => (await db.query<{ kind: string; name: string; is: string }>(RULES_SQL)).rows

const REFUSED = '42501'
/** By a rule, by the table's own check that nobody reacts to themselves, or because no row was found. */
const assertRefused = (answer: number | string, what: string) => assert.ok([REFUSED, '23514', 0].includes(answer), `${what} is refused, not ${answer}`)

const db = await database('latest')
/**
 * A second copy where the other rules that say the same are set aside: who may
 * read wines and milestones, and two of the tables' own checks. There, each
 * condition of the rule for a change answers on its own.
 */
const alone = await database('latest')
const OTHER_TYPE = id(500)
await alone.exec(`
  create policy test_reads_all_wines on public.wines for select to authenticated using (true);
  create policy test_reads_all_events on public.activity_events for select to authenticated using (true);
  alter table public.friendships drop constraint friendships_check;
  ${befriend(FRIEND, FRIEND)}
  alter table public.activity_events drop constraint activity_events_event_type_check;
  alter table public.activity_events disable trigger user;
  ${milestone(OTHER_TYPE, OWNER, 'something_else', {})}
`)
test.after(() => Promise.all([db.close(), alone.close()]))
/** Each test starts with no reactions, no notices and the same ties. */
test.afterEach(async () => {
  for (const each of [db, alone]) {
    await each.exec(`
      delete from public.activity_reactions; delete from public.activity_milestone_reactions; delete from public.notifications;
      delete from public.friendships where '${OWNER}' in (requester_id, addressee_id) and '${FRIEND}' in (requester_id, addressee_id);
      delete from public.user_blocks where '${OWNER}' in (blocker_id, blocked_id) and '${FRIEND}' in (blocker_id, blocked_id);
      ${befriend(OWNER, FRIEND)}
    `)
  }
})

/** Who else a reaction could be written for, and why the rule says no. */
const NOT_ALLOWED: [string, string][] = [
  ['a stranger', STRANGER],
  ['someone with a pending request', ASKED_OWNER],
  ['someone who declined', DECLINED],
  ['someone the person blocked', BLOCKED_BY_OWNER],
  ['someone who blocked the person', BLOCKED_OWNER],
  ['the person themselves', FRIEND],
]

for (const { table, what, of, notices: expected, insert, react, change, changeAll, remove, rows } of TABLES) {
  const reaction = (reaction_type: string): Row => ({ reactor_id: FRIEND, target_user_id: OWNER, thing: of(OWNER), reaction_type })

  for (const { thing, payload } of expected) {
    const notice = (type: string) => ({ recipient_id: OWNER, actor_id: FRIEND, type: 'reaction', payload: payload(type) })
    test(`allowed, criteria 2 and 5: ${table}: a friend reacts to ${payload('nice').wine_name}, changes it a day later and gets one notice for each`, async () => {
      assert.equal(await react(db, 'cheers', thing), 1)
      assert.deepEqual(await notices(db), [notice('cheers')])
      await aDayLater(db)
      assert.equal(await react(db, 'fire', thing), 1)
      assert.deepEqual(await rows(db), [{ ...reaction('fire'), thing }])
      assert.deepEqual(await notices(db), [notice('cheers'), notice('fire')])
    })
  }

  test(`allowed, criteria 2 and 5: ${table}: a friend removes a reaction, with no notice`, async () => {
    await react(db, 'cheers')
    await noNotices(db)
    assert.equal(await remove(db, FRIEND), 1)
    assert.deepEqual(await rows(db), [])
    assert.deepEqual(await notices(db), [])
  })

  for (const [who, person] of NOT_ALLOWED) {
    test(`refused, criterion 1: ${table}: a new reaction for ${who}`, async () => {
      assert.equal(await insert(db, FRIEND, FRIEND, person, of(person)), REFUSED)
      assert.equal(await react(db, 'cheers', of(person), FRIEND, person), REFUSED)
      assert.deepEqual(await rows(db), [])
      assert.deepEqual(await notices(db), [])
    })

    test(`refused, criterion 1: ${table}: a changed reaction for ${who}`, async () => {
      await react(db, 'cheers')
      await noNotices(db)
      assertRefused(await change(db, FRIEND, { target_user_id: person, thing: of(person), reaction_type: 'fire' }), who)
      assert.deepEqual(await rows(db), [reaction('cheers')])
      assert.deepEqual(await notices(db), [])
    })
  }

  test(`refused, criterion 1: ${table}: a new reaction to ${what} that isn't the recipient's`, async () => {
    assert.equal(await insert(db, FRIEND, FRIEND, OWNER, of(FRIEND)), REFUSED)
    assert.equal(await react(db, 'cheers', of(FRIEND)), REFUSED)
    assert.deepEqual(await rows(db), [])
    assert.deepEqual(await notices(db), [])
  })

  test(`refused, criterion 1: ${table}: a changed reaction to ${what} that isn't the recipient's`, async () => {
    await react(db, 'cheers')
    await noNotices(db)
    assertRefused(await change(db, FRIEND, { thing: of(FRIEND), reaction_type: 'fire' }), 'the change')
    assert.deepEqual(await rows(db), [reaction('cheers')])
    assert.deepEqual(await notices(db), [])
  })

  test(`refused, criterion 1: ${table}: a reaction in someone else's name, new or changed`, async () => {
    assert.equal(await insert(db, FRIEND, OTHER_FRIEND, OWNER, of(OWNER)), REFUSED)
    await react(db, 'cheers')
    await noNotices(db)
    assertRefused(await change(db, FRIEND, { reactor_id: OTHER_FRIEND, reaction_type: 'fire' }), 'the change')
    assert.deepEqual(await rows(db), [reaction('cheers')])
    assert.deepEqual(await notices(db), [])
  })

  const unfriend = `delete from public.friendships where requester_id = '${OWNER}' and addressee_id = '${FRIEND}'`
  const endings: [string, string, number][] = [
    ['the friendship ends', unfriend, 1],
    ['the owner blocks', block(OWNER, FRIEND), 0],
    ['the person blocks', block(FRIEND, OWNER), 0],
  ]
  for (const [ending, sql, removed] of endings) {
    const after = async () => {
      await react(db, 'cheers')
      await db.exec(sql)
      await noNotices(db)
    }

    test(`refused, criterion 3: ${table}: after ${ending}, the app's own upsert`, async () => {
      await after()
      assert.equal(await react(db, 'fire'), REFUSED)
      assert.deepEqual(await rows(db), [reaction('cheers')])
      assert.deepEqual(await notices(db), [])
    })

    test(`refused, criterion 3: ${table}: after ${ending}, a plain update`, async () => {
      await after()
      assertRefused(await change(db, FRIEND, { reaction_type: 'fire' }), 'the change')
      assert.deepEqual(await rows(db), [reaction('cheers')])
      assert.deepEqual(await notices(db), [])
    })

    test(`allowed, criterion 3: ${table}: after ${ending}, removing it ${removed ? 'works' : 'changes nothing, with no error'}`, async () => {
      await after()
      assert.equal(await remove(db, FRIEND), removed)
      assert.deepEqual(await rows(db), removed ? [] : [reaction('cheers')])
      assert.deepEqual(await notices(db), [])
    })
  }

  /*
   * An update with no filter reads no column, so the rule for reading reactions
   * has no say in the answer. Then one test per condition of the rule for a
   * change, each where nothing else says no.
   */
  test(`allowed, criterion 2: ${table}: a friend changes a reaction with an update with no filter`, async () => {
    await react(db, 'cheers')
    assert.equal(await changeAll(db, FRIEND, { reaction_type: 'fire' }), 1)
    assert.deepEqual(await rows(db), [reaction('fire')])
  })

  const refusedForAll = async (on: PGlite, first: string | null, set: Partial<Row>) => {
    await react(on, 'cheers')
    if (first) await on.exec(first)
    await noNotices(on)
    assert.equal(await changeAll(on, FRIEND, set), REFUSED)
    assert.deepEqual(await rows(on), [reaction('cheers')])
    assert.deepEqual(await notices(on), [])
  }

  for (const [ending, sql] of endings) {
    test(`refused, criterion 3: ${table}: after ${ending}, an update with no filter`, () => refusedForAll(db, sql, { reaction_type: 'fire' }))
  }

  const CONDITIONS: [string, string | null, Partial<Row>][] = [
    ['the reaction is in the name of the person writing it', null, { reactor_id: OWNER, target_user_id: FRIEND, thing: of(FRIEND) }],
    ['the reaction is to someone else', null, { target_user_id: FRIEND, thing: of(FRIEND) }],
    ['the two are friends', unfriend, { reaction_type: 'fire' }],
    ['the owner has not blocked the person', block(OWNER, FRIEND), { reaction_type: 'fire' }],
    ['the person has not blocked the owner', block(FRIEND, OWNER), { reaction_type: 'fire' }],
    [`${what} is the recipient's`, null, { thing: of(FRIEND) }],
    ...(table === 'activity_milestone_reactions'
      ? [['the milestone is a badge or a journey', null, { thing: OTHER_TYPE }] as [string, null, Partial<Row>]]
      : []),
  ]
  for (const [condition, first, set] of CONDITIONS) {
    test(`refused, criterion 1: ${table}: a change needs this on its own: ${condition}`, () => refusedForAll(alone, first, set))
  }

  test(`refused, criterion 4: ${table}: nobody changes or removes someone else's reaction`, async () => {
    await react(db, 'cheers')
    await noNotices(db)
    for (const [who, person] of [['the recipient', OWNER], ['another friend', OTHER_FRIEND], ['a stranger', STRANGER]]) {
      assertRefused(await change(db, person, { reaction_type: 'fire' }), `a change by ${who}`)
      assertRefused(await change(db, person, { reactor_id: person }), `taking over by ${who}`)
      assertRefused(await remove(db, person), `removal by ${who}`)
    }
    assert.deepEqual(await rows(db), [reaction('cheers')])
    assert.deepEqual(await notices(db), [])
  })
}

test('migration, criterion 8: it changes only the two update rules, can run twice, touches no row, and its undo restores them', async (t) => {
  const old = await database('before')
  t.after(() => old.close())
  for (const { react } of TABLES) await react(old, 'cheers')
  const stored = () => Promise.all([...TABLES.map(({ rows }) => rows(old)), notices(old)])
  const [before, storedBefore] = [await rules(old), await stored()]
  const migration = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')

  await old.exec(migration)
  const after = await rules(old)
  assert.equal(after.length, before.length)
  const changed = after.filter((rule, i) => JSON.stringify(rule) !== JSON.stringify(before[i]))
  assert.deepEqual(changed.map(({ kind, name }) => `${kind} ${name}`), TABLES.map(({ table }) => `policy public.${table} ${table}_update`).sort())

  await old.exec(migration)
  assert.deepEqual(await rules(old), after, 'a second run changes nothing')
  assert.deepEqual(await stored(), storedBefore)

  await old.exec(undoOf(MIGRATION))
  assert.deepEqual(await rules(old), before)
  await old.exec(migration)
  assert.deepEqual(await rules(old), after, 'it can be applied again')
})

test('migration, criterion 9: the check written in the file answers yes for each write rule on both tables', async () => {
  const text = readFileSync(`${DIR}/${MIGRATION}`, 'utf8')
  const check = text.slice(text.indexOf('--   select'), text.indexOf('-- Tested in')).split('\n').map((line) => line.replace(/^--\s*/, '')).join('\n')
  const { rows } = await db.query<Record<string, unknown>>(check)
  assert.equal(rows.length, 4)
  for (const { tablename, cmd, ...answers } of rows) {
    assert.equal(Object.keys(answers).length, 6)
    assert.ok(Object.values(answers).every((answer) => answer === true), `${tablename} ${cmd}: ${JSON.stringify(answers)}`)
  }
})
