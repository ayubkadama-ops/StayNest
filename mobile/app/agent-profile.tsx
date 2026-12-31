import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Link, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import VerifiedBadge from '@/components/VerifiedBadge';
import {
  getPublicAgentProfile,
  setAgentFollowed,
  replyToAgentReview,
  reportAgentReview,
  requestAgentListingAccess,
  resolveMediaUrl,
  type PublicAgentProfile,
} from '@/constants/marketplaceApi';

export default function AgentProfileScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { user } = useAuth();
  const [profile, setProfile] = useState<PublicAgentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [updatingFollow, setUpdatingFollow] = useState(false);
  const [requestingListingId, setRequestingListingId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    if (!id) {
      setError('Choose an agent profile to view.');
      setLoading(false);
      return () => { active = false; };
    }
    void getPublicAgentProfile(id)
      .then((result) => { if (active) setProfile(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Agent profile could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, retryKey]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile?.profileImageUrl]);

  const openContact = (url: string) => {
    void Linking.openURL(url).catch((requestError: unknown) => {
      Alert.alert(
        'Could not open contact',
        requestError instanceof Error ? requestError.message : 'Please try again later.',
      );
    });
  };

  const report = (reviewId: number) => {
    Alert.alert('Report this review?', 'Our team will assess the review against marketplace standards.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Report',
        style: 'destructive',
        onPress: () => {
          void reportAgentReview(reviewId).then(
            () => Alert.alert('Report sent', 'Thank you for helping keep reviews trustworthy.'),
            (requestError: unknown) => Alert.alert(
              'Report not sent',
              requestError instanceof Error ? requestError.message : 'Please try again later.',
            ),
          );
        },
      },
    ]);
  };

  const toggleFollow = async () => {
    if (!profile || updatingFollow) return;
    if (!user) {
      Alert.alert('Sign in to follow agents', 'Followed agents can appear in your tenant profile.');
      return;
    }
    setUpdatingFollow(true);
    try {
      const followed = !profile.following;
      await setAgentFollowed(profile.id, followed);
      setProfile((current) => current ? { ...current, following: followed } : current);
    } catch (requestError: unknown) {
      Alert.alert(
        'Could not update follow',
        requestError instanceof Error ? requestError.message : 'Please try again.',
      );
    } finally {
      setUpdatingFollow(false);
    }
  };

  const requestListingAccess = async (listingId: number) => {
    if (!user || !profile || !user.roles.includes('agent')) {
      Alert.alert('Agent account required', 'Sign in with an agent account to request property access.');
      return;
    }
    setRequestingListingId(listingId);
    try {
      await requestAgentListingAccess(listingId);
      Alert.alert('Request sent', 'The owner will be notified and can approve or decline your requested access.');
    } catch (requestError: unknown) {
      Alert.alert('Request not sent', requestError instanceof Error ? requestError.message : 'Please try again later.');
    } finally {
      setRequestingListingId(null);
    }
  };

  const submitReply = async (reviewId: number) => {
    if (!profile) return;
    const reply = (replyDrafts[reviewId] || '').trim();
    if (!reply) return;
    setReplyingTo(reviewId);
    setError(null);
    try {
      await replyToAgentReview(profile.id, reviewId, reply);
      setProfile((current) => current ? {
        ...current,
        reviews: current.reviews.map((review) => review.id === reviewId
          ? { ...review, agentReply: reply }
          : review),
      } : current);
      setReplyDrafts((current) => ({ ...current, [reviewId]: '' }));
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Your response could not be published.');
    } finally {
      setReplyingTo(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: profile?.isOwner ? 'Owner profile' : 'Agent profile', headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading agent profile…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable accessibilityRole="button" onPress={() => setRetryKey((key) => key + 1)} style={styles.button}>
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
        </View>
      ) : profile ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.profileCard}>
            <View style={[styles.storyAvatarRing, profile.isOwner ? styles.ownerStoryAvatarRing : styles.agentStoryAvatarRing]}>
              {profile.profileImageUrl && !avatarFailed ? (
                <Image
                  onError={() => setAvatarFailed(true)}
                  source={{ uri: resolveMediaUrl(profile.profileImageUrl, 320) ?? undefined }}
                  style={styles.avatar}
                />
              ) : (
                <View style={[styles.avatarFallback, profile.isOwner && styles.ownerAvatarFallback]}>
                  <Text style={styles.avatarInitials}>
                    {[profile.firstName, profile.lastName].filter(Boolean).map((part) => part[0]).join('').toUpperCase() || 'MG'}
                  </Text>
                </View>
              )}
            </View>
            <Text accessibilityRole="header" style={styles.name}>
              {[profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Makazi Go professional'}
            </Text>
            <Text style={[styles.roleLabel, profile.isOwner && styles.ownerRoleLabel]}>{profile.isOwner ? 'Property owner' : 'Property professional'}</Text>
            {profile.agencyName ? <Text style={styles.bodyText}>{profile.agencyName}</Text> : null}
            {profile.badgeLabel ? (
              <VerifiedBadge label={profile.badgeLabel} />
            ) : null}
            {profile.agentRating !== null ? (
              <Text style={styles.rating}>★ {profile.agentRating.toFixed(1)} · {profile.agentReviewCount} verified reviews</Text>
            ) : (
              <Text style={styles.bodyText}>No published verified reviews yet.</Text>
            )}
            <View style={styles.profileStats}>
              <Text style={styles.stat}>{profile.listings.length} listings</Text>
              {!profile.isOwner ? <Text style={styles.stat}>{profile.followers} followers</Text> : null}
              {!profile.isOwner ? <Text style={styles.stat}>{profile.followingCount} following</Text> : null}
            </View>
            {profile.city ? <Text style={styles.bodyText}>{profile.city}</Text> : null}
            {profile.bio ? <Text style={styles.bodyText}>{profile.bio}</Text> : null}
            {profile.specializations.length ? (
              <Text style={styles.bodyText}>Specialties: {profile.specializations.join(' · ')}</Text>
            ) : null}
            {profile.serviceAreas.length ? (
              <Text style={styles.bodyText}>Service areas: {profile.serviceAreas.join(' · ')}</Text>
            ) : null}
            {profile.phone || profile.email ? (
              <View style={styles.profileActions}>
                {profile.phone ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openContact(`tel:${profile.phone?.replace(/[^\d+]/g, '')}`)}
                    style={styles.contactButton}>
                    <Text style={styles.contactText}>Call {profile.phone}</Text>
                  </Pressable>
                ) : null}
                {profile.email ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openContact(`mailto:${profile.email}`)}
                    style={styles.contactButton}>
                    <Text style={styles.contactText}>Email {profile.email}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {user?.id === profile.id ? (
              <View style={styles.profileActions}>
                <Link href={'/agent-listing' as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.followButton}>
                    <Text style={styles.followButtonText}>Create listing</Text>
                  </Pressable>
                </Link>
                <Link href={'/agent-profile-edit' as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.messageButton}>
                    <Text style={styles.messageButtonText}>Edit profile</Text>
                  </Pressable>
                </Link>
              </View>
            ) : user?.id !== profile.id ? (
              <View style={styles.profileActions}>
                {!profile.isOwner ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: profile.following, disabled: updatingFollow }}
                    disabled={updatingFollow}
                    onPress={() => void toggleFollow()}
                    style={styles.followButton}>
                    <Text style={styles.followButtonText}>
                      {updatingFollow ? 'Saving…' : profile.following ? 'Following' : 'Follow agent'}
                    </Text>
                  </Pressable>
                ) : null}
                <Link
                  href={{
                    pathname: '/compose-message',
                    params: {
                      id: String(profile.id),
                      name: [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Makazi Go professional',
                    },
                  }}
                  asChild>
                  <Pressable accessibilityRole="button" style={styles.messageButton}>
                    <Text style={styles.messageButtonText}>{profile.isOwner ? 'Message owner' : 'Message agent'}</Text>
                  </Pressable>
                </Link>
              </View>
            ) : null}
          </View>

          {profile.organizations.length ? (
            <View style={styles.organizationSection}>
              <Text style={styles.sectionTitle}>Public organizations</Text>
              {profile.organizations.map((organization) => (
                <View key={organization.id} style={styles.organizationCard}>
                  {organization.profileImageUrl ? (
                    <Image source={{ uri: resolveMediaUrl(organization.profileImageUrl, 120) ?? undefined }} style={styles.organizationImage} />
                  ) : null}
                  <View style={styles.organizationCopy}>
                    <Text style={styles.listingTitle}>{organization.legalName}</Text>
                    {organization.publicDescription ? <Text style={styles.bodyText}>{organization.publicDescription}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>Properties</Text>
          {profile.listings.length ? profile.listings.map((listing) => (
            <View key={listing.id} style={styles.listingWrap}>
            <Link href={{ pathname: '/listing', params: { id: String(listing.id) } }} asChild>
              <Pressable accessibilityRole="link" style={styles.listingCard}>
                {listing.coverUrl ? (
                  <Image source={{ uri: resolveMediaUrl(listing.coverUrl, 480) ?? undefined }} style={styles.listingImage} />
                ) : (
                  <View style={styles.listingImageFallback}>
                    <Text style={styles.listingImageFallbackText}>Makazi Go</Text>
                  </View>
                )}
                <View style={styles.listingDetails}>
                  {listing.isFeatured ? <Text style={styles.featuredLabel}>Featured</Text> : null}
                  <Text style={styles.listingTitle}>{listing.title}</Text>
                  {listing.city ? <Text style={styles.bodyText}>{listing.city}</Text> : null}
                  <Text style={styles.bodyText}>
                    {listing.currency || 'TZS'} {(
                      listing.nightlyPrice ?? listing.monthlyPrice ?? listing.yearlyPrice
                    )?.toLocaleString() || 'Contact for price'}
                  </Text>
                </View>
              </Pressable>
            </Link>
            {profile.isOwner && user?.id !== profile.id && user?.roles.includes('agent') ? (
              <Pressable
                accessibilityRole="button"
                disabled={requestingListingId === listing.id}
                onPress={() => { void requestListingAccess(listing.id); }}
                style={styles.requestButton}>
                <Text style={styles.requestButtonText}>{requestingListingId === listing.id ? 'Sending request…' : 'Request to manage this property'}</Text>
              </Pressable>
            ) : null}
            </View>
          )) : (
            <View style={styles.reviewCard}>
              <Text style={styles.bodyText}>No published properties are available yet.</Text>
            </View>
          )}

          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Text style={styles.sectionTitle}>Guest experiences</Text>
          {profile.reviews.length ? profile.reviews.map((review) => (
            <View key={review.id} style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <Text style={styles.reviewer}>
                  {[review.firstName, review.lastName].filter(Boolean).join(' ') || 'Makazi Go guest'}
                </Text>
                <Text style={styles.rating}>★ {review.rating.toFixed(1)}</Text>
              </View>
              <Text style={styles.verified}>Verified completed stay</Text>
              {review.listingTitle ? <Text style={styles.bodyText}>{review.listingTitle}</Text> : null}
              <Text style={styles.bodyText}>{review.comment}</Text>
              {review.agentReply ? (
                <View style={styles.reply}>
                  <Text style={styles.replyLabel}>Agent response</Text>
                  <Text style={styles.bodyText}>{review.agentReply}</Text>
                </View>
              ) : null}
              {!review.agentReply && user?.id === profile.id ? (
                <View style={styles.replyForm}>
                  <TextInput
                    accessibilityLabel="Agent response"
                    maxLength={2000}
                    multiline
                    onChangeText={(value) => setReplyDrafts((current) => ({ ...current, [review.id]: value }))}
                    placeholder="Write a respectful response"
                    placeholderTextColor="#68796f"
                    style={styles.replyInput}
                    value={replyDrafts[review.id] || ''}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={replyingTo !== null}
                    onPress={() => void submitReply(review.id)}
                    style={[styles.button, replyingTo !== null && styles.disabled]}>
                    <Text style={styles.buttonText}>{replyingTo === review.id ? 'Publishing…' : 'Publish response'}</Text>
                  </Pressable>
                </View>
              ) : null}
              {user ? (
                <Pressable accessibilityRole="button" onPress={() => report(review.id)} style={styles.reportButton}>
                  <Text style={styles.reportText}>Report review</Text>
                </Pressable>
              ) : null}
            </View>
          )) : (
            <View style={styles.reviewCard}>
              <Text style={styles.bodyText}>No published agent reviews are available yet.</Text>
            </View>
          )}
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { padding: 18, paddingBottom: 36, gap: 14 },
  profileCard: { alignItems: 'flex-start', padding: 18, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce8df', gap: 8 },
  profileActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  followButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderWidth: 1, borderColor: '#087f5b', borderRadius: 11, backgroundColor: '#eef7f2' },
  followButtonText: { color: '#087f5b', fontSize: 14, fontWeight: '700' },
  messageButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6, paddingHorizontal: 15, borderRadius: 11, backgroundColor: '#087f5b' },
  messageButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  storyAvatarRing: { width: 88, height: 88, alignItems: 'center', justifyContent: 'center', borderRadius: 44, borderWidth: 3, padding: 3 },
  ownerStoryAvatarRing: { borderColor: '#20c779', shadowColor: '#20c779', shadowOpacity: 0.62, shadowRadius: 11, shadowOffset: { width: 0, height: 0 }, elevation: 7 },
  agentStoryAvatarRing: { borderColor: '#d5a530', shadowColor: '#d5a530', shadowOpacity: 0.4, shadowRadius: 8, shadowOffset: { width: 0, height: 0 }, elevation: 4 },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#e8f3ec' },
  avatarFallback: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, backgroundColor: '#d9eee2' },
  ownerAvatarFallback: { backgroundColor: '#d9f6e5' },
  avatarInitials: { color: '#087f5b', fontSize: 24, fontWeight: '800' },
  name: { color: '#173222', fontSize: 24, fontWeight: '800' },
  roleLabel: { overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, color: '#8a6211', backgroundColor: '#fff5d8', fontSize: 13, fontWeight: '800' },
  ownerRoleLabel: { color: '#087f5b', backgroundColor: '#e0f8e9', borderWidth: 1, borderColor: '#91e5b3' },
  profileStats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  stat: { color: '#53665b', fontSize: 13, fontWeight: '700' },
  contactButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13, borderRadius: 10, backgroundColor: '#eaf3ed' },
  contactText: { color: '#087f5b', fontSize: 13, fontWeight: '700' },
  sectionTitle: { marginTop: 6, color: '#173222', fontSize: 20, fontWeight: '800' },
  reviewCard: { padding: 16, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce8df', gap: 8 },
  organizationSection: { gap: 10 },
  organizationCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce8df' },
  organizationImage: { width: 52, height: 52, borderRadius: 12, backgroundColor: '#e8f3ec' },
  organizationCopy: { flex: 1, gap: 2 },
  listingWrap: { gap: 7 },
  listingCard: { flexDirection: 'row', overflow: 'hidden', borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#dce8df' },
  requestButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#e8f3ec' },
  requestButtonText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  listingImage: { width: 112, minHeight: 116, backgroundColor: '#e8f3ec' },
  listingImageFallback: { width: 112, minHeight: 116, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e8f3ec' },
  listingImageFallbackText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  listingDetails: { flex: 1, justifyContent: 'center', gap: 5, padding: 12 },
  listingTitle: { color: '#173222', fontSize: 16, fontWeight: '800' },
  featuredLabel: { color: '#785608', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  reviewHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  reviewer: { color: '#173222', fontWeight: '800' },
  rating: { color: '#785608', fontWeight: '800' },
  verified: { color: '#087f5b', fontSize: 12, fontWeight: '700' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  reply: { marginTop: 4, padding: 12, borderRadius: 10, backgroundColor: '#eef5ef', gap: 4 },
  replyLabel: { color: '#173222', fontWeight: '800' },
  replyForm: { gap: 8 },
  replyInput: { minHeight: 88, padding: 10, borderWidth: 1, borderColor: '#dce8df', borderRadius: 9, color: '#173222' },
  reportButton: { alignSelf: 'flex-start', paddingVertical: 6 },
  reportText: { color: '#785050', fontSize: 13, fontWeight: '700' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12 },
  error: { color: '#9e2929', textAlign: 'center', lineHeight: 21 },
  button: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#087f5b' },
  buttonText: { color: '#fff', fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
