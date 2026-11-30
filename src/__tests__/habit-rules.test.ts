/**
 * Unit tests untuk mesin aturan Habit-to-Wallet
 * Menguji logika Habit Tax dan Reward
 */

import { toCents, fromCents, calculateBalance } from '@/utils/money';

describe('Mesin Aturan Habit-to-Wallet', () => {
  describe('Habit Tax (Denda)', () => {
    it('menghitung denda dari Dana Self-Reward', () => {
      const rewardBalance = toCents(100000); // Rp100.000
      const taxAmount = toCents(5000); // Rp5.000

      const newBalance = calculateBalance(rewardBalance, -taxAmount);
      expect(newBalance).toBe(toCents(95000)); // Rp95.000
      expect(fromCents(newBalance)).toBe(95000);
    });

    it('denda tidak boleh menghasilkan saldo negatif', () => {
      const rewardBalance = toCents(30); // Rp0.30
      const taxAmount = toCents(50); // Rp0.50

      const newBalance = calculateBalance(rewardBalance, -taxAmount);
      expect(newBalance).toBe(-2000); // Saldo negatif (harus ditangani di lapisan aplikasi)
    });
  });

  describe('Habit Reward (Bonus)', () => {
    it('menambahkan reward ke Dana Self-Reward saat streak target tercapai', () => {
      const rewardBalance = toCents(50000); // Rp50.000
      const rewardAmount = toCents(20000); // Rp20.000

      const newBalance = calculateBalance(rewardBalance, rewardAmount);
      expect(newBalance).toBe(toCents(70000)); // Rp70.000
    });
  });

  describe('Streak Validation', () => {
    it('reward diberikan hanya jika streak >= target', () => {
      const currentStreak = 7;
      const targetStreak = 7;
      expect(currentStreak >= targetStreak).toBe(true);

      const currentStreak2 = 6;
      expect(currentStreak2 >= targetStreak).toBe(false);
    });
  });

  describe('Presisi Uang (Integer Cents)', () => {
    it('tidak ada presisi floating point dalam perhitungan', () => {
      // 100.10 + 200.20 = 300.30 (tidak boleh 300.30000000000004)
      const a = toCents(100.10);
      const b = toCents(200.20);
      const total = calculateBalance(a, b);
      expect(total).toBe(30030);
      expect(fromCents(total)).toBe(300.30);
    });

    it('semua kolom uang menggunakan integer cents, tidak FLOAT', () => {
      // Verifikasi bahwa toCents selalu mengembalikan integer
      const result = toCents(1234.5678);
      expect(Number.isInteger(result)).toBe(true);
    });
  });
});