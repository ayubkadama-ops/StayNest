import { useState, type ComponentProps } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Pressable } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import AnimatedPressable from '@/components/AnimatedPressable';
import GlassSurface from '@/components/GlassSurface';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';

type SettingsLink = {
  label: string;
  description?: string;
  href: Href;
  icon: ComponentProps<typeof SymbolView>['name'];
};

const icons = {
  home: { ios: 'house.fill', android: 'home', web: 'home' },
  messages: { ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' },
  profile: { ios: 'person.crop.circle.fill', android: 'account_circle', web: 'account_circle' },
  security: { ios: 'lock.shield.fill', android: 'security', web: 'security' },
  notifications: { ios: 'bell.fill', android: 'notifications', web: 'notifications' },
  calendar: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  saved: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
  search: { ios: 'magnifyingglass', android: 'search', web: 'search' },
  review: { ios: 'star.fill', android: 'star', web: 'star' },
  agent: { ios: 'person.2.fill', android: 'groups', web: 'groups' },
  owner: { ios: 'building.2.fill', android: 'business', web: 'business' },
  organization: { ios: 'person.3.fill', android: 'groups', web: 'groups' },
  admin: { ios: 'checkmark.shield.fill', android: 'admin_panel_settings', web: 'admin_panel_settings' },
} as const;

export default function SettingsTabScreen() {
  const { user, loading, switchActiveRole } = useAuth();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasOwnerRole = user?.roles.includes('property_owner') === true;
  const hasAgentRole = user?.roles.includes('agent') === true;
  const canSwitch = Boolean(user && !user.isSubAgent && hasOwnerRole && hasAgentRole);
  const activeRole = user?.activeRole;
  const professionalRole = user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role)) === true;
  const canViewBookingRequests = Boolean(
    professionalRole && user && (!user.isSubAgent || user.permissions.includes('bookings.view')),
  );
  const workspaceHref: Href = activeRole === 'property_owner' ? '/owner-workspace' : '/agent';
  const workspaceName = activeRole === 'property_owner' ? 'Owner workspace' : 'Agent workspace';
  const profileHref: Href = activeRole === 'tenant'
    ? '/tenant-profile'
    : professionalRole ? '/agent-profile-edit' : '/account';

  const open = (href: Href) => router.push(href);
  const switchRole = async () => {
    if (!user || !canSwitch || switching) return;
    const role = activeRole === 'agent' ? 'property_owner' : 'agent';
    setSwitching(true);
    setError(null);
    try {
      await switchActiveRole(role);
      router.replace(role === 'agent' ? '/agent' : '/owner-workspace');
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The selected role could not be opened.');
    } finally {
      setSwitching(false);
    }
  };

  const featured: SettingsLink[] = user
    ? [
      ...(professionalRole ? [{
        label: workspaceName,
        href: workspaceHref,
        icon: activeRole === 'property_owner' ? icons.owner : icons.agent,
      }] : []),
      { label: 'Secure inbox', href: '/messages', icon: icons.messages },
      { label: 'Your profile', href: profileHref, icon: icons.profile },
    ]
    : [
      { label: 'Browse homes', href: '/listings', icon: icons.home },
      { label: 'Explore agents', href: '/agents', icon: icons.agent },
      { label: 'Sign in', href: '/account', icon: icons.profile },
    ];

  const groups: { title: string; links: SettingsLink[] }[] = user
    ? [
      {
        title: 'Account',
        links: [
          { label: 'Profile and account', href: '/account', icon: icons.profile },
          { label: 'Security and preferences', href: '/account-settings', icon: icons.security },
          { label: 'Notifications', href: '/notifications', icon: icons.notifications },
        ],
      },
      {
        title: 'Your activity',
        links: [
          { label: 'Bookings made', href: '/bookings', icon: icons.calendar },
          { label: 'Saved homes', href: '/saved', icon: icons.saved },
          { label: 'Saved searches', href: '/search-alerts', icon: icons.search },
          { label: 'Reviews', href: '/reviews', icon: icons.review },
          { label: 'Messages', href: '/messages', icon: icons.messages },
        ],
      },
      ...(professionalRole ? [{
        title: 'Professional tools',
        links: [
          { label: workspaceName, href: workspaceHref, icon: activeRole === 'property_owner' ? icons.owner : icons.agent },
          ...(canViewBookingRequests
            ? [{ label: 'Booking requests', href: '/agent?section=bookings' as Href, icon: icons.calendar }]
            : []),
          ...(activeRole === 'agent'
            ? [{ label: 'Organizations and invitations', href: '/agent-organization-invitations' as Href, icon: icons.organization }]
            : activeRole === 'property_owner'
              ? [
                { label: 'Organization registration', href: '/owner-organization' as Href, icon: icons.owner },
                { label: 'Manage organization agents', href: '/owner-organization-agents' as Href, icon: icons.organization },
              ]
              : []),
          { label: 'Plans and subscriptions', href: '/subscription-plans', icon: icons.security },
        ],
      }] : []),
      {
        title: 'Explore Makazi Go',
        links: [
          { label: 'Browse homes', href: '/listings', icon: icons.home },
          { label: 'Find agents', href: '/agents', icon: icons.agent },
          { label: 'Browse owners', href: '/owners', icon: icons.owner },
        ],
      },
      ...(user.roles.includes('administrator') ? [{
        title: 'Administration',
        links: [{ label: 'Admin console', href: '/admin', icon: icons.admin }],
      }] : []),
    ]
    : [{
      title: 'Explore',
      links: [
        { label: 'Browse homes', href: '/listings', icon: icons.home },
        { label: 'Find agents', href: '/agents', icon: icons.agent },
        { label: 'Browse owners', href: '/owners', icon: icons.owner },
      ],
    }];

  return (
    <SafeAreaView edges={['top']} style={[styles.safeArea, { backgroundColor: 'transparent' }]}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: canSwitch ? 190 : 120 }]}
        showsVerticalScrollIndicator={false}>
        <Text style={[styles.eyebrow, { color: theme.tint }]}>MAKAZI GO</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Settings</Text>
        <Text style={[styles.description, { color: theme.textMuted }]}>
          Your account, activity, and the tools available to you.
        </Text>

        {loading ? (
          <GlassSurface intensity={24} style={[styles.loadingCard, { borderColor: theme.surfaceBorder }]}>
            <ActivityIndicator color={theme.tint} />
            <Text style={[styles.description, { color: theme.textMuted }]}>Checking your account…</Text>
          </GlassSurface>
        ) : (
          <>
            <View style={styles.featureRow}>
              {featured.map((item) => (
                <AnimatedPressable
                  accessibilityLabel={item.label}
                  accessibilityRole="button"
                  key={item.label}
                  onPress={() => open(item.href)}
                  style={[styles.featureCard, {
                    backgroundColor: theme.surface,
                    borderColor: theme.surfaceBorder,
                  }]}>
                  <View style={[styles.featureIcon, { backgroundColor: theme.tintSoft }]}>
                    <SymbolView name={item.icon} size={21} tintColor={theme.tint} />
                  </View>
                  <Text numberOfLines={2} style={[styles.featureLabel, { color: theme.text }]}>{item.label}</Text>
                  <SymbolView name={{ ios: 'arrow.up.right', android: 'north_east', web: 'north_east' }} size={13} tintColor={theme.textMuted} />
                </AnimatedPressable>
              ))}
            </View>

            {groups.map((group) => (
              <View key={group.title} style={styles.group}>
                <Text style={[styles.groupTitle, { color: theme.textMuted }]}>{group.title}</Text>
                <GlassSurface
                  intensity={26}
                  style={[styles.groupCard, {
                    backgroundColor: theme.surface,
                    borderColor: theme.surfaceBorder,
                  }]}>
                  {group.links.map((item, index) => (
                    <Pressable
                      accessibilityLabel={item.label}
                      accessibilityRole="button"
                      key={item.label}
                      onPress={() => open(item.href)}
                      style={[styles.row, index < group.links.length - 1 && {
                        borderBottomColor: theme.surfaceBorder,
                        borderBottomWidth: StyleSheet.hairlineWidth,
                      }]}>
                      <SymbolView name={item.icon} size={19} tintColor={theme.tint} />
                      <Text style={[styles.rowLabel, { color: theme.text }]}>{item.label}</Text>
                      <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} size={15} tintColor={theme.textMuted} />
                    </Pressable>
                  ))}
                </GlassSurface>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {canSwitch ? (
        <View pointerEvents="box-none" style={styles.switchLayer}>
          {error ? <Text accessibilityRole="alert" style={styles.switchError}>{error}</Text> : null}
          <AnimatedPressable
            accessibilityRole="button"
            disabled={switching}
            onPress={() => void switchRole()}
            style={[styles.switchPill, { backgroundColor: theme.tint }, switching && styles.disabled]}>
            {switching ? <ActivityIndicator color="#ffffff" size="small" /> : null}
            <Text style={styles.switchText}>
              {switching ? 'Switching…' : activeRole === 'agent' ? 'Switch to owner' : 'Switch to agent'}
            </Text>
            {!switching ? <SymbolView name={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz', web: 'swap_horiz' }} size={17} tintColor="#ffffff" /> : null}
          </AnimatedPressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 70 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 6, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  description: { marginTop: 7, fontSize: 14, lineHeight: 21 },
  loadingCard: {
    minHeight: 92,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 20,
    padding: 18,
    borderRadius: 22,
  },
  featureRow: { flexDirection: 'row', gap: 10, marginTop: 22 },
  featureCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 128,
    justifyContent: 'space-between',
    padding: 12,
    borderWidth: 1,
    borderRadius: 21,
  },
  featureIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  featureLabel: { marginTop: 10, fontSize: 13, lineHeight: 17, fontWeight: '700' },
  group: { marginTop: 23 },
  groupTitle: { marginBottom: 9, paddingHorizontal: 3, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 },
  groupCard: { overflow: 'hidden', borderRadius: 21 },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingHorizontal: 16,
  },
  rowLabel: { flex: 1, fontSize: 14, fontWeight: '600' },
  switchLayer: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 88,
    alignItems: 'center',
  },
  switchPill: {
    minHeight: 50,
    minWidth: 210,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 22,
    borderRadius: 999,
    shadowColor: '#06372b',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  switchText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  switchError: { marginBottom: 8, color: '#b4233b', textAlign: 'center', fontSize: 12, fontWeight: '600' },
  disabled: { opacity: 0.7 },
});
