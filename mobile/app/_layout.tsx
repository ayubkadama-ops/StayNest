import { useFonts } from 'expo-font';
import { DefaultTheme, Stack, ThemeProvider, useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, DeviceEventEmitter, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/components/AuthProvider';
import PersistentNavigation from '@/components/PersistentNavigation';
import ProfessionalApprovalModal from '@/components/ProfessionalApprovalModal';
import WelcomeExperience from '@/components/WelcomeExperience';
import { playHaptic } from '@/constants/haptics';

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
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AuthProvider>
          <RootLayoutNav />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function RootLayoutNav() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useGlobalSearchParams();
  const searchParamsKey = JSON.stringify(searchParams);
  const {
    user,
    loading,
    professionalApprovalNotice,
    dismissProfessionalApprovalNotice,
  } = useAuth();
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean | null>(null);
  const dailyPlansShown = useRef(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem('makazigo.welcome.completed')
      .then((value) => {
        if (active) setWelcomeDismissed(value === 'true');
      })
      .catch((storageError: unknown) => {
        if (active) {
          setWelcomeDismissed(false);
          console.error('Welcome state could not be loaded:', storageError);
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (welcomeDismissed !== true || loading || dailyPlansShown.current
      || pathname === '/subscription-plans'
      || user?.roles.includes('administrator')) return;
    let active = true;
    const date = new Date();
    const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const storageKey = `makazigo.subscriptionPlans.lastShown.${user?.id ?? 'guest'}`;
    void AsyncStorage.getItem(storageKey)
      .then(async (lastShown) => {
        if (!active) return;
        if (lastShown === today) {
          dailyPlansShown.current = true;
          return;
        }
        dailyPlansShown.current = true;
        await AsyncStorage.setItem(storageKey, today);
        const query = new URLSearchParams();
        const initialSearchParams = JSON.parse(searchParamsKey) as Record<string, string | string[] | undefined>;
        for (const [key, value] of Object.entries(initialSearchParams)) {
          if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
          else if (value !== undefined) query.set(key, value);
        }
        const returnTo = `${pathname}${query.size ? `?${query}` : ''}`;
        if (active) router.push(`/subscription-plans?returnTo=${encodeURIComponent(returnTo)}` as Href);
      })
      .catch((storageError: unknown) => {
        console.error('Daily subscription plan reminder could not be saved:', storageError);
        dailyPlansShown.current = true;
        if (active) router.push(`/subscription-plans?returnTo=${encodeURIComponent(pathname)}` as Href);
      });
    return () => { active = false; };
  }, [loading, pathname, router, searchParamsKey, user?.id, user?.roles, welcomeDismissed]);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('makazigo:plan-limit', (detail: {
      message: string;
      limit: string | null;
      currentUsage: number | null;
      limitValue: number | null;
    }) => {
      void playHaptic('error');
      const usage = detail.currentUsage !== null && detail.limitValue !== null
        ? ` (${detail.currentUsage} of ${detail.limitValue} used)`
        : '';
      const audience = user?.roles.includes('property_owner') ? 'owners' : 'agents';
      Alert.alert(
        'Plan limit reached',
        `You've reached your ${detail.limit?.replaceAll('_', ' ') || 'plan'} limit${usage}. ${detail.message}`,
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Compare plans', onPress: () => router.push(`/subscription-plans?audience=${audience}` as Href) },
        ],
      );
    });
    return () => subscription.remove();
  }, [router, user?.roles]);

  const finishWelcome = async (destination: '/(tabs)/account' | '/signup' | null) => {
    try {
      await AsyncStorage.setItem('makazigo.welcome.completed', 'true');
      setWelcomeDismissed(true);
      if (destination) router.push(destination);
    } catch (storageError: unknown) {
      console.error('Welcome state could not be saved:', storageError);
      setWelcomeDismissed(true);
      if (destination) router.push(destination);
    }
  };

  if (welcomeDismissed === null || loading) {
    return (
      <View style={styles.loadingRoot}>
        <ActivityIndicator color="#ffffff" size="large" />
      </View>
    );
  }

  if (!user && !welcomeDismissed) {
    return (
      <WelcomeExperience
        onContinueAsGuest={() => { void finishWelcome(null); }}
        onCreateAccount={() => { void finishWelcome('/signup'); }}
        onSignIn={() => { void finishWelcome('/(tabs)/account'); }}
      />
    );
  }

  return (
    <ThemeProvider value={DefaultTheme}>
      <View style={styles.root}>
        <AdministratorRouteRedirect />
        <NotificationResponseRouter />
        <ProfessionalApprovalModal
          notice={professionalApprovalNotice}
          onClose={dismissProfessionalApprovalNotice}
        />
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="auth/google" options={{ headerShown: false }} />
          <Stack.Screen name="account-settings" options={{ headerShown: false }} />
          <Stack.Screen name="agent-profile-edit" options={{ headerShown: false }} />
          <Stack.Screen name="agent-profile" options={{ headerShown: false }} />
          <Stack.Screen name="tenant-profile" options={{ headerShown: false }} />
          <Stack.Screen name="subscription-plans" options={{ headerShown: false }} />
          <Stack.Screen name="admin-agent-verifications" options={{ headerShown: false }} />
          <Stack.Screen name="admin-operations" options={{ headerShown: false }} />
          <Stack.Screen name="admin-posts" options={{ headerShown: false }} />
          <Stack.Screen name="admin-settings" options={{ headerShown: false }} />
          <Stack.Screen name="admin-user-detail" options={{ headerShown: false }} />
          <Stack.Screen name="admin-users" options={{ headerShown: false }} />
          <Stack.Screen name="owner-workspace" options={{ headerShown: false }} />
          <Stack.Screen name="owner-organization" options={{ headerShown: false }} />
          <Stack.Screen name="organization" options={{ headerShown: false }} />
        </Stack>
        <PersistentNavigation />
        <TemporaryPasswordRedirect />
      </View>
    </ThemeProvider>
  );
}

