import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { GUEST, PEOPLE_SQL, schemaFiles } from './support/friends-database.ts'
import { missingPrograms, startApi, token } from './support/postgrest.ts'

/**
 * Issue #1136: a guest's code is checked against their own request first. The call goes through supabase-js, a
 * real PostgREST and a real Postgres, where calls at the same moment run in connections of their own. Row by
 * row: own-email-code-database.test.ts.
 */

const skip = missingPrograms("calls at the same moment for a guest's code weren't")

test('the check of a code over HTTP', { skip }, async (t) => {
  const columns = `alter table auth.users add column email_change varchar(255), add column email_change_token_new varchar(255) default '', add column email_change_sent_at timestamptz;`
  const api = await startApi([...schemaFiles().map(({ sql }) => sql), columns, PEOPLE_SQL])
  t.after(() => api.stop())
  const client = (claims: Record<string, unknown>) =>
    createClient(api.url, token(claims), {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
    })
  const gus = client({ role: 'authenticated', sub: GUEST })
  const ask = async (code: string) => {
    const { data, error } = await gus.rpc('is_my_email_code', { code })
    assert.equal(error, null)
    return data as boolean
  }
  // Auth's own write when a code goes out, callable here so that it gets a connection of its own too.
  api.sql(`create function public.send_code(code text) returns void language sql security definer set search_path = '' as $$
    update auth.users set email_change = 'gus@example.com', email_change_sent_at = clock_timestamp(),
      email_change_token_new = 'pkce_' || encode(sha224(convert_to('gus@example.com' || code, 'UTF8')), 'hex') where id = '${GUEST}' $$;
    notify pgrst, 'reload schema';`)
  const server = client({ role: 'service_role' })
  const send = async (code: string) => {
    for (let tries = 0; tries < 50; tries++) {
      const { error } = await server.rpc('send_code', { code })
      if (!error) return
      // PostgREST hasn't heard of it yet.
      assert.equal(error.code, 'PGRST202')
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.fail('send_code never appeared')
  }

  await t.test('signed out is refused, and the tries are not in the API', async () => {
    const out = client({ role: 'anon' })
    const { status, error } = await out.rpc('is_my_email_code', { code: '111111' })
    assert.deepEqual([status, error?.code], [401, '42501'])
    for (const who of [out, gus]) assert.ok((await who.from('email_code_tries').select('*')).error)
  })

  await t.test('tries at the same moment never pass five', async () => {
    for (let round = 0; round < 8; round++) {
      await send('111111')
      // Every one has the right code, so each that counted says yes.
      const answers = await Promise.all(Array.from({ length: 40 }, () => ask('111111')))
      assert.equal(answers.filter(Boolean).length, 5)
      assert.equal(api.sql(`select tries from private.email_code_tries where user_id = '${GUEST}'`), '5')
    }
  })

  await t.test('nor while a new code is being sent: five for each', async () => {
    for (let round = 0; round < 30; round++) {
      await send('111111')
      const asks = (code: string) => Array.from({ length: 20 }, async () => [code, await ask(code)] as const)
      const answers = await Promise.all([...asks('111111'), send('222222').then(() => [null, false] as const), ...asks('222222'), ...asks('111111'), ...asks('222222')])
      for (const code of ['111111', '222222']) assert.ok(answers.filter(([asked, yes]) => asked === code && yes).length <= 5, code)
    }
  })
})
