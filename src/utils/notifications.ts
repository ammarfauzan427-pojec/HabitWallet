/**
 * Utilitas Notifikasi Lokal untuk HabitWallet
 * Menggunakan expo-notifications (tidak bergantung pada server push)
 * Digunakan untuk pengingat kebiasaan harian dan peringatan Habit Tax
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Konfigurasi channel Android dipanggil SAAT RUNTIME (bukan saat modul di-import).
 * Memanggil API native di top-level bisa melempar saat startup, terutama di build rilis.
 */
export async function configureNotificationChannels(): Promise<void> {
  try {
    await Notifications.setNotificationChannelAsync('habit-reminder', {
      name: 'Pengingat Kebiasaan',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
    });

    await Notifications.setNotificationChannelAsync('habit-tax-warning', {
      name: 'Peringatan Habit Tax',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 500, 250, 500],
      lightColor: '#DC2626',
    });
  } catch (error) {
    console.warn('[Notifications] Gagal membuat channel:', error);
  }
}

/**
 * Izin notifikasi (panggil saat aplikasi dimulai)
 */
export async function requestNotificationPermissions(): Promise<boolean> {
  await configureNotificationChannels();

  try {
    const { status: existingStatus } =
      await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (finalStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.warn('[Notifications] Izin notifikasi tidak diberikan');
      return false;
    }

    return true;
  } catch (error) {
    console.warn('[Notifications] Gagal meminta izin notifikasi:', error);
    return false;
  }
}

/**
 * Jadwalkan pengingat kebiasaan harian
 * @param habitId ID kebiasaan
 * @param habitName Nama kebiasaan
 * @param time Waktu dalam format "HH:MM" (waktu lokal)
 */
export async function scheduleHabitReminder(
  habitId: string,
  habitName: string,
  time: string
): Promise<void> {
  // Parse waktu "HH:MM"
  const [hourStr, minuteStr] = time.split(':');
  const hour = parseInt(hourStr, 10);
  const minute = parseInt(minuteStr, 10);

  if (isNaN(hour) || isNaN(minute)) return;

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '⏰ Pengingat Kebiasaan',
      body: `Jangan lupa: ${habitName}`,
      data: { habitId, type: 'habit_reminder' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      repeats: true,
    } as any,
  });
}

/**
 * Jadwalkan peringatan Habit Tax (sebelum batas waktu)
 * @param habitId ID kebiasaan
 * @param habitName Nama kebiasaan
 * @param hoursBefore Berapa jam sebelum batas waktu (default: 1 jam)
 */
export async function scheduleHabitTaxWarning(
  habitId: string,
  habitName: string,
  hoursBefore: number = 1
): Promise<void> {
  const now = new Date();
  const triggerTime = new Date(now.getTime() + hoursBefore * 60 * 60 * 1000);

  await Notifications.scheduleNotificationAsync({
    content: {
      title: '⚠️ Peringatan Habit Tax',
      body: `Keb "${habitName}" belum dicatat. Habit Tax akan diterapkan jika terlewat hari ini.`,
      data: { habitId, type: 'habit_tax_warning' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: triggerTime,
    } as any,
  });
}

/**
 * Batalkan semua notifikasi untuk kebiasaan tertentu
 */
export async function cancelHabitNotifications(habitId: string): Promise<void> {
  const allNotifications = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of allNotifications) {
    if (n.content.data?.habitId === habitId) {
      await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  }
}

/**
 * Batalkan semua notifikasi terjadwal
 */
export async function cancelAllNotifications(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/**
 * Dapatkan semua notifikasi terjadwal
 */
export async function getScheduledNotifications() {
  return await Notifications.getAllScheduledNotificationsAsync();
}

/**
 * Handler saat notifikasi ditekan (dipanggil dari komponen utama)
 */
export function onNotificationPress(
  handler: (notification: Notifications.NotificationResponse) => void
) {
  return Notifications.addNotificationResponseReceivedListener(handler);
}

/**
 * Handler saat notifikasi diterima saat aplikasi di latar depan
 */
export function onNotificationReceived(
  handler: (notification: Notifications.Notification) => void
) {
  return Notifications.addNotificationReceivedListener(handler);
}