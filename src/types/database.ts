/**
 * TypeScript types for HabitWallet database
 * Matches 1:1 with Supabase PostgreSQL schema and local SQLite schema
 * Use these types throughout the app for type safety
 */

// ============================================================================
// Base Types
// ============================================================================

/** UUID string format */
export type UUID = string;

/** ISO 8601 UTC timestamp string */
export type ISODateTime = string;

/** Money amount as string with 2 decimal places (from NUMERIC(15,2)) */
export type MoneyString = string;

/** Local storage: money as integer cents (sen) */
export type MoneyCents = number;

/** JSON-serializable object */
export type JsonObject = Record<string, unknown>;

// ============================================================================
// Enums (match CHECK constraints in SQL)
// ============================================================================

export type WalletType = 'cash' | 'bank' | 'ewallet' | 'other';

export type TransactionType = 'income' | 'expense' | 'habit_tax' | 'habit_reward' | 'transfer';

export type HabitFrequencyType = 'daily' | 'weekly' | 'monthly' | 'custom';

export type HabitFinanceRuleType = 'tax_on_miss' | 'reward_on_complete' | 'reward_on_streak';

// ============================================================================
// Frequency Config for habits
// ============================================================================

export interface HabitFrequencyConfig {
  /** For custom frequency: array of day numbers (0=Sun, 1=Mon, ..., 6=Sat) */
  days?: number[];
  /** For weekly: interval in weeks */
  intervalWeeks?: number;
  /** For monthly: day of month (1-31) */
  dayOfMonth?: number;
  /** Additional custom config */
  [key: string]: unknown;
}

// ============================================================================
// Trigger Condition for habit finance rules
// ============================================================================

export interface HabitFinanceTriggerCondition {
  /** For reward_on_streak: required streak count */
  streak?: number;
  /** For custom conditions */
  [key: string]: unknown;
}

// ============================================================================
// Supabase Types (matching PostgreSQL schema exactly)
// ============================================================================

