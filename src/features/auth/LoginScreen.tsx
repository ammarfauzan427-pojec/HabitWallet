/**
 * Layar Login HabitWallet
 * Dukungan email/password dan OAuth (Google) melalui Supabase Auth
 * Fallback ke Mode Tamu jika offline atau gagal login
 */

import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { loginWithEmail, registerWithEmail, loginWithOAuth, initializeAuth } from './authService';
import { OnboardingScreen } from './OnboardingScreen';

type LoginScreenMode = 'login' | 'register' | 'onboarding';

export function LoginScreen() {
  const [mode, setMode] = useState<LoginScreenMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loginWithEmail(email, password);
      if (result.success && result.userId) {
        setUserId(result.userId);
      } else {
        setError(result.error || 'Login gagal');
      }
    } catch {
      setError('Terjadi kesalahan saat login');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setLoading(true);
    setError(null);
    if (!fullName) {
      setError('Nama lengkap harus diisi');
      setLoading(false);
      return;
    }
    try {
      const result = await registerWithEmail(email, password, fullName);
      if (result.success && result.userId) {
        setUserId(result.userId);
      } else {
        setError(result.error || 'Register gagal');
      }
    } catch {
      setError('Terjadi kesalahan saat register');
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await initializeAuth();
      if (result.success && result.userId) {
        setUserId(result.userId);
      } else {
        setError(result.error || 'Gagal memulai mode tamu');
      }
    } catch {
      setError('Terjadi kesalahan saat memulai mode tamu');
    } finally {
      setLoading(false);
    }
  };

  const handleOAuth = async () => {
    setLoading(true);
    setError(null);
    try {
      await loginWithOAuth('google');
      // OAuth akan redirect — di handle oleh AuthCallbackScreen
    } catch {
      setError('Gagal memulai login OAuth');
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'onboarding' && userId) {
    return (
      <OnboardingScreen
        userId={userId}
        onComplete={(id) => {
          setUserId(id);
          setMode('login');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.appName}>HabitWallet</Text>
          <Text style={styles.subtitle}>
            Masuk untuk menyimpan data di cloud
          </Text>
        </View>

        <View style={styles.form}>
          {mode === 'login' || mode === 'register' ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
              />
              <TextInput
                style={styles.input}
                placeholder="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete="password"
              />
              {mode === 'register' && (
                <TextInput
                  style={styles.input}
                  placeholder="Nama Lengkap"
                  value={fullName}
                  onChangeText={setFullName}
                  autoComplete="name"
                />
              )}
              {error && <Text style={styles.errorText}>{error}</Text>}
              <TouchableOpacity
                style={[styles.button, loading && styles.buttonDisabled]}
                onPress={mode === 'login' ? handleLogin : handleRegister}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>
                    {mode === 'login' ? 'Masuk' : 'Daftar'}
                  </Text>
                )}
              </TouchableOpacity>
              <Text style={styles.divider}>ATAU</Text>
              <TouchableOpacity style={styles.oauthButton} onPress={handleOAuth}>
                <Text style={styles.oauthText}>Masuk dengan Google</Text>
              </TouchableOpacity>
            </>
          ) : null}

          <TouchableOpacity
            style={[styles.button, styles.buttonOutline]}
            onPress={handleGuest}
            disabled={loading}
          >
            <Text style={[styles.buttonText, styles.buttonOutlineText]}>
              Mode Tamu (Offline)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toggleMode}
            onPress={() =>
              setMode(mode === 'login' ? 'register' : 'login')
            }
          >
            <Text style={styles.toggleText}>
              {mode === 'login'
                ? 'Belum punya akun? Daftar'
                : 'Sudah punya akun? Masuk'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>
            Data aman di cloud dengan Supabase
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  appName: {
    fontSize: 32,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: -1,
  },
  subtitle: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 8,
    textAlign: 'center',
  },
  form: {
    flex: 1,
    justifyContent: 'center',
  },
  input: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 10,
    padding: 14,
    fontSize: 14,
    color: '#111827',
    marginBottom: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
    textAlign: 'center',
  },
  button: {
    backgroundColor: '#2563EB',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  buttonOutline: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  buttonOutlineText: {
    color: '#2563EB',
  },
  divider: {
    fontSize: 12,
    fontWeight: '600',
    color: '#9CA3AF',
    marginVertical: 12,
    textAlign: 'center',
  },
  oauthButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  oauthText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  toggleMode: {
    alignItems: 'center',
    marginTop: 8,
  },
  toggleText: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
  },
  footer: {
    alignItems: 'center',
    marginTop: 24,
  },
  footerText: {
    fontSize: 12,
    color: '#9CA3AF',
  },
});