/**
 * Local SQLite Database Service for HabitWallet
 * Uses expo-sqlite for offline-first data storage
 */

import { openDatabaseSync, SQLiteDatabase, SQLiteBindValue } from 'expo-sqlite';
import {
  initializeLocalDatabase,
  nowUTC,
} from './schema';
import { createId } from '@/utils/id';
import {
  LocalUser,
  LocalWallet,
  LocalTransaction,
  LocalHabit,
  LocalHabitLog,
  LocalHabitFinanceRule,
  MoneyCents,
} from '@/types/database';

// ============================================================================
// Database Instance
// ============================================================================

/** Singleton database instance */
let dbInstance: SQLiteDatabase | null = null;

/**
 * Get or create the local SQLite database
 * Uses synchronous API for simplicity in React Native
 */
export function getLocalDatabase(): SQLiteDatabase {
  if (!dbInstance) {
    dbInstance = openDatabaseSync('habitwallet.db');
    console.log('[LocalDB] Database opened: habitwallet.db');
  }
  return dbInstance;
}

/**
 * Initialize database with schema (call on app startup)
 */
export async function initLocalDatabase(): Promise<void> {
  const db = getLocalDatabase();
  await initializeLocalDatabase(db);
}

/**
 * Close database connection (call on app termination if needed)
 */
export function closeLocalDatabase(): void {
  if (dbInstance) {
    dbInstance.closeSync();
    dbInstance = null;
    console.log('[LocalDB] Database closed');
  }
}

// ============================================================================
// Generic Query Helpers
// ============================================================================

/** Execute a SELECT query and return all rows */
export function queryAll<T>(sql: string, params: SQLiteBindValue[] = []): T[] {
  const db = getLocalDatabase();
  return db.getAllSync(sql, params) as T[];
}

/** Execute a SELECT query and return first row */
export function queryFirst<T>(sql: string, params: SQLiteBindValue[] = []): T | null {
  const db = getLocalDatabase();
  return db.getFirstSync(sql, params) as T | null;
}

/** Execute INSERT/UPDATE/DELETE and return changes count */
export function execute(sql: string, params: SQLiteBindValue[] = []): number {
  const db = getLocalDatabase();
  const result = db.runSync(sql, params);
  return result.changes;
}

/** Execute INSERT and return last insert row ID */
export function insert(sql: string, params: SQLiteBindValue[] = []): string | number {
  const db = getLocalDatabase();
  const result = db.runSync(sql, params);
  return result.lastInsertRowId;
}

/** Execute multiple statements in a transaction */
export function transaction<T>(fn: () => T): T {
  const db = getLocalDatabase();
  return db.withTransactionSync(fn as () => void) as unknown as T;
}

/**
 * Whitelist kolom yang boleh di-UPDATE. Nama kolom berasal dari objek JavaScript
 * (bukan input pengguna), tetapi whitelist mencegah SQL injection jika suatu hari
 * objek tersebut berasal dari payload network.
 */
const UPDATABLE_FIELDS: Record<string, readonly string[]> = {
  users: ['email', 'full_name', 'avatar_url', 'is_synced'],
  wallets: ['name', 'type', 'currency', 'balance_cents', 'is_default', 'is_synced'],
  transactions: ['type', 'category', 'amount_cents', 'description', 'transaction_date', 'habit_id', 'is_synced'],
  habits: ['name', 'description', 'frequency_type', 'frequency_config', 'target_count', 'streak_count', 'longest_streak', 'last_completed_at', 'is_active', 'reminder_time', 'reminder_enabled', 'is_synced'],
  habit_finance_rules: ['rule_type', 'trigger_condition', 'amount_cents', 'wallet_id', 'category', 'description', 'is_active', 'is_synced'],
};

