/**
 * Komponen Quick-Log Modal — input transaksi cepat (< 5 detik)
 * Data disimpan langsung ke SQLite lokal terlebih dahulu dengan is_synced = false
 * (Aturan AGENTS.md: Offline-first, tulis lokal dulu, baru sinkronisasi saat online)
 * 
 * Fitur AI Quick-Log Parser:
 * - Input teks natural bahasa Indonesia (contoh: "beli kopi 25rb")
 * - Parsing via Supabase Edge Function (server-side, API key tidak ada di klien)
 * - Fallback otomatis ke input manual jika offline
 */

import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useState, useEffect, useCallback } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { createTransactionLocal, getWalletsLocal } from '@/db/local/database';
import { TransactionType, LocalWallet } from '@/types/database';
import { toCents, formatIDR, isValidAmount } from '@/utils/money';
import { createId } from '@/utils/id';
import { supabase, isSupabaseConfigured } from '@/db/supabase/client';

type QuickLogModalProps = {
  visible: boolean;
  userId: string;
  onClose: () => void;
  onTransactionSaved: () => void;
};

/** Daftar kategori transaksi cepat */
const EXPENSE_CATEGORIES = [
  'Makanan',
  'Transportasi',
  'Belanja',
  'Hiburan',
  'Kesehatan',
  'Lainnya',
];

const INCOME_CATEGORIES = [
  'Gaji',
  'Freelance',
  'Hadiah',
  'Lainnya',
];

const ALLOWED_CATEGORIES = [...new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])];

type AiParsedTransaction = {
  type: string;
  amount: number; // RUPIAH (bukan sen), sesuai kontrak Edge Function
  category: string;
  suggested_wallet: string;
  note: string;
};

/** Validasi payload AI sebelum dipakai UI/disimpan. */
function sanitizeAiResult(raw: unknown, wallets: LocalWallet[]): AiParsedTransaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const amount = Number(data.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999_999_999_999) return null;

  const category = typeof data.category === 'string' && ALLOWED_CATEGORIES.includes(data.category)
    ? data.category
    : 'Lainnya';
  const note = typeof data.note === 'string' ? data.note.slice(0, 100) : '';
  const suggested = typeof data.suggested_wallet === 'string' ? data.suggested_wallet : '';

  return {
    type: data.type === 'income' ? 'income' : 'expense',
    amount,
    category,
    suggested_wallet: wallets.some((w) => w.name === suggested) ? suggested : '',
    note,
  };
}

