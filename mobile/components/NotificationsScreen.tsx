import { useCallback, useRef, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  Linking,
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
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { playHaptic } from '@/constants/haptics';
import {
  getSystemNotifications,
  getNotificationDeviceStatus,
  markSystemNotificationsRead,
  decideOrganizationInvitation,
  decideOwnerListingInvitation,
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
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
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

  const respondToOrganizationInvitation = async (
    notificationId: number,
    invitationId: number,
    status: 'accepted' | 'declined',
  ) => {
    setBusyId(invitationId);
    setPushMessage(null);
    try {
      await decideOrganizationInvitation(invitationId, status);
      void playHaptic(status === 'accepted' ? 'success' : 'warning');
      setPushMessage(status === 'accepted' ? 'Organization invitation accepted.' : 'Organization invitation declined.');
      setNotifications((current) => current.map((item) => item.id === notificationId ? {
        ...item,
        type: `organization_agent_invitation_${status}_confirmed`,
        title: status === 'accepted' ? 'Organization invitation accepted' : 'Organization invitation declined',
        body: status === 'accepted'
          ? 'You accepted the organization invitation. Your assigned organization access is now active.'
          : 'You declined the organization invitation.',
      } : item));
      await loadNotifications();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The invitation response could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  const respondToListingInvitation = async (
    notificationId: number,
    invitationId: number,
    status: 'accepted' | 'declined',
  ) => {
    setBusyId(invitationId);
    setPushMessage(null);
    try {
      await decideOwnerListingInvitation(invitationId, status);
      void playHaptic(status === 'accepted' ? 'success' : 'warning');
      setPushMessage(status === 'accepted' ? 'Property invitation accepted.' : 'Property invitation declined.');
      setNotifications((current) => current.map((item) => item.id === notificationId ? {
        ...item,
        type: `listing_agent_invitation_${status}`,
        title: status === 'accepted' ? 'Property invitation accepted' : 'Property invitation declined',
        body: status === 'accepted'
          ? 'You accepted the property management invitation. Your access is now active.'
          : 'You declined the property management invitation.',
      } : item));
      await loadNotifications();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The invitation response could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={StyleSheet.flatten([styles.safeArea, { backgroundColor: 'transparent' }])}>
      <Stack.Screen options={{ title: 'Notifications', headerShown: true }} />
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      {sessionLoading || loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.tint} size="large" />
          <Text style={[styles.bodyText, { color: theme.textMuted }]}>Loading notifications…</Text>
        </View>
      ) : !user ? (
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Notifications</Text>
          <Text style={[styles.bodyText, { color: theme.textMuted }]}>Sign in to view account and marketplace updates.</Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={StyleSheet.flatten([styles.primaryButton, { backgroundColor: theme.tint }])}>
              <Text style={[styles.primaryText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Open account</Text>
            </Pressable>
          </Link>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl onRefresh={() => void refreshNotifications()} refreshing={refreshing} tintColor="#087f5b" />}>
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>System notifications</Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>Account, property, organization, and booking events appear here. Messages stay in your separate inbox.</Text>
            </View>
            {unread > 0 ? (
              <Animated.View entering={BounceIn.springify()} accessibilityLabel={`${unread} unread notifications`} style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{unread > 99 ? '99+' : unread}</Text>
              </Animated.View>
            ) : null}
          </View>
          <Link href="/messages" asChild>
            <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.secondaryButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
              <Text style={[styles.secondaryText, { color: theme.text }]}>Open secure inbox</Text>
            </AnimatedPressable>
          </Link>
          {Platform.OS !== 'web' ? (
            <View style={[styles.pushCard, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
              <Text style={[styles.notificationTitle, { color: theme.text }]}>Push notifications</Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>
                {pushEnabled
                  ? 'This device is registered for new messages, booking, owner verification, property, and team alerts.'
                  : 'Enable device alerts for new messages, booking updates, organization decisions, and important account changes.'}
              </Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>
                Lock-screen alerts and sound follow your phone’s notification, channel, and Do Not Disturb settings.
              </Text>
              <AnimatedPressable
                accessibilityRole="button"
                disabled={pushBusy}
                onPress={() => void togglePushNotifications()}
                style={[styles.primaryButton, { backgroundColor: theme.tint }, pushBusy && styles.disabledButton]}>
                {pushBusy ? (
                  <ActivityIndicator color={colorScheme === 'dark' ? theme.background : '#fff'} />
                ) : (
                  <Text style={[styles.primaryText, { color: colorScheme === 'dark' ? theme.background : '#fff' }]}>{pushEnabled ? 'Disable push alerts' : 'Enable push alerts'}</Text>
                )}
              </AnimatedPressable>
              <AnimatedPressable
                accessibilityRole="button"
                onPress={() => {
                  void Linking.openSettings().catch((requestError: unknown) => {
                    setPushMessage(requestError instanceof Error
                      ? requestError.message
                      : 'Open your phone settings to review Makazi Go notification permissions.');
                  });
                }}
                style={styles.deviceSettingsButton}>
                <Text style={[styles.secondaryText, { color: theme.tint }]}>Check phone notification settings</Text>
              </AnimatedPressable>
              {pushMessage ? (
                <Text accessibilityRole="alert" style={[styles.pushMessage, { color: theme.textMuted }]}>{pushMessage}</Text>
              ) : null}
              {pushError ? <Text accessibilityRole="alert" style={[styles.pushMessage, { color: theme.textMuted }]}>{pushError}</Text> : null}
            </View>
          ) : null}
          {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{error}</Text> : null}
          {error && !notifications.length ? (
            <AnimatedPressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={[styles.primaryButton, { backgroundColor: theme.tint }]}>
              <Text style={[styles.primaryText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Retry</Text>
            </AnimatedPressable>
          ) : null}
          {readError ? (
            <View style={[styles.readError, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
              <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{readError}</Text>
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
            const listingInvitationId = safeId(data?.invitationId);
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
            <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 45).duration(280)} key={notification.id} style={[styles.card, !notification.readAt && styles.unreadCard, {
              backgroundColor: notification.readAt ? theme.surface : theme.tintSoft,
              borderColor: theme.surfaceBorder,
            }]}>
              <Text style={[styles.category, { color: theme.tint }]}>{categoryFor(notification.type)}</Text>
              <Text style={[styles.notificationTitle, { color: theme.text }]}>{notification.title}</Text>
              {notification.body ? <Text style={[styles.bodyText, { color: theme.textMuted }]}>{notification.body}</Text> : null}
              <Text style={[styles.date, { color: theme.textMuted }]}>{formatNotificationDate(notification.createdAt)}</Text>
                {bookingId && (notification.type.startsWith('booking_') || notification.type === 'booking_request') ? (
                  <Link href={bookingHref} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>View booking</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {planUpdate ? (
                  <Link href={(user.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))
                    ? '/subscription-plans'
                    : '/tenant-subscriptions') as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>View plan</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {listingId && (
                  notification.type === 'listing_review_received'
                  || notification.type === 'listing_agent_invitation'
                  || notification.type === 'listing_agent_revoked'
                  || notification.type === 'listing_agent_invitation_accepted'
                  || notification.type === 'listing_agent_invitation_declined'
                ) ? (
                  <Link href={{ pathname: '/listing', params: { id: String(listingId) } }} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>View property</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {pendingOrganizationInvitation ? (
                  <View style={styles.invitationActions}>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === organizationInvitationId}
                      onPress={() => void respondToOrganizationInvitation(notification.id, organizationInvitationId, 'accepted')}
                      style={[styles.actionButton, { backgroundColor: theme.tintSoft }]}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>{busyId === organizationInvitationId ? 'Saving…' : 'Accept access'}</Text>
                    </AnimatedPressable>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === organizationInvitationId}
                      onPress={() => void respondToOrganizationInvitation(notification.id, organizationInvitationId, 'declined')}
                      style={[styles.secondaryButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
                      <Text style={[styles.secondaryText, { color: theme.text }]}>Decline</Text>
                    </AnimatedPressable>
                  </View>
                ) : null}
                {user.roles.includes('property_owner')
                  && notification.type === 'organization_access_request'
                  && businessId ? (
                  <Link href={`/owner-organization-agents?businessId=${businessId}` as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>Review organization access request</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {user.roles.includes('agent')
                  && !(user.roles.includes('property_owner') && notification.type === 'organization_access_request')
                  && (notification.type.startsWith('organization_agent_')
                    || notification.type.startsWith('organization_access_request')) ? (
                  <Link href="/agent-organization-invitations" asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>Open organization access</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {notification.type === 'listing_agent_invitation' && listingInvitationId ? (
                  <View style={styles.invitationActions}>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === listingInvitationId}
                      onPress={() => void respondToListingInvitation(notification.id, listingInvitationId, 'accepted')}
                      style={[styles.actionButton, { backgroundColor: theme.tintSoft }]}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>{busyId === listingInvitationId ? 'Saving…' : 'Accept invitation'}</Text>
                    </AnimatedPressable>
                    <AnimatedPressable
                      accessibilityRole="button"
                      disabled={busyId === listingInvitationId}
                      onPress={() => void respondToListingInvitation(notification.id, listingInvitationId, 'declined')}
                      style={[styles.secondaryButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
                      <Text style={[styles.secondaryText, { color: theme.text }]}>Decline</Text>
                    </AnimatedPressable>
                  </View>
                ) : null}
                {businessId && !pendingOrganizationInvitation && (
                  notification.type.startsWith('owner_')
                  || notification.type.startsWith('business_verification_')
                  || notification.type.startsWith('organization_agent_invitation_')
                ) && user.roles.includes('property_owner') ? (
                  <Link href={`/owner-organization?businessId=${businessId}` as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>View organization</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {reviewAgentAccess ? (
                  <Link href="/owner-workspace" asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>Review agent access request</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {verificationUpdate ? (
                  <Link href={(user.roles.includes('property_owner') ? '/owner-workspace' : '/agent') as Href} asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>View verification status</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {accountSecurityUpdate ? (
                  <Link href="/account-settings" asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>Review account settings</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
                {openMessages ? (
                  <Link href="/messages" asChild>
                    <AnimatedPressable accessibilityRole="button" style={StyleSheet.flatten([styles.actionButton, { backgroundColor: theme.tintSoft }])}>
                      <Text style={[styles.actionText, { color: theme.tint }]}>Open conversation</Text>
                    </AnimatedPressable>
                  </Link>
                ) : null}
              </Animated.View>
            );
          }) : !error ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
              <Text style={[styles.notificationTitle, { color: theme.text }]}>You are all caught up</Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>New account, booking, and marketplace updates will appear here.</Text>
            </View>
          ) : null}
          {hasMore ? (
            <AnimatedPressable
              accessibilityRole="button"
              disabled={loadingOlder}
              onPress={() => void loadOlderNotifications()}
              style={[styles.secondaryButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }, loadingOlder && styles.disabledButton]}>
              {loadingOlder ? (
                <ActivityIndicator color="#087f5b" />
              ) : (
                <Text style={[styles.secondaryText, { color: theme.text }]}>Load older notifications</Text>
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
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headingCopy: { flex: 1, gap: 5 },
  title: { color: '#173222', fontSize: 24, lineHeight: 31, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  card: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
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
  deviceSettingsButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyCard: { alignItems: 'center', padding: 24, borderRadius: 20, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7 },
  pushCard: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 8, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  pushMessage: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  disabledButton: { opacity: 0.6 },
  error: { color: '#9e2929', fontSize: 13, lineHeight: 19 },
  readError: { padding: 12, borderWidth: 1, borderRadius: 14, backgroundColor: '#fff8e8', gap: 8 },
  retryReadButton: { alignSelf: 'flex-start', paddingVertical: 5 },
  retryReadText: { color: '#705714', fontSize: 13, fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
});
