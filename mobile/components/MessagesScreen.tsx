import { useCallback, useRef, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import Animated, { BounceIn } from 'react-native-reanimated';
import {
  AppState,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Link, Stack, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { playHaptic } from '@/constants/haptics';
import {
  getMessageConversations,
  getUnreadMessageCount,
  type MessageConversation,
} from '@/constants/marketplaceApi';

function formatMessageDate(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

export default function MessagesScreen() {
  const { user, loading: sessionLoading } = useAuth();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const [conversations, setConversations] = useState<MessageConversation[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadError, setUnreadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const previousUnread = useRef<number | null>(null);
  const requestInFlight = useRef(false);

  const loadInbox = useCallback(async (silent = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    if (!silent) setLoading(true);
    setError(null);
    setUnreadError(null);
    try {
      const result = await getMessageConversations();
      setConversations(result.conversations);
      try {
        const nextUnread = await getUnreadMessageCount();
        if (previousUnread.current !== null && nextUnread > previousUnread.current) {
          void playHaptic('tap');
        }
        previousUnread.current = nextUnread;
        setUnreadCount(nextUnread);
      } catch (requestError: unknown) {
        setUnreadError(requestError instanceof Error ? requestError.message : 'Unread messages could not be counted.');
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Your inbox could not be loaded.');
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
    void loadInbox();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadInbox(true);
    }, 10_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadInbox(true);
    });
    return () => {
      clearInterval(interval);
      appState.remove();
    };
  }, [loadInbox, retryKey, sessionLoading, user?.id]));

  const refreshInbox = async () => {
    setRefreshing(true);
    await loadInbox();
    setRefreshing(false);
  };

  return (
    <SafeAreaView edges={['top']} style={StyleSheet.flatten([styles.safeArea, { backgroundColor: 'transparent' }])}>
      <Stack.Screen options={{ title: 'Messages', headerShown: true }} />
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      {sessionLoading || loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.tint} size="large" />
          <Text style={[styles.bodyText, { color: theme.textMuted }]}>Loading your inbox…</Text>
        </View>
      ) : !user ? (
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Your inbox</Text>
          <Text style={[styles.bodyText, { color: theme.textMuted }]}>Sign in to continue conversations with tenants and agents.</Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={StyleSheet.flatten([styles.primaryButton, { backgroundColor: theme.tint }])}>
              <Text style={[styles.primaryText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Open account</Text>
            </Pressable>
          </Link>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl onRefresh={() => void refreshInbox()} refreshing={refreshing} tintColor="#087f5b" />}>
          <View style={styles.heading}>
            <View style={styles.headingCopy}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Your messages</Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>
                Continue secure conversations with tenants and agents.
              </Text>
            </View>
            {unreadCount > 0 ? (
              <Animated.View entering={BounceIn.springify()} accessibilityLabel={`${unreadCount} unread messages`} style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </Animated.View>
            ) : null}
            <Link href="/notifications" asChild>
              <Pressable accessibilityRole="button" accessibilityLabel="View notifications" style={StyleSheet.flatten([styles.notificationsButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
                <SymbolView name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} tintColor={theme.tint} size={18} />
                <Text style={[styles.notificationsButtonText, { color: theme.text }]}>Notifications</Text>
              </Pressable>
            </Link>
          </View>
          <Link href="/notifications" asChild>
            <Pressable accessibilityRole="button" style={StyleSheet.flatten([styles.secondaryButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
              <Text style={[styles.secondaryText, { color: theme.text }]}>View system notifications</Text>
            </Pressable>
          </Link>
          {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{error}</Text> : null}
          {unreadError ? <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{unreadError}</Text> : null}
          {error && !conversations.length ? (
            <Pressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={[styles.primaryButton, { backgroundColor: theme.tint }]}>
              <Text style={[styles.primaryText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Retry</Text>
            </Pressable>
          ) : conversations.length ? conversations.map((conversation) => (
            <Link
              key={conversation.id}
              href={{
                pathname: '/conversation',
                params: {
                  id: String(conversation.id),
                  recipientId: String(conversation.otherUserId),
                  displayName: conversation.otherDisplayName,
                },
              }}
              asChild>
              <Pressable accessibilityRole="link" style={StyleSheet.flatten([styles.conversationCard, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
                <View style={styles.conversationTop}>
                  <Text style={[styles.personName, { color: theme.text }]}>{conversation.otherDisplayName}</Text>
                  {conversation.unread > 0 ? (
                    <Animated.View entering={BounceIn.springify()} style={styles.threadUnread}>
                      <Text style={styles.threadUnreadText}>{conversation.unread > 99 ? '99+' : conversation.unread}</Text>
                    </Animated.View>
                  ) : null}
                </View>
                <Text numberOfLines={2} style={[styles.preview, { color: theme.textMuted }]}>{conversation.lastMessage || 'No recent message'}</Text>
                <Text style={[styles.date, { color: theme.textMuted }]}>{formatMessageDate(conversation.lastMessageAt)}</Text>
              </Pressable>
            </Link>
          )) : (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
              <Text style={[styles.personName, { color: theme.text }]}>Your inbox is empty</Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>Open an agent profile to start a secure conversation.</Text>
            </View>
          )}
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
  title: { color: '#173222', fontSize: 26, lineHeight: 32, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  conversationCard: { padding: 16, borderRadius: 20, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  conversationTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  personName: { flex: 1, color: '#173222', fontSize: 16, fontWeight: '800' },
  preview: { color: '#53665b', fontSize: 14, lineHeight: 20 },
  date: { color: '#68796f', fontSize: 12 },
  unreadBadge: { minWidth: 34, height: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 17, backgroundColor: '#087f5b' },
  unreadBadgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  notificationsButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  notificationsButtonText: { color: '#173222', fontSize: 12, fontWeight: '700' },
  threadUnread: { minWidth: 24, height: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 12, backgroundColor: '#e5f3e9' },
  threadUnreadText: { color: '#086747', fontSize: 11, fontWeight: '800' },
  secondaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  secondaryText: { color: '#173222', fontSize: 14, fontWeight: '700' },
  primaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  emptyCard: { alignItems: 'center', padding: 24, borderRadius: 20, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 7, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  error: { color: '#9e2929', fontSize: 13, lineHeight: 19 },
});
