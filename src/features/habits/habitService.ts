/**
 * Business logic Habit-to-Wallet (dipisah dari UI sesuai panduan proyek).
 *
 * - Streak dihitung dari tanggal UTC, bukan jam lokal perangkat.
 * - Waktu diambil dari server saat online (getHabitTimestamp), fallback lokal
 *   saat offline dan dikoreksi saat sinkronisasi.
 * - Habit Tax / Reward ditulis sebagai transaksi nyata, idempoten per tanggal,
 *   dan saldo dompet diperbarui atomik oleh createTransactionLocal().
 */

import {
  createHabitLogLocal,
  createTransactionLocal,
  deleteHabitLogForDateLocal,
  deleteMissedHabitLogForDateLocal,
  getHabitFinanceRulesLocal,
  getHabitLocal,
  getHabitLogsLocal,
  getHabitTransactionsOnDateLocal,
  getHabitsLocal,
  getWalletLocal,
  hasHabitTransactionOnDateLocal,
  isHabitLoggedForDateLocal,
  reverseHabitTransactionsOnDateLocal,
  updateHabitLocal,
} from '@/db/local/database';
import type { LocalHabit, LocalTransaction } from '@/types/database';
import { createId } from '@/utils/id';
import { addUtcDays, calculateStreak, clampTaxAmount, utcDay } from '@/utils/habitTime';

export { addUtcDays, calculateStreak, utcDay } from '@/utils/habitTime';

const LOOKBACK_DAYS = 7;

