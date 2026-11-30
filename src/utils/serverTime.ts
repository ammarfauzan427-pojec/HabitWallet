/**
 * Sumber waktu untuk logika kebiasaan (streak / Habit Tax).
 *
 * Aturan AGENTS.md: validasi waktu memakai timestamp server UTC, bukan jam lokal.
 * Saat online kita panggil RPC `public.server_now()` (migration 003). Saat offline,
 * aplikasi tetap bisa dipakai dengan estimasi lokal, lalu dikoreksi saat sync.
 */

import { isSupabaseConfigured, supabase } from '@/db/supabase/client';
import { nowUTC } from '@/db/local/schema';

export interface HabitTimestamp {
  iso: string;
  source: 'server' | 'local-fallback';
}

/** Ambil waktu server UTC. Fallback ke waktu lokal bila offline / RPC gagal. */
export async function getHabitTimestamp(): Promise<HabitTimestamp> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.rpc('server_now');
      if (!error && typeof data === 'string' && !Number.isNaN(Date.parse(data))) {
        return { iso: new Date(data).toISOString(), source: 'server' };
      }
    } catch (error) {
      console.warn('[ServerTime] RPC gagal, pakai waktu lokal:', error);
    }
  }
  return { iso: nowUTC(), source: 'local-fallback' };
}
