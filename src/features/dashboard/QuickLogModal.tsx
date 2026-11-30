/**
 * Komponen Quick-Log Modal — input transaksi cepat (< 5 detik)
 * Data disimpan langsung ke SQLite lokal terlebih dahulu dengan is_synced = false
 * (Aturan AGENTS.md: Offline-first, tulis lokal dulu, baru sinkronisasi saat online)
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
import { useState } from 'react';
import {
  createTransactionLocal,
  getWalletsLocal,
  addToOutbox,
} from '@/db/local/database';
import { TransactionType, LocalWallet } from '@/types/database';
import { toCents, fromCents, formatIDR, isValidAmount } from '@/utils/money';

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

  // Muat daftar dompet saat modal dibuka
  React.useEffect(() => {
    if (visible) {
      loadWallets();
    }
  }, [visible, userId]);

  const loadWallets = () => {
    const userWallets = getWalletsLocal(userId);
    setWallets(userWallets);
    if (userWallets.length > 0 && !selectedWallet) {
      setSelectedWallet(userWallets[0]);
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
      const transactionId = crypto.randomUUID();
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
      setSaving(false);

      onTransactionSaved();
    } catch (err) {
      setSaving(false);
      setError('Gagal menyimpan transaksi');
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

// Need React import for useEffect
import React from 'react';

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    margin: 24,
    maxHeight: Platform.OS === 'ios' ? 700 : 850,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    maxHeight: Platform.OS === 'ios' ? 650 : 800,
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