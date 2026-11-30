/**
 * Unit tests untuk utilitas uang (money.ts)
 * Aturan AGENTS.md: Uang wajib integer cents (sen), tidak boleh FLOAT
 */

import {
  toCents,
  fromCents,
  formatIDR,
  formatNumber,
  calculateBalance,
  isValidAmount,
} from '@/utils/money';

describe('Utilitas Uang (Money Utils)', () => {
  describe('toCents', () => {
    it('mengonversi desimal ke integer cents dengan benar', () => {
      expect(toCents(1000)).toBe(100000);
      expect(toCents(50.5)).toBe(5050);
      expect(toCents('25.75')).toBe(2575);
      expect(toCents(0)).toBe(0);
    });

    it('menangani pembulatan untuk menghindari presisi floating point', () => {
      // 0.1 + 0.2 = 0.30000000000000004 di floating point
      expect(toCents(0.1 + 0.2)).toBe(30);
    });
  });

  describe('fromCents', () => {
    it('mengonversi integer cents ke desimal', () => {
      expect(fromCents(100000)).toBe(1000);
      expect(fromCents(5050)).toBe(50.5);
      expect(fromCents(0)).toBe(0);
    });
  });

  describe('formatIDR', () => {
    it('format mata uang Indonesia', () => {
      const result = formatIDR(25000); // Rp250
      expect(result).toContain('250');
    });
  });

  describe('calculateBalance', () => {
    it('menghitung saldo baru dengan benar', () => {
      expect(calculateBalance(100000, 50000)).toBe(150000);
      expect(calculateBalance(100000, -30000)).toBe(70000);
    });
  });

  describe('isValidAmount', () => {
    it('menerima jumlah positif valid', () => {
      expect(isValidAmount(1000)).toBe(true);
      expect(isValidAmount(1)).toBe(true);
    });

    it('menolak jumlah nol atau negatif', () => {
      expect(isValidAmount(0)).toBe(false);
      expect(isValidAmount(-100)).toBe(false);
    });

    it('menolak jumlah yang terlalu besar', () => {
      expect(isValidAmount(99999999999999)).toBe(false);
    });
  });
});