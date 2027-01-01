import { useFonts } from 'expo-font';
import { DefaultTheme, ErrorBoundary as ExpoRouterErrorBoundary, Stack, ThemeProvider, useGlobalSearchParams, usePathname, useRouter, type ErrorBoundaryProps, type Href } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEffect, useRef, useState } from 'react';
import { Alert, DeviceEventEmitter, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { AuthProvider, useAuth } from '@/components/AuthProvider';
import GlassBackdrop from '@/components/GlassBackdrop';
import GlassSurface from '@/components/GlassSurface';
import MakaziLoadingIndicator from '@/components/MakaziLoadingIndicator';
import PersistentNavigation from '@/components/PersistentNavigation';
import TopBarActions from '@/components/TopBarActions';
import ProfessionalApprovalModal from '@/components/ProfessionalApprovalModal';
import { useColorScheme } from '@/components/useColorScheme';
import WelcomeExperience from '@/components/WelcomeExperience';
import Colors from '@/constants/Colors';
import { playHaptic } from '@/constants/haptics';
import { reportClientError } from '@/constants/marketplaceApi';

export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => { void reportClientError('react_error'); }, [props.error]);
  return <ExpoRouterErrorBoundary {...props} />;
}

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
      shouldSetBadge: true,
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
    if (Platform.OS === 'web') return undefined;
    type NativeErrorHandler = (error: Error, isFatal?: boolean) => void;
    type NativeErrorUtils = {
      getGlobalHandler: () => NativeErrorHandler;
      setGlobalHandler: (handler: NativeErrorHandler) => void;
    };
    const errorUtils = (globalThis as typeof globalThis & { ErrorUtils?: NativeErrorUtils }).ErrorUtils;
    if (!errorUtils) return undefined;
    const previousHandler = errorUtils.getGlobalHandler();
    const reportAndForward: NativeErrorHandler = (reportedError, isFatal) => {
      void reportClientError('unhandled_error');
      previousHandler(reportedError, isFatal);
    };
    errorUtils.setGlobalHandler(reportAndForward);
    return () => errorUtils.setGlobalHandler(previousHandler);
  }, []);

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
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const navigationTheme = {
    ...DefaultTheme,
    dark: colorScheme === 'dark',
    colors: {
      ...DefaultTheme.colors,
      primary: theme.tint,
      background: theme.background,
      card: theme.surfaceStrong,
      text: theme.text,
      border: theme.surfaceBorder,
      notification: theme.tint,
    },
  };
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
      <View style={StyleSheet.flatten([styles.loadingRoot, { backgroundColor: theme.background }])}>
        <MakaziLoadingIndicator label="Loading Makazi Go" size={76} />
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
    <ThemeProvider value={navigationTheme}>
      <View style={StyleSheet.flatten([styles.root, { backgroundColor: theme.background }])}>
        <GlassBackdrop />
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
          <Stack.Screen name="owners" options={{ headerShown: false }} />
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
          <Stack.Screen name="owner-organization-agents" options={{ headerShown: false }} />
          <Stack.Screen name="organization" options={{ headerShown: false }} />
        </Stack>
        <TopBarActions />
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
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const lastResponse = useRef<string | null>(null);
  const [incomingNotification, setIncomingNotification] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [incomingCount, setIncomingCount] = useState(0);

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
        if (notificationType === 'booking_request'
          && user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))) {
          router.push({ pathname: '/agent', params: { bookingId: String(bookingId) } });
        } else {
          router.push({ pathname: '/bookings', params: { bookingId: String(bookingId) } });
        }
      } else if ((Number.isSafeInteger(subscriptionId) && subscriptionId > 0)
        || notificationType.startsWith('subscription_')
        || notificationType.startsWith('plan_')
        || (Number.isSafeInteger(paymentId) && paymentId > 0 && notificationType.startsWith('payment_'))) {
        const hasProfessionalRole = user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role));
        router.push((hasProfessionalRole ? '/subscription-plans' : '/tenant-subscriptions') as Href);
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
      setIncomingNotification({
        title: notification.request.content.title || 'Makazi Go update',
        body: notification.request.content.body || '',
      });
      setIncomingCount((count) => count + 1);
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

  if (!incomingNotification) return null;

  return (
    <View pointerEvents="box-none" style={[styles.notificationPromptLayer, { top: insets.top + 8 }]}>
      <GlassSurface
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        intensity={42}
        style={[styles.notificationPrompt, {
          shadowColor: colorScheme === 'dark' ? '#000000' : '#062b22',
        }]}>
        <View style={styles.notificationPromptHeader}>
          <Text style={[styles.notificationPromptEyebrow, { color: theme.tint }]}>MAKAZI GO · UPDATE</Text>
          <Pressable
            accessibilityLabel="Dismiss notification preview"
            accessibilityRole="button"
            onPress={() => {
              setIncomingNotification(null);
              setIncomingCount(0);
            }}
            style={[styles.notificationPromptClose, { backgroundColor: theme.tintSoft }]}>
            <Text style={[styles.notificationPromptCloseText, { color: theme.textMuted }]}>×</Text>
          </Pressable>
        </View>
        <Text style={[styles.notificationPromptTitle, { color: theme.text }]}>{incomingNotification.title}</Text>
        {incomingNotification.body ? (
          <Text numberOfLines={3} style={[styles.notificationPromptBody, { color: theme.textMuted }]}>{incomingNotification.body}</Text>
        ) : null}
        <View style={[styles.notificationPromptFooter, { borderTopColor: theme.surfaceBorder }]}>
          <Text style={[styles.notificationPromptCount, { color: theme.textMuted }]}>
            {incomingCount > 1 ? `${incomingCount} new updates` : 'New account update'}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setIncomingNotification(null);
              setIncomingCount(0);
              router.push('/notifications');
            }}
            style={[styles.notificationPromptAction, { backgroundColor: theme.tint }]}>
            <Text style={styles.notificationPromptActionText}>View all</Text>
          </Pressable>
        </View>
        </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loadingRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#062b22' },
  notificationPromptLayer: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 110,
    elevation: 24,
  },
  notificationPrompt: {
    padding: 16,
    borderRadius: 20,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 18,
  },
  notificationPromptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  notificationPromptEyebrow: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  notificationPromptClose: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  notificationPromptCloseText: { fontSize: 22, lineHeight: 25 },
  notificationPromptTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800' },
  notificationPromptBody: { marginTop: 4, fontSize: 13, lineHeight: 19 },
  notificationPromptFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  notificationPromptCount: { fontSize: 12, fontWeight: '600' },
  notificationPromptAction: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  notificationPromptActionText: { color: '#fff', fontSize: 13, fontWeight: '800' },
});
