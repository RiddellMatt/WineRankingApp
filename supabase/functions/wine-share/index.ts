/**
 * The link the app sends for a shared wine: GET /functions/v1/wine-share?id=<uuid> sends the
 * visitor to decantiwine.com/share.html, &format=json gives that page the wine, and
 * &format=card its card image. Read with the service role; the table isn't public.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { secretKey } from '../_shared/keys.ts'
import { wineShareResponse } from '../_shared/shareLinks.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL')

Deno.serve((req) =>
  wineShareResponse(
    req,
    async (id) => {
      const serviceKey = secretKey()
      if (!supabaseUrl || !serviceKey) throw new Error('Supabase settings are missing')
      const { data, error } = await createClient(supabaseUrl, serviceKey)
        .from('wine_shares')
        .select('wine_name, winery, vintage, score_label, image_path, referral_code')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return data
    },
    (path) => fetch(`${supabaseUrl}/storage/v1/object/public/share-cards/${path}`),
  ),
)
