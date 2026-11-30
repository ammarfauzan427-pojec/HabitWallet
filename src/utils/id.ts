/**
 * Generator UUID v4 lintas platform.
 *
 * React Native/Hermes TIDAK menyediakan `crypto.randomUUID()` secara global.
 * Memanggilnya di Android menghasilkan `TypeError: crypto.randomUUID is not a
 * function` — ini adalah penyebab utama tombol "Lanjutkan" tidak pernah selesai.
 * `expo-crypto` menyediakan API resmi yang tersedia di Android/iOS/web (SDK 58).
 */

import * as Crypto from 'expo-crypto';

export function createId(): string {
  if (typeof Crypto.randomUUID === 'function') {
    return Crypto.randomUUID();
  }

  // Fallback untuk lingkungan test/JS yang belum memuat native module.
  const globalCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (typeof globalCrypto?.randomUUID === 'function') {
    return globalCrypto.randomUUID();
  }

  const bytes = Crypto.getRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
