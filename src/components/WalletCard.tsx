/**
 * Komponen WalletCard — menampilkan ringkasan satu pos anggaran
 * Digunakan di Dashboard untuk 3 dompet: Kebutuhan Pokok, Tabungan Terkunci, Dana Self-Reward
 */

import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { WalletType } from '@/types/database';
import { formatIDR, fromCents } from '@/utils/money';

type WalletCardProps = {
  wallet: {
    id: string;
    name: string;
    type: WalletType;
    balance_cents: number;
    is_default: number;
    currency: string;
  };
  onPress?: () => void;
};

const typeColors: Record<WalletType, string> = {
  cash: '#2563EB',      // blue-600
  bank: '#059669',      // emerald-600
  ewallet: '#7C3AED',   // violet-600
  other: '#6B7280',     // gray-500
};

const typeLabels: Record<WalletType, string> = {
  cash: 'Tunai',
  bank: 'Bank',
  ewallet: 'E-Wallet',
  other: 'Lainnya',
};

export function WalletCard({ wallet, onPress }: WalletCardProps) {
  const balanceDisplay = fromCents(wallet.balance_cents);

  return (
    <TouchableOpacity
      style={[styles.card, onPress && styles.pressable]}
      onPress={onPress}
    >
      <View style={styles.headerRow}>
        <View style={styles.typeBadge}>
          <View
            style={[styles.typeDot, { backgroundColor: typeColors[wallet.type] }]}
          />
          <Text style={styles.typeText}>{typeLabels[wallet.type]}</Text>
        </View>
        {wallet.is_default === 1 && (
          <View style={styles.defaultBadge}>
            <Text style={styles.defaultText}>Default</Text>
          </View>
        )}
      </View>

      <Text style={styles.walletName}>{wallet.name}</Text>

      <View style={styles.balanceContainer}>
        <Text style={styles.currency}>{wallet.currency}</Text>
        <Text style={styles.balanceAmount}>{formatIDR(wallet.balance_cents)}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginRight: 12,
    width: 160,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  pressable: {
    // extra touch feedback handled by parent
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  typeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  typeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  typeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  defaultBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  defaultText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  walletName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 8,
  },
  balanceContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  currency: {
    fontSize: 11,
    color: '#6B7280',
    marginRight: 4,
    marginBottom: 2,
  },
  balanceAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.5,
  },
});