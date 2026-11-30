/**
 * App.tsx — Entry point HabitWallet
 * Tahap 2: Dasbor + Quick-Log (UI wireframe & alur layar utama)
 *
 * Catatan: Untuk pengembangan Tahap 2, digunakan user ID default (dev).
 * Integrasi Supabase Auth akan dilakukan di tahap berikutnya.
 */

import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { SafeAreaView } from 'react-native';
import { DashboardScreen } from './src/features/dashboard/DashboardScreen';
import { initLocalDatabase, createUserLocal, getUserLocal, getLocalDatabase } from './src/db/local/database';

// User ID default untuk pengembangan (akan diganti dengan Supabase Auth di tahap selanjutnya)
const DEV_USER_ID = '00000000-0000-0000-0000-000000000001';

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function bootstrap() {
      // Inisialisasi SQLite lokal dengan skema lengkap
      await initLocalDatabase();

      // Buat atau ambil user default
      let user = getUserLocal(DEV_USER_ID);
      if (!user) {
        createUserLocal({
          id: DEV_USER_ID,
          email: 'dev@habitwallet.local',
          full_name: 'Pengembang',
          avatar_url: null,
          is_synced: 0,
        });
      }

      setUserId(DEV_USER_ID);
      setLoading(false);
    }

    bootstrap();
  }, []);

  if (loading || !userId) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <StatusBar />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <StatusBar />
      <DashboardScreen userId={userId} />
    </SafeAreaView>
  );
}