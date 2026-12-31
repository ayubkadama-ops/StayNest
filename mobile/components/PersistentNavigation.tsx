import { useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Href, useLocalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { AppState, Image, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import AnimatedPressable from '@/components/AnimatedPressable';
import GlassSurface from '@/components/GlassSurface';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  getSystemNotificationUnreadCount,
  getUnreadMessageCount,
  resolveMediaUrl,
} from '@/constants/marketplaceApi';

type NavigationKey = 'home' | 'messages' | 'notifications' | 'search' | 'agents' | 'listings' | 'account';
const professionalRoles: readonly string[] = ['agent', 'property_owner', 'agency', 'developer'];

const navigationItems = [
  { key: 'home', label: 'Home', icon: { ios: 'house.fill', android: 'home', web: 'home' } },
  { key: 'messages', label: 'Messages', icon: { ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' } },
  { key: 'notifications', label: 'Notifications', icon: { ios: 'bell.fill', android: 'notifications', web: 'notifications' } },
  { key: 'search', label: 'Search', icon: { ios: 'magnifyingglass', android: 'search', web: 'search' } },
  { key: 'agents', label: 'Agents', icon: { ios: 'person.2.fill', android: 'groups', web: 'groups' } },
  { key: 'listings', label: 'Listings', icon: { ios: 'list.bullet.rectangle', android: 'view_list', web: 'view_list' } },
  { key: 'account', label: 'Account', icon: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' } },
] as const;

const adminNavigationItems = [
  { key: 'dashboard', label: 'Founder dashboard', icon: { ios: 'square.grid.2x2.fill', android: 'dashboard', web: 'dashboard' }, href: '/admin?section=dashboard' as Href },
  { key: 'notifications', label: 'Notifications', icon: { ios: 'bell.fill', android: 'notifications', web: 'notifications' }, href: '/notifications' as Href },
  { key: 'users', label: 'People and access', icon: { ios: 'person.3.fill', android: 'groups', web: 'groups' }, href: '/admin-users' as Href },
  { key: 'roles', label: 'Role and security', icon: { ios: 'lock.shield.fill', android: 'admin_panel_settings', web: 'admin_panel_settings' }, href: '/admin-settings?section=permissions' as Href },
  { key: 'agents', label: 'Agent approval', icon: { ios: 'checkmark.shield.fill', android: 'verified_user', web: 'verified_user' }, href: '/admin-agent-verifications' as Href },
  { key: 'businesses', label: 'Organizations', icon: { ios: 'building.2.fill', android: 'business', web: 'business' }, href: '/admin-operations?section=businesses' as Href },
  { key: 'listings', label: 'Listing moderation', icon: { ios: 'house.fill', android: 'fact_check', web: 'fact_check' }, href: '/admin?section=listings' as Href },
  { key: 'identity', label: 'Identity checks and accounts', icon: { ios: 'person.text.rectangle.fill', android: 'badge', web: 'badge' }, href: '/admin-operations?section=verifications' as Href },
] as const;

function activeAdminNavigationKey(routeName: string | undefined, section: string | undefined): string {
  if (routeName === 'notifications') return 'notifications';
  if (routeName === 'admin-users' || routeName === 'admin-user-detail') return 'users';
  if (routeName === 'admin-agent-verifications') return 'agents';
  if (routeName === 'admin-posts') return 'identity';
  if (routeName === 'admin-operations' && section === 'businesses') return 'businesses';
  if (routeName === 'admin-operations' && section === 'verifications') return 'identity';
  if (routeName === 'admin-settings' && section === 'permissions') return 'roles';
  if (routeName === 'admin' && section === 'listings') return 'listings';
  return 'dashboard';
}

function activeNavigationKey(pathname: string, hasProfessionalWorkspace: boolean): NavigationKey {
  if (/^\/(messages|conversation|compose-message)(\/|$)/.test(pathname)) return 'messages';
  if (pathname === '/notifications' || pathname.startsWith('/notifications/')) return 'notifications';
  if (pathname === '/search' || pathname.startsWith('/search/')) return 'search';
  if (pathname === '/agent' && hasProfessionalWorkspace) return 'agents';
  if (pathname === '/agents' || pathname.startsWith('/agents/') || pathname.startsWith('/agent-profile')) {
    if (pathname.startsWith('/agent-profile-edit')) return 'account';
    return 'agents';
  }
  if (
    pathname === '/listings'
    || pathname.startsWith('/listings/')
    || pathname === '/listing'
    || pathname.startsWith('/listing/')
    || pathname.startsWith('/category/')
    || pathname.startsWith('/agent-listing')
  ) return 'listings';
  if (
    pathname === '/account'
    || pathname.startsWith('/account/')
    || pathname.startsWith('/tenant-profile')
    || pathname.startsWith('/agent-profile-edit')
    || pathname.startsWith('/account-settings')
    || pathname.startsWith('/bookings')
    || pathname.startsWith('/saved')
    || pathname.startsWith('/reviews')
    || pathname.startsWith('/search-alerts')
    || pathname.startsWith('/notifications')
    || pathname.startsWith('/agent-team')
    || pathname.startsWith('/agent-post')
    || pathname.startsWith('/owner-workspace')
    || pathname.startsWith('/admin')
    || pathname.startsWith('/signup')
    || pathname === '/agent'
  ) return 'account';
  return 'home';
}

export default function PersistentNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const segments = useSegments();
  const { user } = useAuth();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const hasProfessionalWorkspace = user?.roles.some((role) => professionalRoles.includes(role)) === true;
  const workspaceLabel = user?.roles.includes('agent')
    ? 'Agent workspace'
    : user?.roles.includes('property_owner') ? 'Property workspace' : 'Professional workspace';
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const activeKey = activeNavigationKey(pathname, hasProfessionalWorkspace);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const avatarUrl = resolveMediaUrl(user?.profileImageUrl ?? user?.avatarUrl ?? null, 96);
  const accountRoleColor = user?.roles.includes('property_owner')
    ? '#22c777'
    : user?.roles.includes('agent') ? '#e2aa32' : '#4d8cf0';

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.avatarUrl, user?.profileImageUrl]);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    if (!user) {
      setUnreadMessages(0);
      setUnreadNotifications(0);
      return () => { active = false; };
    }

    const refreshCounts = async () => {
      if (!active || requestInFlight) return;
      requestInFlight = true;
      const messageCount = await getUnreadMessageCount().catch((error: unknown) => {
        console.warn('Unread message count could not be refreshed:', error);
        return null;
      });
      const notificationCount = await getSystemNotificationUnreadCount().catch((error: unknown) => {
        console.warn('Unread notification count could not be refreshed:', error);
        return null;
      });
      if (active) {
        if (messageCount !== null) setUnreadMessages(messageCount);
        if (notificationCount !== null) setUnreadNotifications(notificationCount);
      }
      requestInFlight = false;
    };

    void refreshCounts();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void refreshCounts();
    }, 10_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshCounts();
    });
    return () => {
      active = false;
      clearInterval(interval);
      appState.remove();
    };
  }, [user?.id]);

  const isAdminRoute = pathname.startsWith('/admin')
    || segments.some((segment) => segment === 'admin' || segment.startsWith('admin-'))
    || (pathname.startsWith('/notifications') && user?.roles.includes('administrator'));

  if (isAdminRoute) {
    const activeAdminKey = activeAdminNavigationKey(segments[segments.length - 1], requestedSection);
    return (
      <SafeAreaView edges={['bottom']} style={styles.safeArea}>
        <GlassSurface
          accessibilityRole="tablist"
          intensity={56}
          style={[styles.bar, {
            backgroundColor: colorScheme === 'dark' ? 'rgba(8,26,20,0.56)' : 'rgba(255,255,255,0.58)',
            borderColor: theme.surfaceBorder,
            shadowColor: colorScheme === 'dark' ? '#000000' : '#06372b',
          }]}>
          {adminNavigationItems.map((item) => {
            const selected = activeAdminKey === item.key;
            return (
              <AnimatedPressable
                accessibilityLabel={item.key === 'notifications' && unreadNotifications > 0
                  ? `${item.label}, ${unreadNotifications} unread`
                  : item.label}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                key={item.key}
                onPress={() => router.replace(item.href)}
                style={[styles.adminItem, selected && {
                  backgroundColor: theme.tintSoft,
                  borderColor: theme.surfaceBorder,
                  borderWidth: 1,
                }]}>
                <View style={styles.navIconWrap}>
                  <SymbolView name={item.icon} size={24} tintColor={selected ? theme.tint : theme.tabIconDefault} />
                  {item.key === 'notifications' && unreadNotifications > 0 ? (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadBadgeText}>{unreadNotifications > 99 ? '99+' : unreadNotifications}</Text>
                    </View>
                  ) : null}
                </View>
              </AnimatedPressable>
            );
          })}
        </GlassSurface>
      </SafeAreaView>
    );
  }

  const navigate = (key: NavigationKey) => {
    switch (key) {
      case 'home':
        router.replace('/');
        break;
      case 'messages':
        router.replace('/messages');
        break;
      case 'notifications':
        router.replace('/notifications');
        break;
      case 'search':
        router.replace('/search' as Href);
        break;
      case 'agents':
        router.replace(hasProfessionalWorkspace ? '/agent' : '/agents');
        break;
      case 'listings':
        router.replace('/listings' as Href);
        break;
      case 'account':
        router.replace('/account');
        break;
    }
  };

  return (
    <SafeAreaView edges={['bottom']} style={styles.safeArea}>
      <GlassSurface
        accessibilityRole="tablist"
        intensity={56}
        style={[styles.bar, {
          backgroundColor: colorScheme === 'dark' ? 'rgba(8,26,20,0.56)' : 'rgba(255,255,255,0.58)',
          borderColor: theme.surfaceBorder,
          shadowColor: colorScheme === 'dark' ? '#000000' : '#06372b',
        }]}>
        {navigationItems.map((item) => {
          const selected = activeKey === item.key;
          const workspaceItem = item.key === 'agents' && hasProfessionalWorkspace;
          const badgeCount = item.key === 'messages'
            ? unreadMessages
            : item.key === 'notifications' ? unreadNotifications : 0;
          return (
            <AnimatedPressable
              accessibilityLabel={badgeCount > 0 ? `${item.label}, ${badgeCount} unread` : workspaceItem ? workspaceLabel : item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={item.key}
              onPress={() => navigate(item.key)}
              style={[styles.item, selected && {
                backgroundColor: theme.tintSoft,
                borderColor: theme.surfaceBorder,
                borderWidth: 1,
              }]}>
              <View style={styles.navIconWrap}>
                {item.key === 'account' && avatarUrl && !avatarFailed ? (
                  <Image
                    accessible={false}
                    onError={() => setAvatarFailed(true)}
                    source={{ uri: avatarUrl }}
                    style={[styles.accountAvatar, {
                      borderColor: accountRoleColor,
                      shadowColor: accountRoleColor,
                    }]}
                  />
                ) : (
                  <SymbolView
                    name={workspaceItem
                      ? { ios: 'briefcase.fill', android: 'work', web: 'work' }
                      : item.icon}
                    size={25}
                    tintColor={selected ? theme.tint : theme.tabIconDefault}
                  />
                )}
                {badgeCount > 0 ? (
                  <View style={styles.unreadBadge}>
                    <Text style={styles.unreadBadgeText}>{badgeCount > 99 ? '99+' : badgeCount}</Text>
                  </View>
                ) : null}
              </View>
            </AnimatedPressable>
          );
        })}
      </GlassSurface>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    paddingTop: 7,
    paddingHorizontal: 12,
    paddingBottom: 4,
    backgroundColor: 'transparent',
  },
  bar: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(203,216,208,0.72)',
    backgroundColor: 'rgba(255,255,255,0.58)',
    shadowColor: '#06372b',
    shadowOpacity: 0.10,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  adminItem: {
    flex: 1,
    height: 50,
    marginHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  item: {
    flex: 1,
    height: 50,
    marginHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  accountAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: '#ffffff',
    backgroundColor: '#e5eee8',
    shadowOpacity: 0.65,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 0 },
    elevation: 5,
  },
  navIconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  unreadBadge: {
    position: 'absolute',
    top: -8,
    right: -14,
    minWidth: 17,
    height: 17,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#ffffff',
    backgroundColor: '#d9364f',
  },
  unreadBadgeText: { color: '#ffffff', fontSize: 9, lineHeight: 12, fontWeight: '900' },
});
