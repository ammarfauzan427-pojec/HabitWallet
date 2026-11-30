/**
 * Supabase Client Configuration for HabitWallet
 * Uses Expo-compatible Supabase client
 */

import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

// Supabase URL and Anon Key from environment variables
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '[Supabase] Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. ' +
    'Make sure .env file exists with these values.'
  );
}

/**
 * Supabase client instance
 * Uses localStorage for session persistence on web
 * Uses SecureStore on native (via expo-secure-store adapter if needed)
 */
export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '', {
  auth: {
    // For Expo, we need to handle storage differently
    storage: Platform.OS === 'web' ? undefined : {
      getItem: async (key: string) => {
        // Use expo-secure-store or async-storage on native
        try {
          const { default: SecureStore } = await import('expo-secure-store');
          return await SecureStore.getItemAsync(key);
        } catch {
          return null;
        }
      },
      setItem: async (key: string, value: string) => {
        try {
          const { default: SecureStore } = await import('expo-secure-store');
          await SecureStore.setItemAsync(key, value);
        } catch {
          // Ignore errors on native if SecureStore not available
        }
      },
      removeItem: async (key: string) => {
        try {
          const { default: SecureStore } = await import('expo-secure-store');
          await SecureStore.deleteItemAsync(key);
        } catch {
          // Ignore errors
        }
      },
    },
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
  // Realtime configuration
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

// ============================================================================
// Auth Helpers
// ============================================================================

/** Get current authenticated user */
export async function getCurrentUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) {
    console.error('[Supabase] Error getting user:', error.message);
    return null;
  }
  return user;
}

/** Get current session */
export async function getCurrentSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) {
    console.error('[Supabase] Error getting session:', error.message);
    return null;
  }
  return session;
}

/** Sign out current user */
export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error('[Supabase] Error signing out:', error.message);
    throw error;
  }
}

/** Listen to auth state changes */
export function onAuthStateChange(callback: (event: string, session: unknown) => void) {
  const { data: { subscription } } = supabase.auth.onAuthStateChange(callback);
  return subscription;
}

// ============================================================================
// Database Helpers (type-safe)
// ============================================================================

/**
 * Type-safe table access
 * Usage: supabase.from('wallets').select('*')
 */
export const tables = {
  users: supabase.from('users'),
  wallets: supabase.from('wallets'),
  transactions: supabase.from('transactions'),
  habits: supabase.from('habits'),
  habit_logs: supabase.from('habit_logs'),
  habit_finance_rules: supabase.from('habit_finance_rules'),
} as const;

// ============================================================================
// Realtime Subscriptions
// ============================================================================

/**
 * Subscribe to realtime changes for a table
 * Returns unsubscribe function
 */
export function subscribeToTable<T>(
  table: keyof typeof tables,
  filter: string,
  callback: (payload: { new: T; old: T; eventType: 'INSERT' | 'UPDATE' | 'DELETE' }) => void
) {
  const channel = supabase
    .channel(`${table}_changes`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        filter,
      },
      (payload) => {
        callback(payload as unknown as { new: T; old: T; eventType: 'INSERT' | 'UPDATE' | 'DELETE' });
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

// ============================================================================
// Edge Functions Helper
// ============================================================================

/**
 * Call a Supabase Edge Function
 * Usage: await invokeEdgeFunction('calculate-streak', { habitId })
 */
export async function invokeEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown> = {},
  options: { headers?: Record<string, string> } = {}
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(functionName, {
    body,
    headers: options.headers,
  });

  if (error) {
    console.error(`[Supabase] Edge Function ${functionName} error:`, error.message);
    throw error;
  }

  return data as T;
}

export default supabase;