/**
 * Utilitas uang untuk HabitWallet.
 * Aturan AGENTS.md: uang wajib NUMERIC(15,2) di PostgreSQL, atau integer satuan
 * terkecil (sen) di SQLite. TIDAK boleh memakai FLOAT/REAL untuk perhitungan uang.
 *
 * Semua input dari UI/AI berupa RUPIAH; semua penyimpanan lokal berupa INTEGER
 * sen (cents). Fungsi di sini menolak input yang tidak valid dengan NaN, sehingga
 * pemanggil wajib memakai isValidAmount() sebelum menulis ke database.
 */

const MAX_CENTS = 999_999_999_999; // NUMERIC(15,2) aman dalam integer JS

/**
 * Konversi rupiah (number | string) ke integer sen.
 * Mengembalikan NaN untuk input kosong, huruf, Infinity, atau di luar rentang.
 */
export function toCents(amount: number | string): number {
  const cents = typeof amount === 'number'
    ? (Number.isFinite(amount) ? Math.round(amount * 100) : NaN)
    : parseRupiahToCents(amount);

  return Number.isSafeInteger(cents) && Math.abs(cents) <= MAX_CENTS ? cents : NaN;
}

/**
 * Parser string rupiah lokal: "25000", "25.000", "1.234.567", "25,5",
 * "1.234,56". Titik diikuti tepat 3 digit diperlakukan sebagai pemisah ribuan
 * (format IDR), termasuk ketika berulang.
 */
function parseRupiahToCents(input: string): number {
  const text = input.trim().replace(/[\s\u00a0]/g, '');
  if (!text || !/^[+-]?\d[\d.,]*$/.test(text)) return NaN;

  const negative = text.startsWith('-');
  const unsigned = text.replace(/^[+-]/, '');

  const lastDot = unsigned.lastIndexOf('.');
  const lastComma = unsigned.lastIndexOf(',');
  const separatorIndex = Math.max(lastDot, lastComma);
  const hasSeparator = separatorIndex >= 0;

  let integerPart = hasSeparator ? unsigned.slice(0, separatorIndex) : unsigned;
  let fractionPart = hasSeparator ? unsigned.slice(separatorIndex + 1) : '';

  // "25.000" / "1.234.567" adalah ribuan, bukan desimal.
  if (separatorIndex === lastDot && fractionPart.length === 3) {
    integerPart = `${integerPart}.${fractionPart}`;
    fractionPart = '';
  }

  // Validasi pengelompokan ribuan agar "1.2.3" tidak diterima diam-diam.
  if (integerPart.includes('.') || integerPart.includes(',')) {
    const groups = integerPart.split(/[.,]/);
    if (!/^\d{1,3}$/.test(groups[0]) || groups.slice(1).some((group) => group.length !== 3)) {
      return NaN;
    }
  }

  integerPart = integerPart.replace(/[.,]/g, '');
  if (!/^\d+$/.test(integerPart)) return NaN;
  if (fractionPart && !/^\d+$/.test(fractionPart)) return NaN;

  const whole = Number(integerPart) * 100;
  if (!Number.isFinite(whole)) return NaN;

  let cents = whole;
  if (fractionPart) {
    const firstTwo = Number(fractionPart.slice(0, 2).padEnd(2, '0'));
    const thirdDigit = fractionPart.length > 2 ? Number(fractionPart[2]) : 0;
    cents += firstTwo + (thirdDigit >= 5 ? 1 : 0);
  }
  return negative ? -cents : cents;
}

/** Konversi integer sen ke rupiah (number) untuk ditampilkan di UI. */
export function fromCents(cents: number): number {
  return (Number.isFinite(cents) ? cents : 0) / 100;
}

/** Konversi integer sen ke string desimal NUMERIC(15,2), mis. 250000 -> "2500.00". */
export function centsToDecimalString(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) return '0.00';
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

/** Format sen ke string mata uang Indonesia (IDR). Aman untuk data kosong/rusak. */
export function formatIDR(cents: number): string {
  const rupiah = fromCents(cents);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupiah);
}

/** Format sen ke string desimal sederhana (contoh: "50.000"). */
export function formatNumber(cents: number): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(fromCents(cents));
}

/** Hitung saldo baru setelah penambahan/pengurangan (integer sen). */
export function calculateBalance(currentCents: number, deltaCents: number): number {
  if (!Number.isFinite(currentCents) || !Number.isFinite(deltaCents)) return 0;
  return currentCents + deltaCents;
}

/**
 * Validasi jumlah uang: integer sen positif dan masih dalam rentang NUMERIC(15,2).
 */
export function isValidAmount(cents: number): boolean {
  return Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_CENTS;
}
