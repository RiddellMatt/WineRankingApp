/**
 * The link the app sends for a shared wine: GET /functions/v1/wine-share?id=<uuid>.
 * Reads the share with the service role and sends the visitor to decantiwine.com/share.html.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { wineShareResponse } from '../_shared/shareLinks.ts'

Deno.serve((req) =>
  wineShareResponse(req, async (id) => {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceKey) throw new Error('Supabase settings are missing')
    const { data, error } = await createClient(supabaseUrl, serviceKey)
      .from('wine_shares')
      .select('wine_name, winery, vintage, score_label, image_path, referral_code')
      .eq('id', id)
      .maybeSingle()
    if (error) throw error
    return data
  }),
)
