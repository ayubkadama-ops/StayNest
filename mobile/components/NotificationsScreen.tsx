import { useCallback, useRef, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  Pressable,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
} from 'react-native';
import Animated, { BounceIn, FadeInDown } from 'react-native-reanimated';
import { Link, Stack, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import AnimatedPressable from '@/components/AnimatedPressable';
import { playHaptic } from '@/constants/haptics';
import {
  getSystemNotifications,
  getNotificationDeviceStatus,
  markSystemNotificationsRead,
  decideOrganizationInvitation,
  type SystemNotification,
} from '@/constants/marketplaceApi';
import {
  disablePushNotifications,
  enablePushNotifications,
} from '@/constants/pushNotifications';

function notificationData(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function safeId(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function formatNotificationDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

function categoryFor(type: string): string {
  if (type.startsWith('booking_') || type === 'booking_request' || type === 'response_time_nudge') return 'Booking update';
  if (type === 'plan_limit_reached') return 'Plan & subscription update';
  if (type === 'listing_review_received') return 'Review update';
  if (type.startsWith('verification_') || type.startsWith('agent_') || type === 'role_changed') return 'Account update';
  if (type.startsWith('owner_') || type.startsWith('business_') || type.startsWith('subagent_')
    || type.startsWith('listing_agent_') || type.startsWith('organization_')
    || type === 'team_access_updated') return 'Organization & property management';
  return 'System update';
}

export default function NotificationsScreen() {
  const { user, loading: sessionLoading, pushError } = useAuth();
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const previousUnread = useRef<number | null>(null);
  const requestInFlight = useRef(false);

  const loadNotifications = useCallback(async (silent = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (!silent) setLoading(true);
    setError(null);
    setReadError(null);
    try {
      const result = await getSystemNotifications();
      setNotifications((current) => {
        if (!silent) return result.notifications;
        const byId = new Map<number, SystemNotification>();
        result.notifications.forEach((item) => byId.set(item.id, item));
        current.forEach((item) => {
          if (!byId.has(item.id)) byId.set(item.id, item);
        });
        return [...byId.values()];
      });
      if (!silent) setPage(1);
      setHasMore(result.notifications.length === result.limit);
      setUnread(result.unread);
      if (previousUnread.current !== null && result.unread > previousUnread.current) {
        void playHaptic('tap');
      }
      previousUnread.current = result.unread;
      if (!silent) {
        try {
          const pushStatus = await getNotificationDeviceStatus();
          setPushEnabled(pushStatus.enabled);
        } catch (requestError: unknown) {
          setPushMessage(requestError instanceof Error
            ? requestError.message
            : 'Push notification status could not be checked.');
        }
      }
      if (result.unread > 0) {
        try {
          await markSystemNotificationsRead();
          const readAt = new Date().toISOString();
          setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? readAt })));
          setUnread(0);
          previousUnread.current = 0;
        } catch (requestError: unknown) {
          setReadError(
            requestError instanceof Error
              ? requestError.message
              : 'Notifications loaded but could not be marked as read.',
          );
        }
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Notifications could not be loaded.');
    } finally {
      requestInFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (sessionLoading) return undefined;
    if (!user) {
      setLoading(false);
      return undefined;
    }
    void loadNotifications();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadNotifications(true);
    }, 10_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadNotifications(true);
    });
    return () => {
      clearInterval(interval);
      appState.remove();
    };
  }, [loadNotifications, retryKey, sessionLoading, user?.id]));

  const refreshNotifications = async () => {
    setRefreshing(true);
    await loadNotifications();
    setRefreshing(false);
  };

  const loadOlderNotifications = async () => {
    if (loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    setError(null);
    try {
      const result = await getSystemNotifications(page + 1);
      setNotifications((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        return [...current, ...result.notifications.filter((item) => !existingIds.has(item.id))];
      });
      setPage(result.page);
      setHasMore(result.notifications.length === result.limit);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error
        ? requestError.message
        : 'Older notifications could not be loaded.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const retryMarkRead = async () => {
    setReadError(null);
    try {
      await markSystemNotificationsRead();
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? readAt })));
      setUnread(0);
    } catch (requestError: unknown) {
      setReadError(
        requestError instanceof Error
          ? requestError.message
          : 'Notifications could not be marked as read.',
      );
    }
  };

  const togglePushNotifications = async () => {
    setPushBusy(true);
    setPushMessage(null);
    try {
      if (pushEnabled) {
        await disablePushNotifications();
        setPushEnabled(false);
        setPushMessage('Push notifications are disabled for this device.');
      } else {
        await enablePushNotifications();
        setPushEnabled(true);
        setPushMessage('Push notifications are enabled for this device.');
      }
    } catch (requestError: unknown) {
      setPushMessage(requestError instanceof Error
        ? requestError.message
        : 'Push notification settings could not be updated.');
    } finally {
      setPushBusy(false);
    }
  };

  const respondToOrganizationInvitation = async (id: number, status: 'accepted' | 'declined') => {
    setBusyId(id);
    setPushMessage(null);
    try {
      await decideOrganizationInvitation(id, status);
      void playHaptic(status === 'accepted' ? 'success' : 'warning');
      setPushMessage(status === 'accepted' ? 'Organization invitation accepted.' : 'Organization invitation declined.');
      await loadNotifications();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The invitation response could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Notifications', headerShown: true }} />
      <StatusBar style="dark" />
      {sessionLoading || loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading notifications…</Text>
        </View>
      ) : !user ? (
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Notifications</Text>
          <Text style={styles.bodyText}>Sign in to view account and marketplace updates.</Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={styles.primaryButton}>
              <Text style={styles.primaryText}>Open account</Text>
            </Pressable>
          </Link>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl onRefresh={() => void refreshNotifications()} refreshing={refreshing} tintColor="#087f5b" />}>
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text accessibilityRole="header" style={styles.title}>System notifications</Text>
                  <Text style={styles.bodyText}>Account, property, organization, and booking events appear here. Messages stay in your separate inbox.</Text>
            </View>
            {unread > 0 ? (
              <Animated.View entering={BounceIn.springify()} accessibilityLabel={`${unread} unread notifications`} style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{unread > 99 ? '99+' : unread}</Text>
              </Animated.View>
            ) : null}
          </View>
          <Link href="/messages" asChild>
            <AnimatedPressable accessibilityRole="button" style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Open secure inbox</Text>
            </AnimatedPressable>
          </Link>
          {Platform.OS !== 'web' ? (
            <View style={styles.pushCard}>
              <Text style={styles.notificationTitle}>Push notifications</Text>
              <Text style={styles.bodyText}>
                {pushEnabled
                  ? 'This device is registered for new messages, booking, owner verification, property, and team alerts.'
                  : 'Enable device alerts for new messages, booking updates, organization decisions, and important account changes.'}
              </Text>
              <AnimatedPressable
                accessibilityRole="button"
                disabled={pushBusy}
                onPress={() => void togglePushNotifications()}
                style={[styles.primaryButton, pushBusy && styles.disabledButton]}>
                {pushBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryText}>{pushEnabled ? 'Disable push alerts' : 'Enable push alerts'}</Text>
                )}
              </AnimatedPressable>
              {pushMessage ? (
                <Text accessibilityRole="alert" style={styles.pushMessage}>{pushMessage}</Text>
              ) : null}
              {pushError ? <Text accessibilityRole="alert" style={styles.pushMessage}>{pushError}</Text> : null}
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {error && !notifications.length ? (
            <AnimatedPressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={styles.primaryButton}>
              <Text style={styles.primaryText}>Retry</Text>
            </AnimatedPressable>
          ) : null}
          {readError ? (
            <View style={styles.readError}>
              <Text accessibilityRole="alert" style={styles.error}>{readError}</Text>
              <AnimatedPressable accessibilityRole="button" onPress={() => void retryMarkRead()} style={styles.retryReadButton}>
                <Text style={styles.retryReadText}>Retry marking read</Text>
              </AnimatedPressable>
            </View>
          ) : null}
          {notifications.length ? notifications.map((notification, index) => {
            const data = notificationData(notification.data);
            const bookingId = safeId(data?.bookingId);
            const listingId = safeId(data?.listingId);
            const organizationInvitationId = safeId(data?.organizationInvitationId);
            const businessId = safeId(data?.businessId ?? data?.organizationId);
            const planUpdate = !bookingId && (safeId(data?.subscriptionId)
              || notification.type.startsWith('subscription_')
              || notification.type.startsWith('plan_')
              || (safeId(data?.paymentId) && notification.type.startsWith('payment_')));
            const pendingOrganizationInvitation = organizationInvitationId
              && notification.type === 'organization_agent_invitation';
            const reviewAgentAccess = notification.type === 'listing_agent_access_request'
              && user.roles.includes('property_owner');
            const openMessages = notification.type === 'new_message';
            const verificationUpdate = notification.type === 'professional_registration_pending'
              || notification.type === 'verification_status_changed'
              || notification.type === 'identity_verification_pending';
            const accountSecurityUpdate = notification.type.startsWith('security_')
              || notification.type === 'password_changed'
              || notification.type === 'account_email_verification';
            const bookingHref = notification.type === 'booking_request'
              && user.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))
              ? { pathname: '/agent', params: { bookingId: String(bookingId) } } as Href
              : { pathname: '/bookings', params: { bookingId: String(bookingId) } } as Href;
            return (
              <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 45).duration(280)} key={notification.id} style={[styles.card, !notification.readAt && styles.unreadCard]}>
                <Text style={styles.category}>{categoryFor(notification.type)}</Text>
                <Text style={styles.notificationTitle}>{notification.title}</Text>
                {notification.body ? <Text style={styles.bodyText}>{notification.body}</Text> : null}
                <Text style={styles.date}>{formatNotificationDate(notification.createdAt)}</Text>
                {bookingId && (notification.type.startsWith('booking_') || notification.type === 'booking_request') ? (
                  <Link href={bookingHref} asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>View booking</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {planUpdate ? (
                  <Link href={(user.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))
                    ? '/subscription-plans'
                    : '/tenant-subscriptions') as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>View plan</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {listingId && (
                  notification.type === 'listing_review_received'
                  || notification.type === 'listing_agent_invitation'
                  || notification.type === 'listing_agent_revoked'
                ) ? (
                  <Link href={{ pathname: '/listing', params: { id: String(listingId) } }} asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>View property</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {pendingOrganizationInvitation ? (
                  <View style={styles.invitationActions}>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === organizationInvitationId}
                      onPress={() => void respondToOrganizationInvitation(organizationInvitationId, 'accepted')}
                      style={styles.actionButton}>
                      <Text style={styles.actionText}>{busyId === organizationInvitationId ? 'Saving…' : 'Accept access'}</Text>
                    </AnimatedPressable>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === organizationInvitationId}
                      onPress={() => void respondToOrganizationInvitation(organizationInvitationId, 'declined')}
                      style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Decline</Text>
                    </AnimatedPressable>
                  </View>
                ) : null}
                {businessId && !pendingOrganizationInvitation && (
                  notification.type.startsWith('owner_')
                  || notification.type.startsWith('business_verification_')
                  || notification.type.startsWith('organization_agent_invitation_')
                ) && user.roles.includes('property_owner') ? (
                  <Link href={`/owner-organization?businessId=${businessId}` as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>View organization</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {reviewAgentAccess ? (
                  <Link href="/owner-workspace" asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>Review agent access request</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {verificationUpdate ? (
                  <Link href={(user.roles.includes('property_owner') ? '/owner-workspace' : '/agent') as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>View verification status</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {accountSecurityUpdate ? (
                  <Link href="/account-settings" asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>Review account settings</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {openMessages ? (
                  <Link href="/messages" asChild>
                    <AnimatedPressable accessibilityRole="button" style={styles.actionButton}>
                      <Text style={styles.actionText}>Open conversation</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
              </Animated.View>
            );
          }) : !error ? (
            <View style={styles.emptyCard}>
              <Text style={styles.notificationTitle}>You are all caught up</Text>
              <Text style={styles.bodyText}>New account, booking, and marketplace updates will appear here.</Text>
            </View>
          ) : null}
          {hasMore ? (
            <AnimatedPressable
              accessibilityRole="button"
              disabled={loadingOlder}
              onPress={() => void loadOlderNotifications()}
              style={[styles.secondaryButton, loadingOlder && styles.disabledButton]}>
              {loadingOlder ? (
                <ActivityIndicator color="#087f5b" />
              ) : (
                <Text style={styles.secondaryText}>Load older notifications</Text>
              )}
            </AnimatedPressable>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { padding: 18, paddingBottom: 36, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headingCopy: { flex: 1, gap: 5 },
  title: { color: '#173222', fontSize: 24, lineHeight: 31, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  card: { padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7 },
  unreadCard: { borderColor: '#93c8a7', backgroundColor: '#fbfefb' },
  category: { color: '#087f5b', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
  notificationTitle: { color: '#173222', fontSize: 16, fontWeight: '800' },
  date: { color: '#68796f', fontSize: 12 },
  unreadBadge: { minWidth: 34, height: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 17, backgroundColor: '#087f5b' },
  unreadText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  secondaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  secondaryText: { color: '#173222', fontSize: 14, fontWeight: '700' },
  actionButton: { alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#eef5ef' },
  invitationActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  actionText: { color: '#086747', fontSize: 13, fontWeight: '700' },
  primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyCard: { alignItems: 'center', padding: 24, borderRadius: 14, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7 },
  pushCard: { padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 8 },
  pushMessage: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  disabledButton: { opacity: 0.6 },
  error: { color: '#9e2929', fontSize: 13, lineHeight: 19 },
  readError: { padding: 12, borderRadius: 10, backgroundColor: '#fff8e8', gap: 8 },
  retryReadButton: { alignSelf: 'flex-start', paddingVertical: 5 },
  retryReadText: { color: '#705714', fontSize: 13, fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
});