function buildUpdate(
  table: keyof typeof UPDATABLE_FIELDS,
  updates: Record<string, unknown>,
  extraExcluded: string[] = []
): { setClause: string; values: SQLiteBindValue[] } {
  const allowed = UPDATABLE_FIELDS[table];
  const excluded = new Set(['id', 'created_at', ...extraExcluded]);
  const fields = Object.keys(updates).filter((key) => allowed.includes(key) && !excluded.has(key));
  if (fields.length === 0) return { setClause: '', values: [] };

  return {
    setClause: fields.map((field) => `${field} = ?`).join(', '),
    values: fields.map((field) => {
      const value = updates[field];
      return (value === undefined ? null : value) as SQLiteBindValue;
    }),
  };
}

// ============================================================================
// Sync Metadata Helpers
// ============================================================================

export function getSyncMetadata(key: string): string | null {
  const row = queryFirst<{ value: string }>(
    'SELECT value FROM sync_metadata WHERE key = ?',
    [key]
  );
  return row?.value || null;
}

export function setSyncMetadata(key: string, value: string): void {
  execute(
    'INSERT OR REPLACE INTO sync_metadata (key, value, updated_at) VALUES (?, ?, ?)',
    [key, value, nowUTC()]
  );
}

export function getLastSyncTimestamp(): string | null {
  return getSyncMetadata('last_sync_at');
}

export function setLastSyncTimestamp(timestamp?: string): void {
  setSyncMetadata('last_sync_at', timestamp || nowUTC());
}

export function getSchemaVersion(): number {
  const version = getSyncMetadata('schema_version');
  return version ? parseInt(version, 10) : 0;
}

/** ID user yang sudah menyelesaikan onboarding (dipakai untuk routing awal). */
const ONBOARDING_USER_KEY = 'onboarding_user_id';

export function getOnboardedUserId(): string | null {
  return getSyncMetadata(ONBOARDING_USER_KEY);
}

export function setOnboardedUserId(userId: string): void {
  setSyncMetadata(ONBOARDING_USER_KEY, userId);
}

export function clearOnboardedUserId(): void {
  execute('DELETE FROM sync_metadata WHERE key = ?', [ONBOARDING_USER_KEY]);
}

// ============================================================================
// Outbox for Offline-First Sync
// ============================================================================

interface OutboxEntry {
  id: string;
  table_name: string;
  record_id: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  payload: string; // JSON string
  created_at: string;
  retry_count: number;
}

