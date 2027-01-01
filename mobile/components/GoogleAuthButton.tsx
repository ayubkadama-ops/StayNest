import { useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import Svg, { Path } from 'react-native-svg';

import AnimatedPressable from '@/components/AnimatedPressable';
import { getGoogleAuthUrl } from '@/constants/marketplaceApi';

type Props = {
  label: string;
  disabled?: boolean;
  onCode: (code: string) => Promise<void>;
  onError: (message: string) => void;
};

export default function GoogleAuthButton({ label, disabled = false, onCode, onError }: Props) {
  const [busy, setBusy] = useState(false);

  const startGoogleAuth = async () => {
    setBusy(true);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await WebBrowser.maybeCompleteAuthSession();
      const redirectUri = Linking.createURL('auth/google');
      const authUrl = await getGoogleAuthUrl(redirectUri);
      const result = await Promise.race([
        WebBrowser.openAuthSessionAsync(authUrl, redirectUri),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            void WebBrowser.dismissBrowser();
            reject(new Error('Google sign-in did not return to Makazi Go. Please try again.'));
          }, 90_000);
        }),
      ]);
      if (timeout) {
        clearTimeout(timeout);
        timeout = undefined;
      }
      if (result.type !== 'success') return;
      const callback = new URL(result.url);
      const error = callback.searchParams.get('error');
      if (error) throw new Error(error);
      const code = callback.searchParams.get('code');
      if (!code) throw new Error('Google sign-in did not return a valid sign-in code.');
      await onCode(code);
    } catch (requestError: unknown) {
      onError(requestError instanceof Error ? requestError.message : 'Google sign-in could not be completed.');
    } finally {
      if (timeout) clearTimeout(timeout);
      setBusy(false);
    }
  };

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={busy ? 'Connecting to Google' : label}
      accessibilityHint="Continue using your Google account"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={() => { void startGoogleAuth(); }}
      style={[styles.button, (disabled || busy) && styles.disabled]}>
      {busy ? (
        <ActivityIndicator color="#4285f4" size="small" />
      ) : (
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <Path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
          />
          <Path
            fill="#FBBC05"
            d="M5.84 13.04a6.6 6.6 0 0 1 0-4.08V6.12H2.18a11 11 0 0 0 0 9.76l3.66-2.84z"
          />
          <Path
            fill="#EA4335"
            d="M12 4.54c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.27 2.69 1.84 6.12l3.66 2.84C6.36 6.47 8.79 4.54 12 4.54z"
          />
        </Svg>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 50,
    height: 50,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: '#e1e7e3',
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: '#173222',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  disabled: { opacity: 0.6 },
});
