/**
 * ErrorBoundary global — mencegah aplikasi tertutup tanpa jejak saat terjadi
 * error render UI. Pesan error + stack ditampilkan penuh di layar agar mudah
 * didiagnosis dari build APK rilis.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
} from 'react-native';

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary] Error UI:', error.message);
    console.error('[ErrorBoundary] Component stack:', info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>Aplikasi mengalami error</Text>
          <Text style={styles.message}>{error.message}</Text>
          <Text style={styles.label}>Stack trace:</Text>
          <Text style={styles.stack}>{error.stack || 'Stack tidak tersedia'}</Text>
          <TouchableOpacity
            style={styles.button}
            onPress={() => this.setState({ error: null })}
          >
            <Text style={styles.buttonText}>Coba lagi</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FEF2F2',
  },
  content: {
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 12,
  },
  message: {
    fontSize: 15,
    color: '#7F1D1D',
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#7F1D1D',
    marginBottom: 6,
  },
  stack: {
    fontSize: 11,
    fontFamily: 'monospace',
    color: '#450A0A',
    backgroundColor: '#FFFFFF',
    padding: 12,
    borderRadius: 8,
  },
  button: {
    marginTop: 20,
    backgroundColor: '#DC2626',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
