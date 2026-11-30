/**
 * App.tsx — Entry point HabitWallet
 * Mengelola alur: Auth → Onboarding → Dashboard
 * Tahap 2+: Autentikasi, Onboarding, Dompet, Quick-Log
 *
 * Catatan startup: semua inisialisasi async dibungkus try/catch agar kegagalan
 * SQLite / notifikasi tidak membuat aplikasi force close. Error UI ditangkap
 * oleh ErrorBoundary global.
 */

import { StatusBar } from 'expo-status-bar';
import { useState, useEffect } from 'react';
import { SafeAreaView, ScrollView, Text } from 'react-native';
import { AuthProvider, useAuth } from './src/features/auth/AuthProvider';
import { LoginScreen } from './src/features/auth/LoginScreen';
import { OnboardingScreen } from './src/features/auth/OnboardingScreen';
import { DashboardScreen } from './src/features/dashboard/DashboardScreen';
import { WalletListScreen } from './src/features/wallets/WalletListScreen';
import { WalletTransferScreen } from './src/features/wallets/WalletTransferScreen';
import { AnalyticsScreen } from './src/features/analytics/AnalyticsScreen';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { initLocalDatabase } from './src/db/local/database';
import {
  requestNotificationPermissions,
  onNotificationPress,
  onNotificationReceived,
} from './src/utils/notifications';

type RootScreen = 'loading' | 'auth' | 'onboarding' | 'dashboard' | 'wallets' | 'transfer' | 'analytics';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [screen, setScreen] = useState<RootScreen>('loading');
  const [initialized, setInitialized] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const subscriptions: Array<{ remove: () => void }> = [];

    async function bootstrap() {
      try {
        await initLocalDatabase();
      } catch (error) {
        console.error('[App] Gagal inisialisasi database lokal:', error);
        if (mounted) setStartupError(`SQLite: ${errorMessage(error)}`);
      }

      try {
        await requestNotificationPermissions();

        subscriptions.push(
          onNotificationPress((response) => {
            const data = response.notification.request.content.data as Record<string, unknown> | undefined;
            const habitId = data?.habitId;
            const type = data?.type;
            if (type === 'habit_reminder' && habitId) {
              // Arahkan ke layar kebiasaan (navigasi penuh menyusul)
              console.log('[Notifikasi] Buka kebiasaan:', habitId);
            }
          })
        );

        subscriptions.push(
          onNotificationReceived((notification) => {
            console.log('[Notifikasi] Diterima:', notification.request.content.title);
          })
        );
      } catch (error) {
        // Notifikasi gagal ≠ aplikasi gagal. Mode offline tetap berjalan.
        console.warn('[App] Gagal menyiapkan notifikasi:', error);
        if (mounted) {
          setStartupError((prev) =>
            prev ? prev : `Notifikasi: ${errorMessage(error)}`
          );
        }
      } finally {
        if (mounted) setInitialized(true);
      }
    }

    bootstrap();

    return () => {
      mounted = false;
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, []);

  if (!initialized) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <StatusBar />
      </SafeAreaView>
    );
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <RootNavigator screen={screen} setScreen={setScreen} startupError={startupError} />
      </AuthProvider>
    </ErrorBoundary>
  );
}

function RootNavigator({
  screen,
  setScreen,
  startupError,
}: {
  screen: RootScreen;
  setScreen: (s: RootScreen) => void;
  startupError: string | null;
}) {
  const { userId, mode, loading, isAuthenticated } = useAuth();
  const [hasOnboarded, setHasOnboarded] = useState<boolean | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!userId) return;

    // Cek apakah sudah onboarding (cek apakah ada dompet di SQLite)
    // Untuk tahap ini, gunakan flag sederhana
    setHasOnboarded(true);
  }, [loading, userId]);

  // Pindahkan perubahan screen ke effect — jangan call setState saat render.
  useEffect(() => {
    if (loading || !userId || hasOnboarded === null) return;
    if (screen !== 'loading') return;

    if (isAuthenticated || mode === 'guest') {
      setScreen('onboarding');
    } else {
      setScreen('auth');
    }
  }, [loading, userId, hasOnboarded, isAuthenticated, mode, screen, setScreen]);

  if (loading || !userId || hasOnboarded === null) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <StatusBar />
      </SafeAreaView>
    );
  }

  let content;
  switch (screen) {
    case 'auth':
      content = <LoginScreen />;
      break;
    case 'onboarding':
      content = <OnboardingScreen onComplete={() => setScreen('dashboard')} />;
      break;
    case 'dashboard':
      content = <DashboardScreen userId={userId} />;
      break;
    case 'wallets':
      content = <WalletListScreen userId={userId} />;
      break;
    case 'transfer':
      content = <WalletTransferScreen userId={userId} />;
      break;
    case 'analytics':
      content = <AnalyticsScreen userId={userId} />;
      break;
    default:
      content = <LoginScreen />;
  }

  // Tampilkan jejak error startup (jika ada) tanpa menutup aplikasi.
  if (startupError) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <ScrollView style={{ maxHeight: 160, backgroundColor: '#FEF2F2' }}>
          <Text style={{ color: '#991B1B', padding: 12, fontSize: 12 }}>
            Startup: {startupError}
          </Text>
        </ScrollView>
        {content}
      </SafeAreaView>
    );
  }

  return content;
}
