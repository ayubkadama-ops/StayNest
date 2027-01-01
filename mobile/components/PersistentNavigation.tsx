import { useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { Href, useLocalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import AnimatedPressable from '@/components/AnimatedPressable';
import GlassSurface from '@/components/GlassSurface';
import RoleAvatar from '@/components/RoleAvatar';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  getUnreadMessageCount,
  resolveMediaUrl,
} from '@/constants/marketplaceApi';

type NavigationKey = 'home' | 'messages' | 'search' | 'agents' | 'listings' | 'account';
const professionalRoles: readonly string[] = ['agent', 'property_owner', 'agency', 'developer'];

const navigationItems = [
  { key: 'home', label: 'Home', icon: { ios: 'house.fill', android: 'home', web: 'home' } },
  { key: 'messages', label: 'Messages', icon: { ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' } },
  { key: 'search', label: 'Search', icon: { ios: 'magnifyingglass', android: 'search', web: 'search' } },
  { key: 'agents', label: 'Agents', icon: { ios: 'person.2.fill', android: 'groups', web: 'groups' } },
  { key: 'listings', label: 'Listings', icon: { ios: 'list.bullet.rectangle', android: 'view_list', web: 'view_list' } },
  { key: 'account', label: 'Account', icon: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' } },
] as const;

const adminNavigationItems = [
  { key: 'dashboard', label: 'Founder dashboard', shortLabel: 'Home', icon: { ios: 'square.grid.2x2.fill', android: 'dashboard', web: 'dashboard' }, href: '/admin?section=dashboard' as Href },
  { key: 'users', label: 'People and access', shortLabel: 'Users', icon: { ios: 'person.3.fill', android: 'groups', web: 'groups' }, href: '/admin-users' as Href },
  { key: 'roles', label: 'Role and security', shortLabel: 'Roles', icon: { ios: 'lock.shield.fill', android: 'admin_panel_settings', web: 'admin_panel_settings' }, href: '/admin-settings?section=permissions' as Href },
  { key: 'agents', label: 'Agent approval', shortLabel: 'Agents', icon: { ios: 'checkmark.shield.fill', android: 'verified_user', web: 'verified_user' }, href: '/admin-agent-verifications' as Href },
  { key: 'businesses', label: 'Organizations', shortLabel: 'Orgs', icon: { ios: 'building.2.fill', android: 'business', web: 'business' }, href: '/admin-operations?section=businesses' as Href },
  { key: 'listings', label: 'Listing moderation', shortLabel: 'Listings', icon: { ios: 'house.fill', android: 'fact_check', web: 'fact_check' }, href: '/admin?section=listings' as Href },
  { key: 'identity', label: 'Identity checks and accounts', shortLabel: 'Identity', icon: { ios: 'person.text.rectangle.fill', android: 'badge', web: 'badge' }, href: '/admin-operations?section=verifications' as Href },
] as const;

function activeAdminNavigationKey(routeName: string | undefined, section: string | undefined): string | null {
  if (routeName === 'notifications') return null;
  if (routeName === 'admin-users' || routeName === 'admin-user-detail') return 'users';
  if (routeName === 'admin-agent-verifications') return 'agents';
  if (routeName === 'admin-posts') return 'identity';
  if (routeName === 'admin-operations' && section === 'businesses') return 'businesses';
  if (routeName === 'admin-operations' && section === 'verifications') return 'identity';
  if (routeName === 'admin-settings' && section === 'permissions') return 'roles';
  if (routeName === 'admin' && section === 'listings') return 'listings';
  return 'dashboard';
}

function activeNavigationKey(pathname: string, hasProfessionalWorkspace: boolean): NavigationKey | null {
  if (/^\/(messages|conversation|compose-message)(\/|$)/.test(pathname)) return 'messages';
  if (pathname === '/notifications' || pathname.startsWith('/notifications/')) return null;
  if (pathname === '/search' || pathname.startsWith('/search/')) return 'search';
  if (pathname === '/agent' && hasProfessionalWorkspace) return 'agents';
  if (pathname === '/owner-workspace' && hasProfessionalWorkspace) return 'agents';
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
  const workspaceLabel = user?.activeRole === 'agent'
    ? 'Agent workspace'
    : user?.activeRole === 'property_owner' ? 'Owner workspace' : 'Professional workspace';
  const params = useLocalSearchParams<{ section?: string | string[] }>();
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const activeKey = activeNavigationKey(pathname, hasProfessionalWorkspace);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const avatarUrl = resolveMediaUrl(user?.profileImageUrl ?? user?.avatarUrl ?? null, 96);
  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    if (!user) {
      setUnreadMessages(0);
      return () => { active = false; };
    }

    const refreshCounts = async () => {
      if (!active || requestInFlight) return;
      requestInFlight = true;
      const messageCount = await getUnreadMessageCount().catch((error: unknown) => {
        console.warn('Unread message count could not be refreshed:', error);
        return null;
      });
      if (active) {
        if (messageCount !== null) setUnreadMessages(messageCount);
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

  if (pathname.startsWith('/conversation')) return null;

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
                accessibilityLabel={item.label}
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
                  <SymbolView name={item.icon} size={21} tintColor={selected ? theme.tint : theme.tabIconDefault} />
                </View>
                <Text numberOfLines={1} style={[styles.navLabel, { color: selected ? theme.tint : theme.textMuted }]}>
                  {item.shortLabel}
                </Text>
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
      case 'search':
        router.replace('/search' as Href);
        break;
      case 'agents':
        router.replace(hasProfessionalWorkspace
          ? user?.activeRole === 'property_owner' ? '/owner-workspace' : '/agent'
          : '/agents');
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
          borderBottomWidth: 0,
          shadowColor: colorScheme === 'dark' ? '#000000' : '#06372b',
        }]}>
        {navigationItems.map((item) => {
          const selected = activeKey === item.key;
          const workspaceItem = item.key === 'agents' && hasProfessionalWorkspace;
          const badgeCount = item.key === 'messages' ? unreadMessages : 0;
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
                {item.key === 'account' && user ? (
                  <RoleAvatar
                    imageUrl={avatarUrl}
                    name={[user.firstName, user.lastName].filter(Boolean).join(' ')}
                    roles={user.roles}
                    activeRole={user.activeRole}
                    size={28}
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
              <Text numberOfLines={1} style={[styles.navLabel, { color: selected ? theme.tint : theme.textMuted }]}>
                {item.label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </GlassSurface>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 0,
    backgroundColor: 'transparent',
  },
  bar: {
    height: 68,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(203,216,208,0.72)',
    borderBottomWidth: 0,
    borderBottomColor: 'transparent',
    backgroundColor: 'rgba(255,255,255,0.58)',
    shadowColor: '#06372b',
    shadowOpacity: 0.10,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  adminItem: {
    flex: 1,
    height: 60,
    minWidth: 0,
    marginHorizontal: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    gap: 2,
  },
  item: {
    flex: 1,
    height: 60,
    minWidth: 0,
    marginHorizontal: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    gap: 2,
  },
  navIconWrap: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  navLabel: { maxWidth: '100%', fontSize: 9, lineHeight: 11, fontWeight: '700', textAlign: 'center' },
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
