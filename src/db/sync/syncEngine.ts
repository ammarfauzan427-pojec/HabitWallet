/**
 * Engine Sinkronisasi Dua Arah Offline-First untuk HabitWallet
 * 
 * Arsitektur:
 * - Push: mengirim antrean data lokal (is_synced = 0) ke Supabase
 * - Pull: menarik pembaruan dari server tanpa menimpa data lokal belum sinkron
 * - Konflik: last-write-wins berdasarkan updated_at (UTC)
 */

import { supabase, isSupabaseConfigured } from '@/db/supabase/client';
import {
  getPendingOutbox,
  addToOutbox,
  removeFromOutbox,
  incrementOutboxRetry,
  getLastSyncTimestamp,
  setLastSyncTimestamp,
  getWalletsLocal,
  getTransactionsLocal,
  getHabitsLocal,
  getHabitLogsLocal,
  getHabitFinanceRulesLocal,
} from '@/db/local/database';
import { nowUTC } from '@/db/local/schema';
import type {
  LocalWallet,
  LocalTransaction,
  LocalHabit,
  LocalHabitLog,
  LocalHabitFinanceRule,
  LocalUser,
} from '@/types/database';

/** Status sinkronisasi */
export type SyncStatus = {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  pendingCount: number;
  error: string | null;
}

/** Singleton status sinkronisasi */
let syncStatus: SyncStatus = {
  isOnline: false,
  isSyncing: false,
  lastSyncAt: null,
  pendingCount: 0,
  error: null,
}

/** Callback untuk notifikasi perubahan status */
let statusListeners: Array<(status: SyncStatus) => void> = []

/** Subscribe ke perubahan status sinkronisasi */
export function subscribeToSyncStatus(listener: (status: SyncStatus) => void) {
  statusListeners.push(listener)
  listener(syncStatus)
  return () => {
    statusListeners = statusListeners.filter((l) => l !== listener)
  }
}

function updateStatus(partial: Partial<SyncStatus>) {
  syncStatus = { ...syncStatus, ...partial }
  statusListeners.forEach((l) => l(syncStatus))
}

/** Cek status koneksi internet (dipanggil dari luar dengan NetInfo) */
export function setOnlineStatus(isOnline: boolean) {
  updateStatus({ isOnline })
}

/** Jalankan sinkronisasi penuh (push + pull) */
export async function syncAll(userId: string): Promise<void> {
  if (syncStatus.isSyncing) return
  if (!isSupabaseConfigured) {
    updateStatus({ error: 'Supabase belum dikonfigurasi — data tetap tersimpan lokal' })
    return
  }
  if (!syncStatus.isOnline) {
    updateStatus({ error: 'Tidak ada koneksi internet' })
    return
  }

  updateStatus({ isSyncing: true, error: null })

  try {
    // 1. Push data lokal ke server
    await pushLocalChanges(userId)

    // 2. Pull data dari server
    await pullRemoteChanges(userId)

    // 3. Update timestamp sinkronisasi
    const now = nowUTC()
    setLastSyncTimestamp(now)
    updateStatus({ lastSyncAt: now, isSyncing: false })

    // Hitung pending outbox
    const pending = getPendingOutbox()
    updateStatus({ pendingCount: pending.length })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sinkronisasi gagal'
    updateStatus({ error: msg, isSyncing: false })
  }
}

/** ============================================================================
 *  PUSH: Kirim antrean lokal ke Supabase
 * ============================================================================ */

async function pushLocalChanges(userId: string): Promise<void> {
  const pending = getPendingOutbox()

  for (const entry of pending) {
    try {
      switch (entry.table_name) {
        case 'users':
          await pushUser(entry)
          break
        case 'wallets':
          await pushWallet(entry)
          break
        case 'transactions':
          await pushTransaction(entry)
          break
        case 'habits':
          await pushHabit(entry)
          break
        case 'habit_logs':
          await pushHabitLog(entry)
          break
        case 'habit_finance_rules':
          await pushHabitFinanceRule(entry)
          break
      }

      removeFromOutbox(entry.id)
    } catch (err) {
      await incrementOutboxRetry(entry.id)
      console.error(`[Sync] Gagal push ${entry.table_name}:`, err)
    }
  }
}

