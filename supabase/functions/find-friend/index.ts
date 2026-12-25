import { requireUser } from '../_shared/auth.ts'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { lookUpFriend } from '../_shared/friendLookup.ts'
import { captureServerError } from '../_shared/posthog.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const auth = await requireUser(req)
    if (auth instanceof Response) return auth
    const body = await req.json().catch(() => null)
    const answer = await lookUpFriend(auth.admin, auth.user, body?.email)
    return jsonResponse(answer.body, answer.status)
  } catch (err) {
    console.error(err)
    await captureServerError('find-friend', err)
    return jsonResponse({ error: 'Could not look up that account. Try again.' }, 500)
  }
})