/** Add an operation to the outbox for later sync */
export function addToOutbox(
  tableName: string,
  recordId: string,
  operation: 'INSERT' | 'UPDATE' | 'DELETE',
  payload: Record<string, unknown>
): void {
  const id = createId();
  execute(
    `INSERT INTO outbox (id, table_name, record_id, operation, payload, created_at, retry_count)
     VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [id, tableName, recordId, operation, JSON.stringify(payload), nowUTC()]
  );
}

/** Get pending outbox entries */
export function getPendingOutbox(limit = 50): OutboxEntry[] {
  return queryAll<OutboxEntry>(
    'SELECT * FROM outbox WHERE retry_count < 5 ORDER BY created_at ASC LIMIT ?',
    [limit]
  );
}

/** Mark outbox entry as synced (delete it) */
export function removeFromOutbox(id: string): void {
  execute('DELETE FROM outbox WHERE id = ?', [id]);
}

/** Increment retry count for failed sync */
export function incrementOutboxRetry(id: string): void {
  execute('UPDATE outbox SET retry_count = retry_count + 1 WHERE id = ?', [id]);
}

/**
 * Tandai baris lokal sebagai tersinkron TANPA menambah entri outbox baru.
 * Dipakai engine sync setelah push berhasil.
 */
export function markLocalSynced(tableName: string, id: string): void {
  const allowed = ['users', 'wallets', 'transactions', 'habits', 'habit_logs', 'habit_finance_rules'];
  if (!allowed.includes(tableName)) return;
  execute(`UPDATE ${tableName} SET is_synced = 1 WHERE id = ?`, [id]);
}

/** Tulis baris hasil pull langsung ke SQLite dengan is_synced = 1. */
export function upsertLocalSynced(
  tableName: string,
  row: Record<string, unknown>
): void {
  const columns = {
    users: ['id', 'email', 'full_name', 'avatar_url', 'created_at', 'updated_at', 'is_synced'],
    wallets: ['id', 'user_id', 'name', 'type', 'currency', 'balance_cents', 'is_default', 'created_at', 'updated_at', 'is_synced'],
    transactions: ['id', 'user_id', 'wallet_id', 'habit_id', 'type', 'category', 'amount_cents', 'description', 'transaction_date', 'created_at', 'updated_at', 'is_synced'],
    habits: ['id', 'user_id', 'wallet_id', 'name', 'description', 'frequency_type', 'frequency_config', 'target_count', 'streak_count', 'longest_streak', 'last_completed_at', 'is_active', 'reminder_time', 'reminder_enabled', 'created_at', 'updated_at', 'is_synced'],
    habit_logs: ['id', 'habit_id', 'user_id', 'completed_at', 'is_missed', 'note', 'created_at', 'updated_at', 'is_synced'],
    habit_finance_rules: ['id', 'habit_id', 'rule_type', 'trigger_condition', 'amount_cents', 'wallet_id', 'category', 'description', 'is_active', 'created_at', 'updated_at', 'is_synced'],
  } as const;

  const allowed = columns[tableName as keyof typeof columns];
  if (!allowed) return;

  const entries = allowed
    .filter((column) => Object.prototype.hasOwnProperty.call(row, column))
    .map((column) => [column, row[column]] as const);
  if (entries.length === 0) return;

  const columnList = entries.map(([column]) => column).join(', ');
  const placeholders = entries.map(() => '?').join(', ');
  const values = entries.map(([, value]) => (value === undefined ? null : value)) as SQLiteBindValue[];

  execute(
    `INSERT OR REPLACE INTO ${tableName} (${columnList}) VALUES (${placeholders})`,
    values
  );
}

// ============================================================================
// Users
// ============================================================================

export function createUserLocal(user: Omit<LocalUser, 'created_at' | 'updated_at'>): void {
  const now = nowUTC();
  execute(
    `INSERT INTO users (id, email, full_name, avatar_url, created_at, updated_at, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [user.id, user.email, user.full_name, user.avatar_url, now, now, user.is_synced]
  );
  addToOutbox('users', user.id, 'INSERT', user);
}

export function getUserLocal(id: string): LocalUser | null {
  return queryFirst<LocalUser>('SELECT * FROM users WHERE id = ?', [id]);
}

export function getUserByEmailLocal(email: string): LocalUser | null {
  return queryFirst<LocalUser>('SELECT * FROM users WHERE email = ?', [email]);
}

export function updateUserLocal(id: string, updates: Partial<LocalUser>): void {
  const { setClause, values } = buildUpdate('users', updates as Record<string, unknown>);
  if (!setClause) return;

  execute(`UPDATE users SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, nowUTC(), id]);
  addToOutbox('users', id, 'UPDATE', { id, ...updates });
}

// ============================================================================
// Wallets
// ============================================================================

export function createWalletLocal(wallet: Omit<LocalWallet, 'created_at' | 'updated_at'>): void {
  const now = nowUTC();
  execute(
    `INSERT INTO wallets (id, user_id, name, type, currency, balance_cents, is_default, created_at, updated_at, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      wallet.id,
      wallet.user_id,
      wallet.name,
      wallet.type,
      wallet.currency,
      wallet.balance_cents,
      wallet.is_default,
      now,
      now,
      wallet.is_synced,
    ]
  );
  addToOutbox('wallets', wallet.id, 'INSERT', wallet);
}

export function getWalletsLocal(userId: string): LocalWallet[] {
  return queryAll<LocalWallet>('SELECT * FROM wallets WHERE user_id = ? ORDER BY is_default DESC, created_at ASC', [userId]);
}

export function getWalletLocal(id: string): LocalWallet | null {
  return queryFirst<LocalWallet>('SELECT * FROM wallets WHERE id = ?', [id]);
}

export function updateWalletLocal(id: string, updates: Partial<LocalWallet>): void {
  const { setClause, values } = buildUpdate('wallets', updates as Record<string, unknown>, ['user_id']);
  if (!setClause) return;

  execute(`UPDATE wallets SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, nowUTC(), id]);
  addToOutbox('wallets', id, 'UPDATE', { id, ...updates });
}

export function deleteWalletLocal(id: string): void {
  execute('DELETE FROM wallets WHERE id = ?', [id]);
  addToOutbox('wallets', id, 'DELETE', { id });
}

// ============================================================================
// Transactions
// ============================================================================

/** Delta saldo dompet untuk setiap jenis transaksi (integer sen). */
export function transactionBalanceDelta(type: LocalTransaction['type'], amountCents: number): number {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return 0;
  switch (type) {
    case 'income':
    case 'habit_reward':
      return amountCents;
    case 'expense':
    case 'habit_tax':
      return -amountCents;
    case 'transfer':
      // Transfer antar-dompet ditulis sebagai dua transaksi terpisah oleh pemanggil.
      return 0;
    default:
      return 0;
  }
}

export function createTransactionLocal(tx: Omit<LocalTransaction, 'created_at' | 'updated_at'>): void {
  if (!Number.isSafeInteger(tx.amount_cents) || tx.amount_cents <= 0) {
    throw new Error('Jumlah transaksi harus berupa integer sen yang positif');
  }

  // Transaksi + perubahan saldo + outbox harus atomik. Jika salah satu gagal,
  // tidak boleh ada transaksi tercatat tanpa perubahan saldo (atau sebaliknya).
  transaction(() => {
    const now = nowUTC();
    execute(
      `INSERT INTO transactions (id, user_id, wallet_id, habit_id, type, category, amount_cents, description, transaction_date, created_at, updated_at, is_synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tx.id,
        tx.user_id,
        tx.wallet_id,
        tx.habit_id,
        tx.type,
        tx.category,
        tx.amount_cents,
        tx.description,
        tx.transaction_date,
        now,
        now,
        tx.is_synced,
      ]
    );
    addToOutbox('transactions', tx.id, 'INSERT', tx);

    const delta = transactionBalanceDelta(tx.type, tx.amount_cents);
    if (delta !== 0) {
      adjustWalletBalanceCents(tx.wallet_id, delta);
    }
  });
}

