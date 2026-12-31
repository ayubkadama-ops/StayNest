import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import {
  createAgentPost,
  getAgentPostListings,
  type AgentPostListing,
} from '@/constants/marketplaceApi';

const postTypes = [
  ['new_listing', 'New listing'],
  ['price_drop', 'Price drop'],
  ['fresh_photos', 'Fresh photos'],
  ['now_available', 'Now available'],
] as const;

export default function AgentPostScreen() {
  const router = useRouter();
  const [listings, setListings] = useState<AgentPostListing[]>([]);
  const [listingId, setListingId] = useState<number | null>(null);
  const [postType, setPostType] = useState<typeof postTypes[number][0]>('new_listing');
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getAgentPostListings()
      .then((result) => {
        if (active) {
          setListings(result);
          setListingId(result[0]?.id ?? null);
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Published properties could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const submit = async () => {
    if (!listingId || caption.trim().length === 0) {
      setError('Choose a published property and write a caption.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createAgentPost({
        listingId,
        postType,
        caption: caption.trim(),
        amenityTags: tags.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 12).map((tag) => {
          const [en, sw = ''] = tag.split('|').map((value) => value.trim());
          return { en, sw };
        }),
      });
      router.replace('/(tabs)/agent');
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The showcase post could not be submitted.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Create showcase post', headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading published properties…</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.eyebrow}>AGENT SHOWCASE</Text>
          <Text accessibilityRole="header" style={styles.title}>Share a property update</Text>
          <Text style={styles.bodyText}>Posts are sent to the shared moderation queue before becoming public.</Text>
          {listings.length ? (
            <View style={styles.card}>
              <Text style={styles.label}>Published property</Text>
              {listings.map((listing) => (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: listingId === listing.id }}
                  key={listing.id}
                  onPress={() => setListingId(listing.id)}
                  style={[styles.option, listingId === listing.id && styles.selectedOption]}>
                  <Text style={[styles.optionText, listingId === listing.id && styles.selectedText]}>
                    {listing.title}{listing.city ? ` · ${listing.city}` : ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={styles.card}><Text style={styles.bodyText}>Publish a property before creating a showcase post.</Text></View>
          )}
          <View style={styles.card}>
            <Text style={styles.label}>Post type</Text>
            <View style={styles.options}>
              {postTypes.map(([value, label]) => (
                <Pressable key={value} onPress={() => setPostType(value)} style={[styles.option, postType === value && styles.selectedOption]}>
                  <Text style={[styles.optionText, postType === value && styles.selectedText]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Caption</Text>
            <TextInput
              accessibilityLabel="Post caption"
              maxLength={5000}
              multiline
              onChangeText={setCaption}
              placeholder="Tell people what is new about this property"
              placeholderTextColor="#718176"
              style={[styles.input, styles.multiline]}
              value={caption}
            />
            <Text style={styles.label}>Amenity tags (English | Kiswahili, comma separated)</Text>
            <TextInput
              accessibilityLabel="Amenity tags"
              onChangeText={setTags}
              placeholder="Swimming pool | Bwawa, Parking | Maegesho"
              placeholderTextColor="#718176"
              style={styles.input}
              value={tags}
            />
          </View>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={saving || !listings.length} onPress={() => void submit()} style={[styles.submitButton, (saving || !listings.length) && styles.disabled]}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Submit for moderation</Text>}
          </Pressable>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  content: { padding: 16, paddingTop: 64, paddingBottom: 120, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#102b24', fontSize: 27, lineHeight: 34, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 13, lineHeight: 20 },
  card: { padding: 15, gap: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.82)', borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.9)' },
  label: { color: '#40584e', fontSize: 12, fontWeight: '700' },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  option: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 11, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 11, backgroundColor: '#fff' },
  selectedOption: { borderColor: '#087f5b', backgroundColor: '#e8f3ec' },
  optionText: { color: '#52655a', fontSize: 13 },
  selectedText: { color: '#087f5b', fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 11, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 11, color: '#173222', backgroundColor: '#fff' },
  multiline: { minHeight: 130, paddingTop: 10, textAlignVertical: 'top' },
  error: { padding: 11, borderRadius: 11, color: '#7b261c', backgroundColor: '#fff1ed' },
  submitButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#087f5b' },
  submitText: { color: '#fff', fontWeight: '800' },
  disabled: { opacity: 0.6 },
});
