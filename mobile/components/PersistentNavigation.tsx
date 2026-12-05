import { SymbolView } from 'expo-symbols';
import { Href, usePathname, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type NavigationKey = 'home' | 'messages' | 'search' | 'agents' | 'listings' | 'account';

const navigationItems = [
  { key: 'home', label: 'Home', icon: { ios: 'house.fill', android: 'home', web: 'home' } },
  { key: 'messages', label: 'Messages', icon: { ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' } },
  { key: 'search', label: 'Search', icon: { ios: 'magnifyingglass', android: 'search', web: 'search' } },
  { key: 'agents', label: 'Agents', icon: { ios: 'person.2.fill', android: 'groups', web: 'groups' } },
  { key: 'listings', label: 'Listings', icon: { ios: 'list.bullet.rectangle', android: 'view_list', web: 'view_list' } },
  { key: 'account', label: 'Account', icon: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' } },
] as const;

function activeNavigationKey(pathname: string): NavigationKey {
  if (/^\/(messages|conversation|compose-message)(\/|$)/.test(pathname)) return 'messages';
  if (pathname === '/search' || pathname.startsWith('/search/')) return 'search';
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
    || pathname.startsWith('/admin')
    || pathname.startsWith('/signup')
    || pathname === '/agent'
  ) return 'account';
  return 'home';
}

export default function PersistentNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const activeKey = activeNavigationKey(pathname);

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
        router.replace('/agents');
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
      <View accessibilityRole="tablist" style={styles.bar}>
        {navigationItems.map((item) => {
          const selected = activeKey === item.key;
          return (
            <Pressable
              accessibilityLabel={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={item.key}
              onPress={() => navigate(item.key)}
              style={[styles.item, selected && styles.selectedItem]}>
              <SymbolView
                name={item.icon}
                size={22}
                tintColor={selected ? '#087f5b' : '#718178'}
              />
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    paddingTop: 7,
    paddingHorizontal: 12,
    paddingBottom: 4,
    backgroundColor: 'rgba(255,255,255,0.96)',
  },
  bar: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.78)',
    backgroundColor: '#fff',
    shadowColor: '#06372b',
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  item: {
    flex: 1,
    height: 50,
    marginHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  selectedItem: {
    backgroundColor: '#e7f4ef',
  },
});
