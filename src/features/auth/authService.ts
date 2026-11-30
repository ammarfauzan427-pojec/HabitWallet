/**
 * Layanan Autentikasi HabitWallet
 * Mengintegrasikan Supabase Auth (email/password + OAuth) dengan mode Tamu (offline-first)
 * API key hanya di Edge Functions/server — klien hanya pakai supabase anon key dari .env
 */

import { supabase, getCurrentUser, getCurrentSession, signOut } from '@/db/supabase/client';
import { createUserLocal, getUserLocal, initLocalDatabase } from '@/db/local/database';
import type { LocalUser } from '@/types/database';

/** Mode autentikasi yang tersedia */
export type AuthMode = 'guest' | 'authenticated';

/** Hasil autentikasi */
export interface AuthResult {
  success: boolean;
  userId: string | null;
  error: string | null;
  mode: AuthMode;
}

/** Inisialisasi autentikasi saat aplikasi dibuka */
export async function initializeAuth(): Promise<AuthResult> {
  // Pastikan SQLite lokal sudah siap
  await initLocalDatabase();

  // Cek apakah ada sesi Supabase yang aktif
  const session = await getCurrentSession();
  if (session?.user) {
    const userId = session.user.id;
    // Pastikan user ada di SQLite lokal (sync)
    let localUser = getUserLocal(userId);
    if (!localUser) {
      createUserLocal({
        id: userId,
        email: session.user.email || '',
        full_name: session.user.user_metadata?.full_name || null,
        avatar_url: session.user.user_metadata?.avatar_url || null,
        is_synced: 1,
      });
    }
    return { success: true, userId, error: null, mode: 'authenticated' };
  }

  // Tidak ada sesi — fallback ke mode Tamu (offline-first)
  const guestUserId = await getOrCreateGuestUser();
  return { success: true, userId: guestUserId, error: null, mode: 'guest' };
}

/** Ambil atau buat user Tamu di SQLite lokal */
async function getOrCreateGuestUser(): Promise<string> {
  const guestId = 'guest-00000000-0000-0000-0000-000000000000';
  let user = getUserLocal(guestId);
  if (!user) {
    createUserLocal({
      id: guestId,
      email: 'guest@habitwallet.local',
      full_name: 'Pengguna Tamu',
      avatar_url: null,
      is_synced: 0, // Tidak akan sinkron ke Supabase (mode tamu)
    });
  }
  return guestId;
}

/** Login dengan email & password */
export async function loginWithEmail(
  email: string,
  password: string
): Promise<AuthResult> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { success: false, userId: null, error: error.message, mode: 'guest' };
  }

  if (data.user) {
    await syncUserToLocal(data.user);
    return {
      success: true,
      userId: data.user.id,
      error: null,
      mode: 'authenticated',
    };
  }

  return { success: false, userId: null, error: 'Login gagal', mode: 'guest' };
}

/** Register dengan email & password */
export async function registerWithEmail(
  email: string,
  password: string,
  fullName: string
): Promise<AuthResult> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
    },
  });

  if (error) {
    return { success: false, userId: null, error: error.message, mode: 'guest' };
  }

  if (data.user) {
    await syncUserToLocal(data.user);
    return {
      success: true,
      userId: data.user.id,
      error: null,
      mode: 'authenticated',
    };
  }

  return { success: false, userId: null, error: 'Register gagal', mode: 'guest' };
}

/** Login dengan OAuth (Google) */
export async function loginWithOAuth(provider: 'google' | 'apple' = 'google'): Promise<AuthResult> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: `${process.env.EXPO_PUBLIC_SUPABASE_URL?.replace('.supabase.co', '') || 'exp://127.0.0.1:8081'}/auth/callback`,
    },
  });

  if (error) {
    return { success: false, userId: null, error: error.message, mode: 'guest' };
  }

  // OAuth akan mengarahkan ke redirect URL, penanganan selesai di auth callback screen
  return { success: true, userId: null, error: null, mode: 'authenticated' };
}

/** Sync user Supabase ke SQLite lokal */
async function syncUserToLocal(user: { id: string; email?: string; user_metadata?: Record<string, unknown> }): Promise<void> {
  let localUser = getUserLocal(user.id);
  if (!localUser) {
    createUserLocal({
      id: user.id,
      email: user.email || '',
      full_name: (user.user_metadata as Record<string, unknown> | undefined)?.full_name as string | null,
      avatar_url: (user.user_metadata as Record<string, unknown> | undefined)?.avatar_url as string | null,
      is_synced: 1,
    });
  }
}

/** Keluar dari sesi (logout) — kembali ke mode Tamu */
export async function logout(): Promise<void> {
  try {
    await signOut();
  } catch {
    // Abaikan error logout — tetap pindah ke mode tamu
  }
}

/** Dapatkan user saat ini */
export function getAuthUserId(): string | null {
  const session = getCurrentSession();
  // Sinkron — digunakan untuk pengecekan cepat
  return null; // Diimplementasikan async di komponen yang memerlukan
}

/** Listener perubahan status auth */
export function onAuthStateChange(callback: (userId: string | null, mode: AuthMode) => void) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
      callback(session.user.id, 'authenticated');
    } else {
      callback(null, 'guest');
    }
  });
  return subscription;
}