import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Link, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import { getPublicOrganization, type PublicOrganization } from '@/constants/marketplaceApi';

function priceFor(property: PublicOrganization['properties'][number]) {
  const amount = property.salePrice ?? property.nightlyPrice ?? property.monthlyPrice ?? property.yearlyPrice;
  const interval = property.salePrice !== null
    ? 'sale'
    : property.nightlyPrice !== null
      ? 'night'
      : property.monthlyPrice !== null
        ? 'month'
        : property.yearlyPrice !== null ? 'year' : '';
  return amount === null ? 'Contact the property manager' : `${property.currency} ${amount.toLocaleString()} / ${interval}`;
}

export default function OrganizationScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const businessId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const [organization, setOrganization] = useState<PublicOrganization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!businessId) {
      setError('This organization link is invalid.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setOrganization(await getPublicOrganization(businessId));
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Organization details could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useFocusEffect(useCallback(() => {
    void refresh();
    return undefined;
  }, [refresh]));

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: organization?.legalName || 'Organization', headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading organization…</Text></View>
      ) : error || !organization ? (
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Organization unavailable</Text>
          <Text accessibilityRole="alert" style={styles.bodyText}>{error || 'This profile is not public.'}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>PUBLIC ORGANIZATION PROFILE</Text>
            <Text accessibilityRole="header" style={styles.title}>{organization.legalName}</Text>
            <Text style={styles.bodyText}>
              {[organization.owner.firstName, organization.owner.lastName].filter(Boolean).join(' ')
                ? `Owned by ${[organization.owner.firstName, organization.owner.lastName].filter(Boolean).join(' ')}`
                : 'Verified property organization'}
              {organization.countryCode ? ` · ${organization.countryCode}` : ''}
            </Text>
            {organization.publicDescription ? <Text style={styles.description}>{organization.publicDescription}</Text> : null}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Properties</Text>
            {organization.properties.length ? organization.properties.map((property) => (
              <Link key={property.id} href={{ pathname: '/listing', params: { id: String(property.id) } }} asChild>
                <Pressable accessibilityRole="link" style={styles.card}>
                  <Text style={styles.propertyTitle}>{property.title}</Text>
                  <Text style={styles.meta}>{property.propertyType.replace(/_/g, ' ')} · {property.city || 'Location unavailable'}</Text>
                  <Text style={styles.price}>{priceFor(property)}</Text>
                  <Text style={styles.meta}>
                    {property.transactionType.replace(/_/g, ' ')} · {property.bookingMode === 'instant' ? 'Instant booking' : 'Request booking'}
                  </Text>
                </Pressable>
              </Link>
            )) : <Text style={styles.meta}>No published properties are linked to this organization yet.</Text>}
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Organization agents</Text>
            {organization.agents.length ? organization.agents.map((agent) => (
              <Link key={agent.id} href={{ pathname: '/agent-profile', params: { id: String(agent.id) } }} asChild>
                <Pressable accessibilityRole="link" style={styles.agentCard}>
                  <Text style={styles.propertyTitle}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Makazi Go agent'}</Text>
                  <Text style={styles.meta}>{agent.city || 'Property management team'}</Text>
                </Pressable>
              </Link>
            )) : <Text style={styles.meta}>No agents are currently listed for this organization.</Text>}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 20 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  hero: { padding: 20, borderRadius: 18, backgroundColor: '#eaf3ed', gap: 9 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#16352b', fontSize: 26, fontWeight: '800' },
  section: { gap: 10 },
  sectionTitle: { color: '#16352b', fontSize: 19, fontWeight: '800' },
  card: { padding: 16, borderWidth: 1, borderColor: '#dce8df', borderRadius: 14, backgroundColor: '#fff', gap: 7 },
  agentCard: { padding: 14, borderWidth: 1, borderColor: '#dce8df', borderRadius: 12, backgroundColor: '#fff', gap: 4 },
  propertyTitle: { color: '#19392d', fontSize: 16, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  description: { color: '#314b3d', fontSize: 15, lineHeight: 23 },
  meta: { color: '#68796f', fontSize: 13, lineHeight: 19 },
  price: { color: '#087f5b', fontSize: 14, fontWeight: '800' },
});