export interface SupabaseUser {
  id: UUID;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

export interface SupabaseWallet {
  id: UUID;
  user_id: UUID;
  name: string;
  type: WalletType;
  currency: string;
  balance: MoneyString; // NUMERIC(15,2)
  is_default: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

export interface SupabaseTransaction {
  id: UUID;
  user_id: UUID;
  wallet_id: UUID;
  habit_id: UUID | null;
  type: TransactionType;
  category: string;
  amount: MoneyString; // NUMERIC(15,2)
  description: string | null;
  transaction_date: ISODateTime;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

export interface SupabaseHabit {
  id: UUID;
  user_id: UUID;
  wallet_id: UUID | null;
  name: string;
  description: string | null;
  frequency_type: HabitFrequencyType;
  frequency_config: HabitFrequencyConfig; // JSONB
  target_count: number;
  streak_count: number;
  longest_streak: number;
  last_completed_at: ISODateTime | null;
  is_active: boolean;
  reminder_time: string | null; // TIME format HH:MM:SS
  reminder_enabled: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

export interface SupabaseHabitLog {
  id: UUID;
  habit_id: UUID;
  user_id: UUID;
  completed_at: ISODateTime;
  is_missed: boolean;
  note: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

export interface SupabaseHabitFinanceRule {
  id: UUID;
  habit_id: UUID;
  rule_type: HabitFinanceRuleType;
  trigger_condition: HabitFinanceTriggerCondition; // JSONB
  amount: MoneyString; // NUMERIC(15,2)
  wallet_id: UUID;
  category: string;
  description: string | null;
  is_active: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: boolean;
}

// ============================================================================
// Local SQLite Types (matching local schema exactly)
// ============================================================================

export interface LocalUser {
  id: UUID;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

export interface LocalWallet {
  id: UUID;
  user_id: UUID;
  name: string;
  type: WalletType;
  currency: string;
  balance_cents: MoneyCents; // INTEGER cents
  is_default: 0 | 1;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

export interface LocalTransaction {
  id: UUID;
  user_id: UUID;
  wallet_id: UUID;
  habit_id: UUID | null;
  type: TransactionType;
  category: string;
  amount_cents: MoneyCents; // INTEGER cents
  description: string | null;
  transaction_date: ISODateTime;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

export interface LocalHabit {
  id: UUID;
  user_id: UUID;
  wallet_id: UUID | null;
  name: string;
  description: string | null;
  frequency_type: HabitFrequencyType;
  frequency_config: string; // JSON as TEXT
  target_count: number;
  streak_count: number;
  longest_streak: number;
  last_completed_at: ISODateTime | null;
  is_active: 0 | 1;
  reminder_time: string | null; // HH:MM format
  reminder_enabled: 0 | 1;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

export interface LocalHabitLog {
  id: UUID;
  habit_id: UUID;
  user_id: UUID;
  completed_at: ISODateTime;
  is_missed: 0 | 1;
  note: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

export interface LocalHabitFinanceRule {
  id: UUID;
  habit_id: UUID;
  rule_type: HabitFinanceRuleType;
  trigger_condition: string; // JSON as TEXT
  amount_cents: MoneyCents; // INTEGER cents
  wallet_id: UUID;
  category: string;
  description: string | null;
  is_active: 0 | 1;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  is_synced: 0 | 1;
}

// ============================================================================
// Unified App Types (used in React components, converted from local/supabase)
// ============================================================================

export interface User {
  id: UUID;
  email: string;
  fullName: string | null;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Wallet {
  id: UUID;
  userId: UUID;
  name: string;
  type: WalletType;
  currency: string;
  balance: number; // Decimal number for UI
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Transaction {
  id: UUID;
  userId: UUID;
  walletId: UUID;
  habitId: UUID | null;
  type: TransactionType;
  category: string;
  amount: number; // Decimal number for UI
  description: string | null;
  transactionDate: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface Habit {
  id: UUID;
  userId: UUID;
  walletId: UUID | null;
  name: string;
  description: string | null;
  frequencyType: HabitFrequencyType;
  frequencyConfig: HabitFrequencyConfig;
  targetCount: number;
  streakCount: number;
  longestStreak: number;
  lastCompletedAt: Date | null;
  isActive: boolean;
  reminderTime: string | null; // HH:MM local
  reminderEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface HabitLog {
  id: UUID;
  habitId: UUID;
  userId: UUID;
  completedAt: Date;
  isMissed: boolean;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HabitFinanceRule {
  id: UUID;
  habitId: UUID;
  ruleType: HabitFinanceRuleType;
  triggerCondition: HabitFinanceTriggerCondition;
  amount: number; // Decimal for UI
  walletId: UUID;
  category: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// Sync Types
// ============================================================================

export interface SyncStatus {
  lastSyncAt: ISODateTime | null;
  pendingChanges: number;
  isOnline: boolean;
  isSyncing: boolean;
}

export interface OutboxEntry {
  id: UUID;
  tableName: string;
  recordId: UUID;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  payload: JsonObject;
  createdAt: ISODateTime;
  retryCount: number;
}

// ============================================================================
// Conversion Helpers
// ============================================================================

/** Convert Supabase MoneyString to number */
export function moneyStringToNumber(money: MoneyString): number {
  return parseFloat(money);
}

/** Convert number to MoneyString (2 decimal places) */
export function numberToMoneyString(num: number): MoneyString {
  return num.toFixed(2);
}

/** Convert Local cents to number */
export function centsToNumber(cents: MoneyCents): number {
  return cents / 100;
}

/** Convert number to Local cents */
export function numberToCents(num: number): MoneyCents {
  return Math.round(num * 100);
}

/** Convert ISODateTime string to Date */
export function isoToDate(iso: ISODateTime): Date {
  return new Date(iso);
}

/** Convert Date to ISODateTime string */
export function dateToIso(date: Date): ISODateTime {
  return date.toISOString();
}

/** Convert Supabase boolean (true/false) to Local integer (1/0) */
export function boolToInt(bool: boolean): 0 | 1 {
  return bool ? 1 : 0;
}

/** Convert Local integer (1/0) to boolean */
export function intToBool(int: 0 | 1): boolean {
  return int === 1;
}