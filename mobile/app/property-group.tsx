import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Link, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import { getPropertyGroupDetails, resolveMediaUrl, type PropertyGroupDetails } from '@/constants/marketplaceApi';

function price(unit: PropertyGroupDetails['units'][number]): string {
  const amount = unit.salePrice ?? unit.nightlyPrice ?? unit.monthlyPrice ?? unit.yearlyPrice;
  if (amount === null) return 'Contact owner for price';
  const period = unit.salePrice !== null ? ' total' : unit.nightlyPrice !== null ? ' / night' : unit.monthlyPrice !== null ? ' / month' : ' / year';
  return `${unit.currency || 'TZS'} ${new Intl.NumberFormat().format(amount)}${period}`;
}

export default function PropertyGroupScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const id = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const [result, setResult] = useState<PropertyGroupDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setError('This property link is invalid.');
      setLoading(false);
      return;
    }
    let active = true;
    void getPropertyGroupDetails(id)
      .then((response) => { if (active) setResult(response); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Property details could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: result?.group.name || 'Property details', headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading property units…</Text></View>
      ) : error || !result ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.error}>{error || 'Property group is unavailable.'}</Text>
          <Link href={'/(tabs)/listings' as Href} asChild><Pressable style={styles.primary}><Text style={styles.primaryText}>Browse properties</Text></Pressable></Link>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.eyebrow}>{result.group.propertyType} · {result.group.unitCount} properties</Text>
          <Text accessibilityRole="header" style={styles.title}>{result.group.name}</Text>
          <Text style={styles.location}>{[result.group.city, result.group.region].filter(Boolean).join(', ')}</Text>
          <Text style={styles.bodyText}>{result.group.description || 'Choose a property below to view its full details and available booking or purchase actions.'}</Text>
          <Text style={styles.owner}>Owned by {result.group.ownerName}</Text>
          {result.units.map((unit) => (
            <Link key={unit.id} href={{ pathname: '/listing', params: { id: String(unit.id) } }} asChild>
              <Pressable accessibilityRole="link" style={styles.unitCard}>
                {unit.coverUrl ? (
                  <Image source={{ uri: resolveMediaUrl(unit.coverUrl, 800) ?? undefined }} style={styles.image} />
                ) : <View style={[styles.image, styles.imageFallback]}><Text style={styles.owner}>Makazi Go</Text></View>}
                <View style={styles.unitCopy}>
                  <Text style={styles.unitTitle}>{unit.title}</Text>
                  <Text style={styles.location}>{[unit.neighborhood, unit.city].filter(Boolean).join(', ')}</Text>
                  <Text style={styles.price}>{price(unit)}</Text>
                  <Text style={styles.bodyText}>
                    {[unit.bedrooms ? `${unit.bedrooms} bedrooms` : null, unit.bathrooms ? `${unit.bathrooms} bathrooms` : null, unit.maxGuests ? `Up to ${unit.maxGuests} guests` : null].filter(Boolean).join(' · ') || 'View property details'}
                  </Text>
                  <Text style={styles.open}>View details and booking options →</Text>
                </View>
              </Pressable>
            </Link>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f6f2' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 12 },
  centered: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase' },
  title: { color: '#102d23', fontSize: 28, fontWeight: '800' },
  location: { color: '#64766c', fontSize: 13 },
  bodyText: { color: '#52665c', fontSize: 14, lineHeight: 20 },
  owner: { color: '#087f5b', fontSize: 13, fontWeight: '700' },
  unitCard: { backgroundColor: 'rgba(255,255,255,0.86)', borderColor: 'rgba(20,60,44,0.12)', borderWidth: 1, borderRadius: 18, overflow: 'hidden', marginTop: 4 },
  image: { width: '100%', height: 205, backgroundColor: '#e5eee8' },
  imageFallback: { alignItems: 'center', justifyContent: 'center' },
  unitCopy: { padding: 15, gap: 7 },
  unitTitle: { color: '#102d23', fontSize: 19, fontWeight: '800' },
  price: { color: '#087f5b', fontSize: 16, fontWeight: '800' },
  open: { color: '#174b38', fontSize: 13, fontWeight: '800', marginTop: 4 },
  primary: { backgroundColor: '#087f5b', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16 },
  primaryText: { color: '#fff', fontWeight: '800' },
  error: { color: '#b42318', textAlign: 'center' },
});
