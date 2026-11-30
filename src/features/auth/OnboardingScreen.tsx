/**
 * Layar Onboarding HabitWallet
 * Pengguna memilih profil (Pelajar/Mahasiswa vs Pekerja Kantoran).
 * Sistem mengisi templat 3 pos anggaran dan kebiasaan bawaan ke SQLite secara
 * atomik, lalu langsung berpindah ke Dashboard. Tidak ada panggilan jaringan.
 */

import { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  ActivityIndicator,
} from 'react-native';
import {
  createUserLocal,
  getUserLocal,
  getWalletsLocal,
  createWalletLocal,
  createHabitLocal,
  createHabitFinanceRuleLocal,
  initLocalDatabase,
  setOnboardedUserId,
  transaction,
} from '@/db/local/database';
import type { LocalWallet, LocalHabit, LocalHabitFinanceRule } from '@/types/database';
import { toCents } from '@/utils/money';
import { createId } from '@/utils/id';
import { scheduleHabitReminder } from '@/utils/notifications';

type UserProfile = 'pelajar' | 'pekerja';

const PROFILES: Record<UserProfile, { label: string; desc: string; color: string }> = {
  pelajar: {
    label: 'Pelajar / Mahasiswa',
    desc: 'Fokus untuk uang saku, tabungan kuliah, dan kebiasaan belajar',
    color: '#2563EB',
  },
  pekerja: {
    label: 'Pekerja Kantoran',
    desc: 'Fokus untuk gaji, tabungan darurat, dan kebiasaan produktivitas',
    color: '#059669',
  },
};

/** Templat dompet bawaan berdasarkan profil */
const WALLET_TEMPLATES: Record<UserProfile, Omit<LocalWallet, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'is_synced'>[]> = {
  pelajar: [
    { name: 'Kebutuhan Pokok', type: 'cash', currency: 'IDR', balance_cents: 0, is_default: 1 },
    { name: 'Tabungan Terkunci', type: 'bank', currency: 'IDR', balance_cents: 0, is_default: 0 },
    { name: 'Dana Self-Reward', type: 'ewallet', currency: 'IDR', balance_cents: 0, is_default: 0 },
  ],
  pekerja: [
    { name: 'Kebutuhan Pokok', type: 'bank', currency: 'IDR', balance_cents: 0, is_default: 1 },
    { name: 'Tabungan Terkunci', type: 'bank', currency: 'IDR', balance_cents: 0, is_default: 0 },
    { name: 'Dana Self-Reward', type: 'ewallet', currency: 'IDR', balance_cents: 0, is_default: 0 },
  ],
};