export function getTransactionsLocal(
  userId: string,
  options: { walletId?: string; startDate?: string; endDate?: string; limit?: number } = {}
): LocalTransaction[] {
  let sql = 'SELECT * FROM transactions WHERE user_id = ?';
  const params: SQLiteBindValue[] = [userId];

  if (options.walletId) {
    sql += ' AND wallet_id = ?';
    params.push(options.walletId);
  }
  if (options.startDate) {
    sql += ' AND transaction_date >= ?';
    params.push(options.startDate);
  }
  if (options.endDate) {
    sql += ' AND transaction_date <= ?';
    params.push(options.endDate);
  }
  sql += ' ORDER BY transaction_date DESC';
  if (options.limit) {
    sql += ' LIMIT ?';
    params.push(options.limit);
  }

  return queryAll<LocalTransaction>(sql, params);
}

export function getTransactionLocal(id: string): LocalTransaction | null {
  return queryFirst<LocalTransaction>('SELECT * FROM transactions WHERE id = ?', [id]);
}

export function updateTransactionLocal(id: string, updates: Partial<LocalTransaction>): void {
  const { setClause, values } = buildUpdate('transactions', updates as Record<string, unknown>, ['user_id']);
  if (!setClause) return;

  execute(`UPDATE transactions SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, nowUTC(), id]);
  addToOutbox('transactions', id, 'UPDATE', { id, ...updates });
}

export function deleteTransactionLocal(id: string): void {
  execute('DELETE FROM transactions WHERE id = ?', [id]);
  addToOutbox('transactions', id, 'DELETE', { id });
}

// ============================================================================
// Habits
// ============================================================================

export function createHabitLocal(habit: Omit<LocalHabit, 'created_at' | 'updated_at'>): void {
  const now = nowUTC();
  execute(
    `INSERT INTO habits (id, user_id, wallet_id, name, description, frequency_type, frequency_config,
      target_count, streak_count, longest_streak, last_completed_at, is_active,
      reminder_time, reminder_enabled, created_at, updated_at, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      habit.id,
      habit.user_id,
      habit.wallet_id,
      habit.name,
      habit.description,
      habit.frequency_type,
      habit.frequency_config,
      habit.target_count,
      habit.streak_count,
      habit.longest_streak,
      habit.last_completed_at,
      habit.is_active,
      habit.reminder_time,
      habit.reminder_enabled,
      now,
      now,
      habit.is_synced,
    ]
  );
  addToOutbox('habits', habit.id, 'INSERT', habit);
}

