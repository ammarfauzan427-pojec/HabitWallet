/**
 * Layar Daftar Kebiasaan
 * Menampilkan semua kebiasaan aktif dengan toggle selesai/belum
 * Tombol tambah kebiasaan baru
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
  getHabitsLocal,
  deleteHabitLocal,
  isHabitLoggedForDateLocal,
} from '@/db/local/database';
import type { LocalHabit } from '@/types/database';
import { nowUTC } from '@/db/local/schema';
import { HabitItem } from '@/components/HabitItem';
import { completeHabit, uncompleteHabit, utcDay } from '@/features/habits/habitService';
import { getHabitTimestamp } from '@/utils/serverTime';

type HabitListScreenProps = {
  userId: string;
};

export function HabitListScreen({ userId }: HabitListScreenProps) {
  const [habits, setHabits] = useState<LocalHabit[]>([]);
  const [completedHabitIds, setCompletedHabitIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const today = utcDay(nowUTC());

  const loadHabits = useCallback(() => {
    const data = getHabitsLocal(userId, true);
    setHabits(data);

    // Cek habit mana yang sudah dicatat hari ini
    const completed = new Set<string>();
    data.forEach((h) => {
      if (isHabitLoggedForDateLocal(h.id, today)) {
        completed.add(h.id);
      }
    });
    setCompletedHabitIds(completed);
    setLoading(false);
  }, [userId, today]);

  useEffect(() => {
    loadHabits();
  }, [loadHabits]);

  const handleToggle = async (habitId: string) => {
    const isCompleted = completedHabitIds.has(habitId);
    if (!habits.some((h) => h.id === habitId)) return;

    setError(null);
    try {
      const { iso } = await getHabitTimestamp();
      if (isCompleted) {
        uncompleteHabit(userId, habitId, iso);
      } else {
        completeHabit(userId, habitId, iso);
      }
      loadHabits();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kebiasaan');
    }
  };

  const handleDelete = (habitId: string) => {
    Alert.alert(
      'Hapus Kebiasaan',
      'Yakin ingin menghapus kebiasaan ini? Data log akan ikut terhapus.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: () => {
            deleteHabitLocal(habitId);
            loadHabits();
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.loading}>
          <Text>Memuat kebiasaan...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Kebiasaan Harian</Text>
            <Text style={styles.subtitle}>
              Tandai selesai setiap hari untuk membangun streak
            </Text>
          </View>
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => setShowForm(true)}
          >
            <Text style={styles.addButtonText}>+</Text>
          </TouchableOpacity>
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        {habits.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>Belum ada kebiasaan</Text>
            <TouchableOpacity
              style={styles.emptyButton}
              onPress={() => setShowForm(true)}
            >
              <Text style={styles.emptyButtonText}>Tambah kebiasaan pertama</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={habits}
            renderItem={({ item }) => (
              <HabitItem
                habit={item}
                isCompleted={completedHabitIds.has(item.id)}
                onToggle={handleToggle}
                onPress={() => handleDelete(item.id)}
              />
            )}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        )}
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
  addButtonText: {
    fontSize: 24,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 10,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 60,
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
    marginBottom: 12,
  },
  emptyButton: {
    backgroundColor: '#2563EB',
    borderRadius: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  emptyButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
    marginHorizontal: 20,
    marginBottom: 8,
  },
});