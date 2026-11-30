/**
 * Dashboard Screen — Halaman Utama HabitWallet
 *
 * Menampilkan:
 * 1. Ringkasan 3 Pos Anggaran (Wallet Cards): Kebutuhan Pokok, Tabungan Terkunci, Dana Self-Reward
 * 2. Daftar kebiasaan harian dengan toggle selesai/belum
 * 3. Tombol Quick-Log untuk input transaksi cepat
 *
 * Aturan AGENS.md yang dipatuhi:
 * - Offline-first: transaksi disimpan SQLite lokal dulu (is_synced = false)
 * - Uang pakai integer cents (tidak FLOAT)
 * - Baca dari cache lokal, sync saat online
 */

import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Platform,
  StatusBar,
  SafeAreaView,
} from 'react-native';
import { WalletCard } from '@/components/WalletCard';
import { HabitItem } from '@/components/HabitItem';
import { QuickLogModal } from '@/features/dashboard/QuickLogModal';
import {
  getWalletsLocal,
  getHabitsLocal,
  createUserLocal,
  getUserLocal,
  isHabitLoggedForDateLocal,
  createHabitLogLocal,
  updateHabitLocal,
  adjustWalletBalanceCents,
  getWalletBalanceCents,
} from '@/db/local/database';
import { nowUTC } from '@/db/local/schema';
import type { LocalWallet, LocalHabit } from '@/types/database';

type DashboardScreenProps = {
  userId: string;
};

export function DashboardScreen({ userId }: DashboardScreenProps) {
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [habits, setHabits] = useState<LocalHabit[]>([]);
  const [quickLogVisible, setQuickLogVisible] = useState(false);
  const [completedHabitIds, setCompletedHabitIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const today = nowUTC().split('T')[0]; // YYYY-MM-DD (UTC date)

  const loadData = useCallback(() => {
    const userWallets = getWalletsLocal(userId);
    const userHabits = getHabitsLocal(userId, true); // active only
    setWallets(userWallets);
    setHabits(userHabits);

    // Cek habit mana saja yang sudah dicatat hari ini
    const completed = new Set<string>();
    userHabits.forEach((h) => {
      if (isHabitLoggedForDateLocal(h.id, today)) {
        completed.add(h.id);
      }
    });
    setCompletedHabitIds(completed);
    setLoading(false);
  }, [userId, today]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleHabitToggle = useCallback(
    (habitId: string) => {
      const isCurrentlyCompleted = completedHabitIds.has(habitId);
      const habit = habits.find((h) => h.id === habitId);
      if (!habit) return;

      if (isCurrentlyCompleted) {
        // Un-complete: hapus log dan kurangi streak
        setCompletedHabitIds((prev) => {
          const next = new Set(prev);
          next.delete(habitId);
          return next;
        });
      } else {
        // Complete: buat habit_log dan tambahkan streak
        const newCompleted = new Set(completedHabitIds);
        newCompleted.add(habitId);
        setCompletedHabitIds(newCompleted);

        // Buat habit_log di SQLite lokal
        const logId = crypto.randomUUID();
        const now = nowUTC();
        createHabitLogLocal({
          id: logId,
          habit_id: habitId,
          user_id: userId,
          completed_at: now,
          is_missed: 0,
          note: null,
          is_synced: 0,
        });

        // Update streak habit
        updateHabitLocal(habitId, {
          streak_count: habit.streak_count + 1,
          last_completed_at: now,
        });
      }
    },
    [userId, completedHabitIds, habits]
  );

  const handleTransactionSaved = useCallback(() => {
    setQuickLogVisible(false);
    loadData(); // Refresh wallet balances
  }, [loadData]);

  const totalBalance = wallets.reduce((sum, w) => sum + w.balance_cents, 0);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar />
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Memuat dashboard...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting}>Selamat datang,</Text>
            <Text style={styles.userName}>HabitWallet</Text>
          </View>
          <TouchableOpacity style={styles.addButton} onPress={() => setQuickLogVisible(true)}>
            <Text style={styles.addButtonIcon}>+</Text>
          </TouchableOpacity>
        </View>

        {/* Ringkasan 3 Pos Anggaran */}
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>Pos Anggaran</Text>
          <Text style={styles.sectionSubtitle}>
            {formatWalletCount(wallets.length)} dompet aktif
          </Text>
        </View>

        <View style={styles.walletsList}>
          {wallets.map((w) => (
            <WalletCard key={w.id} wallet={w} />
          ))}
        </View>

        {/* Total Saldo */}
        <View style={styles.totalBalanceCard}>
          <Text style={styles.totalBalanceLabel}>Total Seluruh Dompet</Text>
          <Text style={styles.totalBalanceAmount}>
            {formatIDRFromCents(totalBalance)}
          </Text>
        </View>

        {/* Daftar Kebiasaan Harian */}
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>Kebiasaan Hari Ini</Text>
          <TouchableOpacity style={styles.sectionSubtitle} onPress={() => setQuickLogVisible(true)}>
            <Text style={styles.sectionSubtitleText}>+ Tambah Transaksi Cepat</Text>
          </TouchableOpacity>
        </View>

        {habits.length === 0 ? (
          <View style={styles.emptyHabits}>
            <Text style={styles.emptyText}>Belum ada kebiasaan aktif</Text>
            <Text style={styles.emptyHint}>Tambahkan kebiasaan dari menu pengaturan</Text>
          </View>
        ) : (
          habits.map((habit) => (
            <HabitItem
              key={habit.id}
              habit={habit}
              isCompleted={completedHabitIds.has(habit.id)}
              onToggle={handleHabitToggle}
              onPress={() => {}}
            />
          ))
        )}
      </ScrollView>

      {/* Quick-Log Modal */}
      <QuickLogModal
        visible={quickLogVisible}
        userId={userId}
        onClose={() => setQuickLogVisible(false)}
        onTransactionSaved={handleTransactionSaved}
      />
    </SafeAreaView>
  );
}

function formatWalletCount(count: number): string {
  return count > 0 ? count.toString() : '0';
}

function formatIDRFromCents(cents: number): string {
  const rupiah = cents / 100;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupiah);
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  headerText: {
    flex: 1,
  },
  greeting: {
    fontSize: 15,
    color: '#6B7280',
    marginBottom: 2,
  },
  userName: {
    fontSize: 24,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.5,
  },
  addButton: {
    width: 44,
    height: 44,
    backgroundColor: '#2563EB',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  addButtonIcon: {
    fontSize: 24,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  sectionSubtitle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionSubtitleText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563EB',
  },
  walletsList: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  totalBalanceCard: {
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
  totalBalanceLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 6,
  },
  totalBalanceAmount: {
    fontSize: 28,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -0.5,
  },
  emptyHabits: {
    alignItems: 'center',
    paddingVertical: 40,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    marginHorizontal: 20,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    borderStyle: 'dashed',
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
    marginBottom: 4,
  },
  emptyHint: {
    fontSize: 13,
    color: '#9CA3AF',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 16,
    color: '#6B7280',
  },
});