async function pushUser(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalUser>
  const { error } = await supabase.from('users').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

async function pushWallet(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalWallet>
  const { error } = await supabase.from('wallets').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

async function pushTransaction(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalTransaction>
  const { error } = await supabase.from('transactions').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

async function pushHabit(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalHabit>
  const { error } = await supabase.from('habits').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

async function pushHabitLog(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalHabitLog>
  const { error } = await supabase.from('habit_logs').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

async function pushHabitFinanceRule(entry: { record_id: string; operation: string; payload: string }) {
  const payload = JSON.parse(entry.payload) as Partial<LocalHabitFinanceRule>
  const { error } = await supabase.from('habit_finance_rules').upsert({
    id: entry.record_id,
    ...payload,
    updated_at: nowUTC(),
  })
  if (error) throw error
}

/** ============================================================================
 *  PULL: Tarik data dari Supabase tanpa menimpa data lokal belum sinkron
 * ============================================================================ */

async function pullRemoteChanges(userId: string): Promise<void> {
  const lastSync = getLastSyncTimestamp()
  const since = lastSync || '1970-01-01T00:00:00Z'

  const [walletsRes, transactionsRes, habitsRes, logsRes, rulesRes] =
    await Promise.all([
      supabase.from('wallets').select('*').eq('user_id', userId).gt('updated_at', since),
      supabase.from('transactions').select('*').eq('user_id', userId).gt('updated_at', since),
      supabase.from('habits').select('*').eq('user_id', userId).gt('updated_at', since),
      supabase.from('habit_logs').select('*').eq('user_id', userId).gt('updated_at', since),
      supabase.from('habit_finance_rules').select('*').gt('updated_at', since),
    ])

  await mergeWallets(walletsRes.data || [], userId)
  await mergeTransactions(transactionsRes.data || [], userId)
  await mergeHabits(habitsRes.data || [], userId)
  await mergeHabitLogs(logsRes.data || [])
  await mergeHabitFinanceRules(rulesRes.data || [])
}

async function mergeWallets(remote: any[], userId: string) {
  const localWallets = getWalletsLocal(userId)
  const localMap = new Map<string, LocalWallet>(
    localWallets.map((w) => [w.id, w])
  )

  for (const r of remote) {
    const local = localMap.get(r.id)
    if (!local) {
      addToOutbox('wallets', r.id, 'INSERT', r)
    } else if (r.updated_at > local.updated_at && local.is_synced === 0) {
      addToOutbox('wallets', r.id, 'UPDATE', r)
    }
  }
}

async function mergeTransactions(remote: any[], userId: string) {
  const localTxs = getTransactionsLocal(userId)
  const localMap = new Map<string, LocalTransaction>(
    localTxs.map((t) => [t.id, t])
  )

  for (const r of remote) {
    const local = localMap.get(r.id)
    if (!local) {
      addToOutbox('transactions', r.id, 'INSERT', r)
    } else if (r.updated_at > local.updated_at && local.is_synced === 0) {
      addToOutbox('transactions', r.id, 'UPDATE', r)
    }
  }
}

async function mergeHabits(remote: any[], userId: string) {
  const localHabits = getHabitsLocal(userId, false)
  const localMap = new Map<string, LocalHabit>(
    localHabits.map((h) => [h.id, h])
  )

  for (const r of remote) {
    const local = localMap.get(r.id)
    if (!local) {
      addToOutbox('habits', r.id, 'INSERT', r)
    } else if (r.updated_at > local.updated_at && local.is_synced === 0) {
      addToOutbox('habits', r.id, 'UPDATE', r)
    }
  }
}

async function mergeHabitLogs(remote: any[]) {
  for (const r of remote) {
    addToOutbox('habit_logs', r.id, 'INSERT', r)
  }
}

async function mergeHabitFinanceRules(remote: any[]) {
  for (const r of remote) {
    addToOutbox('habit_finance_rules', r.id, 'INSERT', r)
  }
}

/** ============================================================================
 *  Init monitoring (dipanggil dari komponen)
 * ============================================================================ */

export function initSyncMonitoring(
  userId: string,
  onStatusChange?: (status: SyncStatus) => void
) {
  if (onStatusChange) {
    subscribeToSyncStatus(onStatusChange)
  }
  return { syncAll: () => syncAll(userId), getStatus: () => syncStatus }
}

export function getSyncStatus(): SyncStatus {
  return { ...syncStatus }
}