/**
 * Layar Analitik & Wawasan Mingguan
 * Menampilkan ringkasan mingguan: tingkat penyelesaian kebiasaan vs total pengeluaran
 */

import { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  StatusBar,
  SafeAreaView,
} from 'react-native';
import {
  getWalletsLocal,
  getTransactionsLocal,
  getHabitsLocal,
  getAllHabitLogsLocal,
} from '@/db/local/database';
import { formatIDR, toCents } from '@/utils/money';
import type { LocalWallet, LocalTransaction, LocalHabit, LocalHabitLog } from '@/types/database';

type AnalyticsScreenProps = {
  userId: string;
};

export function AnalyticsScreen({ userId }: AnalyticsScreenProps) {
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [transactions, setTransactions] = useState<LocalTransaction[]>([]);
  const [habits, setHabits] = useState<LocalHabit[]>([]);
  const [logs, setLogs] = useState<LocalHabitLog[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(() => {
    const ws = getWalletsLocal(userId);
    const ts = getTransactionsLocal(userId);
    const hs = getHabitsLocal(userId, false);
    const ls = getAllHabitLogsLocal(userId); // Hanya log milik user ini

    setWallets(ws);
    setTransactions(ts);
    setHabits(hs);
    setLogs(ls);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Minggu analitik memakai jendela UTC (Senin 00:00 sampai Senin berikutnya).
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysSinceMonday = (new Date(todayUtc).getUTCDay() + 6) % 7;
  const weekStart = new Date(todayUtc - daysSinceMonday * 86_400_000);
  const weekEnd = new Date(weekStart.getTime() + 7 * 86_400_000);

  const weekTransactions = transactions.filter((t) => {
    const time = Date.parse(t.transaction_date);
    return Number.isFinite(time) && time >= weekStart.getTime() && time < weekEnd.getTime();
  });

  const totalExpense = weekTransactions
    .filter((t) => t.type === 'expense' || t.type === 'habit_tax')
    .reduce((sum, t) => sum + t.amount_cents, 0);

  const totalIncome = weekTransactions
    .filter((t) => t.type === 'income' || t.type === 'habit_reward')
    .reduce((sum, t) => sum + t.amount_cents, 0);

  // Hitung tingkat penyelesaian kebiasaan minggu ini
  const habitCompletion = habits.map((h) => {
    const habitLogs = logs.filter((l) => {
      if (l.habit_id !== h.id || l.is_missed) return false;
      const time = Date.parse(l.completed_at);
      return Number.isFinite(time) && time >= weekStart.getTime() && time < weekEnd.getTime();
    });
    const completedCount = habitLogs.length;
    const targetPerCycle = Math.max(1, h.target_count || 1);
    const targetPerWeek =
      h.frequency_type === 'daily'
        ? 7 * targetPerCycle
        : h.frequency_type === 'weekly'
          ? targetPerCycle
          : h.frequency_type === 'monthly'
            ? Math.ceil((30 / 7) * targetPerCycle)
            : Math.max(1, targetPerCycle);
    const completionRate = Math.min((completedCount / targetPerWeek) * 100, 100);

    return {
      id: h.id,
      name: h.name,
      streak: h.streak_count,
      completionRate,
      targetCount: targetPerWeek,
      completedCount,
    };
  });

  const avgCompletion =
    habitCompletion.length > 0
      ? habitCompletion.reduce((sum, h) => sum + h.completionRate, 0) /
        habitCompletion.length
      : 0;
  const safeAvgCompletion = Number.isFinite(avgCompletion) ? avgCompletion : 0;

  const totalBalance = wallets.reduce((sum, w) => sum + (Number.isFinite(w.balance_cents) ? w.balance_cents : 0), 0);

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loading}>
          <Text>Memuat analitik...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.title}>Analitik Mingguan</Text>
          <Text style={styles.subtitle}>
            {weekStart.toLocaleDateString('id-ID', { timeZone: 'UTC' })} – {new Date(weekEnd.getTime() - 1).toLocaleDateString('id-ID', { timeZone: 'UTC' })}
          </Text>
        </View>

        {/* Ringkasan Keuangan */}
        <View style={styles.statsRow}>
          <StatCard
            label="Total Saldo"
            value={formatIDR(totalBalance)}
            color="#2563EB"
          />
          <StatCard
            label="Pemasukan"
            value={formatIDR(totalIncome)}
            color="#059669"
          />
          <StatCard
            label="Pengeluaran"
            value={formatIDR(totalExpense)}
            color="#DC2626"
          />
        </View>

        {/* Wawasan Kebiasaan */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Tingkat Penyelesaian Kebiasaan</Text>
          <Text style={styles.sectionSubtitle}>
            Rata-rata: {safeAvgCompletion.toFixed(0)}% target tercapai
          </Text>
          <View style={styles.habitChart}>
            {habitCompletion.map((h) => (
              <HabitBar key={h.id} habit={h} />
            ))}
          </View>
          {habitCompletion.length === 0 && (
            <Text style={styles.emptyText}>Belum ada kebiasaan yang dicatat</Text>
          )}
        </View>

        {/* Distribusi Pengeluaran */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Distribusi Pengeluaran per Kategori</Text>
          <View style={styles.categoryList}>
            {getExpenseCategories(weekTransactions).map((cat) => (
              <CategoryRow key={cat.category} cat={cat} total={totalExpense} />
            ))}
          </View>
          {getExpenseCategories(weekTransactions).length === 0 && (
            <Text style={styles.emptyText}>Belum ada pengeluaran minggu ini</Text>
          )}
        </View>

        {/* Rekomendasi */}
        <View style={styles.insightCard}>
          <Text style={styles.insightTitle}>💡 Wawasan Mingguan</Text>
          <Text style={styles.insightText}>
            {generateInsight(safeAvgCompletion, totalIncome, totalExpense, totalBalance)}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View style={[styles.statCard, { borderLeftColor: color }]}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
}

function HabitBar({ habit }: { habit: any }) {
  const width = Math.min(habit.completionRate, 100);
  const color = width >= 80 ? '#059669' : width >= 50 ? '#D97706' : '#DC2626';
  return (
    <View style={styles.habitRow} key={habit.id}>
      <View style={styles.habitInfo}>
        <Text style={styles.habitName}>{habit.name}</Text>
        <Text style={styles.habitStreak}>🔥 {habit.streak} hari</Text>
      </View>
      <View style={styles.barContainer}>
        <View style={[styles.barFill, { width: `${width}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.habitPercent}>{habit.completionRate.toFixed(0)}%</Text>
    </View>
  );
}

function CategoryRow({ cat, total }: { cat: { category: string; amount: number }; total: number }) {
  const pct = total > 0 ? (cat.amount / total) * 100 : 0;
  return (
    <View style={styles.categoryRow}>
      <Text style={styles.categoryName}>{cat.category}</Text>
      <Text style={styles.categoryAmount}>{formatIDR(cat.amount)}</Text>
      <View style={styles.categoryBar}>
        <View style={[styles.categoryBarFill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.categoryPct}>{pct.toFixed(0)}%</Text>
    </View>
  );
}

function getExpenseCategories(transactions: any[]) {
  const map: Record<string, number> = {};
  for (const t of transactions) {
    if (t.type === 'expense' || t.type === 'habit_tax') {
      map[t.category] = (map[t.category] || 0) + t.amount_cents;
    }
  }
  return Object.entries(map).map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
}

function generateInsight(
  avgCompletion: number,
  income: number,
  expense: number,
  balance: number
): string {
  if (avgCompletion >= 80 && income > expense) {
    return 'Luar biasa! Kebiasaanmu sangat konsisten dan keuangan dalam posisi aman. Terus pertahankan streak.';
  }
  if (avgCompletion < 50) {
    return 'Tingkat penyelesaian kebiasaan masih rendah. Coba mulai dengan satu kebiasaan kecil setiap hari.';
  }
  if (expense > income) {
    return 'Pengeluaran melebihi pemasukan minggu ini. Pertimbangkan untuk menurunkan pengeluaran non-esensial.';
  }
  // `balance` dalam cents; Rp500.000 = 50.000.000 cents.
  if (balance < toCents(500000)) {
    return 'Saldo total masih rendah. Fokuskan pada tabungan Dana Self-Reward dan Tabungan Terkunci.';
  }
  return 'Kamu sedang di jalur yang baik. Terus catat kebiasaan dan transaksi harian untuk pengawasan yang lebih baik.';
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
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    borderLeftWidth: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  statLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6B7280',
    marginBottom: 6,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111827',
  },
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
    marginHorizontal: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: '#6B7280',
    marginBottom: 16,
  },
  habitChart: {
    gap: 10,
  },
  habitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  habitInfo: {
    flex: 1,
  },
  habitName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  habitStreak: {
    fontSize: 12,
    color: '#EF4444',
    marginTop: 2,
  },
  barContainer: {
    flex: 2,
    height: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 4,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
  },
  habitPercent: {
    fontSize: 13,
    fontWeight: '700',
    color: '#374151',
    minWidth: 40,
    textAlign: 'right',
  },
  categoryList: {
    gap: 8,
  },
  categoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  categoryName: {
    fontSize: 14,
    color: '#374151',
  },
  categoryAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  categoryBar: {
    flex: 1,
    height: 6,
    backgroundColor: '#F3F4F6',
    borderRadius: 3,
    marginHorizontal: 12,
    overflow: 'hidden',
  },
  categoryBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#2563EB',
  },
  categoryPct: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6B7280',
    minWidth: 35,
    textAlign: 'right',
  },
  insightCard: {
    backgroundColor: '#F0F9FF',
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  insightTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E40AF',
    marginBottom: 6,
  },
  insightText: {
    fontSize: 13,
    color: '#1E3A8A',
    lineHeight: 20,
  },
  emptyText: {
    fontSize: 14,
    color: '#9CA3AF',
    textAlign: 'center',
    marginTop: 20,
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});