export function getHabitsLocal(userId: string, activeOnly = true): LocalHabit[] {
  let sql = 'SELECT * FROM habits WHERE user_id = ?';
  const params: SQLiteBindValue[] = [userId];

  if (activeOnly) {
    sql += ' AND is_active = 1';
  }
  sql += ' ORDER BY created_at ASC';

  return queryAll<LocalHabit>(sql, params);
}

export function getHabitLocal(id: string): LocalHabit | null {
  return queryFirst<LocalHabit>('SELECT * FROM habits WHERE id = ?', [id]);
}

export function updateHabitLocal(id: string, updates: Partial<LocalHabit>): void {
  const { setClause, values } = buildUpdate('habits', updates as Record<string, unknown>, ['user_id']);
  if (!setClause) return;

  execute(`UPDATE habits SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, nowUTC(), id]);
  addToOutbox('habits', id, 'UPDATE', { id, ...updates });
}

export function deleteHabitLocal(id: string): void {
  execute('DELETE FROM habits WHERE id = ?', [id]);
  addToOutbox('habits', id, 'DELETE', { id });
}

// ============================================================================
// Habit Logs
// ============================================================================

export function createHabitLogLocal(log: Omit<LocalHabitLog, 'created_at' | 'updated_at'>): void {
  const now = nowUTC();
  execute(
    `INSERT INTO habit_logs (id, habit_id, user_id, completed_at, is_missed, note, created_at, updated_at, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      log.id,
      log.habit_id,
      log.user_id,
      log.completed_at,
      log.is_missed,
      log.note,
      now,
      now,
      log.is_synced,
    ]
  );
  addToOutbox('habit_logs', log.id, 'INSERT', log);
}

export function getHabitLogsLocal(
  habitId: string,
  options: { startDate?: string; endDate?: string; limit?: number } = {}
): LocalHabitLog[] {
  let sql = 'SELECT * FROM habit_logs WHERE habit_id = ?';
  const params: SQLiteBindValue[] = [habitId];

  if (options.startDate) {
    sql += ' AND date(completed_at) >= date(?)';
    params.push(options.startDate);
  }
  if (options.endDate) {
    sql += ' AND date(completed_at) <= date(?)';
    params.push(options.endDate);
  }
  sql += ' ORDER BY completed_at DESC';
  if (options.limit) {
    sql += ' LIMIT ?';
    params.push(options.limit);
  }

  return queryAll<LocalHabitLog>(sql, params);
}

export function getHabitLogLocal(id: string): LocalHabitLog | null {
  return queryFirst<LocalHabitLog>('SELECT * FROM habit_logs WHERE id = ?', [id]);
}