/** Templat kebiasaan bawaan berdasarkan profil */
const HABIT_TEMPLATES: Record<UserProfile, Omit<LocalHabit, 'id' | 'user_id' | 'wallet_id' | 'created_at' | 'updated_at' | 'is_synced' | 'streak_count' | 'longest_streak' | 'last_completed_at'>[]> = {
  pelajar: [
    {
      name: 'Belajar Setiap Hari',
      description: 'Minimal 1 jam belajar setiap hari',
      frequency_type: 'daily',
      frequency_config: JSON.stringify({ days: [0, 1, 2, 3, 4, 5, 6] }),
      target_count: 1,
      is_active: 1,
      reminder_time: '19:00',
      reminder_enabled: 1,
    },
    {
      name: 'Hemat Uang Saku',
      description: 'Simpan uang saku ke Tabungan Terkunci',
      frequency_type: 'weekly',
      frequency_config: JSON.stringify({ intervalWeeks: 1 }),
      target_count: 1,
      is_active: 1,
      reminder_time: '09:00',
      reminder_enabled: 1,
    },
  ],
  pekerja: [
    {
      name: 'Olahraga Pagi',
      description: 'Minimal 30 menit olahraga sebelum kerja',
      frequency_type: 'daily',
      frequency_config: JSON.stringify({ days: [1, 2, 3, 4, 5] }),
      target_count: 1,
      is_active: 1,
      reminder_time: '06:00',
      reminder_enabled: 1,
    },
    {
      name: 'Tabungan Gaji',
      description: 'Alokasikan sebagian gaji ke Tabungan Terkunci',
      frequency_type: 'monthly',
      frequency_config: JSON.stringify({ dayOfMonth: 25 }),
      target_count: 1,
      is_active: 1,
      reminder_time: '08:00',
      reminder_enabled: 1,
    },
  ],
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function OnboardingScreen({
  userId,
  onComplete,
}: {
  userId: string;
  onComplete: (userId: string) => void;
}) {
  const [selectedProfile, setSelectedProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [dbReady, setDbReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    initLocalDatabase()
      .then(() => { if (mounted) setDbReady(true); })
      .catch((err) => {
        console.error('[Onboarding] SQLite tidak siap:', err);
        if (mounted) setError(`Penyimpanan lokal gagal dibuka: ${errorMessage(err)}`);
      });
    return () => { mounted = false; };
  }, []);

  const handleSelectProfile = (profile: UserProfile) => {
    setSelectedProfile(profile);
    setError(null);
  };

  const handleContinue = async () => {
    if (!selectedProfile || loading) return;
    setLoading(true);
    setError(null);

    try {
      // Init ulang bersifat idempotent dan menjamin skema (termasuk outbox) ada
      // sebelum seeding, walaupun effect mount belum selesai.
      await initLocalDatabase();

      const now = new Date().toISOString();
      const scheduledHabits: { id: string; name: string; time: string }[] = [];

      // Semua insert (user + dompet + kebiasaan + aturan + outbox) dalam satu
      // transaksi: tidak ada data setengah jadi yang memicu error constraint.
      // Penting: gunakan userId dari AuthProvider. Jika dibuat UUID baru di sini,
      // dashboard akan membaca dompet dengan user ID yang berbeda dan tampak kosong.
      transaction(() => {
        if (!getUserLocal(userId)) {
          createUserLocal({
            id: userId,
            email: userId.startsWith('guest-')
              ? 'guest@habitwallet.local'
              : `user_${userId}@habitwallet.local`,
            full_name: selectedProfile === 'pelajar' ? 'Pelajar HabitWallet' : 'Pekerja HabitWallet',
            avatar_url: null,
            is_synced: 0,
          });
        }

        // Lanjutkan seeding yang sempat terputus tanpa menduplikasi data.
        if (getWalletsLocal(userId).length > 0) {
          setOnboardedUserId(userId);
          return;
        }

        const createdWallets: LocalWallet[] = [];
        for (const template of WALLET_TEMPLATES[selectedProfile]) {
          const wallet: LocalWallet = {
            id: createId(),
            user_id: userId,
            ...template,
            created_at: now,
            updated_at: now,
            is_synced: 0,
          };
          createWalletLocal(wallet);
          createdWallets.push(wallet);
        }

        const defaultWallet = createdWallets.find((wallet) => wallet.is_default === 1);
        const rewardWallet = createdWallets.find((wallet) => wallet.name === 'Dana Self-Reward');
        if (!defaultWallet || !rewardWallet) {
          throw new Error('Templat pos anggaran tidak lengkap');
        }
        const taxWalletId = rewardWallet.id;

        for (const template of HABIT_TEMPLATES[selectedProfile]) {
          const habitId = createId();
          const habit: LocalHabit = {
            id: habitId,
            user_id: userId,
            wallet_id: defaultWallet.id,
            ...template,
            streak_count: 0,
            longest_streak: 0,
            last_completed_at: null,
            created_at: now,
            updated_at: now,
            is_synced: 0,
          };
          createHabitLocal(habit);

          const rules: Omit<LocalHabitFinanceRule, 'id' | 'created_at' | 'updated_at' | 'is_synced'>[] = [
            {
              habit_id: habitId,
              rule_type: 'tax_on_miss',
              trigger_condition: JSON.stringify({ streak: 1 }),
              amount_cents: toCents(5000), // Rp5.000 denda per kali terlewat
              wallet_id: taxWalletId,
              category: 'habit_tax',
              description: 'Denda kebiasaan terlewat',
              is_active: 1,
            },
            {
              habit_id: habitId,
              rule_type: 'reward_on_streak',
              trigger_condition: JSON.stringify({ streak: 7 }),
              amount_cents: toCents(20000), // Rp20.000 reward setelah streak 7 hari
              wallet_id: rewardWallet.id,
              category: 'habit_reward',
              description: 'Reward streak 7 hari',
              is_active: 1,
            },
          ];

          for (const rule of rules) {
            createHabitFinanceRuleLocal({
              id: createId(),
              ...rule,
              is_synced: 0,
            });
          }

          if (habit.reminder_enabled === 1 && habit.reminder_time) {
            scheduledHabits.push({ id: habitId, name: habit.name, time: habit.reminder_time });
          }
        }

        // Penanda onboarding ikut atomik dengan data lainnya.
        setOnboardedUserId(userId);
      });

      // Jadwalkan pengingat lokal di background — jangan pernah memblokir UI.
      void Promise.all(
        scheduledHabits.map((habit) =>
          scheduleHabitReminder(habit.id, habit.name, habit.time).catch((err) =>
            console.warn('[Onboarding] Gagal menjadwalkan pengingat:', err)
          )
        )
      );

      setLoading(false);
      onComplete(userId);
    } catch (err) {
      console.error('[Onboarding] Gagal inisialisasi:', err);
      setLoading(false);
      setError(`Gagal menyiapkan data awal: ${errorMessage(err)}. Silakan coba lagi.`);
    }
  };

  const isBusy = loading || !dbReady;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.title}>Selamat Datang di</Text>
          <Text style={styles.appName}>HabitWallet</Text>
          <Text style={styles.subtitle}>
            Pelacakan kebiasaan & manajemen keuangan untukmu
          </Text>
        </View>

        <View style={styles.profileSection}>
          <Text style={styles.sectionTitle}>Pilih Profil Anda</Text>
          <View style={styles.profileCards}>
            {Object.entries(PROFILES).map(([key, profile]) => {
              const isSelected = selectedProfile === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[styles.profileCard, isSelected && styles.profileCardSelected]}
                  onPress={() => handleSelectProfile(key as UserProfile)}
                  disabled={isBusy}
                >
                  <View style={styles.profileCardIcon}>👤</View>
                  <Text style={[styles.profileCardTitle, isSelected && styles.profileCardTitleSelected]}>
                    {profile.label}
                  </Text>
                  <Text style={[styles.profileCardDesc, isSelected && styles.profileCardDescSelected]}>
                    {profile.desc}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.footer}>
          {error && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}
          {isBusy ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#2563EB" />
              <Text style={styles.loadingText}>
                {loading ? 'Menyiapkan pos anggaran & kebiasaan...' : 'Menyiapkan penyimpanan lokal...'}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.continueButton, !selectedProfile && styles.buttonDisabled]}
              onPress={handleContinue}
              disabled={!selectedProfile}
            >
              <Text style={styles.continueText}>Lanjutkan</Text>
            </TouchableOpacity>
          )}
          <Text style={styles.helpText}>
            Pilih profil untuk mulai menata kebiasaan & keuanganmu
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' },
  scrollContent: { flexGrow: 1, justifyContent: 'space-between', paddingHorizontal: 24 },
  header: { alignItems: 'center', marginTop: 40, marginBottom: 32 },
  title: { fontSize: 18, fontWeight: '600', color: '#6B7280' },
  appName: { fontSize: 32, fontWeight: '800', color: '#111827', marginTop: 4, letterSpacing: -1 },
  subtitle: { fontSize: 14, color: '#9CA3AF', textAlign: 'center', marginTop: 8 },
  profileSection: { flex: 1 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#374151', marginBottom: 16 },
  profileCards: { flexDirection: 'row', gap: 12, marginBottom: 24 },
  profileCard: {
    flex: 1,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
  },
  profileCardSelected: { borderColor: '#2563EB', backgroundColor: '#EFF6FF' },
  profileCardIcon: { fontSize: 32, marginBottom: 12 },
  profileCardTitle: { fontSize: 15, fontWeight: '700', color: '#111827', textAlign: 'center' },
  profileCardTitleSelected: { color: '#2563EB' },
  profileCardDesc: { fontSize: 12, color: '#6B7280', textAlign: 'center', marginTop: 6, lineHeight: 16 },
  profileCardDescSelected: { color: '#1E40AF' },
  footer: { marginBottom: 24 },
  continueButton: {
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
  buttonDisabled: { backgroundColor: '#9CA3AF', opacity: 0.6 },
  continueText: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  helpText: { fontSize: 13, color: '#9CA3AF', textAlign: 'center', marginTop: 12 },
  loadingContainer: { minHeight: 80, justifyContent: 'center', alignItems: 'center' },
  loadingText: { fontSize: 13, color: '#6B7280', marginTop: 10, textAlign: 'center' },
  errorContainer: { backgroundColor: '#FEE2E2', borderRadius: 8, padding: 12, marginBottom: 12 },
  errorText: { color: '#991B1B', fontSize: 13, fontWeight: '600' },
});
