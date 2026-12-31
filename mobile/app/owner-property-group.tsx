import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput } from 'react-native';
import { Link, Stack, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { createOwnerPropertyGroup, getOwnerOrganizations, type OwnerManagedOrganization } from '@/constants/marketplaceApi';
import { listingCategories, type ListingCategory } from '@/constants/listingCategories';

export default function OwnerPropertyGroupScreen() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [organizations, setOrganizations] = useState<OwnerManagedOrganization[]>([]);
  const [name, setName] = useState('');
  const [propertyType, setPropertyType] = useState<ListingCategory>('house');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('');
  const [region, setRegion] = useState('');
  const [businessId, setBusinessId] = useState<number | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getOwnerOrganizations()
      .then((result) => { if (active) setOrganizations(result.organizations); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Organizations could not be loaded.');
      });
    return () => { active = false; };
  }, []);

  const submit = async () => {
    if (!name.trim()) {
      setError('Enter the public property name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const group = await createOwnerPropertyGroup({ name, propertyType, description, city, region, businessId });
      router.replace(`/agent-listing?propertyGroupId=${group.id}&category=${encodeURIComponent(propertyType)}${businessId ? `&businessId=${businessId}` : ''}` as Href);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The property group could not be created.');
      setSaving(false);
    }
  };

  if (loading || !user?.roles.includes('property_owner')) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Create a named property' }} />
        <View style={styles.centered}>
          {loading ? <ActivityIndicator color="#087f5b" /> : <Text style={styles.bodyText}>Property-owner access is required.</Text>}
          {!loading ? <Link href={'/owner-workspace' as Href} asChild><Pressable style={styles.primary}><Text style={styles.primaryText}>Back to owner workspace</Text></Pressable></Link> : null}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Create a named property' }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>PROPERTY OWNER</Text>
        <Text accessibilityRole="header" style={styles.title}>Create a named property</Text>
        <Text style={styles.bodyText}>Give a property or complex one public name, then add separately bookable or purchasable units beneath it.</Text>

        <Text style={styles.label}>Public property name</Text>
        <TextInput value={name} onChangeText={setName} placeholder="e.g. Palm Court" style={styles.input} maxLength={180} />
        <Text style={styles.label}>Category</Text>
        <View style={styles.choices}>
          {listingCategories.map((item) => (
            <Pressable
              key={item.value}
              accessibilityRole="button"
              accessibilityState={{ selected: propertyType === item.value }}
              onPress={() => setPropertyType(item.value)}
              style={[styles.choice, propertyType === item.value && styles.choiceSelected]}>
              <Text style={[styles.choiceText, propertyType === item.value && styles.choiceTextSelected]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.label}>Description</Text>
        <TextInput value={description} onChangeText={setDescription} placeholder="A short overview of this property" multiline style={[styles.input, styles.multiline]} maxLength={5000} />
        <Text style={styles.label}>City</Text>
        <TextInput value={city} onChangeText={setCity} placeholder="City" style={styles.input} maxLength={100} />
        <Text style={styles.label}>Region</Text>
        <TextInput value={region} onChangeText={setRegion} placeholder="Region (optional)" style={styles.input} maxLength={100} />
        <Text style={styles.label}>Organization (optional)</Text>
        <View style={styles.choices}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: businessId === undefined }}
            onPress={() => setBusinessId(undefined)}
            style={[styles.choice, businessId === undefined && styles.choiceSelected]}>
            <Text style={[styles.choiceText, businessId === undefined && styles.choiceTextSelected]}>Personal</Text>
          </Pressable>
          {organizations.map((organization) => (
            <Pressable
              key={organization.id}
              accessibilityRole="button"
              accessibilityState={{ selected: businessId === organization.id }}
              onPress={() => setBusinessId(organization.id)}
              style={[styles.choice, businessId === organization.id && styles.choiceSelected]}>
              <Text style={[styles.choiceText, businessId === organization.id && styles.choiceTextSelected]}>{organization.legalName}</Text>
            </Pressable>
          ))}
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit()} style={[styles.primary, saving && styles.disabled]}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Create group and add first unit</Text>}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f6f2' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: '#102d23', fontSize: 28, fontWeight: '800' },
  bodyText: { color: '#52665c', fontSize: 14, lineHeight: 21 },
  label: { color: '#174b38', fontSize: 13, fontWeight: '800', marginTop: 4 },
  input: { backgroundColor: '#fff', borderColor: '#cbd8d0', borderWidth: 1, borderRadius: 12, padding: 13, color: '#102d23', fontSize: 15 },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { backgroundColor: '#fff', borderColor: '#cbd8d0', borderWidth: 1, borderRadius: 20, paddingVertical: 9, paddingHorizontal: 13 },
  choiceSelected: { backgroundColor: '#087f5b', borderColor: '#087f5b' },
  choiceText: { color: '#174b38', fontWeight: '700' },
  choiceTextSelected: { color: '#fff' },
  primary: { backgroundColor: '#087f5b', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  error: { color: '#b42318', backgroundColor: '#fff2f0', borderRadius: 10, padding: 12 },
  disabled: { opacity: 0.6 },
});
