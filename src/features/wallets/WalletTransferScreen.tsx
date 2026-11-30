/**
 * Layar Transfer Saldo Antar-Dompet
 * Pindahkan saldo dari satu dompet ke dompet lain secara presisi (integer cents)
 */

import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import {
  getWalletsLocal,
  getWalletLocal,
  updateWalletLocal,
  adjustWalletBalanceCents,
  getWalletBalanceCents,
} from '@/db/local/database';
import type { LocalWallet } from '@/types/database';
import { toCents, fromCents, formatIDR, isValidAmount } from '@/utils/money';

type WalletTransferScreenProps = {
  userId: string;
  onComplete?: () => void;
};

export function WalletTransferScreen({ userId, onComplete }: WalletTransferScreenProps) {
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [fromWallet, setFromWallet] = useState<LocalWallet | null>(null);
  const [toWallet, setToWallet] = useState<LocalWallet | null>(null);
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWallets = () => {
    setWallets(getWalletsLocal(userId));
  };

  const handleTransfer = () => {
    setError(null);

    if (!fromWallet || !toWallet) {
      setError('Pilih dompet asal dan tujuan');
      return;
    }

    if (fromWallet.id === toWallet.id) {
      setError('Dompet asal dan tujuan harus berbeda');
      return;
    }

    const amountCents = toCents(amount);
    if (!isValidAmount(amountCents)) {
      setError('Jumlah transfer tidak valid');
      return;
    }

    if (getWalletBalanceCents(fromWallet.id) < amountCents) {
      setError('Saldo dompet asal tidak cukup');
      return;
    }

    setLoading(true);

    try {
      // Kurangi dari dompet asal
      adjustWalletBalanceCents(fromWallet.id, -amountCents);
      // Tambah ke dompet tujuan
      adjustWalletBalanceCents(toWallet.id, amountCents);

      setLoading(false);
      Alert.alert('Berhasil', 'Saldo telah dipindahkan', [
        { text: 'OK', onPress: () => onComplete?.() },
      ]);
    } catch {
      setLoading(false);
      setError('Gagal memproses transfer');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.title}>Transfer Saldo</Text>
          <Text style={styles.subtitle}>
            Pindahkan saldo antar pos anggaran
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Dari Dompet</Text>
          <View style={styles.walletSelector}>
            {wallets.map((w) => (
              <TouchableOpacity
                key={w.id}
                style={[styles.walletChip, fromWallet?.id === w.id && styles.walletChipActive]}
                onPress={() => setFromWallet(w)}
              >
                <Text style={[styles.walletChipText, fromWallet?.id === w.id && styles.walletChipTextActive]}>
                  {w.name}
                </Text>
                <Text style={styles.walletChipBalance}>
                  {formatIDR(getWalletBalanceCents(w.id))}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Ke Dompet</Text>
          <View style={styles.walletSelector}>
            {wallets.map((w) => (
              <TouchableOpacity
                key={w.id}
                style={[styles.walletChip, toWallet?.id === w.id && styles.walletChipActive]}
                onPress={() => setToWallet(w)}
              >
                <Text style={[styles.walletChipText, toWallet?.id === w.id && styles.walletChipTextActive]}>
                  {w.name}
                </Text>
                <Text style={styles.walletChipBalance}>
                  {formatIDR(getWalletBalanceCents(w.id))}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Jumlah (Rp)</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholder="0"
            maxLength={12}
          />
          {amount && (
            <Text style={styles.amountPreview}>
              ≈ {formatIDR(toCents(amount))}
            </Text>
          )}
        </View>

        {error && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <TouchableOpacity
          style={[styles.transferButton, loading && styles.buttonDisabled]}
          onPress={handleTransfer}
          disabled={loading || !fromWallet || !toWallet || !amount}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.transferText}>Transfer Sekarang</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  header: {
    marginTop: 20,
    marginBottom: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 4,
  },
  section: {
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 12,
  },
  walletSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  walletChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  walletChipActive: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  walletChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  walletChipTextActive: {
    color: '#1E40AF',
  },
  walletChipBalance: {
    fontSize: 11,
    color: '#9CA3AF',
    marginTop: 2,
  },
  amountInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 16,
    fontSize: 20,
    color: '#111827',
  },
  amountPreview: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 6,
    textAlign: 'center',
  },
  errorContainer: {
    backgroundColor: '#FEE2E2',
    borderRadius: 8,
    padding: 10,
    marginBottom: 16,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  transferButton: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  transferText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});