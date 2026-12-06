import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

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
    try {
      await WebBrowser.maybeCompleteAuthSession();
      const redirectUri = Linking.createURL('auth/google');
      const result = await WebBrowser.openAuthSessionAsync(
        getGoogleAuthUrl(redirectUri),
        redirectUri,
      );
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
      setBusy(false);
    }
  };

  return (
    <Pressable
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
        <View style={styles.googleMark} accessibilityElementsHidden>
          <View style={styles.googleRing} />
          <View style={styles.googleBar} />
        </View>
      )}
    </Pressable>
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
  googleMark: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  googleRing: {
    width: 22,
    height: 22,
    borderWidth: 3,
    borderTopColor: '#ea4335',
    borderRightColor: '#4285f4',
    borderBottomColor: '#34a853',
    borderLeftColor: '#fbbc05',
    borderRadius: 11,
  },
  googleBar: {
    position: 'absolute',
    top: 10,
    right: -1,
    width: 11,
    height: 3,
    backgroundColor: '#4285f4',
  },
});
