/**
 * Fungsi murni untuk waktu UTC & streak kebiasaan.
 * Tidak bergantung pada SQLite/Expo agar mudah diunit-test.
 */

export function utcDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? new Date(0).toISOString().slice(0, 10)
    : date.toISOString().slice(0, 10);
}

export function addUtcDays(day: string, days: number): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Hitung streak dari tanggal-tanggal selesai (UTC).
 * Streak dianggap masih berjalan sampai akhir hari berikutnya bila hari ini
 * belum dicheck-in.
 */
export function calculateStreak(completedDates: string[], today: string): number {
  const days = [...new Set(completedDates.map((day) => day.slice(0, 10)))].sort().reverse();
  if (days.length === 0) return 0;

  const anchor = days[0] === today ? today : addUtcDays(today, -1);
  if (days[0] !== anchor) return 0;

  let streak = 0;
  let expected = anchor;
  for (const day of days) {
    if (day === expected) {
      streak += 1;
      expected = addUtcDays(expected, -1);
    } else if (day < expected) {
      break;
    }
  }
  return streak;
}

/** Denda tidak boleh membuat saldo dompet negatif. */
export function clampTaxAmount(taxCents: number, walletBalanceCents: number): number {
  if (!Number.isSafeInteger(taxCents) || taxCents <= 0) return 0;
  if (!Number.isFinite(walletBalanceCents) || walletBalanceCents <= 0) return 0;
  return Math.min(taxCents, walletBalanceCents);
}
