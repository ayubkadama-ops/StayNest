import { useEffect, useState } from 'react';
import { AppState, Image, Platform, StyleSheet } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import AnimatedPressable from '@/components/AnimatedPressable';
import GlassSurface from '@/components/GlassSurface';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { getSystemNotificationUnreadCount } from '@/constants/marketplaceApi';
import { Text, View } from '@/components/Themed';

export default function TopBarActions() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  useEffect(() => {
    let active = true;
    let requestInFlight = false;
    if (!user) {
      setUnreadNotifications(0);
      return () => { active = false; };
    }

    const refreshCount = async () => {
      if (!active || requestInFlight) return;
      requestInFlight = true;
      try {
        const count = await getSystemNotificationUnreadCount();
        if (active) setUnreadNotifications(count);
      } catch (error) {
        console.warn('Unread notification count could not be refreshed:', error);
      } finally {
        requestInFlight = false;
      }
    };

    void refreshCount();
    const interval = setInterval(() => {
      if (Platform.OS === 'web' || AppState.currentState === 'active') void refreshCount();
    }, 10_000);
    const appState = Platform.OS === 'web'
      ? null
      : AppState.addEventListener('change', (state) => {
        if (state === 'active') void refreshCount();
      });
    return () => {
      active = false;
      clearInterval(interval);
      appState?.remove();
    };
  }, [user?.id]);

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: insets.top + 6 }]}>
      <GlassSurface
        intensity={42}
        style={[styles.brandSurface, {
          backgroundColor: colorScheme === 'dark' ? 'rgba(8,26,20,0.64)' : 'rgba(255,255,255,0.72)',
          borderColor: theme.surfaceBorder,
        }]}>
        <AnimatedPressable
          accessibilityLabel="Makazi Go home"
          accessibilityRole="button"
          onPress={() => router.replace('/')}
          style={styles.brand}>
          <Image source={require('../assets/web/makazi-go-icon.png')} style={styles.brandIcon} />
          <Text style={[styles.brandName, { color: theme.text }]}>
            Makazi <Text style={{ color: theme.tint }}>Go</Text>
          </Text>
        </AnimatedPressable>
      </GlassSurface>
      <GlassSurface
        intensity={42}
        style={[styles.actions, {
          backgroundColor: colorScheme === 'dark' ? 'rgba(8,26,20,0.64)' : 'rgba(255,255,255,0.72)',
          borderColor: theme.surfaceBorder,
        }]}>
        <AnimatedPressable
          accessibilityLabel={unreadNotifications > 0
            ? `Notifications, ${unreadNotifications} unread`
            : 'Notifications'}
          accessibilityRole="button"
          onPress={() => {
            if (!pathname.startsWith('/notifications')) router.push('/notifications');
          }}
          style={styles.action}>
          <SymbolView
            name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
            size={21}
            tintColor={theme.text}
          />
          {unreadNotifications > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadNotifications > 99 ? '99+' : unreadNotifications}</Text>
            </View>
          ) : null}
        </AnimatedPressable>
        <AnimatedPressable
          accessibilityLabel="Settings"
          accessibilityHint="Open account and app settings"
          accessibilityRole="button"
          onPress={() => {
            if (pathname !== '/settings') {
              router.navigate('/settings' as Href);
            }
          }}
          style={styles.action}>
          <SymbolView
            name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
            size={21}
            tintColor={theme.text}
          />
        </AnimatedPressable>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 100,
    elevation: 22,
  },
  brandSurface: {
    borderRadius: 18,
  },
  brand: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
  },
  brandIcon: { width: 28, height: 28, borderRadius: 7 },
  brandName: { fontSize: 14, fontWeight: '800' },
  actions: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderRadius: 18,
  },
  action: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  badge: {
    position: 'absolute',
    top: 3,
    right: 2,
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
  badgeText: { color: '#ffffff', fontSize: 9, lineHeight: 12, fontWeight: '900' },
});
