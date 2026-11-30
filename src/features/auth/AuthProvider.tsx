/**
 * AuthProvider — Manajemen status autentikasi HabitWallet
 * Menyediakan userId dan mode auth (guest/authenticated) ke seluruh aplikasi
 */

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import {
  initializeAuth,
  onAuthStateChange,
  AuthMode,
  GUEST_USER_ID,
} from './authService';

interface AuthContextType {
  userId: string | null;
  mode: AuthMode;
  loading: boolean;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, fullName: string) => Promise<void>;
  loginWithOAuth: (provider?: 'google' | 'apple') => Promise<void>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [mode, setMode] = useState<AuthMode>('guest');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        const result = await initializeAuth();
        if (mounted) {
          setUserId(result.userId);
          setMode(result.mode);
        }
      } catch (error) {
        // Lapisan terakhir: tetap masuk Mode Tamu walau init gagal.
        console.error('[AuthProvider] Fallback mode tamu:', error);
        if (mounted) {
          setUserId(GUEST_USER_ID);
          setMode('guest');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    bootstrap();

    const subscription = onAuthStateChange((uid, m) => {
      if (!mounted) return;
      if (uid) {
        setUserId(uid);
        setMode(m);
        return;
      }
      // Supabase emit `null` saat logout. Aplikasi offline-first tetap butuh
      // user tamu lokal, kalau tidak RootNavigator akan blank screen.
      void initializeAuth()
        .then((result) => {
          if (mounted && result.userId) {
            setUserId(result.userId);
            setMode(result.mode);
          }
        })
        .catch((error) => {
          console.warn('[AuthProvider] Fallback tamu gagal:', error);
          if (mounted) setUserId(GUEST_USER_ID);
        });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const loginWithEmail = async (email: string, password: string): Promise<void> => {
    const result = await import('./authService').then((m) => m.loginWithEmail(email, password));
    if (result.success && result.userId) {
      setUserId(result.userId);
      setMode(result.mode);
    }
  };

  const registerWithEmail = async (email: string, password: string, fullName: string): Promise<void> => {
    const result = await import('./authService').then((m) =>
      m.registerWithEmail(email, password, fullName)
    );
    if (result.success && result.userId) {
      setUserId(result.userId);
      setMode(result.mode);
    }
  };

  const loginWithOAuth = async (provider?: 'google' | 'apple') => {
    await import('./authService').then((m) => m.loginWithOAuth(provider || 'google'));
  };

  const logout = async () => {
    await import('./authService').then((m) => m.logout());
    setUserId(null);
    setMode('guest');
    // Re-init to get guest user
    const result = await initializeAuth();
    if (result.userId) {
      setUserId(result.userId);
      setMode(result.mode);
    }
  };

  const isAuthenticated = mode === 'authenticated' && !!userId;

  return (
    <AuthContext.Provider value={{
      userId,
      mode,
      loading,
      loginWithEmail,
      registerWithEmail,
      loginWithOAuth,
      logout,
      isAuthenticated,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}