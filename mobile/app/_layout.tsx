import { useFonts } from 'expo-font';
import { DefaultTheme, Stack, ThemeProvider, usePathname, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/components/AuthProvider';
import PersistentNavigation from '@/components/PersistentNavigation';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RootLayoutNav />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function RootLayoutNav() {
  return (
    <ThemeProvider value={DefaultTheme}>
      <View style={styles.root}>
        <AdministratorRouteRedirect />
        <NotificationResponseRouter />
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="admin-agent-verifications" options={{ headerShown: false }} />
          <Stack.Screen name="admin-operations" options={{ headerShown: false }} />
          <Stack.Screen name="admin-posts" options={{ headerShown: false }} />
          <Stack.Screen name="admin-settings" options={{ headerShown: false }} />
          <Stack.Screen name="admin-user-detail" options={{ headerShown: false }} />
          <Stack.Screen name="admin-users" options={{ headerShown: false }} />
          <Stack.Screen name="owner-workspace" options={{ headerShown: false }} />
        </Stack>
        <PersistentNavigation />
      </View>
    </ThemeProvider>
  );
}

function AdministratorRouteRedirect() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (loading || !user?.roles.includes('administrator') || (pathname !== '/' && pathname !== '/index')) return;
    router.replace('/admin?section=dashboard');
  }, [loading, pathname, router, user?.roles]);

  return null;
}

function NotificationResponseRouter() {
  const router = useRouter();
  const { user } = useAuth();
  const lastResponse = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;

    const openNotification = (response: Notifications.NotificationResponse) => {
      const request = response.notification.request;
      if (lastResponse.current === request.identifier) return;
      lastResponse.current = request.identifier;
      const data = request.content.data || {};
      const bookingId = Number(data.bookingId);
      const listingId = Number(data.listingId);
      const businessId = Number(data.businessId);
      if (Number.isSafeInteger(bookingId) && bookingId > 0) {
        router.push({ pathname: '/bookings', params: { bookingId: String(bookingId) } });
      } else if (Number.isSafeInteger(listingId) && listingId > 0) {
        router.push({ pathname: '/listing', params: { id: String(listingId) } });
      } else if (Number.isSafeInteger(businessId) && businessId > 0) {
        router.push((user?.roles.includes('administrator') ? '/admin-operations?section=businesses' : '/owner-workspace') as Href);
      } else {
        router.push('/notifications');
      }
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) openNotification(response);
    });
    return () => subscription.remove();
  }, [router, user?.roles]);

  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
