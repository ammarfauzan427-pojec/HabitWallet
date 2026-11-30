/**
 * Edge Function: parse-quick-log
 * Parsing input teks natural bahasa Indonesia menjadi JSON terstruktur
 * untuk Quick-Log transaksi cepat.
 * 
 * Contoh input:
 * - "beli kopi 25rb" → expense, 25000, Makanan
 * - "gajian 3jt" → income, 3000000, Gaji
 * - "makan siang 50k" → expense, 50000, Makanan
 * 
 * API Key disimpan di sisi server (SUPABASE edge function env), JANGAN di kode klien.
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { text, userId, walletId } = await req.json();

    if (!text || typeof text !== 'string') {
      return new Response(
        JSON.stringify({ error: 'Parameter "text" diperlukan' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const openAIKey = Deno.env.get('OPENAI_API_KEY');
    if (!openAIKey) {
      return new Response(
        JSON.stringify({ error: 'OPENAI_API_KEY tidak dikonfigurasi di server' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Panggil OpenAI API untuk parsing
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openAIKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'system',
            content: `Anda adalah asisten parsing transaksi keuangan untuk aplikasi HabitWallet (Bahasa Indonesia).
Ubah input teks pengguna menjadi JSON dengan format:
{
  "type": "income" | "expense",
  "amount": number (dalam satuan terkecil, mis. rupiah → sen/cent),
  "category": string (kategori standar: Makanan, Transportasi, Belanja, Hiburan, Kesehatan, Gaji, Freelance, Hadiah, Lainnya),
  "suggested_wallet": string (nama dompet yang disarankan),
  "note": string (catatan singkat)
}

Aturan konversi uang Indonesia:
- "rb" atau "ribu" = ×1.000
- "jt" atau "juta" = ×1.000.000
- "m" atau "mii" = ×1.000.000
- "k" = ×1.000
- Tanpa suffix = asli

Contoh:
"beli kopi 25rb" → {"type":"expense","amount":25000,"category":"Makanan","suggested_wallet":"Kebutuhan Pokok","note":"Beli kopi"}
"gajian 3jt" → {"type":"income","amount":3000000,"category":"Gaji","suggested_wallet":"Kebutuhan Pokok","note":"Gaji bulanan"}
"makan siang 50k" → {"type":"expense","amount":50000,"category":"Makanan","suggested_wallet":"Kebutuhan Pokok","note":"Makan siang"}

Hanya kembalikan JSON, tanpa teks lain.`,
          },
          { role: 'user', content: text },
        ],
        temperature: 0.1,
        max_tokens: 200,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return new Response(
        JSON.stringify({ error: 'Gagal mem-parsing input: ' + errorText }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim() || '';

    // Parse JSON dari respons AI
    let parsed: any;
    try {
      parsed = JSON.parse(content);
    } catch {
      // Coba ekstraksi JSON dari dalam teks
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('Tidak dapat mem-parsing respons AI');
      }
    }

    // Validasi dan normalisasi hasil parsing
    const result = {
      type: parsed.type === 'income' ? 'income' : 'expense',
      amount: Math.round(Number(parsed.amount) || 0),
      category: parsed.category || 'Lainnya',
      suggested_wallet: parsed.suggested_wallet || walletId || '',
      note: parsed.note || text,
      source_text: text,
      parsed_by: 'ai',
      parsed_at: new Date().toISOString(),
    };

    return new Response(
      JSON.stringify({ success: true, data: result }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Error tidak diketahui' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});