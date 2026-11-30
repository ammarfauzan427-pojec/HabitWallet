/**
 * Layar Form Tambah / Edit Kebiasaan
 * Membuat kebiasaan baru beserta aturan keuangan (Habit Tax & Reward)
 * Semua jumlah uang disimpan sebagai integer cents (sen)
 */

import { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import {
  createHabitLocal,
  createHabitFinanceRuleLocal,
  getWalletsLocal,
  transaction,
} from '@/db/local/database';
import type { LocalWallet, LocalHabit } from '@/types/database';
import { toCents, isValidAmount } from '@/utils/money';
import { createId } from '@/utils/id';
import { nowUTC } from '@/db/local/schema';
import { scheduleHabitReminder } from '@/utils/notifications';

type HabitFormScreenProps = {
  userId: string;
  walletId?: string;
  onComplete?: () => void;
  habitToEdit?: LocalHabit;
};

const FREQUENCY_OPTIONS: { value: 'daily' | 'weekly' | 'monthly' | 'custom'; label: string }[] = [
  { value: 'daily', label: 'Harian' },
  { value: 'weekly', label: 'Mingguan' },
  { value: 'monthly', label: 'Bulanan' },
  { value: 'custom', label: 'Custom' },
];

export function HabitFormScreen({
  userId,
  walletId,
  onComplete,
  habitToEdit,
}: HabitFormScreenProps) {
  const [name, setName] = useState(habitToEdit?.name ?? '');
  const [description, setDescription] = useState(habitToEdit?.description ?? '');
  const [frequencyType, setFrequencyType] = useState(
    habitToEdit?.frequency_type ?? 'daily'
  );
  const [targetCount, setTargetCount] = useState(habitToEdit?.target_count?.toString() ?? '1');
  const [reminderTime, setReminderTime] = useState(habitToEdit?.reminder_time ?? '');
  const [reminderEnabled, setReminderEnabled] = useState(
    habitToEdit?.reminder_enabled === 1
  );
  const [selectedWalletId, setSelectedWalletId] = useState(
    habitToEdit?.wallet_id ?? walletId ?? ''
  );
  const [taxAmount, setTaxAmount] = useState('');
  const [rewardAmount, setRewardAmount] = useState('');
  const [rewardStreakTarget, setRewardStreakTarget] = useState('7');
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWallets(getWalletsLocal(userId));
  }, [userId]);

  const handleSave = async () => {
    setError(null);

    if (!name.trim()) {
      setError('Nama kebiasaan harus diisi');
      return;
    }
    if (name.trim().length > 80) {
      setError('Nama kebiasaan maksimal 80 karakter');
      return;
    }

    if (!selectedWalletId) {
      setError('Pilih dompet untuk kebiasaan');
      return;
    }
    if (!getWalletsLocal(userId).some((w) => w.id === selectedWalletId)) {
      setError('Dompet tidak ditemukan');
      return;
    }

    const targetCountNum = parseInt(targetCount, 10);
    if (!Number.isSafeInteger(targetCountNum) || targetCountNum < 1) {
      setError('Target count harus lebih dari 0');
      return;
    }

    const taxCents = taxAmount ? toCents(taxAmount) : 0;
    const rewardCents = rewardAmount ? toCents(rewardAmount) : 0;
    const streakTarget = parseInt(rewardStreakTarget, 10);
    if (taxAmount && !isValidAmount(taxCents)) {
      setError('Nominal Habit Tax tidak valid');
      return;
    }
    if (rewardAmount && !isValidAmount(rewardCents)) {
      setError('Nominal Reward tidak valid');
      return;
    }
    if (rewardAmount && (!Number.isSafeInteger(streakTarget) || streakTarget < 1)) {
      setError('Target streak tidak valid');
      return;
    }
    if (reminderEnabled && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
      setError('Jam pengingat harus HH:MM (00:00–23:59)');
      return;
    }

    setLoading(true);
    const now = nowUTC();
    const habitId = createId();

    const habit: LocalHabit = {
      id: habitId,
      user_id: userId,
      wallet_id: selectedWalletId,
      name: name.trim(),
      description: description.trim() || null,
      frequency_type: frequencyType as 'daily' | 'weekly' | 'monthly' | 'custom',
      frequency_config: JSON.stringify({}),
      target_count: targetCountNum,
      streak_count: habitToEdit?.streak_count ?? 0,
      longest_streak: habitToEdit?.longest_streak ?? 0,
      last_completed_at: habitToEdit?.last_completed_at ?? null,
      is_active: 1,
      reminder_time: reminderTime || null,
      reminder_enabled: reminderEnabled ? 1 : 0,
      created_at: now,
      updated_at: now,
      is_synced: 0,
    };

    try {
      // Habit + aturan finansial harus atomik.
      transaction(() => {
        createHabitLocal(habit);

        if (taxAmount && isValidAmount(taxCents)) {
          createHabitFinanceRuleLocal({
            id: createId(),
            habit_id: habitId,
            rule_type: 'tax_on_miss',
            trigger_condition: JSON.stringify({ streak: 1 }),
            amount_cents: taxCents,
            wallet_id: selectedWalletId,
            category: 'habit_tax',
            description: 'Denda kebiasaan terlewat',
            is_active: 1,
            is_synced: 0,
          });
        }

        if (rewardAmount && isValidAmount(rewardCents)) {
          createHabitFinanceRuleLocal({
            id: createId(),
            habit_id: habitId,
            rule_type: 'reward_on_streak',
            trigger_condition: JSON.stringify({ streak: streakTarget }),
            amount_cents: rewardCents,
            wallet_id: selectedWalletId,
            category: 'habit_reward',
            description: 'Reward streak target tercapai',
            is_active: 1,
            is_synced: 0,
          });
        }
      });

      if (reminderEnabled && reminderTime) {
        void scheduleHabitReminder(habitId, habit.name, reminderTime).catch((err) =>
          console.warn('[HabitForm] Gagal menjadwalkan pengingat:', err)
        );
      }

      setLoading(false);
      onComplete?.();
    } catch (err) {
      setLoading(false);
      setError(`Gagal menyimpan kebiasaan: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loading}>
          <Text>Menyimpan...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.title}>
            {habitToEdit ? 'Edit Kebiasaan' : 'Tambah Kebiasaan'}
          </Text>
        </View>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="Nama kebiasaan (contoh: Belajar Setiap Hari)"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />
          <TextInput
            style={styles.input}
            placeholder="Deskripsi (opsional)"
            value={description}
            onChangeText={setDescription}
            autoCapitalize="sentences"
          />

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Frekuensi</Text>
            <View style={styles.optionRow}>
              {FREQUENCY_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[
                    styles.optionChip,
                    frequencyType === opt.value && styles.optionChipActive,
                  ]}
                  onPress={() => setFrequencyType(opt.value)}
                >
                  <Text style={[styles.optionChipText, frequencyType === opt.value && styles.optionChipTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Target per Siklus</Text>
            <TextInput
              style={styles.input}
              placeholder="1"
              value={targetCount}
              onChangeText={setTargetCount}
              keyboardType="numeric"
            />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Dompet</Text>
            <View style={styles.walletSelector}>
              {wallets.map((w) => (
                <TouchableOpacity
                  key={w.id}
                  style={[
                    styles.walletChip,
                    selectedWalletId === w.id && styles.walletChipActive,
                  ]}
                  onPress={() => setSelectedWalletId(w.id)}
                >
                  <Text style={[styles.walletChipText, selectedWalletId === w.id && styles.walletChipTextActive]}>
                    {w.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pengingat</Text>
            <TouchableOpacity
              style={styles.reminderRow}
              onPress={() => setReminderEnabled(!reminderEnabled)}
            >
              <Text style={styles.reminderLabel}>
                {reminderEnabled ? 'Aktifkan' : 'Nonaktifkan'} pengingat
              </Text>
              <Text style={styles.reminderValue}>
                {reminderTime || '--:--'}
              </Text>
            </TouchableOpacity>
            {reminderEnabled && (
              <TextInput
                style={styles.timeInput}
                placeholder="HH:MM"
                value={reminderTime}
                onChangeText={setReminderTime}
                keyboardType="numeric"
                maxLength={5}
              />
            )}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Habit Tax (Denda Terlewat)</Text>
            <Text style={styles.sectionHint}>
              Nominal yang akan dipotong otomatis jika kebiasaan terlewat
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Rp 0"
              value={taxAmount}
              onChangeText={setTaxAmount}
              keyboardType="numeric"
            />
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Reward Streak</Text>
            <Text style={styles.sectionHint}>
              Nominal bonus saat target streak tercapai
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Rp 0"
              value={rewardAmount}
              onChangeText={setRewardAmount}
              keyboardType="numeric"
            />
            <TextInput
              style={styles.input}
              placeholder="Target streak (hari)"
              value={rewardStreakTarget}
              onChangeText={setRewardStreakTarget}
              keyboardType="numeric"
            />
          </View>

          {error && (
            <View style={styles.errorContainer}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.saveButton, loading && styles.buttonDisabled]}
            onPress={handleSave}
            disabled={loading}
          >
            {loading ? (
              <Text style={styles.saveText}>Menyimpan...</Text>
            ) : (
              <Text style={styles.saveText}>Simpan Kebiasaan</Text>
            )}
          </TouchableOpacity>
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
  form: {
    gap: 16,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 14,
    fontSize: 14,
    color: '#111827',
  },
  section: {
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#374151',
    marginBottom: 10,
  },
  sectionHint: {
    fontSize: 12,
    color: '#9CA3AF',
    marginBottom: 8,
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  optionChipActive: {
    backgroundColor: '#DBEAFE',
    borderWidth: 1,
    borderColor: '#2563EB',
  },
  optionChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  optionChipTextActive: {
    color: '#1E40AF',
  },
  walletSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  walletChip: {
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  walletChipActive: {
    backgroundColor: '#DBEAFE',
    borderWidth: 1,
    borderColor: '#2563EB',
  },
  walletChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  walletChipTextActive: {
    color: '#1E40AF',
  },
  reminderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  reminderLabel: {
    fontSize: 14,
    color: '#374151',
  },
  reminderValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563EB',
  },
  timeInput: {
    width: 80,
    backgroundColor: '#F3F4F6',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
    fontSize: 14,
    color: '#111827',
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
  saveButton: {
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
  saveText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});