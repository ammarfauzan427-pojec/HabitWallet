/**
 * Utilitas uang untuk HabitWallet
 * Aturan AGENTS.md: Uang wajib NUMERIC(15,2) di PostgreSQL, atau integer satuan terkecil (sen).
 * TIDAK boleh memakai FLOAT/REAL untuk perhitungan uang.
 *
 * Semua perhitungan uang dilakukan dengan integer cents (sen) untuk menghindari
 * presisi desimal biner yang bermasalah dengan floating point.
 */

/** Konversi jumlah desimal (rupiah) ke integer cents (sen) */
export function toCents(amount: number | string): number {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return Math.round(num * 100);
}

/** Konversi integer cents (sen) ke jumlah desimal untuk ditampilkan di UI */
export function fromCents(cents: number): number {
  return cents / 100;
}

/** Format cents ke string mata uang Indonesia (IDR) */
export function formatIDR(cents: number): string {
  const rupiah = fromCents(cents);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupiah);
}

/** Format cents ke string desimal sederhana (contoh: "50.000") */
export function formatNumber(cents: number): string {
  const rupiah = fromCents(cents);
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupiah);
}

/** Hitung saldo baru setelah penambahan/pengurangan */
export function calculateBalance(currentCents: number, deltaCents: number): number {
  return currentCents + deltaCents;
}

/** Validasi jumlah uang: harus lebih dari 0 dan dalam rentang valid */
export function isValidAmount(cents: number): boolean {
  return Number.isInteger(cents) && cents > 0 && cents <= 999_999_999_999; // max ~999 milyar rupiah
}