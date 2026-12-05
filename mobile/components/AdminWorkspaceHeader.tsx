import { SymbolView } from 'expo-symbols';
import { Href, useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import { Text, View } from '@/components/Themed';

export default function AdminWorkspaceHeader() {
  const router = useRouter();

  return (
    <View style={styles.header}>
      <Text style={styles.brand}>MAKAZI GO · ADMIN</Text>
      <Pressable
        accessibilityHint="Open settings, reports, recovery, security, and platform controls"
        accessibilityLabel="Admin settings"
        accessibilityRole="button"
        onPress={() => router.push('/admin-settings?section=hub' as Href)}
        style={styles.settingsButton}>
        <SymbolView
          name={{ ios: 'gearshape.fill', android: 'settings', web: 'settings' }}
          size={24}
          tintColor="#ffffff"
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  brand: {
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  settingsButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#06694b',
    backgroundColor: '#087f5b',
  },
});
