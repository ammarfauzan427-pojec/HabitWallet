import { addUtcDays, calculateStreak, clampTaxAmount, utcDay } from '@/utils/habitTime';
import { centsToDecimalString, toCents, isValidAmount } from '@/utils/money';

describe('Waktu & streak kebiasaan (UTC)', () => {
  it('memakai tanggal UTC, bukan tanggal lokal perangkat', () => {
    expect(utcDay('2026-11-30T23:30:00.000Z')).toBe('2026-11-30');
    expect(utcDay('2026-12-01T00:30:00+07:00')).toBe('2026-11-30');
  });

  it('menghitung streak berurutan dan menghentikan streak saat ada putus', () => {
    expect(calculateStreak(['2026-11-28', '2026-11-29', '2026-11-30'], '2026-11-30')).toBe(3);
    expect(calculateStreak(['2026-11-28', '2026-11-29'], '2026-11-30')).toBe(2);
    expect(calculateStreak(['2026-11-27', '2026-11-29', '2026-11-30'], '2026-11-30')).toBe(2);
    expect(calculateStreak(['2026-11-28'], '2026-11-30')).toBe(0);
  });

  it('mendukung tanggal desimal UTC', () => {
    expect(addUtcDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addUtcDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('denda dibatasi saldo dompet', () => {
    expect(clampTaxAmount(500000, 200000)).toBe(200000);
    expect(clampTaxAmount(500000, 0)).toBe(0);
    expect(clampTaxAmount(Number.NaN, 500000)).toBe(0);
  });
});

describe('Keamanan nominal uang', () => {
  it('menolak NaN, Infinity, dan format rusak', () => {
    expect(Number.isNaN(toCents('abc'))).toBe(true);
    expect(Number.isNaN(toCents(''))).toBe(true);
    expect(Number.isNaN(toCents(Number.POSITIVE_INFINITY))).toBe(true);
    expect(isValidAmount(toCents('abc'))).toBe(false);
  });

  it('mengubah sen ke string NUMERIC(15,2) tanpa float', () => {
    expect(centsToDecimalString(250000)).toBe('2500.00');
    expect(centsToDecimalString(5050)).toBe('50.50');
    expect(centsToDecimalString(Number.NaN)).toBe('0.00');
  });

  it('mem-parsing format ribuan Indonesia sebagai rupiah', () => {
    expect(toCents('25.000')).toBe(2500000);
    expect(toCents('1.234.567')).toBe(123456700);
    expect(toCents('25,5')).toBe(2550);
  });
});
