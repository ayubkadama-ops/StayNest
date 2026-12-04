import { ActivityIndicator, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';

export default function SettingsTabScreen() {
  const { user, loading } = useAuth();

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>MAKAZI GO</Text>
        <Text accessibilityRole="header" style={styles.title}>Settings</Text>
        <Text style={styles.description}>
          Manage your account security, notification preferences, and privacy choices.
        </Text>
        {loading ? (
          <View style={styles.card}>
            <ActivityIndicator color="#087f5b" />
            <Text style={styles.description}>Checking your account…</Text>
          </View>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Account &amp; security</Text>
              <Text style={styles.cardDescription}>
                {user ? 'Update your password, notification preferences, or account access.' : 'Sign in to manage personal settings.'}
              </Text>
              <Link href="/account-settings" asChild>
                <Pressable accessibilityRole="button" style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>{user ? 'Manage account settings' : 'Open account settings'}</Text>
                </Pressable>
              </Link>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Notifications</Text>
              <Text style={styles.cardDescription}>Review alerts and account updates.</Text>
              <Link href="/notifications" asChild>
                <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Open notifications</Text>
                </Pressable>
              </Link>
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Your account</Text>
              <Text style={styles.cardDescription}>Review your profile and account activity.</Text>
              <Link href="/(tabs)/account" asChild>
                <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Open account</Text>
                </Pressable>
              </Link>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f1f6f2' },
  content: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 28, paddingBottom: 110 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 7, color: '#173222', fontSize: 30, fontWeight: '800' },
  description: { marginTop: 8, color: '#52655a', fontSize: 14, lineHeight: 21 },
  card: { marginTop: 16, padding: 17, borderRadius: 19, borderWidth: 1, borderColor: '#d8e6dc', backgroundColor: '#fff' },
  cardTitle: { color: '#173222', fontSize: 16, fontWeight: '800' },
  cardDescription: { marginTop: 6, color: '#52655a', fontSize: 13, lineHeight: 19 },
  primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 14, paddingHorizontal: 16, borderRadius: 999, backgroundColor: '#087f5b' },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  secondaryButton: { minHeight: 42, alignSelf: 'flex-start', alignItems: 'center', justifyContent: 'center', marginTop: 14, paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, borderColor: '#c7d8cd' },
  secondaryButtonText: { color: '#365347', fontSize: 13, fontWeight: '700' },
});
