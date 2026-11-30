/**
 * Local SQLite Schema for HabitWallet
 * Mirrors Supabase schema exactly for offline-first sync
 * Uses expo-sqlite (SQLite WebAssembly)
 */

import { SQLiteDatabase } from 'expo-sqlite';

// Satu sumber kebenaran untuk konversi uang. Jangan duplikasi implementasi di sini.
export { toCents, fromCents } from '@/utils/money';

export const LOCAL_SCHEMA_VERSION = 2;

export const CREATE_TABLES_SQL = `
-- Enable foreign keys
PRAGMA foreign_keys = ON;

-- ============================================================================
-- users table
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL, -- UUID as TEXT
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), -- ISO8601 UTC
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0 -- 0 = false, 1 = true
);

-- ============================================================================
-- wallets table
-- ============================================================================
CREATE TABLE IF NOT EXISTS wallets (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('cash', 'bank', 'ewallet', 'other')),
    currency TEXT NOT NULL DEFAULT 'IDR',
    balance_cents INTEGER NOT NULL DEFAULT 0, -- Store as integer cents (sen) to avoid float issues
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- transactions table
-- ============================================================================
CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
    habit_id TEXT REFERENCES habits(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'habit_tax', 'habit_reward', 'transfer')),
    category TEXT NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), -- Store as integer cents
    description TEXT,
    transaction_date TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- habits table
-- ============================================================================
CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wallet_id TEXT REFERENCES wallets(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    description TEXT,
    frequency_type TEXT NOT NULL CHECK (frequency_type IN ('daily', 'weekly', 'monthly', 'custom')),
    frequency_config TEXT NOT NULL DEFAULT '{}', -- JSON as TEXT
    target_count INTEGER NOT NULL DEFAULT 1,
    streak_count INTEGER NOT NULL DEFAULT 0,
    longest_streak INTEGER NOT NULL DEFAULT 0,
    last_completed_at TEXT, -- ISO8601 UTC
    is_active INTEGER NOT NULL DEFAULT 1,
    reminder_time TEXT, -- HH:MM format local time
    reminder_enabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- habit_logs table
-- ============================================================================
CREATE TABLE IF NOT EXISTS habit_logs (
    id TEXT PRIMARY KEY NOT NULL,
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    completed_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_missed INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0
);
-- Constraint "satu log per hari" dibuat sebagai expression index di bawah.
-- SQLite TIDAK mengizinkan ekspresi seperti date(completed_at) di dalam
-- table constraint UNIQUE, dan kesalahan ini menggagalkan CREATE TABLE saat startup.

-- ============================================================================
-- habit_finance_rules table
-- ============================================================================
CREATE TABLE IF NOT EXISTS habit_finance_rules (
    id TEXT PRIMARY KEY NOT NULL,
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('tax_on_miss', 'reward_on_complete', 'reward_on_streak')),
    trigger_condition TEXT NOT NULL DEFAULT '{}', -- JSON as TEXT
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), -- Store as integer cents
    wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'habit',
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_synced INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- Outbox (antrean offline-first)
-- Tabel ini WAJIB ada: semua helper create*/update* memanggil addToOutbox().
-- Tanpa tabel ini, seeding onboarding gagal dengan "no such table: outbox".
-- ============================================================================
CREATE TABLE IF NOT EXISTS outbox (
    id TEXT PRIMARY KEY NOT NULL,
    table_name TEXT NOT NULL,
    record_id TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    retry_count INTEGER NOT NULL DEFAULT 0
);

-- ============================================================================
-- Indexes for performance
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_outbox_retry_created ON outbox(retry_count, created_at);
CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id ON transactions(wallet_id);
CREATE INDEX IF NOT EXISTS idx_transactions_habit_id ON transactions(habit_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date);
CREATE INDEX IF NOT EXISTS idx_habits_user_id ON habits(user_id);
CREATE INDEX IF NOT EXISTS idx_habits_wallet_id ON habits(wallet_id);
CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_id ON habit_logs(habit_id);
CREATE INDEX IF NOT EXISTS idx_habit_logs_user_id ON habit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_habit_logs_completed_at ON habit_logs(completed_at);
CREATE INDEX IF NOT EXISTS idx_habit_finance_rules_habit_id ON habit_finance_rules(habit_id);

-- ============================================================================
-- Sync metadata table
-- ============================================================================
CREATE TABLE IF NOT EXISTS sync_metadata (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- Triggers for updated_at (SQLite doesn't have native triggers for this easily,
-- so we'll handle updated_at in application code)
-- ============================================================================
`;

/**
 * Initialize the local SQLite database with all tables
 */
export async function initializeLocalDatabase(db: SQLiteDatabase): Promise<void> {
    // execAsync menjalankan seluruh statement sekaligus (termasuk PRAGMA & komentar).
    // Pendekatan lama memecah berdasarkan ';' sehingga PRAGMA pertama terlewat.
    await db.execAsync(CREATE_TABLES_SQL);

    // Jika database lama memiliki duplikat log per hari, index gagal dibuat.
    // Jangan sampai menggagalkan startup — aplikasi tetap bisa dipakai offline.
    try {
        await db.execAsync(
            'CREATE UNIQUE INDEX IF NOT EXISTS idx_habit_logs_habit_day ON habit_logs(habit_id, date(completed_at))'
        );
    } catch (error) {
        console.warn('[LocalDB] Gagal membuat index unik habit_logs:', error);
    }

    // Set initial schema version
    await db.runAsync(
        'INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)',
        ['schema_version', LOCAL_SCHEMA_VERSION.toString()]
    );

    console.log('[LocalDB] Database initialized with schema version', LOCAL_SCHEMA_VERSION);
}

/**
 * Helper to get current UTC timestamp as ISO string
 */
export function nowUTC(): string {
    return new Date().toISOString();
}