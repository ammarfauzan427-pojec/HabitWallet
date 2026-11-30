/**
 * Engine Sinkronisasi Dua Arah Offline-First untuk HabitWallet
 *
 * - Push: antrean outbox (lokal) -> Supabase. DELETE benar-benar DELETE.
 * - Pull: Supabase -> SQLite lokal. Baris remote ditulis LANGSUNG ke tabel lokal
 *   dengan is_synced = 1 (tidak dimasukkan lagi ke outbox).
 * - Konflik: last-write-wins berdasarkan updated_at UTC. Baris lokal yang belum
 *   tersinkron (is_synced = 0) tidak ditimpa.
 * - Semua kegagalan jaringan/skema ditangkap per-entri/per-tabel: aplikasi offline
 *   tidak pernah menghasilkan unhandled promise rejection.
 */

import { supabase, isSupabaseConfigured } from '@/db/supabase/client';
import {
  getPendingOutbox,
  removeFromOutbox,
  incrementOutboxRetry,
  getLastSyncTimestamp,
  setLastSyncTimestamp,
  getHabitsLocal,
  markLocalSynced,
  upsertLocalSynced,
  queryFirst,
} from '@/db/local/database';
import { nowUTC } from '@/db/local/schema';
import { centsToDecimalString, toCents } from '@/utils/money';

export type SyncStatus = {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  pendingCount: number;
  error: string | null;
};

let syncStatus: SyncStatus = {
  isOnline: false,
  isSyncing: false,
  lastSyncAt: null,
  pendingCount: 0,
  error: null,
};

let statusListeners: ((status: SyncStatus) => void)[] = [];

export function subscribeToSyncStatus(listener: (status: SyncStatus) => void) {
  statusListeners.push(listener);
  listener(syncStatus);
  return () => {
    statusListeners = statusListeners.filter((l) => l !== listener);
  };
}

function updateStatus(partial: Partial<SyncStatus>) {
  syncStatus = { ...syncStatus, ...partial };
  statusListeners.forEach((listener) => listener(syncStatus));
}