export function QuickLogModal({
  visible,
  userId,
  onClose,
  onTransactionSaved,
}: QuickLogModalProps) {
  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string>('');
  const [selectedWallet, setSelectedWallet] = useState<LocalWallet | null>(null);
  const [wallets, setWallets] = useState<LocalWallet[]>([]);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // AI input fields
  const [aiText, setAiText] = useState('');
  const [aiParsing, setAiParsing] = useState(false);
  const [aiResult, setAiResult] = useState<AiParsedTransaction | null>(null);
  const [isOnline, setIsOnline] = useState(true);

  const loadWallets = useCallback(() => {
    const userWallets = getWalletsLocal(userId);
    setWallets(userWallets);
    setSelectedWallet((current) => current ?? userWallets[0] ?? null);
  }, [userId]);

  // Muat daftar dompet dan status koneksi saat modal dibuka
  useEffect(() => {
    if (visible) {
      loadWallets();
      checkConnection();
    }
  }, [visible, loadWallets]);

  const checkConnection = async () => {
    const state = await NetInfo.fetch();
    setIsOnline(state.isConnected ?? true);
  };

  // AI Parse via Edge Function (server-side)
  const handleAiParse = async () => {
    if (!aiText.trim()) {
      setError('Masukkan teks terlebih dahulu');
      return;
    }
    if (!isOnline) {
      setError('Mode offline — gunakan input manual');
      return;
    }

    if (!isSupabaseConfigured) {
      setError('Mode offline — Supabase belum dikonfigurasi, gunakan input manual');
      return;
    }

    setAiParsing(true);
    setError(null);

    try {
      const { data, error: fnError } = await supabase.functions.invoke(
        'parse-quick-log',
        {
          body: {
            text: aiText.trim(),
            walletNames: wallets.map((wallet) => wallet.name),
          },
        }
      );

      if (fnError) throw fnError;

      const parsed = sanitizeAiResult(data?.data, wallets);
      if (!parsed) {
        setError('Hasil AI tidak valid — silakan input manual');
        return;
      }

      setType(parsed.type === 'income' ? 'income' : 'expense');
      setAmount(parsed.amount.toString()); // Edge Function mengembalikan RUPIAH
      setCategory(parsed.category);
      setDescription(parsed.note || aiText);

      // Hanya pilih dompet yang benar-benar milik user saat ini.
      const matched = wallets.find((w) => w.name === parsed.suggested_wallet);
      if (matched) setSelectedWallet(matched);

      setAiResult(parsed);
      setAiText(''); // Bersihkan input AI setelah parsing
    } catch (err) {
      setError('Gagal menghubungi layanan AI');
      console.error('[AI Parse] Error:', err);
    } finally {
      setAiParsing(false);
    }
  };

  const handleSave = () => {
    setError(null);

    if (!selectedWallet) {
      setError('Pilih dompet terlebih dahulu');
      return;
    }

    const amountCents = toCents(amount);
    if (!isValidAmount(amountCents)) {
      setError('Jumlah uang tidak valid');
      return;
    }

    if (!category) {
      setError('Pilih kategori');
      return;
    }

    setSaving(true);

    try {
      const transactionId = createId();
      const now = new Date().toISOString();

      // Simpan ke SQLite lokal dengan is_synced = false (offline-first)
      createTransactionLocal({
        id: transactionId,
        user_id: userId,
        wallet_id: selectedWallet.id,
        habit_id: null,
        type,
        category,
        amount_cents: amountCents,
        description: description || null,
        transaction_date: now,
        is_synced: 0, // Belum tersinkronkan ke Supabase
      });

      // Reset form
      setAmount('');
      setCategory('');
      setDescription('');
      setAiText('');
      setAiResult(null);
      setSaving(false);

      onTransactionSaved();
    } catch (err) {
      setSaving(false);
      setError(
        `Gagal menyimpan transaksi: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const categories = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        hitSlop={{ top: 20, bottom: 20, left: 20, right: 20 }}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalContent}>
            <View style={styles.header}>
              <Text style={styles.modalTitle}>Quick-Log Transaksi</Text>
              <TouchableOpacity style={styles.closeButton} onPress={onClose}>
                <Text style={styles.closeText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* === AI Quick-Log Input === */}
            <View style={styles.aiSection}>
              <Text style={styles.aiSectionTitle}>Input Cepat (AI)</Text>
              <TextInput
                style={styles.aiInput}
                value={aiText}
                onChangeText={setAiText}
                placeholder="Contoh: beli kopi 25rb"
                autoCapitalize="sentences"
              />
              <TouchableOpacity
                style={[
                  styles.aiParseButton,
                  aiParsing && styles.buttonDisabled,
                  !isOnline && styles.buttonDisabled,
                ]}
                onPress={handleAiParse}
                disabled={aiParsing || !isOnline || !aiText.trim()}
              >
                {aiParsing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.aiParseText}>
                    {isOnline ? 'AI Parse' : 'Offline'}
                  </Text>
                )}
              </TouchableOpacity>
              {!isOnline && (
                <Text style={styles.aiOfflineHint}>
                  Mode offline — input manual masih tersedia
                </Text>
              )}
              {aiResult && (
                <View style={styles.aiResultBox}>
                  <Text style={styles.aiResultLabel}>Hasil Parsing:</Text>
                  <Text style={styles.aiResultText}>
                    {aiResult.type === 'income' ? '+' : '-'}
                    {formatIDR(toCents(aiResult.amount))} •
                    {aiResult.category} • {aiResult.note}
                  </Text>
                </View>
              )}
            </View>

            {/* === Manual Input === */}
            <View style={styles.dividerWithText}>Input Manual</View>

            {/* Jenis Transaksi */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Jenis</Text>
              <View style={styles.typeToggle}>
                <TouchableOpacity
                  style={[styles.typeButton, type === 'expense' && styles.typeButtonActive]}
                  onPress={() => setType('expense')}
                >
                  <Text style={[styles.typeText, type === 'expense' && styles.typeTextActive]}>
                    Pengeluaran
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.typeButton, type === 'income' && styles.typeButtonActive]}
                  onPress={() => setType('income')}
                >
                  <Text style={[styles.typeText, type === 'income' && styles.typeTextActive]}>
                    Pemasukan
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Jumlah */}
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
              {amount && selectedWallet && (
                <Text style={styles.amountPreview}>
                  ≈ {formatIDR(toCents(amount))}
                </Text>
              )}
            </View>

            {/* Dompet */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Dompet</Text>
              <View style={styles.walletSelector}>
                {wallets.length === 0 ? (
                  <Text style={styles.emptyWallets}>Belum ada dompet</Text>
                ) : (
                  wallets.map((w) => (
                    <TouchableOpacity
                      key={w.id}
                      style={[
                        styles.walletChip,
                        selectedWallet?.id === w.id && styles.walletChipActive,
                      ]}
                      onPress={() => setSelectedWallet(w)}
                    >
                      <Text style={[styles.walletChipText, selectedWallet?.id === w.id && styles.walletChipTextActive]}>
                        {w.name}
                      </Text>
                    </TouchableOpacity>
                  ))
                )}
              </View>
            </View>

            {/* Kategori */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Kategori</Text>
              <View style={styles.categoryGrid}>
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.categoryChip,
                      category === cat && styles.categoryChipActive,
                    ]}
                    onPress={() => setCategory(cat)}
                  >
                    <Text style={[styles.categoryChipText, category === cat && styles.categoryChipTextActive]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Keterangan (opsional) */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Keterangan (opsional)</Text>
              <TextInput
                style={styles.noteInput}
                value={description}
                onChangeText={setDescription}
                placeholder="Contoh: Makan siang kantor"
                maxLength={100}
              />
            </View>

            {/* Error */}
            {error && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {/* Tombol Aksi */}
            <View style={styles.actions}>
              <TouchableOpacity style={styles.cancelButton} onPress={onClose}>
                <Text style={styles.cancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveButton, saving && styles.buttonDisabled]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveText}>Simpan</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    margin: 24,
    maxHeight: Platform.OS === 'ios' ? 850 : 950,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    maxHeight: Platform.OS === 'ios' ? 800 : 900,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  closeButton: {
    padding: 4,
  },
  closeText: {
    fontSize: 20,
    color: '#6B7280',
  },
  // AI Section
  aiSection: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  aiSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E40AF',
    marginBottom: 10,
  },
  aiInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#111827',
    marginBottom: 10,
  },
  aiParseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignSelf: 'flex-start',
  },
  aiParseText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  aiOfflineHint: {
    fontSize: 11,
    color: '#DC2626',
    marginTop: 6,
  },
  aiResultBox: {
    backgroundColor: '#D1FAE5',
    borderRadius: 8,
    padding: 10,
    marginTop: 10,
  },
  aiResultLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#047857',
    marginBottom: 4,
  },
  aiResultText: {
    fontSize: 13,
    color: '#065f46',
  },
  // Divider
  dividerWithText: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    marginTop: 4,
  },
  // Manual section (reusing existing styles)
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  typeToggle: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    padding: 4,
  },
  typeButton: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 8,
  },
  typeButtonActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  typeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  typeTextActive: {
    color: '#111827',
  },
  amountInput: {
    fontSize: 32,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
    borderBottomWidth: 2,
    borderBottomColor: '#E5E7EB',
    paddingBottom: 8,
  },
  amountPreview: {
    fontSize: 13,
    color: '#6B7280',
    textAlign: 'center',
    marginTop: 4,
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
  emptyWallets: {
    fontSize: 13,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  categoryChipActive: {
    backgroundColor: '#D1FAE5',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  categoryChipTextActive: {
    color: '#047857',
  },
  noteInput: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#111827',
    textAlignVertical: 'top',
    minHeight: 60,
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
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#374151',
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});