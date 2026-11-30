/**
 * Local SQLite Database Service for HabitWallet
 * Uses expo-sqlite for offline-first data storage
 */

import { openDatabaseSync, SQLiteDatabase, SQLiteBindValue } from 'expo-sqlite';
import {
  initializeLocalDatabase,
  CREATE_TABLES_SQL,
  LOCAL_SCHEMA_VERSION,
  toCents,
  fromCents,
  nowUTC,
} from './schema';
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
  const id = crypto.randomUUID();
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
  const fields = Object.keys(updates).filter(k => k !== 'id' && k !== 'created_at');
  if (fields.length === 0) return;

  const setClause = fields.map(f => `${f} = ?`).join(', ');
  const values = fields.map(f => (updates as Record<string, unknown>)[f]);
  values.push(nowUTC(), id);

  execute(`UPDATE users SET ${setClause}, updated_at = ? WHERE id = ?`, values as SQLiteBindValue[]);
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
  const fields = Object.keys(updates).filter(k => k !== 'id' && k !== 'created_at' && k !== 'user_id');
  if (fields.length === 0) return;

  const setClause = fields.map(f => `${f} = ?`).join(', ');
  const values = fields.map(f => (updates as Record<string, unknown>)[f]);
  values.push(nowUTC(), id);

  execute(`UPDATE wallets SET ${setClause}, updated_at = ? WHERE id = ?`, values as SQLiteBindValue[]);
  addToOutbox('wallets', id, 'UPDATE', { id, ...updates });
}

export function deleteWalletLocal(id: string): void {
  execute('DELETE FROM wallets WHERE id = ?', [id]);
  addToOutbox('wallets', id, 'DELETE', { id });
}

// ============================================================================
// Transactions
// ============================================================================

export function createTransactionLocal(tx: Omit<LocalTransaction, 'created_at' | 'updated_at'>): void {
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
  const fields = Object.keys(updates).filter(k => k !== 'id' && k !== 'created_at' && k !== 'user_id');
  if (fields.length === 0) return;

  const setClause = fields.map(f => `${f} = ?`).join(', ');
  const values = fields.map(f => (updates as Record<string, unknown>)[f]);
  values.push(nowUTC(), id);

  execute(`UPDATE transactions SET ${setClause}, updated_at = ? WHERE id = ?`, values as SQLiteBindValue[]);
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
  const fields = Object.keys(updates).filter(k => k !== 'id' && k !== 'created_at' && k !== 'user_id');
  if (fields.length === 0) return;

  const setClause = fields.map(f => `${f} = ?`).join(', ');
  const values = fields.map(f => (updates as Record<string, unknown>)[f]);
  values.push(nowUTC(), id);

  execute(`UPDATE habits SET ${setClause}, updated_at = ? WHERE id = ?`, values as SQLiteBindValue[]);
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

// Check if habit already logged for a specific date (local date)
export function isHabitLoggedForDateLocal(habitId: string, date: string): boolean {
  const row = queryFirst<{ count: number }>(
    'SELECT COUNT(*) as count FROM habit_logs WHERE habit_id = ? AND date(completed_at) = date(?)',
    [habitId, date]
  );
  return (row?.count || 0) > 0;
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
  const fields = Object.keys(updates).filter(k => k !== 'id' && k !== 'created_at' && k !== 'habit_id');
  if (fields.length === 0) return;

  const setClause = fields.map(f => `${f} = ?`).join(', ');
  const values = fields.map(f => (updates as Record<string, unknown>)[f]);
  values.push(nowUTC(), id);

  execute(`UPDATE habit_finance_rules SET ${setClause}, updated_at = ? WHERE id = ?`, values as SQLiteBindValue[]);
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
  addToOutbox,
  getPendingOutbox,
  removeFromOutbox,
  incrementOutboxRetry,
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
  isHabitLoggedForDateLocal,
  // Habit Finance Rules
  createHabitFinanceRuleLocal,
  getHabitFinanceRulesLocal,
  getHabitFinanceRuleLocal,
  updateHabitFinanceRuleLocal,
  deleteHabitFinanceRuleLocal,
  // Money
  getWalletBalanceCents,
  adjustWalletBalanceCents,
};