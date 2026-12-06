import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';

export default function GoogleAuthCallbackScreen() {
  const params = useLocalSearchParams<{ code?: string | string[]; error?: string | string[] }>();
  const router = useRouter();
  const handled = useRef(false);
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;

  useEffect(() => {
    if (handled.current || (!code && !error)) return;
    handled.current = true;
    if (code) {
      router.replace({ pathname: '/account', params: { googleAuthCode: code } });
    } else {
      router.replace({
        pathname: '/account',
        params: { googleAuthError: error || 'Google sign-in could not be completed.' },
      });
    }
  }, [code, error, router]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.content}>
        <ActivityIndicator color="#087f5b" size="large" />
        <Text style={styles.message}>Returning to Makazi Go…</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  message: { color: '#173222', fontSize: 15, fontWeight: '700' },
});
