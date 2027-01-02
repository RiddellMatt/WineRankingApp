/**
 * Supabase's email sign-up and guest save for the stand-in server, with "Confirm email" on or off (#931).
 * Written from the server's own code (supabase/auth, internal/api: signup, user, resend, verify, token), so a
 * check can show what the app does with its answers. A first confirmation drops the earlier password, as
 * supabase/migrations/20270115_new_email_drops_earlier_password.sql does (#1049). It proves nothing about
 * the live project: no email is sent.
 *
 *   const mail = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
 *   await openApp({ account: 'guest', routes: mail.routes })
 *   mail.code('ann@example.com') // the last code sent there
 *   mail.minute() // later, so another may be sent
 */
import { NOW, USER_ID } from './backend.mjs'

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const OWN_CODE = 'POST rpc/is_my_email_code'
const reply = (body, status = 200) => ({ status, body })
const refuse = (status, code, message) => reply({ code, message }, status)

/** Supabase never gives out a refresh token twice, and the app relies on that after a sign-out. */
let sessions = 0

/** `user`: the guest who has the app open, if any. `taken`: confirmed accounts, as address to password. */
export function confirmEmail({ on = true, user = null, taken = {}, clock = () => NOW } = {}) {
  let time = 1_000_000
  let codes = 100_000
  const people = new Map()
  const add = (id, fields) => people.set(id, { password: null, sentAt: null, code: null, confirmed: true, ...fields, user: { id, aud: 'authenticated', role: 'authenticated', email: '', app_metadata: {}, user_metadata: {}, identities: [], created_at: '2026-06-17T15:59:00Z', ...fields.user } })
  if (user) add(user.id, { user: structuredClone(user) })
  for (const [email, password] of Object.entries(taken)) add(`taken-${email}`, { password, user: { email } })

  const mail = {
    on,
    /** Every code sent: to whom, for what, and the code. */
    sent: [],
    /** Every request, as `POST signup`, with its body. */
    asked: [],
    people,
    /** One answer to the next request of a kind: `'lost'` does the work but the answer never arrives, null drops the request, or an answer. */
    next: {},
    minute: () => void (time += 61_000),
    wait: (seconds) => void (time += seconds * 1000),
    code: (email) => mail.sent.filter((one) => one.to === email).at(-1)?.code,
    /** Adds an account of its own, with a code that belongs to it. */
    otherAccount: (id, email, password) => {
      add(id, { user: { id, is_anonymous: true } })
      return doing['PUT user']({ headers: { authorization: `Bearer ${session(people.get(id)).access_token}` }, body: { email, password } })
    },
    /** The person with this address or id. */
    find: (who) => [...people.values()].find((one) => one.user.id === who || (one.user.email && one.user.email === who)),
  }

  /** `method`: how they signed in, as Supabase writes it in the token; a renewal keeps it. */
  const session = (person, method = person.method) => {
    person.method = method
    const exp = Math.floor(clock() / 1000) + 86_400
    const { id, is_anonymous } = person.user
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated', is_anonymous: Boolean(is_anonymous), amr: [{ method: method ?? 'anonymous', timestamp: exp - 86_400 }] })}.sig`, refresh_token: `mail.${id}.${++sessions}`, token_type: 'bearer', expires_in: 86_400, expires_at: exp, user: structuredClone(person.user) }
  }
  const whose = ({ headers = {} }) => {
    const token = (headers.authorization ?? headers.Authorization ?? '').split('.')[1]
    return token ? people.get(JSON.parse(Buffer.from(token, 'base64url').toString()).sub) : undefined
  }
  const tooSoon = (sentAt) => (sentAt != null && time - sentAt < 60_000
    ? refuse(429, 'over_email_send_rate_limit', `For security purposes, you can only request this after ${Math.ceil((60_000 - time + sentAt) / 1000)} seconds.`)
    : null)
  const give = (person, to, flow) => {
    person.code = { flow, to, digits: String(++codes) }
    mail.sent.push({ to, flow, code: person.code.digits })
  }
  /** Null once sent; a refusal within a minute of the last one, whatever its address. */
  function send(person, to, flow) {
    const refused = tooSoon(person.sentAt)
    if (refused) return refused
    person.sentAt = time
    give(person, to, flow)
    return null
  }
  const confirm = (person, email) => {
    Object.assign(person, { confirmed: true, code: null })
    Object.assign(person.user, { email, is_anonymous: false, app_metadata: { provider: 'email', providers: ['email'] }, identities: [{ provider: 'email', id: 'mail' }] })
    delete person.user.new_email
  }

  const doing = {
    'POST signup': ({ body }) => {
      if (!body?.email) return undefined
      const email = body.email.toLowerCase()
      let person = mail.find(email)
      if (person?.confirmed) {
        // The same answer as for a new account, so it doesn't say who has one.
        return mail.on ? reply({ id: 'made-up', aud: 'authenticated', email, identities: [] }) : refuse(422, 'user_already_exists', 'User already registered')
      }
      if (!person) {
        // The first person is the one whose tables the stand-in has.
        const id = people.has(USER_ID) ? `new-${email}` : USER_ID
        add(id, { password: body.password, confirmed: false, user: { email, is_anonymous: false, user_metadata: body.data ?? {} } })
        person = people.get(id)
      }
      if (!mail.on) return confirm(person, email), reply(session(person, 'password'))
      const refused = send(person, email, 'signup')
      if (refused && person.sentAt === null) people.delete(person.user.id)
      return refused ?? reply({ ...person.user, identities: [{ provider: 'email', id: 'mail' }] })
    },
    'POST resend': ({ body }) => {
      const person = mail.find(body.email.toLowerCase())
      if (!person || person.confirmed || body.type !== 'signup') return reply({})
      return send(person, person.user.email, 'signup') ?? reply({})
    },
    'POST verify': ({ body }) => {
      const flow = { email: 'signup', email_change: 'guest_save', recovery: 'recovery' }[body.type]
      const person = [...people.values()].find(({ code }) => code && code.flow === flow && code.to === body.email.toLowerCase() && code.digits === body.token)
      if (!person) return refuse(403, 'otp_expired', 'Token has expired or is invalid')
      // As the server does for a reset code, and our migration 20270115 for a sign-up code. A guest's own stays.
      if (flow !== 'guest_save' && !person.confirmed) person.password = null
      confirm(person, person.code.to)
      return reply(session(person, 'otp'))
    },
    // Its email works for anyone who has an account here, confirmed or not, and its limit is its own.
    'POST recover': ({ body }) => {
      const person = mail.find(body.email.toLowerCase())
      if (!person) return reply({})
      const refused = tooSoon(person.resetAt)
      if (refused) return refused
      person.resetAt = time
      give(person, person.user.email, 'recovery')
      return reply({})
    },
    'POST token': ({ url, body }) => {
      const grant = new URL(url).searchParams.get('grant_type')
      if (grant === 'refresh_token') {
        const person = people.get(String(body.refresh_token).split('.')[1]) ?? (user && people.get(user.id))
        return person ? reply(session(person)) : undefined
      }
      if (grant !== 'password') return undefined
      const person = mail.find(body.email.toLowerCase())
      if (!person || person.password !== body.password) return refuse(400, 'invalid_credentials', 'Invalid login credentials')
      return person.confirmed ? reply(session(person, 'password')) : refuse(400, 'email_not_confirmed', 'Email not confirmed')
    },
    // Ours, not Supabase's (20270119_own_email_code.sql): only a guest's own newest code, and five tries for each.
    [OWN_CODE]: (request) => {
      const code = whose(request)?.code
      if (code?.flow !== 'guest_save') return reply(false)
      code.tries = (code.tries ?? 0) + 1
      return reply(code.tries <= 5 && code.digits === request.body.code)
    },
    'GET user': (request) => (whose(request) ? reply(structuredClone(whose(request).user)) : undefined),
    'PUT user': (request) => {
      const { body } = request
      const person = whose(request)
      if (!person) return undefined
      const email = body.email?.toLowerCase()
      if (body.password && person.user.is_anonymous && !email) return refuse(422, 'validation_failed', 'Updating password of an anonymous user without an email or phone is not allowed')
      if (email && email !== person.user.email && mail.find(email)) return refuse(422, 'email_exists', 'A user with this email address has already been registered')
      // bcrypt's limit, which the server enforces.
      if (body.password?.length > 72) return refuse(422, 'validation_failed', 'Password cannot be longer than 72 characters')
      if (body.password && body.password === person.password) return refuse(422, 'same_password', 'New password should be different from the old password.')
      if (email && email !== person.user.email) {
        if (!mail.on && person.user.is_anonymous) confirm(person, email)
        else {
          // Everything in one transaction: refused, the password isn't kept either.
          const refused = send(person, email, 'guest_save')
          if (refused) return refused
          person.user.new_email = email
        }
      }
      if (body.password) person.password = body.password
      Object.assign(person.user, { user_metadata: { ...person.user.user_metadata, ...body.data } })
      return reply(structuredClone(person.user))
    },
  }

  /** Answers one auth request, or undefined for one it doesn't know. */
  mail.handle = (request) => {
    const what = `${request.method} ${new URL(request.url).pathname.replace(/^\/(auth|rest)\/v1\//, '')}`
    if (!doing[what]) return undefined
    mail.asked.push({ what, body: request.body })
    const next = mail.next[what]
    delete mail.next[what]
    if (next === null || (next && next !== 'lost')) return next
    const answer = doing[what](request)
    return next === 'lost' ? null : answer
  }
  mail.routes = Object.fromEntries(Object.keys(doing).map((what) => [what.replace(' ', what === OWN_CODE ? ' /rest/v1/' : ' /auth/v1/'), mail.handle]))
  return mail
}