export function setOnlineStatus(isOnline: boolean) {
  updateStatus({ isOnline });
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SYNC_TABLES = ['users', 'wallets', 'transactions', 'habits', 'habit_logs', 'habit_finance_rules'] as const;
type SyncTable = (typeof SYNC_TABLES)[number];

function isSyncTable(value: string): value is SyncTable {
  return (SYNC_TABLES as readonly string[]).includes(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBoolInt(value: unknown): 0 | 1 {
  return value === true || value === 1 ? 1 : 0;
}

function asInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isSafeInteger(num) ? num : fallback;
}

/** NUMERIC(15,2) dari Supabase bisa berupa string atau number. */
function asMoneyInput(value: unknown): string | number {
  return typeof value === 'number' || typeof value === 'string' ? value : 0;
}

/** Tolak nominal remote yang rusak agar NaN tidak pernah masuk ke SQLite. */
function safeRemoteCents(value: unknown): number | null {
  const cents = toCents(asMoneyInput(value));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Bandingkan updated_at dengan aman walau format lama memakai spasi. */
function isRemoteNewer(remoteUpdatedAt: string, localUpdatedAt: string): boolean {
  const remote = Date.parse(remoteUpdatedAt.replace(' ', 'T'));
  const local = Date.parse(localUpdatedAt.replace(' ', 'T'));
  if (!Number.isFinite(remote) || !Number.isFinite(local)) return false;
  return remote > local;
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return asObject(value);
  }
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return asObject(parsed);
  } catch {
    return {};
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Konversi payload SQLite (cents / 0|1 / JSON text) ke format Supabase. */
function localToRemote(table: SyncTable, local: Record<string, unknown>): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: local.id,
    updated_at: nowUTC(),
    is_synced: true,
  };

  switch (table) {
    case 'users':
      return {
        ...base,
        email: asString(local.email),
        full_name: local.full_name ?? null,
        avatar_url: local.avatar_url ?? null,
      };
    case 'wallets':
      return {
        ...base,
        user_id: local.user_id,
        name: asString(local.name),
        type: asString(local.type, 'cash'),
        currency: asString(local.currency, 'IDR'),
        balance: centsToDecimalString(asInt(local.balance_cents)),
        is_default: asBoolInt(local.is_default) === 1,
      };
    case 'transactions':
      return {
        ...base,
        user_id: local.user_id,
        wallet_id: local.wallet_id,
        habit_id: local.habit_id ?? null,
        type: asString(local.type, 'expense'),
        category: asString(local.category, 'Lainnya'),
        amount: centsToDecimalString(asInt(local.amount_cents)),
        description: local.description ?? null,
        transaction_date: asString(local.transaction_date, nowUTC()),
      };
    case 'habits':
      return {
        ...base,
        user_id: local.user_id,
        wallet_id: local.wallet_id ?? null,
        name: asString(local.name),
        description: local.description ?? null,
        frequency_type: asString(local.frequency_type, 'daily'),
        frequency_config: parseJsonObject(local.frequency_config),
        target_count: asInt(local.target_count, 1),
        streak_count: asInt(local.streak_count),
        longest_streak: asInt(local.longest_streak),
        last_completed_at: local.last_completed_at ?? null,
        is_active: asBoolInt(local.is_active) === 1,
        reminder_time: local.reminder_time ?? null,
        reminder_enabled: asBoolInt(local.reminder_enabled) === 1,
      };
    case 'habit_logs':
      return {
        ...base,
        habit_id: local.habit_id,
        user_id: local.user_id,
        completed_at: asString(local.completed_at, nowUTC()),
        is_missed: asBoolInt(local.is_missed) === 1,
        note: local.note ?? null,
      };
    case 'habit_finance_rules':
      return {
        ...base,
        habit_id: local.habit_id,
        rule_type: asString(local.rule_type, 'tax_on_miss'),
        trigger_condition: parseJsonObject(local.trigger_condition),
        amount: centsToDecimalString(asInt(local.amount_cents)),
        wallet_id: local.wallet_id,
        category: asString(local.category, 'habit'),
        description: local.description ?? null,
        is_active: asBoolInt(local.is_active) === 1,
      };
  }
}

/** Konversi baris Supabase ke format SQLite lokal. Mengabaikan kolom asing. */
function remoteToLocal(table: SyncTable, remote: Record<string, unknown>, userId: string) {
  if (remote.user_id !== undefined && remote.user_id !== userId) return null;

  const base = {
    id: asString(remote.id),
    created_at: asString(remote.created_at, nowUTC()),
    updated_at: asString(remote.updated_at, nowUTC()),
    is_synced: 1,
  };
  if (!isUuid(base.id)) return null;

  switch (table) {
    case 'users':
      return {
        ...base,
        email: asString(remote.email),
        full_name: remote.full_name ?? null,
        avatar_url: remote.avatar_url ?? null,
      };
    case 'wallets': {
      if (remote.user_id !== userId) return null;
      const balanceCents = safeRemoteCents(remote.balance);
      if (balanceCents === null) return null;
      return {
        ...base,
        user_id: userId,
        name: asString(remote.name),
        type: asString(remote.type, 'cash'),
        currency: asString(remote.currency, 'IDR'),
        balance_cents: balanceCents,
        is_default: asBoolInt(remote.is_default),
      };
    }
    case 'transactions': {
      if (remote.user_id !== userId || !isUuid(remote.wallet_id)) return null;
      const amountCents = safeRemoteCents(remote.amount);
      if (amountCents === null) return null;
      return {
        ...base,
        user_id: userId,
        wallet_id: remote.wallet_id,
        habit_id: isUuid(remote.habit_id) ? remote.habit_id : null,
        type: asString(remote.type, 'expense'),
        category: asString(remote.category, 'Lainnya'),
        amount_cents: amountCents,
        description: remote.description ?? null,
        transaction_date: asString(remote.transaction_date, base.created_at),
      };
    }
    case 'habits':
      if (remote.user_id !== userId) return null;
      return {
        ...base,
        user_id: userId,
        wallet_id: isUuid(remote.wallet_id) ? remote.wallet_id : null,
        name: asString(remote.name),
        description: remote.description ?? null,
        frequency_type: asString(remote.frequency_type, 'daily'),
        frequency_config: JSON.stringify(parseJsonObject(remote.frequency_config)),
        target_count: asInt(remote.target_count, 1),
        streak_count: asInt(remote.streak_count),
        longest_streak: asInt(remote.longest_streak),
        last_completed_at: remote.last_completed_at ?? null,
        is_active: asBoolInt(remote.is_active),
        reminder_time: asString(remote.reminder_time).slice(0, 5) || null,
        reminder_enabled: asBoolInt(remote.reminder_enabled),
      };
    case 'habit_logs':
      if (remote.user_id !== userId || !isUuid(remote.habit_id)) return null;
      return {
        ...base,
        habit_id: remote.habit_id,
        user_id: userId,
        completed_at: asString(remote.completed_at, base.created_at),
        is_missed: asBoolInt(remote.is_missed),
        note: remote.note ?? null,
      };
    case 'habit_finance_rules': {
      if (!isUuid(remote.habit_id) || !isUuid(remote.wallet_id)) return null;
      const amountCents = safeRemoteCents(remote.amount);
      if (amountCents === null) return null;
      return {
        ...base,
        habit_id: remote.habit_id,
        rule_type: asString(remote.rule_type, 'tax_on_miss'),
        trigger_condition: JSON.stringify(parseJsonObject(remote.trigger_condition)),
        amount_cents: amountCents,
        wallet_id: remote.wallet_id,
        category: asString(remote.category, 'habit'),
        description: remote.description ?? null,
        is_active: asBoolInt(remote.is_active),
      };
    }
  }
}

/** Jalankan sinkronisasi penuh (push + pull). Tidak pernah melempar ke UI. */
export async function syncAll(userId: string): Promise<void> {
  if (syncStatus.isSyncing) return;

  // User tamu tidak memiliki identitas Supabase Auth — jangan kirim data ke server.
  if (userId.startsWith('guest-')) {
    updateStatus({ error: 'Mode tamu — data tersimpan lokal saja' });
    return;
  }
  if (!isSupabaseConfigured) {
    updateStatus({ error: 'Supabase belum dikonfigurasi — data tetap tersimpan lokal' });
    return;
  }
  if (!syncStatus.isOnline) {
    updateStatus({ error: 'Tidak ada koneksi internet' });
    return;
  }

  updateStatus({ isSyncing: true, error: null });

  try {
    await pushLocalChanges(userId);
    await pullRemoteChanges(userId);

    const now = nowUTC();
    setLastSyncTimestamp(now);
    updateStatus({
      lastSyncAt: now,
      isSyncing: false,
      pendingCount: getPendingOutbox().length,
    });
  } catch (error) {
    updateStatus({ error: errorMessage(error), isSyncing: false });
  }
}

async function pushLocalChanges(userId: string): Promise<void> {
  const pending = getPendingOutbox();

  for (const entry of pending) {
    if (!isSyncTable(entry.table_name)) continue;

    const recordId = entry.record_id;
    if (!isUuid(recordId)) continue; // user tamu / ID lokal non-UUID

    try {
      const payload = asObject(JSON.parse(entry.payload));
      if (entry.operation === 'DELETE') {
        const { error } = await supabase
          .from(entry.table_name)
          .delete()
          .eq('id', recordId);
        if (error) throw error;
      } else {
        const remote = localToRemote(entry.table_name, payload);
        if (remote.user_id !== undefined && remote.user_id !== userId) continue;
        const { error } = await supabase
          .from(entry.table_name)
          .upsert(remote, { onConflict: 'id' });
        if (error) throw error;
      }

      markLocalSynced(entry.table_name, recordId);
      removeFromOutbox(entry.id);
    } catch (error) {
      console.warn(`[Sync] Gagal push ${entry.table_name}:`, error);
      incrementOutboxRetry(entry.id);
    }
  }
}

async function pullRemoteChanges(userId: string): Promise<void> {
  const since = getLastSyncTimestamp() || '1970-01-01T00:00:00Z';
  const habitIds = getHabitsLocal(userId, false).map((habit) => habit.id);

  const queries = [
    supabase.from('wallets').select('*').eq('user_id', userId).gt('updated_at', since),
    supabase.from('transactions').select('*').eq('user_id', userId).gt('updated_at', since),
    supabase.from('habits').select('*').eq('user_id', userId).gt('updated_at', since),
    supabase.from('habit_logs').select('*').eq('user_id', userId).gt('updated_at', since),
    habitIds.length > 0
      ? supabase.from('habit_finance_rules').select('*').in('habit_id', habitIds).gt('updated_at', since)
      : null,
  ] as const;

  // allSettled: satu tabel gagal (skema drift / RLS / putus jaringan) tidak
  // membatalkan tabel lain dan tidak menghasilkan unhandled rejection.
  const results = await Promise.allSettled(
    queries.map((query) => (query ? Promise.resolve(query) : Promise.resolve(null)))
  );
  const tables: SyncTable[] = ['wallets', 'transactions', 'habits', 'habit_logs', 'habit_finance_rules'];

  results.forEach((settled, index) => {
    const table = tables[index];
    if (settled.status === 'rejected') {
      console.warn(`[Sync] Pull ${table} dilewati:`, errorMessage(settled.reason));
      return;
    }
    const result = settled.value;
    if (!result) return;
    if (result.error) {
      console.warn(`[Sync] Pull ${table} dilewati:`, result.error.message);
      return;
    }
    mergeRemoteRows(table, (result.data ?? []) as Record<string, unknown>[], userId);
  });
}

function mergeRemoteRows(table: SyncTable, rows: Record<string, unknown>[], userId: string): void {
  for (const remote of rows) {
    try {
      const mapped = remoteToLocal(table, remote, userId);
      if (!mapped || !isUuid(mapped.id)) continue;

      const local = queryFirst<{ id: string; updated_at: string; is_synced: number }>(
        `SELECT id, updated_at, is_synced FROM ${table} WHERE id = ?`,
        [mapped.id]
      );

      if (!local) {
        upsertLocalSynced(table, mapped);
      } else if (
        local.is_synced === 1 &&
        isRemoteNewer(String(mapped.updated_at), String(local.updated_at))
      ) {
        upsertLocalSynced(table, mapped);
      }
    } catch (error) {
      // FK belum tersedia (misal habit belum terpull) — coba lagi di siklus berikutnya.
      console.warn(`[Sync] Gagal merge ${table}:`, error);
    }
  }
}

export function initSyncMonitoring(
  userId: string,
  onStatusChange?: (status: SyncStatus) => void
) {
  if (onStatusChange) subscribeToSyncStatus(onStatusChange);
  return { syncAll: () => syncAll(userId), getStatus: () => syncStatus };
}

export function getSyncStatus(): SyncStatus {
  return { ...syncStatus };
}