// Cek apakah kebiasaan sudah DISIELESAIKAN pada tanggal UTC tertentu.
// Log dengan is_missed = 1 bukan penyelesaian, jadi tidak boleh ditampilkan centang.
export function isHabitLoggedForDateLocal(habitId: string, date: string): boolean {
  const row = queryFirst<{ count: number }>(
    `SELECT COUNT(*) as count FROM habit_logs
     WHERE habit_id = ? AND is_missed = 0 AND date(completed_at) = date(?)`,
    [habitId, date]
  );
  return (row?.count || 0) > 0;
}

/**
 * Hapus log kebiasaan pada tanggal UTC tertentu (dipakai saat un-check).
 * DELETE juga masuk outbox agar log di Supabase ikut terhapus saat sinkronisasi.
 */
export function deleteHabitLogForDateLocal(habitId: string, date: string): number {
  const rows = queryAll<{ id: string }>(
    'SELECT id FROM habit_logs WHERE habit_id = ? AND date(completed_at) = date(?)',
    [habitId, date]
  );
  if (rows.length === 0) return 0;

  transaction(() => {
    execute(
      'DELETE FROM habit_logs WHERE habit_id = ? AND date(completed_at) = date(?)',
      [habitId, date]
    );
    for (const row of rows) {
      addToOutbox('habit_logs', row.id, 'DELETE', { id: row.id });
    }
  });
  return rows.length;
}

/** Hapus log "terlewat" saat pengguna menyelesaikan kebiasaan pada hari yang sama. */
export function deleteMissedHabitLogForDateLocal(habitId: string, date: string): number {
  const rows = queryAll<{ id: string }>(
    `SELECT id FROM habit_logs
     WHERE habit_id = ? AND is_missed = 1 AND date(completed_at) = date(?)`,
    [habitId, date]
  );
  if (rows.length === 0) return 0;

  transaction(() => {
    execute(
      'DELETE FROM habit_logs WHERE habit_id = ? AND is_missed = 1 AND date(completed_at) = date(?)',
      [habitId, date]
    );
    for (const row of rows) {
      addToOutbox('habit_logs', row.id, 'DELETE', { id: row.id });
    }
  });
  return rows.length;
}

/** Ambil seluruh log milik user (analitik tidak boleh mengambil log user lain). */
export function getAllHabitLogsLocal(userId: string): LocalHabitLog[] {
  return queryAll<LocalHabitLog>(
    'SELECT * FROM habit_logs WHERE user_id = ? ORDER BY completed_at DESC',
    [userId]
  );
}

/** Hitung log selesai untuk kebiasaan dalam rentang tanggal UTC inklusif. */
export function countCompletedLogsInRangeLocal(
  habitId: string,
  startDate: string,
  endDate: string
): number {
  const row = queryFirst<{ count: number }>(
    `SELECT COUNT(*) as count FROM habit_logs
     WHERE habit_id = ? AND is_missed = 0
       AND date(completed_at) BETWEEN date(?) AND date(?)`,
    [habitId, startDate, endDate]
  );
  return row?.count || 0;
}

/** Cek apakah transaksi habit (tax/reward) sudah pernah dibuat untuk tanggal UTC tertentu. */
export function hasHabitTransactionOnDateLocal(
  habitId: string,
  type: LocalTransaction['type'],
  date: string
): boolean {
  const row = queryFirst<{ count: number }>(
    `SELECT COUNT(*) as count FROM transactions
     WHERE habit_id = ? AND type = ? AND date(transaction_date) = date(?)`,
    [habitId, type, date]
  );
  return (row?.count || 0) > 0;
}

/** Ambil transaksi tax/reward habit pada tanggal UTC tertentu. */
export function getHabitTransactionsOnDateLocal(
  habitId: string,
  date: string,
  types: LocalTransaction['type'][] = ['habit_tax', 'habit_reward']
): LocalTransaction[] {
  if (types.length === 0) return [];
  const placeholders = types.map(() => '?').join(', ');
  return queryAll<LocalTransaction>(
    `SELECT * FROM transactions
     WHERE habit_id = ? AND type IN (${placeholders}) AND date(transaction_date) = date(?)
     ORDER BY created_at ASC`,
    [habitId, ...types, date]
  );
}

