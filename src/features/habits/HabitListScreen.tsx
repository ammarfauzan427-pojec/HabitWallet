/**
 * Layar Daftar Kebiasaan
 * Menampilkan semua kebiasaan aktif dengan toggle selesai/belum
 * Tombol tambah kebiasaan baru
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
  FlatList,
  Alert,
} from 'react-native';
import {
  getHabitsLocal,
  createHabitLocal,
  deleteHabitLocal,
  updateHabitLocal,
  isHabitLoggedForDateLocal,
  createHabitLogLocal,
} from '@/db/local/database';
import type { LocalHabit } from '@/types/database';
import { nowUTC } from '@/db/local/schema';
import { HabitItem } from '@/components/HabitItem';

type HabitListScreenProps = {
  userId: string;
};

export function HabitListScreen({ userId }: HabitListScreenProps) {
  const [habits, setHabits] = useState<LocalHabit[]>([]);
  const [completedHabitIds, setCompletedHabitIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const today = nowUTC().split('T')[0];

  useEffect(() => {
    loadHabits();
  }, [userId]);

  const loadHabits = () => {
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
  };

  const handleToggle = (habitId: string) => {
    const isCompleted = completedHabitIds.has(habitId);
    const habit = habits.find((h) => h.id === habitId);
    if (!habit) return;

    if (!isCompleted) {
      // Tandai selesai — buat habit_log dan update streak
      const newCompleted = new Set(completedHabitIds);
      newCompleted.add(habitId);
      setCompletedHabitIds(newCompleted);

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

      updateHabitLocal(habitId, {
        streak_count: habit.streak_count + 1,
        last_completed_at: now,
      });
    } else {
      // Batalkan selesai
      const newCompleted = new Set(completedHabitIds);
      newCompleted.delete(habitId);
      setCompletedHabitIds(newCompleted);
    }
  };

  const handleDelete = (habitId: string) => {
    Alert.alert(
      'Hapus Kebiasaan',
      'Yakin ingin menghapus kebiasaan ini? Data log akan ikut terhapus.',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: () => deleteHabitLocal(habitId) },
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
                onPress={() => {}}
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
});