import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Link, Stack, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import {
  getTenantProfile,
  resolveMediaUrl,
  updateTenantProfile,
  uploadTenantProfilePhoto,
  getTenantSubscriptions,
  type TenantProfile,
  type TenantProfileInput,
  type TenantWishlistItem,
  type AgentSubscription,
} from '@/constants/marketplaceApi';

const supportedPhotoTypes: Record<string, string> = {
  'image/avif': 'avif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export default function TenantProfileScreen() {
  const { user, loading: sessionLoading, refresh } = useAuth();
  const [profile, setProfile] = useState<TenantProfile | null>(null);
  const [currentPlan, setCurrentPlan] = useState<AgentSubscription | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [failedFollowingAvatars, setFailedFollowingAvatars] = useState<Record<number, boolean>>({});
  const [failedWishlistImages, setFailedWishlistImages] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const isTenant = Boolean(user?.roles.includes('tenant'));

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile?.avatarUrl]);

  const loadProfile = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const result = await getTenantProfile();
      setProfile(result);
      setFirstName(result.firstName);
      setLastName(result.lastName);
      setPhone(result.phone ?? '');
      setCity(result.city ?? '');
      setBio(result.bio ?? '');
      try {
        const subscriptions = await getTenantSubscriptions();
        setCurrentPlan(subscriptions.find((subscription) => subscription.status === 'active') ?? null);
        setPlanError(null);
      } catch (subscriptionError: unknown) {
        setPlanError(subscriptionError instanceof Error ? subscriptionError.message : 'Your current plan could not be loaded.');
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Your profile could not be loaded.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (sessionLoading) return;
    if (!isTenant) {
      setLoading(false);
      setError(null);
      return;
    }
    void loadProfile();
  }, [isTenant, loadProfile, retryKey, sessionLoading, user?.id]));

  const refreshProfile = async () => {
    setRefreshing(true);
    try {
      await loadProfile(true);
    } finally {
      setRefreshing(false);
    }
  };

  const choosePhoto = async () => {
    setPhotoError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPhotoError('Allow photo library access to choose a profile photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) {
        setPhotoError('No photo was selected.');
        return;
      }
      if (asset.fileSize !== undefined && asset.fileSize > 20 * 1024 * 1024) {
        setPhotoError('Choose an image smaller than 20 MB.');
        return;
      }
      if (asset.mimeType && !supportedPhotoTypes[asset.mimeType]) {
        setPhotoError('Choose a JPG, PNG, WebP, or AVIF image.');
        return;
      }
      setSelectedPhoto(asset);
      setAvatarFailed(false);
    } catch (requestError: unknown) {
      setPhotoError(requestError instanceof Error ? requestError.message : 'The photo picker could not be opened.');
    }
  };

  const saveProfile = async () => {
    if (saving || !profile) return;
    setSaving(true);
    setError(null);
    setProfileMessage(null);
    try {
      let avatarUrl = profile.avatarUrl;
      if (selectedPhoto) {
        setUploading(true);
        const mimeType = selectedPhoto.mimeType || 'image/jpeg';
        const extension = selectedPhoto.fileName?.split('.').pop()
          || supportedPhotoTypes[mimeType]
          || 'jpg';
        const filename = selectedPhoto.fileName || `profile.${extension}`;
        avatarUrl = await uploadTenantProfilePhoto(new File(selectedPhoto.uri), filename);
        setProfile((current) => current ? { ...current, avatarUrl } : current);
        setSelectedPhoto(null);
        setAvatarFailed(false);
      }
      const input: TenantProfileInput = { firstName, lastName, phone, city, bio };
      const updated = await updateTenantProfile(input);
      setProfile((current) => current ? { ...current, ...updated, avatarUrl } : current);
      setFirstName(updated.firstName);
      setLastName(updated.lastName);
      setPhone(updated.phone ?? '');
      setCity(updated.city ?? '');
      setBio(updated.bio ?? '');
      setProfileMessage('Profile updated.');
      setEditorOpen(false);
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Your profile could not be saved.');
    } finally {
      setUploading(false);
      setSaving(false);
    }
  };

  const openEditor = () => {
    if (!profile) return;
    setFirstName(profile.firstName);
    setLastName(profile.lastName);
    setPhone(profile.phone ?? '');
    setCity(profile.city ?? '');
    setBio(profile.bio ?? '');
    setSelectedPhoto(null);
    setError(null);
    setPhotoError(null);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    setSelectedPhoto(null);
    setPhotoError(null);
    setError(null);
    setEditorOpen(false);
  };

  const avatarUri = selectedPhoto?.uri
    ?? (avatarFailed ? null : resolveMediaUrl(profile?.avatarUrl ?? null, 320));
  const initials = [profile?.firstName, profile?.lastName]
    .map((name) => name?.trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase() || 'MG';
  const profileName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || 'Your profile';

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Your profile', headerShown: true }} />
      <StatusBar style="dark" />
      {sessionLoading || loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading your profile…</Text>
        </View>
      ) : !user || !isTenant ? (
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Tenant profile</Text>
          <Text style={styles.bodyText}>Sign in with a tenant account to manage this profile.</Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Open account</Text>
            </Pressable>
          </Link>
        </View>
      ) : error && !profile ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : profile ? (
        <>
          <ScrollView
            contentContainerStyle={styles.content}
            refreshControl={<RefreshControl onRefresh={() => void refreshProfile()} refreshing={refreshing} tintColor="#087f5b" />}
            keyboardShouldPersistTaps="handled">
            <View style={styles.pageTop}>
              <Link href="/" asChild>
                <Pressable accessibilityRole="link" style={styles.backButton}>
                  <Text style={styles.backButtonText}>← Explore Makazi Go</Text>
                </Pressable>
              </Link>
              <Text style={styles.privateEyebrow}>Your private Makazi Go profile</Text>
            </View>

            <View style={styles.profileCard}>
              {avatarUri ? (
                <Image
                  accessibilityLabel="Profile photo"
                  onError={() => setAvatarFailed(true)}
                  source={{ uri: avatarUri }}
                  style={styles.avatar}
                />
              ) : (
                <View accessibilityLabel="Profile photo placeholder" style={styles.avatarFallback}>
                  <Text style={styles.avatarInitials}>{initials}</Text>
                </View>
              )}
              <Text style={styles.profileEyebrow}>Tenant profile</Text>
              <Text accessibilityRole="header" style={styles.title}>{profileName}</Text>
              <Text style={styles.bioText}>
                {profile.bio || 'Your saved homes and trusted agents, all in one place.'}
              </Text>
              <View style={styles.statsRow}>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{profile.wishlist.length}</Text>
                  <Text style={styles.statLabel}>saved homes</Text>
                </View>
                <View style={styles.stat}>
                  <Text style={styles.statValue}>{profile.following.length}</Text>
                  <Text style={styles.statLabel}>following</Text>
                </View>
              </View>
              <Text style={styles.email}>{profile.email}</Text>
              {profileMessage ? <Text accessibilityRole="status" style={styles.success}>{profileMessage}</Text> : null}
              <View style={styles.heroActions}>
                <Pressable accessibilityRole="button" onPress={openEditor} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Edit profile  →</Text>
                </Pressable>
                <Link href="/bookings" asChild>
                  <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>My bookings</Text>
                  </Pressable>
                </Link>
              </View>
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Current plan</Text>
                <Text style={styles.sectionSubtitle}>Membership &amp; billing</Text>
              </View>
              {currentPlan ? (
                <>
                  <Text style={styles.currentPlanName}>{currentPlan.planName}</Text>
                  <Text style={styles.currentPlanMeta}>
                    {currentPlan.status.replace(/_/g, ' ')} · {currentPlan.currency} {currentPlan.amount.toLocaleString()}
                    {currentPlan.expiresAt ? ` · renew by ${currentPlan.expiresAt.slice(0, 10)}` : ''}
                  </Text>
                </>
              ) : (
                <Text style={styles.emptyCopy}>{planError || 'Your Freemium plan and available upgrades will appear here.'}</Text>
              )}
              <Link href={'/tenant-subscriptions' as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.planButton}>
                  <Text style={styles.planButtonText}>View details or change plan</Text>
                </Pressable>
              </Link>
            </View>

            {error ? (
              <View accessibilityRole="alert" style={styles.errorCard}>
                <Text style={styles.error}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Following</Text>
                <Text style={styles.sectionSubtitle}>Agents you trust</Text>
              </View>
              {profile.following.length ? profile.following.map((agent) => {
                const agentPhotoUrl = resolveMediaUrl(agent.profileImageUrl, 120);
                return (
                  <Link key={agent.id} href={{ pathname: '/agent-profile', params: { id: String(agent.id) } }} asChild>
                    <Pressable accessibilityRole="link" style={styles.followedAgent}>
                      {agentPhotoUrl && !failedFollowingAvatars[agent.id] ? (
                        <Image
                          accessibilityLabel={`${agent.firstName} ${agent.lastName} profile photo`}
                          onError={() => setFailedFollowingAvatars((current) => ({ ...current, [agent.id]: true }))}
                          source={{ uri: agentPhotoUrl }}
                          style={styles.smallAvatar}
                        />
                      ) : (
                        <View style={styles.smallAvatarFallback}>
                          <Text style={styles.smallAvatarInitials}>
                            {[agent.firstName, agent.lastName].map((name) => name.charAt(0)).join('').toUpperCase() || 'A'}
                          </Text>
                        </View>
                      )}
                      <View style={styles.agentCopy}>
                        <Text style={styles.agentName}>
                          {[agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Makazi Go agent'}
                        </Text>
                        <Text style={styles.agentMeta}>
                          {agent.followers} followers{agent.badgeLabel ? ` · ${agent.badgeLabel}` : ''}
                        </Text>
                        {agent.bio ? <Text numberOfLines={2} style={styles.agentBio}>{agent.bio}</Text> : null}
                      </View>
                      <Text style={styles.chevron}>›</Text>
                    </Pressable>
                  </Link>
                );
              }) : (
                <Text style={styles.emptyCopy}>You are not following any agents yet. Explore an agent profile to follow them.</Text>
              )}
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Wishlist</Text>
                <Text style={styles.sectionSubtitle}>Homes you saved</Text>
              </View>
              {profile.wishlist.length ? profile.wishlist.map((home) => (
                <WishlistRow
                  key={home.id}
                  failed={Boolean(failedWishlistImages[home.id])}
                  home={home}
                  onImageError={() => setFailedWishlistImages((current) => ({ ...current, [home.id]: true }))}
                />
              )) : (
                <Text style={styles.emptyCopy}>Your wishlist is empty. Save a home while exploring to see it here.</Text>
              )}
            </View>
          </ScrollView>

          <Modal animationType="slide" onRequestClose={closeEditor} presentationStyle="pageSheet" visible={editorOpen}>
            <SafeAreaView edges={['top', 'bottom']} style={styles.editorSafeArea}>
              <ScrollView contentContainerStyle={styles.editorContent} keyboardShouldPersistTaps="handled">
                <View style={styles.editorHeader}>
                  <View>
                    <Text style={styles.profileEyebrow}>Tenant profile</Text>
                    <Text accessibilityRole="header" style={styles.editorTitle}>Edit your profile</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="Close profile editor" onPress={closeEditor} style={styles.closeButton}>
                    <Text style={styles.closeButtonText}>×</Text>
                  </Pressable>
                </View>
                <View style={styles.photoEditor}>
                  {avatarUri ? (
                    <Image accessibilityLabel="Profile photo preview" source={{ uri: avatarUri }} style={styles.editorAvatar} />
                  ) : (
                    <View style={styles.editorAvatarFallback}>
                      <Text style={styles.avatarInitials}>{initials}</Text>
                    </View>
                  )}
                  <Pressable accessibilityRole="button" disabled={saving} onPress={() => void choosePhoto()} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>{selectedPhoto ? 'Choose a different photo' : 'Choose profile photo'}</Text>
                  </Pressable>
                </View>
                {photoError ? <Text accessibilityRole="alert" style={styles.error}>{photoError}</Text> : null}
                <TextInput accessibilityLabel="First name" autoCapitalize="words" maxLength={80} onChangeText={setFirstName} placeholder="First name" style={styles.input} value={firstName} />
                <TextInput accessibilityLabel="Last name" autoCapitalize="words" maxLength={80} onChangeText={setLastName} placeholder="Last name" style={styles.input} value={lastName} />
                <TextInput accessibilityLabel="Phone number" autoComplete="tel" keyboardType="phone-pad" maxLength={32} onChangeText={setPhone} placeholder="Phone number" style={styles.input} value={phone} />
                <TextInput accessibilityLabel="City or location" autoCapitalize="words" maxLength={100} onChangeText={setCity} placeholder="City or location" style={styles.input} value={city} />
                <TextInput accessibilityLabel="About you" maxLength={5000} multiline onChangeText={setBio} placeholder="About you" style={[styles.input, styles.bioInput]} textAlignVertical="top" value={bio} />
                {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
                <Pressable accessibilityRole="button" disabled={saving} onPress={() => void saveProfile()} style={[styles.primaryButton, styles.saveButton, saving && styles.disabled]}>
                  <Text style={styles.primaryButtonText}>
                    {saving ? (uploading ? 'Uploading and saving…' : 'Saving profile…') : 'Save profile'}
                  </Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={saving} onPress={closeEditor} style={styles.cancelButton}>
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
              </ScrollView>
            </SafeAreaView>
          </Modal>
        </>
      ) : null}
    </SafeAreaView>
  );
}

function WishlistRow({
  failed,
  home,
  onImageError,
}: {
  failed: boolean;
  home: TenantWishlistItem;
  onImageError: () => void;
}) {
  const imageUri = failed ? null : resolveMediaUrl(home.coverUrl, 360);
  const price = home.nightlyPrice ?? home.monthlyPrice;
  const period = home.nightlyPrice !== null ? ' / night' : home.monthlyPrice !== null ? ' / month' : '';
  const priceLabel = price === null
    ? 'Contact agent'
    : `${home.currency || 'TZS'} ${price.toLocaleString()}${period}`;

  return (
    <Link href={{ pathname: '/listing', params: { id: String(home.id) } }} asChild>
      <Pressable accessibilityRole="link" style={styles.wishlistRow}>
        {imageUri ? (
          <Image accessibilityLabel={`${home.title} property`} onError={onImageError} source={{ uri: imageUri }} style={styles.wishlistImage} />
        ) : (
          <View style={[styles.wishlistImage, styles.wishlistPlaceholder]}>
            <Text style={styles.placeholderText}>Makazi Go</Text>
          </View>
        )}
        <View style={styles.wishlistCopy}>
          <Text numberOfLines={1} style={styles.wishlistTitle}>{home.title}</Text>
          <Text numberOfLines={1} style={styles.wishlistMeta}>{home.city || 'Location not listed'}</Text>
          <Text numberOfLines={1} style={styles.wishlistPrice}>{priceLabel}</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 18, paddingBottom: 36, gap: 14 },
  pageTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  backButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  backButtonText: { color: '#173222', fontSize: 13, fontWeight: '700' },
  privateEyebrow: { flexShrink: 1, color: '#53665b', fontSize: 11, fontWeight: '700', textAlign: 'right' },
  profileCard: {
    alignItems: 'center',
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#fff',
    gap: 10,
    shadowColor: '#173222',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  sectionCard: {
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#fff',
    shadowColor: '#173222',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  avatar: { width: 120, height: 120, borderRadius: 60, backgroundColor: '#e8f3ec', borderWidth: 4, borderColor: '#fff' },
  avatarFallback: {
    width: 120,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 60,
    backgroundColor: '#e8f3ec',
    borderWidth: 4,
    borderColor: '#fff',
  },
  avatarInitials: { color: '#087f5b', fontSize: 30, fontWeight: '800' },
  profileEyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 2, color: '#173222', fontSize: 28, lineHeight: 34, fontWeight: '800', textAlign: 'center' },
  sectionTitle: { color: '#173222', fontSize: 20, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  bioText: { maxWidth: 560, color: '#53665b', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  statsRow: { flexDirection: 'row', justifyContent: 'center', gap: 36, marginTop: 6 },
  stat: { alignItems: 'center', minWidth: 90 },
  statValue: { color: '#173222', fontSize: 23, fontWeight: '800' },
  statLabel: { color: '#61736c', fontSize: 12 },
  email: { color: '#61736c', fontSize: 13 },
  heroActions: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  currentPlanName: { color: '#173222', fontSize: 18, fontWeight: '800' },
  currentPlanMeta: { color: '#61736c', fontSize: 13, lineHeight: 20 },
  planButton: { alignSelf: 'flex-start', marginTop: 6, paddingVertical: 10, paddingHorizontal: 15, borderRadius: 999, backgroundColor: '#087f5b' },
  planButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#e5ece7' },
  sectionSubtitle: { color: '#61736c', fontSize: 12, textAlign: 'right' },
  emptyCopy: { paddingVertical: 20, color: '#61736c', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: '#dce8df',
    borderRadius: 11,
    color: '#173222',
    backgroundColor: '#fbfdfb',
    fontSize: 15,
  },
  bioInput: { minHeight: 112 },
  primaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  saveButton: { marginTop: 4 },
  primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  secondaryButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#fff',
  },
  secondaryButtonText: { color: '#173222', fontSize: 14, fontWeight: '700' },
  followedAgent: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#edf1ee' },
  smallAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#e8f3ec' },
  smallAvatarFallback: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: '#e8f3ec',
  },
  smallAvatarInitials: { color: '#087f5b', fontSize: 14, fontWeight: '800' },
  agentCopy: { flex: 1, gap: 3 },
  agentName: { color: '#173222', fontSize: 15, fontWeight: '800' },
  agentMeta: { color: '#53665b', fontSize: 12 },
  agentBio: { color: '#53665b', fontSize: 12, lineHeight: 17 },
  chevron: { color: '#087f5b', fontSize: 24, fontWeight: '700' },
  wishlistRow: { minHeight: 90, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#edf1ee' },
  wishlistImage: { width: 88, height: 72, borderRadius: 12, backgroundColor: '#e8f3ec' },
  wishlistPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  placeholderText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  wishlistCopy: { flex: 1, gap: 4 },
  wishlistTitle: { color: '#173222', fontSize: 14, fontWeight: '800' },
  wishlistMeta: { color: '#61736c', fontSize: 12 },
  wishlistPrice: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  error: { marginTop: 7, color: '#9e2929', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  success: { marginTop: 7, color: '#087f5b', fontSize: 13, lineHeight: 19 },
  errorCard: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#f2b8b5', backgroundColor: '#fff7f6' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  editorSafeArea: { flex: 1, backgroundColor: '#fff' },
  editorContent: { width: '100%', maxWidth: 620, alignSelf: 'center', padding: 22, paddingBottom: 40, gap: 12 },
  editorHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  editorTitle: { marginTop: 4, color: '#173222', fontSize: 24, fontWeight: '800' },
  closeButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#f2f6f3' },
  closeButtonText: { color: '#173222', fontSize: 26, lineHeight: 30 },
  photoEditor: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 4 },
  editorAvatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#e8f3ec' },
  editorAvatarFallback: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, backgroundColor: '#e8f3ec' },
  cancelButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  cancelButtonText: { color: '#53665b', fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
