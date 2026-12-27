/**
 * The link the app sends for a shared top 10 (DEVELOPMENT_PLAN #34):
 * GET /functions/v1/top-list?id=<uuid> sends the visitor to decantiwine.com/top.html, and
 * &format=json gives that page the snapshot. Read with the service role; the table isn't public.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { secretKey } from '../_shared/keys.ts'
import { topListResponse } from '../_shared/shareLinks.ts'

Deno.serve((req) =>
  topListResponse(req, async (id) => {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = secretKey()
    if (!supabaseUrl || !serviceKey) throw new Error('Supabase settings are missing')
    const { data, error } = await createClient(supabaseUrl, serviceKey)
      .from('top_list_shares')
      .select('title, items, referral_code')
      .eq('id', id)
      .maybeSingle()
    if (error) throw error
    return data
  }),
)
