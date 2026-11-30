/**
 * App.tsx — Entry point HabitWallet
 * Mengelola alur: Auth → Onboarding → Dashboard
 * Tahap 2+: Autentikasi, Onboarding, Dompet, Quick-Log
 */

import { StatusBar } from 'expo-status-bar';
import { useState, useEffect } from 'react';
import { SafeAreaView } from 'react-native';
import { AuthProvider, useAuth } from './src/features/auth/AuthProvider';
import { LoginScreen } from './src/features/auth/LoginScreen';
import { OnboardingScreen } from './src/features/auth/OnboardingScreen';
import { DashboardScreen } from './src/features/dashboard/DashboardScreen';
import { WalletListScreen } from './src/features/wallets/WalletListScreen';
import { WalletTransferScreen } from './src/features/wallets/WalletTransferScreen';
import { AnalyticsScreen } from './src/features/analytics/AnalyticsScreen';
import { initLocalDatabase } from './src/db/local/database';
import {
  requestNotificationPermissions,
  onNotificationPress,
  onNotificationReceived,
} from './src/utils/notifications';

type RootScreen = 'loading' | 'auth' | 'onboarding' | 'dashboard' | 'wallets' | 'transfer' | 'analytics';

export default function App() {
  const [screen, setScreen] = useState<RootScreen>('loading');
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    async function bootstrap() {
      await initLocalDatabase();
      await requestNotificationPermissions();

      // Handler notifikasi ditekan
      onNotificationPress((response) => {
        const data = response.notification.request.content.data as Record<string, unknown> | undefined;
        const habitId = data?.habitId;
        const type = data?.type;
        if (type === 'habit_reminder' && habitId) {
          // Arahkan ke layar kebiasaan (akan diimplementasikan navigasi penuh)
          console.log('[Notifikasi] Buka kebiasaan:', habitId);
        }
      });

      // Handler notifikasi diterima di latar depan
      onNotificationReceived((notification) => {
        console.log('[Notifikasi] Diterima:', notification.request.content.title);
      });

      setInitialized(true);
    }
    bootstrap();
  }, []);

  if (!initialized) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <StatusBar />
      </SafeAreaView>
    );
  }

  return (
    <AuthProvider>
      <RootNavigator screen={screen} setScreen={setScreen} />
    </AuthProvider>
  );
}

function RootNavigator({
  screen,
  setScreen,
}: {
  screen: RootScreen;
  setScreen: (s: RootScreen) => void;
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

  if (loading || !userId || hasOnboarded === null) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
        <StatusBar />
      </SafeAreaView>
    );
  }

  if (!isAuthenticated && mode === 'guest') {
    // Mode tamu — lanjut langsung ke onboarding atau dashboard
    if (screen === 'loading') {
      setScreen('onboarding');
    }
  } else if (isAuthenticated) {
    if (screen === 'loading') {
      setScreen('onboarding');
    }
  }

  switch (screen) {
    case 'auth':
      return <LoginScreen />;
    case 'onboarding':
      return <OnboardingScreen onComplete={(uid) => setScreen('dashboard')} />;
    case 'dashboard':
      return <DashboardScreen userId={userId} />;
    case 'wallets':
      return <WalletListScreen userId={userId} />;
    case 'transfer':
      return <WalletTransferScreen userId={userId} />;
    case 'analytics':
      return <AnalyticsScreen userId={userId} />;
    default:
      return <LoginScreen />;
  }
}