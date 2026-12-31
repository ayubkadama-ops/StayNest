import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  getOwnerDirectory,
  resolveMediaUrl,
  type OwnerDirectoryItem,
} from '@/constants/marketplaceApi';

const directorySorts = [
  { value: 'popular', label: 'Recommended' },
  { value: 'name', label: 'Name' },
  { value: 'newest', label: 'Recently joined' },
  { value: 'organizations', label: 'Organizations' },
] as const;

export default function OwnersScreen() {
  const { user } = useAuth();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const isOwner = user?.roles.includes('property_owner') === true;
  const baseTheme = Colors[colorScheme];
  const theme = {
    text: baseTheme.text,
    textMuted: isDark ? '#a0b6aa' : '#53665b',
    background: baseTheme.background,
    surface: isDark ? 'rgba(18,42,32,0.7)' : 'rgba(255,255,255,0.7)',
    surfaceStrong: isDark ? 'rgba(15,35,27,0.88)' : 'rgba(255,255,255,0.86)',
    surfaceBorder: isDark ? 'rgba(218,242,227,0.16)' : 'rgba(16,63,47,0.12)',
    tint: baseTheme.tint,
    tintSoft: isDark ? 'rgba(52,211,153,0.14)' : 'rgba(8,127,91,0.1)',
  };
  const [owners, setOwners] = useState<OwnerDirectoryItem[]>([]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<string>('popular');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setMoreError(null);
    const timer = setTimeout(() => {
      void getOwnerDirectory(1, query, sort)
        .then((result) => {
          if (!active) return;
          setOwners(result.owners);
          setPage(result.page);
          setHasMore(result.hasMore);
        })
        .catch((requestError: unknown) => {
          if (active) setError(requestError instanceof Error ? requestError.message : 'Public owners could not be loaded.');
        })
        .finally(() => {
          if (active) {
            setLoading(false);
            setRefreshing(false);
          }
        });
    }, query.trim() ? 250 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, retryKey, sort]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const result = await getOwnerDirectory(page + 1, query, sort);
      setOwners((current) => {
        const knownIds = new Set(current.map((owner) => owner.id));
        return [...current, ...result.owners.filter((owner) => !knownIds.has(owner.id))];
      });
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch (requestError: unknown) {
      setMoreError(requestError instanceof Error ? requestError.message : 'More public owners could not be loaded.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={StyleSheet.flatten([styles.safeArea, { backgroundColor: 'transparent' }])}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <View style={styles.heading}>
        <Text style={[styles.eyebrow, { color: theme.tint }]}>MAKAZI GO · OWNER DIRECTORY</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Find a property owner</Text>
        <Text style={[styles.bodyText, { color: theme.textMuted }]}>Browse owners who chose to make their profile public. Search by name, location, or public organization.</Text>
        <Link href="/agents" asChild>
          <Pressable accessibilityRole="link" style={StyleSheet.flatten([styles.switchButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
            <Text style={[styles.switchButtonText, { color: theme.tint }]}>Browse agents</Text>
          </Pressable>
        </Link>
      </View>
      <View style={styles.searchWrap}>
        <BlurView
          intensity={18}
          tint={colorScheme}
          style={[styles.searchSurface, { backgroundColor: theme.surfaceStrong, borderColor: theme.surfaceBorder }]}>
          <TextInput
            accessibilityLabel="Search public owners by name, location, or organization"
            autoCapitalize="words"
            onChangeText={setQuery}
            placeholder="Search name, city, or organization"
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
            value={query}
          />
        </BlurView>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortOptions}>
        {directorySorts.map((option) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: sort === option.value }}
            key={option.value}
            onPress={() => setSort(option.value)}
            style={StyleSheet.flatten([
              styles.sortOption,
              { backgroundColor: theme.surface, borderColor: theme.surfaceBorder },
              sort === option.value && { backgroundColor: theme.tintSoft, borderColor: theme.tint },
            ])}>
            <Text style={[styles.sortOptionText, { color: sort === option.value ? theme.tint : theme.textMuted }]}>{option.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.tint} size="large" />
          <Text style={[styles.bodyText, { color: theme.textMuted }]}>Finding public owners…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={[styles.retryButton, { backgroundColor: theme.tint }]}>
            <Text style={[styles.retryText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={owners}
          keyExtractor={(owner) => String(owner.id)}
          contentContainerStyle={styles.list}
          ListHeaderComponent={<Text style={[styles.resultCount, { color: theme.text }]}>{owners.length} public owners loaded</Text>}
          ListFooterComponent={(
            <View style={styles.footer}>
              {moreError ? <Text accessibilityRole="alert" style={[styles.error, { color: colorScheme === 'dark' ? '#ffb4a8' : '#9e2929' }]}>{moreError}</Text> : null}
              {hasMore ? (
                <Pressable accessibilityRole="button" disabled={loadingMore} onPress={() => void loadMore()} style={StyleSheet.flatten([styles.loadMoreButton, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
                  {loadingMore ? <ActivityIndicator color={theme.tint} /> : null}
                  <Text style={[styles.loadMoreText, { color: theme.tint }]}>{loadingMore ? 'Loading owners…' : 'Load more owners'}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
          refreshControl={<RefreshControl onRefresh={() => { setRefreshing(true); setRetryKey((key) => key + 1); }} refreshing={refreshing} tintColor={theme.tint} />}
          ListEmptyComponent={(
            <View style={styles.centered}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>
                {query.trim() ? 'No public owners match' : 'No public owner profiles yet'}
              </Text>
              <Text style={[styles.bodyText, { color: theme.textMuted }]}>
                {query.trim()
                  ? 'Try a different name, city, or organization.'
                  : 'Property owners appear here after they enable their public profile. Private profiles stay hidden.'}
              </Text>
              {!query.trim() && isOwner ? (
                <Link href="/owner-workspace" asChild>
                  <Pressable accessibilityRole="link" style={StyleSheet.flatten([styles.emptyAction, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }])}>
                    <Text style={[styles.emptyActionText, { color: theme.tint }]}>Manage public profile</Text>
                  </Pressable>
                </Link>
              ) : null}
            </View>
          )}
          renderItem={({ item }) => (
            <Link href={{ pathname: '/agent-profile', params: { id: String(item.id) } }} asChild>
              <Pressable accessibilityRole="link" style={StyleSheet.flatten([styles.card, {
                backgroundColor: theme.surface,
                borderColor: theme.surfaceBorder,
                shadowColor: colorScheme === 'dark' ? '#000000' : '#06372b',
              }])}>
                {item.profileImageUrl ? (
                  <Image source={{ uri: resolveMediaUrl(item.profileImageUrl, 160) ?? undefined }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatarFallback, { backgroundColor: theme.tintSoft }]}>
                    <Text style={[styles.avatarInitials, { color: theme.tint }]}>{item.firstName.charAt(0)}{item.lastName.charAt(0)}</Text>
                  </View>
                )}
                <View style={styles.cardCopy}>
                  <Text numberOfLines={1} style={[styles.name, { color: theme.text }]}>{[item.firstName, item.lastName].filter(Boolean).join(' ')}</Text>
                  {item.city ? <Text style={[styles.meta, { color: theme.textMuted }]}>{item.city}</Text> : null}
                  {item.organizationNames ? <Text numberOfLines={1} style={[styles.meta, { color: theme.textMuted }]}>Organizations: {item.organizationNames}</Text> : null}
                  {item.bio ? <Text numberOfLines={2} style={[styles.bio, { color: theme.textMuted }]}>{item.bio}</Text> : null}
                  <Text style={[styles.stats, { color: theme.tint }]}>{item.propertyCount} properties · {item.organizationCount} public organizations</Text>
                </View>
              </Pressable>
            </Link>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  heading: { paddingHorizontal: 16, paddingTop: 12, gap: 5 },
  eyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.9 },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800' },
  bodyText: { fontSize: 14, lineHeight: 21 },
  switchButton: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 12 },
  switchButtonText: { fontSize: 13, fontWeight: '800' },
  searchWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  searchSurface: { borderRadius: 18 },
  searchInput: { minHeight: 48, paddingHorizontal: 15 },
  sortOptions: { gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  sortOption: { paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 16 },
  sortOptionText: { fontSize: 12, fontWeight: '700' },
  list: { paddingHorizontal: 16, paddingBottom: 112, gap: 12 },
  resultCount: { paddingVertical: 8, fontSize: 14, fontWeight: '800' },
  card: { flexDirection: 'row', gap: 12, padding: 14, borderWidth: 1, borderRadius: 20, shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  avatar: { width: 68, height: 68, borderRadius: 34 },
  avatarFallback: { width: 68, height: 68, alignItems: 'center', justifyContent: 'center', borderRadius: 34 },
  avatarInitials: { fontSize: 18, fontWeight: '800' },
  cardCopy: { flex: 1, gap: 4 },
  name: { fontSize: 15, fontWeight: '800' },
  meta: { fontSize: 12 },
  bio: { fontSize: 13, lineHeight: 18 },
  stats: { fontSize: 11, fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  error: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  retryButton: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11 },
  retryText: { fontWeight: '700' },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptyAction: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderRadius: 12 },
  emptyActionText: { fontSize: 13, fontWeight: '800' },
  footer: { paddingVertical: 16, gap: 8 },
  loadMoreButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 13 },
  loadMoreText: { fontSize: 14, fontWeight: '700' },
});
