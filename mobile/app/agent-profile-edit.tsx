import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Link, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import {
  getAgentProfessionalDetails,
  getPublicAgentProfile,
  resolveMediaUrl,
  updateAgentProfile,
  updateAgentProfessionalDetails,
  uploadAgentProfilePhoto,
  type AgentProfessionalDetails,
  type PublicAgentProfile,
} from '@/constants/marketplaceApi';

export default function AgentProfileEditScreen() {
  const { user, refresh } = useAuth();
  const [profile, setProfile] = useState<PublicAgentProfile | null>(null);
  const [professional, setProfessional] = useState<AgentProfessionalDetails | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [specializations, setSpecializations] = useState('');
  const [serviceAreas, setServiceAreas] = useState('');
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setLoading(false);
      setError('Sign in with an agent account to manage your profile.');
      return () => { active = false; };
    }
    setLoading(true);
    Promise.all([
      getPublicAgentProfile(String(user.id)),
      getAgentProfessionalDetails(),
    ]).then(([agent, details]) => {
      if (!active) return;
      setProfile(agent);
      setProfessional(details);
      setFirstName(agent.firstName);
      setLastName(agent.lastName);
      setPhone(agent.phone || '');
      setCity(agent.city || '');
      setBio(agent.bio || '');
      setSpecializations(details.specializations.join(', '));
      setServiceAreas(details.serviceAreas.join(', '));
    }).catch((requestError: unknown) => {
      if (active) setError(requestError instanceof Error ? requestError.message : 'Agent profile could not be loaded.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user?.id]);

  const choosePhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (!result.canceled) {
      setPhoto(result.assets[0] || null);
      setAvatarFailed(false);
    }
  };

  const save = async () => {
    if (!user?.id || saving) return;
    setSaving(true);
    setError(null);
    setMessage('');
    try {
      await updateAgentProfile({ firstName, lastName, phone, city, bio });
      await updateAgentProfessionalDetails({
        specializations: splitList(specializations),
        serviceAreas: splitList(serviceAreas),
      });
      if (photo) {
        const name = photo.fileName || `agent-profile-${user.id}.jpg`;
        const profileImageUrl = await uploadAgentProfilePhoto(new File(photo.uri), name);
        setProfile(current => current ? { ...current, profileImageUrl } : current);
        setPhoto(null);
        setAvatarFailed(false);
      }
      setMessage('Your agent profile was saved.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The profile could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const canManageProfile = user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))
    && (!user.isSubAgent || user.permissions.includes('profile.manage'));
  const profileTitle = user?.roles.includes('agent')
    ? 'Agent profile'
    : user?.roles.includes('property_owner')
      ? 'Property owner profile'
      : 'Professional profile';
  const avatarUri = photo?.uri
    ?? (avatarFailed ? null : resolveMediaUrl(profile?.profileImageUrl || null, 320));
  const initials = [profile?.firstName, profile?.lastName]
    .map((name) => name?.trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase() || 'MG';

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: profileTitle, headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading profile…</Text></View>
      ) : !canManageProfile ? (
        <View style={styles.centered}>
          <Text style={styles.title}>Profile permission required</Text>
          <Text style={styles.bodyText}>This account does not have permission to manage the agent profile.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.eyebrow}>PROFESSIONAL PROFILE</Text>
          <Text accessibilityRole="header" style={styles.title}>
            {user?.roles.includes('agent') ? 'Represent your work' : 'Manage your property profile'}
          </Text>
          {avatarUri && !avatarFailed ? (
            <Image
              accessibilityLabel={`${profileTitle} photo`}
              onError={() => setAvatarFailed(true)}
              source={{ uri: avatarUri }}
              style={styles.avatar}
            />
          ) : (
            <View accessibilityLabel={`${profileTitle} photo fallback`} style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          )}
          <Pressable accessibilityRole="button" onPress={() => void choosePhoto()} style={styles.secondaryButton}>
            <Text style={styles.secondaryText}>Choose profile photo</Text>
          </Pressable>
          <Field label="First name" value={firstName} onChangeText={setFirstName} />
          <Field label="Last name" value={lastName} onChangeText={setLastName} />
          <Field label="Phone" value={phone} onChangeText={setPhone} />
          <Field label="City" value={city} onChangeText={setCity} />
          <Field label="Professional biography" value={bio} onChangeText={setBio} multiline />
          <Field label="Specializations (comma separated)" value={specializations} onChangeText={setSpecializations} />
          <Field label="Service areas (comma separated)" value={serviceAreas} onChangeText={setServiceAreas} />

          <View style={styles.verificationCard}>
            <Text style={styles.cardTitle}>Verification status</Text>
            <Text style={styles.bodyText}>Identity: {professional?.identityVerified ? 'Verified' : 'Not verified'}</Text>
            <Text style={styles.bodyText}>
              Business: {professional?.businessStatus?.replace(/_/g, ' ') || 'No business verification on file'}
            </Text>
            {professional?.businessName ? <Text style={styles.bodyText}>{professional.businessName}</Text> : null}
            <Text style={styles.note}>
              Verification decisions are reviewed by the authorized administration team.
            </Text>
          </View>
          {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void save()} style={[styles.primaryButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Save profile</Text>}
          </Pressable>
          <Link href="/(tabs)/agent" asChild>
            <Pressable accessibilityRole="button" style={styles.linkButton}><Text style={styles.linkText}>Return to workspace</Text></Pressable>
          </Link>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function splitList(value: string): string[] {
  return [...new Set(value.split(',').map((item) => item.trim()).filter(Boolean))].slice(0, 30);
}

function Field({
  label,
  value,
  onChangeText,
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor="#718176"
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  content: { padding: 18, paddingBottom: 44, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#102b24', fontSize: 27, lineHeight: 33, fontWeight: '800' },
  avatar: { width: 92, height: 92, borderRadius: 46, backgroundColor: '#dce8df' },
  avatarFallback: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center', borderRadius: 46, backgroundColor: '#dce8df' },
  avatarInitials: { color: '#087f5b', fontSize: 24, fontWeight: '800' },
  field: { gap: 5 },
  label: { color: '#40584e', fontSize: 12, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, color: '#102b24', backgroundColor: '#fff' },
  multiline: { minHeight: 108, paddingTop: 10, textAlignVertical: 'top' },
  secondaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#b7cec2', borderRadius: 12, backgroundColor: '#fff' },
  secondaryText: { color: '#087f5b', fontWeight: '700' },
  verificationCard: { padding: 14, gap: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.82)', borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.9)' },
  cardTitle: { color: '#173222', fontSize: 15, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  note: { marginTop: 4, color: '#61736c', fontSize: 11, lineHeight: 16 },
  success: { color: '#087f5b', fontWeight: '700' },
  error: { padding: 12, borderRadius: 12, color: '#7b261c', backgroundColor: '#fff1ed' },
  primaryButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  linkButton: { alignItems: 'center', padding: 10 },
  linkText: { color: '#087f5b', fontWeight: '700' },
});
