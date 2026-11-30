/**
 * Edge Function: evaluate-habit-tax
 *
 * Dipanggil oleh cron/server internal untuk mengevaluasi Habit Tax harian.
 * Service role key TIDAK pernah dikirim oleh klien; akses dilindungi CRON_SECRET.
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Perbandingan string panjang tetap sederhana untuk secret cron. */
function secureEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret) return json({ error: 'CRON_SECRET belum dikonfigurasi' }, 503);

    const token = (req.headers.get('Authorization') ?? '').match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
    if (!secureEqual(token, secret)) return json({ error: 'Unauthorized' }, 401);

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceKey) {
      return json({ error: 'SUPABASE_URL / SERVICE_ROLE_KEY belum dikonfigurasi' }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey);
    const { error } = await supabase.rpc('evaluate_habit_tax_daily');
    if (error) return json({ error: error.message }, 500);

    return json({ success: true, evaluated_at: new Date().toISOString() });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message.slice(0, 300) : 'Error tidak diketahui' },
      500
    );
  }
});