/**
 * Batalkan transaksi tax/reward habit pada tanggal UTC tertentu dan kembalikan
 * saldo dompetnya. Dipakai saat pengguna membatalkan check-in.
 */
export function reverseHabitTransactionsOnDateLocal(
  habitId: string,
  date: string
): void {
  transaction(() => {
    const rows = getHabitTransactionsOnDateLocal(habitId, date);
    for (const row of rows) {
      adjustWalletBalanceCents(row.wallet_id, -transactionBalanceDelta(row.type, row.amount_cents));
      execute('DELETE FROM transactions WHERE id = ?', [row.id]);
      addToOutbox('transactions', row.id, 'DELETE', { id: row.id });
    }
  });
}

// ============================================================================
// Habit Finance Rules
// ============================================================================

export function createHabitFinanceRuleLocal(
  rule: Omit<LocalHabitFinanceRule, 'created_at' | 'updated_at'>
): void {
  const now = nowUTC();
  execute(
    `INSERT INTO habit_finance_rules (id, habit_id, rule_type, trigger_condition, amount_cents,
      wallet_id, category, description, is_active, created_at, updated_at, is_synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rule.id,
      rule.habit_id,
      rule.rule_type,
      rule.trigger_condition,
      rule.amount_cents,
      rule.wallet_id,
      rule.category,
      rule.description,
      rule.is_active,
      now,
      now,
      rule.is_synced,
    ]
  );
  addToOutbox('habit_finance_rules', rule.id, 'INSERT', rule);
}

export function getHabitFinanceRulesLocal(habitId: string): LocalHabitFinanceRule[] {
  return queryAll<LocalHabitFinanceRule>(
    'SELECT * FROM habit_finance_rules WHERE habit_id = ? AND is_active = 1 ORDER BY created_at ASC',
    [habitId]
  );
}

export function getHabitFinanceRuleLocal(id: string): LocalHabitFinanceRule | null {
  return queryFirst<LocalHabitFinanceRule>('SELECT * FROM habit_finance_rules WHERE id = ?', [id]);
}

export function updateHabitFinanceRuleLocal(id: string, updates: Partial<LocalHabitFinanceRule>): void {
  const { setClause, values } = buildUpdate('habit_finance_rules', updates as Record<string, unknown>, ['habit_id']);
  if (!setClause) return;

  execute(`UPDATE habit_finance_rules SET ${setClause}, updated_at = ? WHERE id = ?`, [...values, nowUTC(), id]);
  addToOutbox('habit_finance_rules', id, 'UPDATE', { id, ...updates });
}

export function deleteHabitFinanceRuleLocal(id: string): void {
  execute('DELETE FROM habit_finance_rules WHERE id = ?', [id]);
  addToOutbox('habit_finance_rules', id, 'DELETE', { id });
}

// ============================================================================
// Money Helpers (using integer cents locally)
// ============================================================================

/** Get wallet balance as number (for UI) */
export function getWalletBalanceCents(walletId: string): MoneyCents {
  const wallet = getWalletLocal(walletId);
  return wallet?.balance_cents || 0;
}

/** Update wallet balance by adding/subtracting cents */
export function adjustWalletBalanceCents(walletId: string, deltaCents: MoneyCents): void {
  const wallet = getWalletLocal(walletId);
  if (!wallet) return;

  const newBalance = wallet.balance_cents + deltaCents;
  updateWalletLocal(walletId, { balance_cents: newBalance });
}

/**
 * Transfer antar-dompet: debit + kredit + dua transaksi tercatat atomik.
 * Transfer tidak mengubah total saldo, jadi kedua transaksi bertipe `transfer`
 * (delta saldo 0 di `transactionBalanceDelta`).
 */
export function transferBetweenWalletsLocal(
  userId: string,
  fromWalletId: string,
  toWalletId: string,
  amountCents: MoneyCents
): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new Error('Jumlah transfer tidak valid');
  }
  if (fromWalletId === toWalletId) {
    throw new Error('Dompet asal dan tujuan harus berbeda');
  }

  transaction(() => {
    const from = getWalletLocal(fromWalletId);
    const to = getWalletLocal(toWalletId);
    if (!from || !to || from.user_id !== userId || to.user_id !== userId) {
      throw new Error('Dompet tidak ditemukan');
    }
    if (from.balance_cents < amountCents) {
      throw new Error('Saldo dompet asal tidak cukup');
    }

    const now = nowUTC();
    adjustWalletBalanceCents(fromWalletId, -amountCents);
    adjustWalletBalanceCents(toWalletId, amountCents);

    for (const [walletId, description] of [
      [fromWalletId, `Transfer keluar ke ${to.name}`],
      [toWalletId, `Transfer masuk dari ${from.name}`],
    ] as const) {
      const tx: Omit<LocalTransaction, 'created_at' | 'updated_at'> = {
        id: createId(),
        user_id: userId,
        wallet_id: walletId,
        habit_id: null,
        type: 'transfer',
        category: 'Transfer',
        amount_cents: amountCents,
        description,
        transaction_date: now,
        is_synced: 0,
      };
      execute(
        `INSERT INTO transactions (id, user_id, wallet_id, habit_id, type, category,
          amount_cents, description, transaction_date, created_at, updated_at, is_synced)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [tx.id, tx.user_id, tx.wallet_id, tx.habit_id, tx.type, tx.category,
          tx.amount_cents, tx.description, tx.transaction_date, now, now, tx.is_synced]
      );
      addToOutbox('transactions', tx.id, 'INSERT', tx);
    }
  });
}

