/**
 * Komponen HabitItem — menampilkan satu kebiasaan harian dengan status selesai/belum
 * Digunakan di daftar kebiasaan di Dashboard
 */

import { View, Text, TouchableOpacity, StyleSheet, Pressable } from 'react-native';
import type { LocalHabit } from '@/types/database';

type HabitItemProps = {
  habit: LocalHabit;
  isCompleted: boolean;
  onToggle: (habitId: string) => void;
  onPress?: (habit: LocalHabit) => void;
};

export function HabitItem({ habit, isCompleted, onToggle, onPress }: HabitItemProps) {
  return (
    <Pressable
      style={[styles.container, isCompleted && styles.completed]}
      onPress={() => onPress?.(habit)}
    >
      <TouchableOpacity
        style={[styles.checkbox, isCompleted && styles.checkboxChecked]}
        onPress={(e) => {
          e.stopPropagation();
          onToggle(habit.id);
        }}
      >
        {isCompleted ? (
          <View style={styles.checkIcon} />
        ) : null}
      </TouchableOpacity>

      <View style={styles.content}>
        <Text style={[styles.title, isCompleted && styles.titleCompleted]}>
          {habit.name}
        </Text>
        {habit.description && (
          <Text style={[styles.description, isCompleted && styles.descriptionCompleted]}>
            {habit.description}
          </Text>
        )}
      </View>

      <View style={styles.streakContainer}>
        <Text style={styles.streakLabel}>🔥 {habit.streak_count}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F3F4F6',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  completed: {
    borderColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
  },
  checkbox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#E5E7EB',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  checkboxChecked: {
    borderColor: '#10B981',
    backgroundColor: '#10B981',
  },
  checkIcon: {
    width: 16,
    height: 16,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  content: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: '#111827',
  },
  titleCompleted: {
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
  },
  description: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 2,
  },
  descriptionCompleted: {
    color: '#9CA3AF',
    textDecorationLine: 'line-through',
  },
  streakContainer: {
    alignItems: 'flex-end',
  },
  streakLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444',
  },
});