function parseTriggerStreak(rule: LocalHabit['frequency_config']): number | null {
  try {
    const parsed = JSON.parse(rule) as { streak?: unknown };
    const value = Number(parsed.streak);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function applyReward(habit: LocalHabit, userId: string, day: string, streak: number): void {
  if (hasHabitTransactionOnDateLocal(habit.id, 'habit_reward', day)) return;

  for (const rule of getHabitFinanceRulesLocal(habit.id)) {
    if (rule.rule_type !== 'reward_on_streak' && rule.rule_type !== 'reward_on_complete') continue;
    if (!Number.isSafeInteger(rule.amount_cents) || rule.amount_cents <= 0) continue;

    const target = parseTriggerStreak(rule.trigger_condition);
    if (rule.rule_type === 'reward_on_streak' && (target === null || streak < target)) continue;

    const wallet = getWalletLocal(rule.wallet_id);
    if (!wallet || wallet.user_id !== userId) continue;

    createTransactionLocal({
      id: createId(),
      user_id: userId,
      wallet_id: wallet.id,
      habit_id: habit.id,
      type: 'habit_reward',
      category: 'habit_reward',
      amount_cents: rule.amount_cents,
      description: `Reward streak ${streak} hari: ${habit.name}`,
      transaction_date: `${day}T00:00:00.000Z`,
      is_synced: 0,
    });
    return; // maksimal satu reward per habit per hari
  }
}

function applyTax(habit: LocalHabit, userId: string, day: string): boolean {
  if (hasHabitTransactionOnDateLocal(habit.id, 'habit_tax', day)) return false;

  for (const rule of getHabitFinanceRulesLocal(habit.id)) {
    if (rule.rule_type !== 'tax_on_miss') continue;
    if (!Number.isSafeInteger(rule.amount_cents) || rule.amount_cents <= 0) continue;

    const wallet = getWalletLocal(rule.wallet_id);
    if (!wallet || wallet.user_id !== userId) continue;

    // Denda tidak boleh membuat saldo negatif.
    const amount = clampTaxAmount(rule.amount_cents, wallet.balance_cents);
    if (amount <= 0) return false;

    createTransactionLocal({
      id: createId(),
      user_id: userId,
      wallet_id: wallet.id,
      habit_id: habit.id,
      type: 'habit_tax',
      category: 'habit_tax',
      amount_cents: amount,
      description: `Habit Tax terlewat: ${habit.name}`,
      transaction_date: `${day}T00:00:00.000Z`,
      is_synced: 0,
    });
    return true;
  }
  return false;
}

function completedDates(habitId: string): string[] {
  return getHabitLogsLocal(habitId)
    .filter((log) => log.is_missed === 0)
    .map((log) => utcDay(log.completed_at));
}

function recalcStreak(habitId: string, today: string): number {
  return calculateStreak(completedDates(habitId), today);
}

/** Tandai habit selesai pada tanggal UTC tertentu (idempoten). */
export function completeHabit(
  userId: string,
  habitId: string,
  timestampIso: string
): void {
  const habit = getHabitLocal(habitId);
  if (!habit || habit.user_id !== userId) return;

  const day = utcDay(timestampIso);
  if (isHabitLoggedForDateLocal(habitId, day)) return;

  // Satu log per hari (unique index). Jika denda sudah dicatat untuk hari ini,
  // hapus log missed-nya; transaksi denda tetap dipertahankan sebagai penalti.
  deleteMissedHabitLogForDateLocal(habitId, day);

  createHabitLogLocal({
    id: createId(),
    habit_id: habitId,
    user_id: userId,
    completed_at: timestampIso,
    is_missed: 0,
    note: null,
    is_synced: 0,
  });

  const streak = recalcStreak(habitId, day);
  updateHabitLocal(habitId, {
    streak_count: streak,
    longest_streak: Math.max(habit.longest_streak || 0, streak),
    last_completed_at: timestampIso,
  });
  applyReward(habit, userId, day, streak);
}

/** Batalkan penyelesaian habit dan kembalikan saldo reward/tax hari itu. */
export function uncompleteHabit(
  userId: string,
  habitId: string,
  timestampIso: string
): void {
  const habit = getHabitLocal(habitId);
  if (!habit || habit.user_id !== userId) return;

  const day = utcDay(timestampIso);
  deleteHabitLogForDateLocal(habitId, day);
  reverseHabitTransactionsOnDateLocal(habitId, day);

  const streak = recalcStreak(habitId, day);
  const remaining = getHabitLogsLocal(habitId).filter((log) => log.is_missed === 0);
  updateHabitLocal(habitId, {
    streak_count: streak,
    last_completed_at: remaining[0]?.completed_at ?? null,
  });
}

/**
 * Evaluasi kebiasaan terlewat hingga hari sebelum `timestampIso` (maks. 7 hari).
 * Dipanggil saat aplikasi dibuka / setelah sinkronisasi.
 */
export function evaluateMissedHabits(userId: string, timestampIso: string): void {
  const today = utcDay(timestampIso);

  for (const habit of getHabitLocalForUser(userId)) {
    const start = utcDay(habit.last_completed_at ?? habit.created_at);
    const firstMiss = addUtcDays(start, 1);
    let day = firstMiss < addUtcDays(today, -LOOKBACK_DAYS)
      ? addUtcDays(today, -LOOKBACK_DAYS)
      : firstMiss;

    let hasMiss = false;
    while (day < today) {
      const alreadyLogged = getHabitLogsLocal(habit.id, { startDate: day, endDate: day }).length > 0;
      if (!alreadyLogged) {
        createHabitLogLocal({
          id: createId(),
          habit_id: habit.id,
          user_id: userId,
          completed_at: `${day}T00:00:00.000Z`,
          is_missed: 1,
          note: 'Terlewat',
          is_synced: 0,
        });
        hasMiss = applyTax(habit, userId, day) || hasMiss;
      }
      day = addUtcDays(day, 1);
    }

    if (hasMiss) {
      updateHabitLocal(habit.id, { streak_count: 0 });
    }
  }
}

function getHabitLocalForUser(userId: string): LocalHabit[] {
  return getHabitsLocal(userId, false);
}

/** Dipakai UI untuk menampilkan jumlah transaksi finansial habit pada satu hari. */
export function getHabitFinanceTransactions(userId: string, habitId: string, day: string): LocalTransaction[] {
  const habit = getHabitLocal(habitId);
  if (!habit || habit.user_id !== userId) return [];
  return getHabitTransactionsOnDateLocal(habitId, day);
}
