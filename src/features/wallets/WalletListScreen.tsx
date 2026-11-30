/**
 * Layar Daftar Dompet (Pos Anggaran)
 * Menampilkan semua dompet pengguna dengan saldo, dan tombol transfer antar-dompet
 */

import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  FlatList,
  Alert,
} from 'react-native';
import {
  getWalletsLocal,
  getWalletBalanceCents,
  deleteWalletLocal,
} from '@/db/local/database';
import type { LocalWallet } from '@/types/database';
import { formatIDR } from '@/utils/money';

type WalletListScreenProps = {
  userId: string;
  onWalletPress?: (wallet: LocalWallet) => void;
};

export function WalletListScreen({ userId, onWalletPress }: WalletListScreenProps) {
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [loading, setLoading] = useState(true);

  const loadWallets = useCallback(() => {
    const data = getWalletsLocal(userId);
    setWallets(data);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    loadWallets();
  }, [loadWallets]);

  const handleDelete = (walletId: string) => {
    Alert.alert(
      'Hapus Dompet',
      'Yakin ingin menghapus dompet ini? Saldo akan hilang permanen.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            deleteWalletLocal(walletId);
            loadWallets();
          },
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: LocalWallet }) => {
    const balance = getWalletBalanceCents(item.id);
    return (
      <TouchableOpacity
        style={styles.walletRow}
        onPress={() => onWalletPress?.(item)}
      >
        <View style={styles.walletIcon}>
          <Text style={styles.iconText}>
            {item.type === 'cash' ? '💵' : item.type === 'bank' ? '🏦' : '📱'}
          </Text>
        </View>
        <View style={styles.walletInfo}>
          <Text style={styles.walletName}>{item.name}</Text>
          <Text style={styles.walletType}>{item.type} • {item.currency}</Text>
        </View>
        <View style={styles.walletBalance}>
          <Text style={styles.balanceAmount}>{formatIDR(balance)}</Text>
        </View>
        <TouchableOpacity
          style={styles.deleteButton}
          onPress={(e) => {
            e.stopPropagation();
            handleDelete(item.id);
          }}
        >
          <Text style={styles.deleteText}>🗑️</Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const totalBalance = wallets.reduce((sum, w) => sum + getWalletBalanceCents(w.id), 0);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loading}>
          <Text>Memuat dompet...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.title}>Pos Anggaran</Text>
          <Text style={styles.subtitle}>
            {wallets.length} dompet • {formatIDR(totalBalance)} total
          </Text>
        </View>

        <FlatList
          data={wallets}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />

        <View style={styles.totalCard}>
          <Text style={styles.totalLabel}>Total Semua Dompet</Text>
          <Text style={styles.totalAmount}>{formatIDR(totalBalance)}</Text>
        </View>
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
    paddingBottom: 24,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 10,
  },
  walletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  walletIcon: {
    width: 44,
    height: 44,
    backgroundColor: '#EFF6FF',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  iconText: {
    fontSize: 20,
  },
  walletInfo: {
    flex: 1,
  },
  walletName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  walletType: {
    fontSize: 12,
    color: '#6B7280',
    marginTop: 2,
  },
  walletBalance: {
    alignItems: 'flex-end',
  },
  balanceAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111827',
  },
  deleteButton: {
    padding: 6,
  },
  deleteText: {
    fontSize: 16,
  },
  totalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 20,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F3F4F6',
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 6,
  },
  totalAmount: {
    fontSize: 28,
    fontWeight: '800',
    color: '#111827',
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});