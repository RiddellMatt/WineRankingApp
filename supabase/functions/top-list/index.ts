/**
 * Public page for a shared top-10 list (DEVELOPMENT_PLAN #34):
 * GET /functions/v1/top-list?id=<uuid>. Reads the snapshot with the service
 * role and renders escaped HTML; the table itself isn't public.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { cleanTopListItems, renderTopListHtml } from '../_shared/topListHtml.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

const missing = () =>
  htmlResponse(renderTopListHtml({ title: 'This list is no longer available', items: [] }), 404)

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 })
  }

  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!UUID_RE.test(id)) return missing()

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) {
    return htmlResponse(renderTopListHtml({ title: 'Decanti', items: [] }), 503)
  }

  const admin = createClient(supabaseUrl, serviceKey)
  const { data, error } = await admin
    .from('top_list_shares')
    .select('title, items, referral_code')
    .eq('id', id)
    .maybeSingle()
  if (error || !data) return missing()

  const items = cleanTopListItems(data.items)
  if (!items.length) return missing()

  if (req.method === 'HEAD') {
    return new Response(null, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  return htmlResponse(
    renderTopListHtml({
      title: String(data.title ?? ''),
      items,
      referralCode: data.referral_code ? String(data.referral_code) : null,
    }),
  )
})
