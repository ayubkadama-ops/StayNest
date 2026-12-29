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
import { Link } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  getAgentDirectory,
  getLiveMarketplaceListings,
  resolveMediaUrl,
  type AgentDirectoryItem,
  type LiveMarketplaceListing,
} from '@/constants/marketplaceApi';

const directorySorts = [
  { value: 'popular', label: 'Recommended' },
  { value: 'name', label: 'Name' },
  { value: 'newest', label: 'Recently joined' },
  { value: 'organizations', label: 'Organizations' },
] as const;

export default function AgentsScreen() {
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [liveListings, setLiveListings] = useState<LiveMarketplaceListing[]>([]);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<string>('popular');
  const [retryKey, setRetryKey] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setMoreError(null);
    setLiveError(null);
    const timer = setTimeout(() => {
      void getAgentDirectory(1, query, sort)
      .then((result) => {
        if (active) {
          setAgents(result.agents);
          setPage(result.page);
          setHasMore(result.hasMore);
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Agents could not be loaded.');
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

  useEffect(() => {
    let active = true;
    setLiveError(null);
    void getLiveMarketplaceListings()
      .then((result) => {
        if (active) setLiveListings(result);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setLiveError(requestError instanceof Error ? requestError.message : 'Trending properties could not be loaded.');
        }
      });
    return () => { active = false; };
  }, [retryKey]);

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const result = await getAgentDirectory(page + 1, query, sort);
      setAgents((current) => {
        const knownIds = new Set(current.map((agent) => agent.id));
        return [...current, ...result.agents.filter((agent) => !knownIds.has(agent.id))];
      });
      setPage(result.page);
      setHasMore(result.hasMore);
    } catch (requestError: unknown) {
      setMoreError(requestError instanceof Error ? requestError.message : 'More agents could not be loaded.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.pageIntro}>
        <Text style={styles.eyebrow}>MAKAZI GO · AGENT MARKETPLACE</Text>
        <Text accessibilityRole="header" style={styles.pageTitle}>Find a trusted agent</Text>
        <Text style={styles.bodyText}>Explore active agents ranked by followers, published homes, ratings, and engagement.</Text>
        <Link href="/owners" asChild>
          <Pressable accessibilityRole="link" style={styles.ownerDirectoryButton}>
            <Text style={styles.ownerDirectoryButtonText}>Browse public owners</Text>
          </Pressable>
        </Link>
      </View>
      <View style={styles.searchWrap}>
        <TextInput
          accessibilityLabel="Search agents by name, location, or organization"
          autoCapitalize="words"
          onChangeText={setQuery}
          placeholder="Search name, city, or organization"
          placeholderTextColor="#718176"
          style={styles.searchInput}
          value={query}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sortOptions}>
        {directorySorts.map((option) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: sort === option.value }}
            key={option.value}
            onPress={() => setSort(option.value)}
            style={[styles.sortOption, sort === option.value && styles.sortOptionSelected]}>
            <Text style={[styles.sortOptionText, sort === option.value && styles.sortOptionTextSelected]}>{option.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Finding local agents…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable onPress={() => setRetryKey((key) => key + 1)} style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={agents}
          keyExtractor={(agent) => String(agent.id)}
          contentContainerStyle={styles.list}
          ListHeaderComponent={(
            <View>
              <View style={styles.directorySummary}>
                <Text style={styles.resultCount}>{agents.length} agents loaded</Text>
                <Text style={styles.bodyText}>Search organization names and sort the directory. Green dots indicate recent activity.</Text>
              </View>
              {liveListings.length ? (
                <View style={styles.liveSection}>
                  <View style={styles.liveHeading}>
                    <Text style={styles.liveTitle}>Trending homes</Text>
                    <Text style={styles.bodyText}>Updated just now</Text>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.liveList}>
                    {liveListings.slice(0, 5).map((listing) => {
                      const image = resolveMediaUrl(listing.coverUrl, 360);
                      const price = listing.nightlyPrice ?? listing.monthlyPrice;
                      const period = listing.nightlyPrice !== null ? ' / night' : listing.monthlyPrice !== null ? ' / month' : '';
                      const priceLabel = price === null
                        ? 'Contact agent'
                        : `${listing.currency || 'TZS'} ${price.toLocaleString()}${period}`;
                      return (
                        <Link href={{ pathname: '/listing', params: { id: String(listing.id) } }} key={listing.id} asChild>
                          <Pressable accessibilityRole="link" style={styles.liveCard}>
                            {image ? (
                              <Image accessibilityLabel={`${listing.title} property`} source={{ uri: image }} style={styles.liveImage} />
                            ) : (
                              <View style={[styles.liveImage, styles.liveImageFallback]}>
                                <Text style={styles.liveFallbackText}>Makazi Go</Text>
                              </View>
                            )}
                            <Text numberOfLines={1} style={styles.liveListingTitle}>{listing.title}</Text>
                            <Text numberOfLines={1} style={styles.liveMeta}>{listing.city || 'Tanzania'} · {priceLabel}</Text>
                            <Text style={styles.liveAgent}>
                              {listing.online ? 'Agent recently active' : 'New activity'}
                            </Text>
                          </Pressable>
                        </Link>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : liveError ? (
                <Text accessibilityRole="alert" style={styles.error}>{liveError}</Text>
              ) : null}
            </View>
          )}
          ListFooterComponent={(
            <View style={styles.footer}>
              {moreError ? <Text accessibilityRole="alert" style={styles.error}>{moreError}</Text> : null}
              {hasMore ? (
                <Pressable accessibilityRole="button" disabled={loadingMore} onPress={() => void loadMore()} style={styles.loadMoreButton}>
                  {loadingMore ? <ActivityIndicator color="#087f5b" /> : null}
                  <Text style={styles.loadMoreText}>{loadingMore ? 'Loading agents…' : 'Load more agents'}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
          refreshControl={
            <RefreshControl
              onRefresh={() => {
                setRefreshing(true);
                setRetryKey((key) => key + 1);
              }}
              refreshing={refreshing}
              tintColor="#087f5b"
            />
          }
          ListEmptyComponent={
            <View style={styles.centered}>
              <Text style={styles.emptyTitle}>No agents match this search</Text>
              <Text style={styles.bodyText}>Try another name, city, or organization.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const rank = agents.findIndex((agent) => agent.id === item.id) + 1;
            return (
              <Link
                href={{ pathname: '/agent-profile', params: { id: String(item.id) } }}
                asChild>
                <Pressable accessibilityRole="button" style={styles.card}>
                  {item.profileImageUrl ? (
                    <Image
                      source={{ uri: resolveMediaUrl(item.profileImageUrl, 160) ?? undefined }}
                      style={styles.avatar}
                    />
                  ) : (
                    <View style={styles.avatarFallback}>
                      <Text style={styles.avatarInitials}>
                        {item.firstName.charAt(0)}{item.lastName.charAt(0)}
                      </Text>
                    </View>
                  )}
                  <View style={styles.cardCopy}>
                    <View style={styles.nameRow}>
                      <Text numberOfLines={1} style={styles.name}>
                        {[item.firstName, item.lastName].filter(Boolean).join(' ')}
                      </Text>
                      {item.online ? <Text style={styles.online}>● Online</Text> : null}
                    </View>
                    {item.badgeLabel ? <VerifiedBadge label={item.badgeLabel} /> : null}
                    {item.city ? <Text style={styles.meta}>{item.city}</Text> : null}
                    {item.organizationNames ? <Text numberOfLines={1} style={styles.meta}>Organizations: {item.organizationNames}</Text> : null}
                    {item.bio ? <Text numberOfLines={2} style={styles.bio}>{item.bio}</Text> : null}
                    <Text style={styles.stats}>
                      {item.listings} homes · ★ {item.rating.toFixed(1)} ({item.reviewCount} reviews) · {item.followers} followers
                    </Text>
                  </View>
                  <Text accessibilityLabel={`Ranked number ${rank}`} style={styles.rank}>#{rank}</Text>
                </Pressable>
              </Link>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  pageIntro: { paddingHorizontal: 16, paddingTop: 12, gap: 5 },
  eyebrow: { color: '#087f5b', fontSize: 10, fontWeight: '800', letterSpacing: 0.9 },
  pageTitle: { color: '#173222', fontSize: 26, lineHeight: 32, fontWeight: '800' },
  ownerDirectoryButton: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#cde1d4', borderRadius: 12, backgroundColor: '#fff' },
  ownerDirectoryButtonText: { color: '#087f5b', fontSize: 13, fontWeight: '800' },
  searchWrap: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  searchInput: {
    minHeight: 48,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: 'rgba(8,127,91,0.16)',
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.92)',
    color: '#173222',
  },
  sortOptions: { gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  sortOption: { paddingVertical: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce8df', borderRadius: 16, backgroundColor: '#fff' },
  sortOptionSelected: { borderColor: '#087f5b', backgroundColor: '#eaf4ed' },
  sortOptionText: { color: '#53665b', fontSize: 12, fontWeight: '700' },
  sortOptionTextSelected: { color: '#087f5b' },
  list: { paddingHorizontal: 16, paddingBottom: 112, gap: 12 },
  directorySummary: { paddingVertical: 8, gap: 4 },
  resultCount: { color: '#173222', fontSize: 14, fontWeight: '800' },
  liveSection: { marginBottom: 8, paddingVertical: 12, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.66)' },
  liveHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 10 },
  liveTitle: { color: '#173222', fontSize: 17, fontWeight: '800' },
  liveList: { gap: 10, paddingHorizontal: 12 },
  liveCard: { width: 220, padding: 9, borderRadius: 18, backgroundColor: '#fff' },
  liveImage: { width: '100%', height: 118, borderRadius: 12, backgroundColor: '#e8f3ec' },
  liveImageFallback: { alignItems: 'center', justifyContent: 'center' },
  liveFallbackText: { color: '#087f5b', fontSize: 15, fontWeight: '800' },
  liveListingTitle: { marginTop: 8, color: '#173222', fontSize: 14, fontWeight: '800' },
  liveMeta: { marginTop: 3, color: '#61736c', fontSize: 11 },
  liveAgent: { marginTop: 5, color: '#087f5b', fontSize: 11, fontWeight: '700' },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.82)',
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.90)',
  },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#e8f3ec' },
  avatarFallback: {
    width: 72,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 36,
    backgroundColor: '#087f5b',
  },
  avatarInitials: { color: '#fff', fontSize: 20, fontWeight: '800' },
  cardCopy: { flex: 1, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, color: '#173222', fontSize: 17, fontWeight: '800' },
  online: { color: '#087f5b', fontSize: 11, fontWeight: '700' },
  meta: { color: '#61736c', fontSize: 12 },
  bio: { color: '#53665b', fontSize: 13, lineHeight: 18 },
  stats: { color: '#785608', fontSize: 11, fontWeight: '700' },
  rank: { color: '#68796f', fontSize: 12, fontWeight: '800' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  bodyText: { color: '#53665b', textAlign: 'center' },
  emptyTitle: { color: '#173222', fontSize: 18, fontWeight: '800' },
  error: { color: '#8a2d20', textAlign: 'center' },
  retryButton: { marginTop: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: '#087f5b' },
  retryText: { color: '#fff', fontWeight: '700' },
  footer: { alignItems: 'center', paddingTop: 10, gap: 10 },
  loadMoreButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: '#c7d8cd' },
  loadMoreText: { color: '#087f5b', fontSize: 13, fontWeight: '800' },
});