function TemporaryPasswordRedirect() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user?.requirePasswordChange && pathname !== '/account') {
      router.replace('/account');
    }
  }, [loading, pathname, router, user?.requirePasswordChange]);

  return null;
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
      const conversationId = Number(data.conversationId);
      const senderId = Number(data.senderId);
      const bookingId = Number(data.bookingId);
      const listingId = Number(data.listingId);
      const subscriptionId = Number(data.subscriptionId);
      const paymentId = Number(data.paymentId);
      const businessId = Number(data.businessId);
      const organizationInvitationId = Number(data.organizationInvitationId);
      const notificationType = String(data.type || '');
      if (Number.isSafeInteger(organizationInvitationId) && organizationInvitationId > 0) {
        router.push({ pathname: '/notifications', params: { invitationId: String(organizationInvitationId) } });
      } else if (Number.isSafeInteger(conversationId) && conversationId > 0
        && Number.isSafeInteger(senderId) && senderId > 0) {
        router.push({
          pathname: '/conversation',
          params: { id: String(conversationId), recipientId: String(senderId) },
        });
      } else if (Number.isSafeInteger(bookingId) && bookingId > 0) {
        router.push({ pathname: '/bookings', params: { bookingId: String(bookingId) } });
      } else if ((Number.isSafeInteger(subscriptionId) && subscriptionId > 0)
        || notificationType.startsWith('subscription_')
        || notificationType.startsWith('plan_')
        || (Number.isSafeInteger(paymentId) && paymentId > 0 && notificationType.startsWith('payment_'))) {
        router.push((user?.roles.includes('tenant') ? '/tenant-subscriptions' : '/subscription-plans') as Href);
      } else if (Number.isSafeInteger(listingId) && listingId > 0) {
        router.push({ pathname: '/listing', params: { id: String(listingId) } });
      } else if (Number.isSafeInteger(businessId) && businessId > 0) {
        const destination = notificationType === 'organization_agent_revoked'
          ? '/notifications'
          : user?.roles.includes('administrator')
            ? '/admin-operations?section=businesses'
            : user?.roles.includes('property_owner')
              ? `/owner-organization?businessId=${businessId}`
              : `/organization?id=${businessId}`;
        router.push(destination as Href);
      } else {
        router.push('/notifications');
      }
    };

    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const type = String(notification.request.content.data?.type || '');
      if (type === 'payment_completed' || type === 'booking_confirmed') {
        void playHaptic('success');
      } else if (type === 'payment_failed') {
        void playHaptic('error');
      } else if (type === 'booking_declined') {
        void playHaptic('warning');
      } else {
        void playHaptic('tap');
      }
    });
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response) openNotification(response);
      })
      .catch((notificationError: unknown) => {
        console.error('The last notification response could not be read:', notificationError);
      });
    return () => {
      subscription.remove();
      receivedSubscription.remove();
    };
  }, [router, user?.roles]);

  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loadingRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#062b22' },
});
