import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  resolveMediaUrl,
  searchMarketplace,
  type AgentDirectoryItem,
  type ListingSummary,
  type MarketplaceSearchType,
} from '@/constants/marketplaceApi';

type SearchType = MarketplaceSearchType;

const searchOptions: { label: string; value: SearchType }[] = [
  { label: 'Properties', value: 'estate' },
  { label: 'Locations', value: 'location' },
  { label: 'Amenities', value: 'amenity' },
  { label: 'Agents', value: 'agent' },
];

const searchPlaceholders: Record<SearchType, string> = {
  estate: 'Property, category, city, or area',
  location: 'City, district, ward, or neighborhood',
  amenity: 'Wi-Fi, parking, pool, or other amenity',
  agent: 'Agent name, agency, or service',
};

export default function SearchTabScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const [query, setQuery] = useState('');
  const [type, setType] = useState<SearchType>('estate');
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const cleanQuery = query.trim();
    let active = true;
    if (cleanQuery.length < 2) {
      setListings([]);
      setAgents([]);
      setLoading(false);
      setError(null);
      return () => { active = false; };
    }

    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      void searchMarketplace(cleanQuery, type)
        .then((results) => {
          if (!active) return;
          setListings(results.listings);
          setAgents(results.agents);
        })
        .catch((requestError: unknown) => {
          if (!active) return;
          setError(requestError instanceof Error ? requestError.message : 'Search could not be completed.');
          setListings([]);
          setAgents([]);
        })
        .finally(() => { if (active) setLoading(false); });
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, type]);

  const chooseType = (nextType: SearchType) => {
    setType(nextType);
    setListings([]);
    setAgents([]);
  };

  return (
    <SafeAreaView edges={['top']} style={StyleSheet.flatten([styles.safeArea, { backgroundColor: 'transparent' }])}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={[styles.eyebrow, { color: theme.tint }]}>MAKAZI GO SEARCH</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Find properties, places, amenities, and agents</Text>
        <Text style={[styles.description, { color: theme.textMuted }]}>
          Search the same live marketplace used by the web app.
        </Text>

        <TextInput
          accessibilityLabel={`Search ${searchOptions.find((option) => option.value === type)?.label.toLowerCase() || 'marketplace'}`}
          autoCapitalize="none"
          onChangeText={setQuery}
          placeholder={searchPlaceholders[type]}
          placeholderTextColor={theme.textMuted}
          returnKeyType="search"
          style={[styles.searchInput, {
            backgroundColor: theme.surfaceStrong,
            borderColor: theme.surfaceBorder,
            color: theme.text,
          }]}
          value={query}
        />

        <ScrollView horizontal contentContainerStyle={styles.typeRow} showsHorizontalScrollIndicator={false}>
          {searchOptions.map((option) => (
            <TypeButton
              key={option.value}
              label={option.label}
              selected={type === option.value}
              theme={theme}
              onPress={() => chooseType(option.value)}
            />
          ))}
        </ScrollView>

        {loading ? (
          <View style={styles.status}>
            <ActivityIndicator color={theme.tint} />
            <Text style={[styles.statusText, { color: theme.textMuted }]}>Searching the marketplace…</Text>
          </View>
        ) : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {!loading && !error && query.trim().length < 2 ? (
          <View style={[styles.empty, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Start searching</Text>
            <Text style={[styles.statusText, { color: theme.textMuted }]}>Enter at least two characters to search {searchOptions.find((option) => option.value === type)?.label.toLowerCase()}.</Text>
          </View>
        ) : null}
        {!loading && !error && query.trim().length >= 2 && listings.length === 0 && agents.length === 0 ? (
          <View style={[styles.empty, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>No matches yet</Text>
            <Text style={[styles.statusText, { color: theme.textMuted }]}>Try another search term or category.</Text>
          </View>
        ) : null}

        {listings.map((listing) => {
          const image = resolveMediaUrl(listing.coverUrl, 480);
          const price = listing.salePrice ?? listing.nightlyPrice ?? listing.monthlyPrice ?? listing.yearlyPrice;
          const period = listing.salePrice !== null ? 'for sale'
            : listing.nightlyPrice !== null ? '/ night'
              : listing.monthlyPrice !== null ? '/ month'
                : listing.yearlyPrice !== null ? '/ year' : '';
          return (
            <Pressable
              accessibilityRole="button"
              key={listing.id}
              onPress={() => router.push({ pathname: '/listing', params: { id: String(listing.id) } })}
              style={({ pressed }) => [styles.resultCard, {
                backgroundColor: theme.surfaceStrong,
                borderColor: theme.surfaceBorder,
              }, pressed && styles.pressed]}>
              {image ? (
                <Image accessibilityLabel={listing.title} source={{ uri: image }} style={styles.listingImage} />
              ) : (
                <View style={[styles.listingImage, styles.imageFallback]}>
                  <Text style={styles.fallbackText}>MG</Text>
                </View>
              )}
              <View style={styles.resultCopy}>
                <Text style={[styles.resultEyebrow, { color: theme.tint }]}>{listing.propertyType || 'Property'}</Text>
                <Text numberOfLines={2} style={[styles.resultTitle, { color: theme.text }]}>{listing.title}</Text>
                <Text numberOfLines={1} style={[styles.resultMeta, { color: theme.textMuted }]}>
                  {[listing.neighborhood, listing.city].filter(Boolean).join(' · ') || 'Location not listed'}
                </Text>
                <Text style={[styles.price, { color: theme.text }]}>
                  {price !== null && price !== undefined
                    ? `${listing.currency || 'TZS'} ${price.toLocaleString()} ${period}`
                    : 'Contact agent for pricing'}
                </Text>
              </View>
            </Pressable>
          );
        })}

        {agents.map((agent) => {
          const image = resolveMediaUrl(agent.profileImageUrl, 160);
          const name = [agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Makazi Go agent';
          return (
            <Pressable
              accessibilityRole="button"
              key={agent.id}
              onPress={() => router.push({ pathname: '/agent-profile', params: { id: String(agent.id) } })}
              style={({ pressed }) => [styles.agentCard, {
                backgroundColor: theme.surface,
                borderColor: theme.surfaceBorder,
              }, pressed && styles.pressed]}>
              {image ? (
                <Image accessibilityLabel={`${name} profile photo`} source={{ uri: image }} style={styles.agentImage} />
              ) : (
                <View style={styles.agentFallback}>
                  <Text style={styles.fallbackText}>{name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</Text>
                </View>
              )}
              <View style={styles.resultCopy}>
                <Text style={[styles.resultEyebrow, { color: theme.tint }]}>Agent</Text>
                <Text style={[styles.resultTitle, { color: theme.text }]}>{name}</Text>
                <Text numberOfLines={2} style={[styles.resultMeta, { color: theme.textMuted }]}>
                  {[agent.city, agent.bio || agent.badgeLabel || 'Makazi Go property professional'].filter(Boolean).join(' · ')}
                </Text>
                {agent.agencyName ? <Text style={[styles.resultMeta, { color: theme.textMuted }]}>{agent.agencyName}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function TypeButton({
  label,
  selected,
  theme,
  onPress,
}: {
  label: string;
  selected: boolean;
  theme: typeof Colors.light;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.typeButton, {
        backgroundColor: selected ? theme.tintSoft : theme.surface,
        borderColor: selected ? theme.tint : theme.surfaceBorder,
      }]}>
      <Text style={[styles.typeText, { color: selected ? theme.tint : theme.textMuted }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f1f6f2' },
  content: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 24, paddingBottom: 36 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 7, color: '#173222', fontSize: 27, lineHeight: 33, fontWeight: '800' },
  description: { marginTop: 7, color: '#52655a', fontSize: 14, lineHeight: 20 },
  searchInput: { minHeight: 50, marginTop: 18, paddingHorizontal: 15, borderWidth: 1, borderColor: '#d8e6dc', borderRadius: 16, color: '#173222', backgroundColor: '#fff', fontSize: 14 },
  typeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12, marginBottom: 8 },
  typeButton: { alignSelf: 'flex-start', flexGrow: 0, flexShrink: 0, minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: '#c7d8cd', borderRadius: 999, backgroundColor: '#fff' },
  typeButtonSelected: { borderColor: '#087f5b', backgroundColor: '#087f5b' },
  typeText: { color: '#365347', fontSize: 13, fontWeight: '700' },
  typeTextSelected: { color: '#fff' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 18 },
  statusText: { color: '#63756b', fontSize: 13, lineHeight: 19 },
  error: { marginTop: 14, color: '#a12622', fontSize: 13, lineHeight: 19 },
  empty: { alignItems: 'center', marginTop: 30, padding: 22, borderWidth: 1, borderColor: '#dce8df', borderRadius: 18, backgroundColor: '#fff' },
  emptyTitle: { marginBottom: 5, color: '#173222', fontSize: 16, fontWeight: '800' },
  resultCard: { flexDirection: 'row', gap: 12, marginTop: 12, padding: 10, borderWidth: 1, borderColor: '#dce8df', borderRadius: 17, backgroundColor: '#fff' },
  agentCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 14, borderWidth: 1, borderColor: '#dce8df', borderRadius: 17, backgroundColor: '#fff' },
  listingImage: { width: 104, height: 110, borderRadius: 12, backgroundColor: '#e5eee8' },
  imageFallback: { alignItems: 'center', justifyContent: 'center' },
  agentImage: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#e5eee8' },
  agentFallback: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: '#e5eee8' },
  fallbackText: { color: '#087f5b', fontSize: 15, fontWeight: '800' },
  resultCopy: { flex: 1, justifyContent: 'center' },
  resultEyebrow: { color: '#087f5b', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  resultTitle: { marginTop: 3, color: '#173222', fontSize: 15, lineHeight: 20, fontWeight: '800' },
  resultMeta: { marginTop: 4, color: '#66766e', fontSize: 12, lineHeight: 17 },
  price: { marginTop: 6, color: '#173222', fontSize: 12, fontWeight: '800' },
  pressed: { opacity: 0.82 },
});
