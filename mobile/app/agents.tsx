import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Link, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import {
  getAgentDirectory,
  resolveMediaUrl,
  type AgentDirectoryItem,
} from '@/constants/marketplaceApi';

export default function AgentsScreen() {
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAgentDirectory()
      .then((result) => {
        if (active) setAgents(result.agents);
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
    return () => { active = false; };
  }, [retryKey]);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = agents.filter((agent) => {
    if (!normalizedQuery) return true;
    return [
      agent.firstName,
      agent.lastName,
      agent.city,
      agent.bio,
      agent.badgeLabel,
    ].some((value) => value?.toLowerCase().includes(normalizedQuery));
  });

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Explore agents', headerShown: true }} />
      <StatusBar style="dark" />
      <View style={styles.searchWrap}>
        <TextInput
          accessibilityLabel="Search agents"
          autoCapitalize="words"
          onChangeText={setQuery}
          placeholder="Search name, city, or specialty"
          placeholderTextColor="#718176"
          style={styles.searchInput}
          value={query}
        />
      </View>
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
          data={filtered}
          keyExtractor={(agent) => String(agent.id)}
          contentContainerStyle={styles.list}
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
              <Text style={styles.bodyText}>Try another name or city.</Text>
            </View>
          }
          renderItem={({ item }) => (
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
                  {item.badgeLabel ? <Text style={styles.badge}>{item.badgeLabel}</Text> : null}
                  {item.city ? <Text style={styles.meta}>{item.city}</Text> : null}
                  {item.bio ? <Text numberOfLines={2} style={styles.bio}>{item.bio}</Text> : null}
                  <Text style={styles.stats}>
                    ★ {item.rating.toFixed(1)} · {item.reviewCount} reviews · {item.listings} properties · {item.followers} followers
                  </Text>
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
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  searchWrap: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  searchInput: {
    minHeight: 48,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: 'rgba(8,127,91,0.16)',
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.92)',
    color: '#173222',
  },
  list: { paddingHorizontal: 16, paddingBottom: 36, gap: 12 },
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
  badge: { alignSelf: 'flex-start', color: '#087f5b', fontSize: 12, fontWeight: '800' },
  meta: { color: '#61736c', fontSize: 12 },
  bio: { color: '#53665b', fontSize: 13, lineHeight: 18 },
  stats: { color: '#785608', fontSize: 11, fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  bodyText: { color: '#53665b', textAlign: 'center' },
  emptyTitle: { color: '#173222', fontSize: 18, fontWeight: '800' },
  error: { color: '#8a2d20', textAlign: 'center' },
  retryButton: { marginTop: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, backgroundColor: '#087f5b' },
  retryText: { color: '#fff', fontWeight: '700' },
});