export default {
  getLocalDatabase,
  initLocalDatabase,
  closeLocalDatabase,
  queryAll,
  queryFirst,
  execute,
  insert,
  transaction,
  getSyncMetadata,
  setSyncMetadata,
  getLastSyncTimestamp,
  setLastSyncTimestamp,
  getSchemaVersion,
  getOnboardedUserId,
  setOnboardedUserId,
  clearOnboardedUserId,
  addToOutbox,
  getPendingOutbox,
  removeFromOutbox,
  incrementOutboxRetry,
  markLocalSynced,
  upsertLocalSynced,
  // Users
  createUserLocal,
  getUserLocal,
  getUserByEmailLocal,
  updateUserLocal,
  // Wallets
  createWalletLocal,
  getWalletsLocal,
  getWalletLocal,
  updateWalletLocal,
  deleteWalletLocal,
  // Transactions
  createTransactionLocal,
  getTransactionsLocal,
  getTransactionLocal,
  updateTransactionLocal,
  deleteTransactionLocal,
  // Habits
  createHabitLocal,
  getHabitsLocal,
  getHabitLocal,
  updateHabitLocal,
  deleteHabitLocal,
  // Habit Logs
  createHabitLogLocal,
  getHabitLogsLocal,
  getHabitLogLocal,
  getAllHabitLogsLocal,
  isHabitLoggedForDateLocal,
  deleteHabitLogForDateLocal,
  deleteMissedHabitLogForDateLocal,
  countCompletedLogsInRangeLocal,
  hasHabitTransactionOnDateLocal,
  getHabitTransactionsOnDateLocal,
  reverseHabitTransactionsOnDateLocal,
  // Habit Finance Rules
  createHabitFinanceRuleLocal,
  getHabitFinanceRulesLocal,
  getHabitFinanceRuleLocal,
  updateHabitFinanceRuleLocal,
  deleteHabitFinanceRuleLocal,
  // Money
  getWalletBalanceCents,
  adjustWalletBalanceCents,
  transferBetweenWalletsLocal,
};