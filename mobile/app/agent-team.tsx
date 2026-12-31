import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import RoleAvatar from '@/components/RoleAvatar';
import { Text, View } from '@/components/Themed';
import {
  createAgentSubagent,
  getAgentTeamSettings,
  updateAgentSubagent,
  type AgentTeamSettings,
} from '@/constants/marketplaceApi';

type NewTeamMember = {
  email: string;
  phone: string;
  location: string;
  firstName: string;
  lastName: string;
  label: string;
  password: string;
};
type TeamProfileImage = { uri: string; name: string };

const emptyMember: NewTeamMember = {
  email: '',
  phone: '',
  location: '',
  firstName: '',
  lastName: '',
  label: '',
  password: '',
};

export default function AgentTeamScreen() {
  const params = useLocalSearchParams<{ businessId?: string | string[] }>();
  const rawBusinessId = Array.isArray(params.businessId) ? params.businessId[0] : params.businessId;
  const businessId = rawBusinessId && /^[1-9]\d*$/.test(rawBusinessId) ? Number(rawBusinessId) : undefined;
  const { user } = useAuth();
  const [settings, setSettings] = useState<AgentTeamSettings | null>(null);
  const [newMember, setNewMember] = useState(emptyMember);
  const [profileImage, setProfileImage] = useState<TeamProfileImage | null>(null);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [memberPermissions, setMemberPermissions] = useState<Record<number, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const canManageTeam = Boolean(user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role)) && !user.isSubAgent);

  const load = () => {
    setLoading(true);
    setError(null);
    void getAgentTeamSettings()
      .then((result) => {
        setSettings(result);
        setMemberPermissions(Object.fromEntries(result.subagents.map((member) => [member.id, member.permissions])));
        setSelectedPermissions((current) => current.length ? current : result.permissions.slice(0, 1).map((permission) => permission.key));
      })
      .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Team settings could not be loaded.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { if (canManageTeam) load(); else setLoading(false); }, [canManageTeam]);

  const togglePermission = (key: string) => {
    setSelectedPermissions((current) => current.includes(key)
      ? current.filter((value) => value !== key)
      : [...current, key]);
  };

  const createMember = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setMessage('');
    try {
      await createAgentSubagent({
        ...newMember,
        permissions: selectedPermissions,
        ...(businessId ? { businessId } : {}),
        ...(profileImage ? { profilePic: { file: new File(profileImage.uri), filename: profileImage.name } } : {}),
      });
      setNewMember(emptyMember);
      setProfileImage(null);
      setMessage('Team member added. Founder approval is required before they can sign in.');
      load();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The team member could not be added.');
    } finally {
      setSaving(false);
    }
  };

  const chooseProfileImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setProfileImage({
          uri: asset.uri,
          name: asset.fileName || asset.uri.split('/').pop() || 'agent-profile.jpg',
        });
      }
    } catch (pickerError: unknown) {
      setError(pickerError instanceof Error ? pickerError.message : 'The agent profile photo could not be selected.');
    }
  };

  const saveMember = async (id: number, status?: 'active' | 'suspended' | 'revoked') => {
    if (busyId !== null) return;
    setBusyId(id);
    setError(null);
    setMessage('');
    try {
      await updateAgentSubagent(id, memberPermissions[id] || [], status);
      setMessage('Team member access updated.');
      load();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Team member access could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  if (!canManageTeam) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Team management', headerShown: true }} />
        <View style={styles.centered}><Text style={styles.title}>Owner or team-manager access required</Text></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Team management', headerShown: true }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading team settings…</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.eyebrow}>{user?.roles.includes('property_owner') ? 'OWNER WORKSPACE' : 'PROFESSIONAL WORKSPACE'}</Text>
          <Text accessibilityRole="header" style={styles.title}>Manage your team</Text>
          <Text style={styles.bodyText}>
            Access is enforced by the shared API for every request. Newly added sub-agents remain pending until founder approval.
            {businessId ? ' This new team account will be linked to the selected organization.' : ''}
          </Text>
          {settings?.subagents.map((member) => (
            <View key={member.id} style={styles.card}>
              <Text style={styles.memberName}>{[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email}</Text>
              <Text style={styles.bodyText}>{member.label} · {member.status.replace(/_/g, ' ')}</Text>
              <Text style={styles.meta}>{member.email}</Text>
              <Text style={styles.label}>Allowed actions</Text>
              {settings.permissions.map((permission) => {
                const checked = (memberPermissions[member.id] || []).includes(permission.key);
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    key={permission.key}
                    onPress={() => setMemberPermissions((current) => ({
                      ...current,
                      [member.id]: checked
                        ? (current[member.id] || []).filter((item) => item !== permission.key)
                        : [...(current[member.id] || []), permission.key],
                    }))}
                    style={styles.checkRow}>
                    <Text style={styles.checkbox}>{checked ? '☑' : '☐'}</Text>
                    <Text style={styles.bodyText}>{permission.label}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                disabled={busyId !== null}
                onPress={() => void saveMember(member.id)}
                style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>{busyId === member.id ? 'Saving…' : 'Save permissions'}</Text>
              </Pressable>
              {member.status !== 'pending' && member.status !== 'revoked' ? (
                <View style={styles.buttonRow}>
                  <Pressable disabled={busyId !== null} onPress={() => void saveMember(member.id, member.status === 'active' ? 'suspended' : 'active')} style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>{member.status === 'active' ? 'Suspend access' : 'Restore access'}</Text>
                  </Pressable>
                  <Pressable disabled={busyId !== null} onPress={() => void saveMember(member.id, 'revoked')} style={styles.dangerButton}>
                    <Text style={styles.dangerText}>Revoke</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))}
          {settings?.subagents.length === 0 ? <View style={styles.card}><Text style={styles.bodyText}>No team members have been added.</Text></View> : null}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Add a team member</Text>
            <Field label="First name" value={newMember.firstName} onChangeText={(firstName) => setNewMember((current) => ({ ...current, firstName }))} />
            <Field label="Last name" value={newMember.lastName} onChangeText={(lastName) => setNewMember((current) => ({ ...current, lastName }))} />
            <Field label="Email" value={newMember.email} onChangeText={(email) => setNewMember((current) => ({ ...current, email }))} />
            <Field label="Phone" value={newMember.phone} onChangeText={(phone) => setNewMember((current) => ({ ...current, phone }))} />
            <Field label="City or location" value={newMember.location} onChangeText={(location) => setNewMember((current) => ({ ...current, location }))} />
            <Field label="Team label" value={newMember.label} onChangeText={(label) => setNewMember((current) => ({ ...current, label }))} />
            <Pressable accessibilityRole="button" onPress={() => void chooseProfileImage()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>{profileImage ? 'Change agent profile photo' : 'Choose agent profile photo (optional)'}</Text>
            </Pressable>
            {profileImage ? (
              <RoleAvatar
                imageUrl={profileImage.uri}
                name={`${newMember.firstName} ${newMember.lastName}`}
                roles={['agent']}
                size={52}
              />
            ) : null}
            <Field label="Temporary password (minimum 12 characters)" value={newMember.password} onChangeText={(password) => setNewMember((current) => ({ ...current, password }))} secure />
            <Text style={styles.label}>Permissions</Text>
            {settings?.permissions.map((permission) => {
              const checked = selectedPermissions.includes(permission.key);
              return (
                <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }} key={permission.key} onPress={() => togglePermission(permission.key)} style={styles.checkRow}>
                  <Text style={styles.checkbox}>{checked ? '☑' : '☐'}</Text>
                  <Text style={styles.bodyText}>{permission.label}</Text>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" disabled={saving} onPress={() => void createMember()} style={[styles.primaryButton, saving && styles.disabled]}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Add team member</Text>}
            </Pressable>
          </View>
          {error ? (
            <View style={styles.errorCard}>
              <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
              {!settings ? <Pressable accessibilityRole="button" onPress={load} style={styles.secondaryButton}><Text style={styles.secondaryText}>Retry loading team settings</Text></Pressable> : null}
            </View>
          ) : null}
          {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  secure = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secure?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} autoCapitalize="none" onChangeText={onChangeText} placeholder={label} placeholderTextColor="#718176" secureTextEntry={secure} style={styles.input} value={value} />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  content: { padding: 16, paddingTop: 64, paddingBottom: 120, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#102b24', fontSize: 27, lineHeight: 34, fontWeight: '800' },
  sectionTitle: { color: '#173222', fontSize: 18, fontWeight: '800' },
  card: { padding: 15, gap: 9, borderWidth: 1, borderColor: 'rgba(255,255,255,0.82)', borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.9)' },
  memberName: { color: '#173222', fontSize: 17, fontWeight: '800' },
  profilePreview: { width: 76, height: 76, borderRadius: 38 },
  bodyText: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  meta: { color: '#61736c', fontSize: 12 },
  field: { gap: 5 },
  label: { color: '#40584e', fontSize: 12, fontWeight: '700' },
  input: { minHeight: 43, paddingHorizontal: 11, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 11, color: '#173222', backgroundColor: '#fff' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  checkbox: { color: '#087f5b', fontSize: 20 },
  buttonRow: { flexDirection: 'row', gap: 8 },
  secondaryButton: { minHeight: 40, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#b7cec2', borderRadius: 11, backgroundColor: '#f5faf7' },
  secondaryText: { color: '#087f5b', fontWeight: '700' },
  dangerButton: { minHeight: 40, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#e5b3aa', borderRadius: 11, backgroundColor: '#fff6f4' },
  dangerText: { color: '#8a2d20', fontWeight: '700' },
  primaryButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontWeight: '800' },
  disabled: { opacity: 0.6 },
  errorCard: { gap: 8 },
  error: { padding: 11, borderRadius: 11, color: '#7b261c', backgroundColor: '#fff1ed' },
  success: { color: '#087f5b', fontWeight: '700' },
});
