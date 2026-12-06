import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Platform,
} from 'react-native';
import { File as ExpoFile } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { Link, Stack, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { playHaptic } from '@/constants/haptics';
import {
  getAgentDirectory,
  getOwnerDashboard,
  inviteAgentToOwnerListing,
  revokeAgentFromOwnerListing,
  submitOwnerOrganization,
  type AgentDirectoryItem,
  type OwnerBusinessDocument,
  type OwnerDashboard,
} from '@/constants/marketplaceApi';

type DocumentType = OwnerBusinessDocument['documentType'];
type SelectedDocument = { file: Blob; filename: string };

const documentOptions: { key: DocumentType; label: string }[] = [
  { key: 'registration_certificate', label: 'Organization registration / BRELA certificate' },
  { key: 'tax_certificate', label: 'TRA / tax certificate' },
  { key: 'business_license', label: 'Business license' },
];

const emptyOrganizationForm = {
  legalName: '',
  registrationNumber: '',
  licenseNumber: '',
  taxIdentifier: '',
  countryCode: 'TZ',
};

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function selectedBusinessDocument(asset: DocumentPicker.DocumentPickerAsset): Promise<SelectedDocument> {
  const mimeType = asset.mimeType?.toLowerCase() || '';
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) {
    throw new Error('Choose a PDF, JPG, or PNG organization document.');
  }
  if (asset.size && asset.size > 8 * 1024 * 1024) throw new Error('Each organization document must be 8 MB or smaller.');
  const file = Platform.OS === 'web'
    ? new globalThis.File(
      [await fetch(asset.uri).then((response) => {
        if (!response.ok) throw new Error('The selected organization document could not be read.');
        return response.blob();
      })],
      asset.name,
      { type: mimeType },
    )
    : new ExpoFile(asset.uri);
  if (file.size > 8 * 1024 * 1024) throw new Error('Each organization document must be 8 MB or smaller.');
  return { file, filename: asset.name };
}

export default function OwnerWorkspaceScreen() {
  const { user, loading: sessionLoading } = useAuth();
  const [dashboard, setDashboard] = useState<OwnerDashboard | null>(null);
  const [organizationForm, setOrganizationForm] = useState(emptyOrganizationForm);
  const [documents, setDocuments] = useState<Partial<Record<DocumentType, SelectedDocument>>>({});
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [agentPickerListing, setAgentPickerListing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [busyListingId, setBusyListingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const canUseWorkspace = user?.roles.includes('property_owner') === true;

  useFocusEffect(useCallback(() => {
    if (sessionLoading) return undefined;
    if (!canUseWorkspace) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void getOwnerDashboard()
      .then((result) => {
        if (!active) return;
        setDashboard(result);
        if (result.organization) {
          setOrganizationForm({
            legalName: result.organization.legalName,
            registrationNumber: result.organization.registrationNumber || '',
            licenseNumber: result.organization.licenseNumber || '',
            taxIdentifier: result.organization.taxIdentifier || '',
            countryCode: result.organization.countryCode || 'TZ',
          });
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(messageOf(requestError, 'Owner workspace could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [canUseWorkspace, refreshKey, sessionLoading]));

  const pickDocument = async (type: DocumentType) => {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets[0]) {
        const document = await selectedBusinessDocument(result.assets[0]);
        setDocuments((current) => ({ ...current, [type]: document }));
      }
    } catch (pickerError: unknown) {
      setError(messageOf(pickerError, 'The organization document could not be selected.'));
    }
  };

  const submitOrganization = async () => {
    if (busy) return;
    const missing = documentOptions.find(({ key }) => !documents[key]);
    if (missing) {
      setError(`Upload the ${missing.label.toLowerCase()} before submitting.`);
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const submitted = await submitOwnerOrganization({
        ...organizationForm,
        documents: documents as Record<DocumentType, SelectedDocument>,
      });
      setDocuments({});
      setMessage(`Organization submitted. Current status: ${submitted.status}.`);
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'Organization documents could not be submitted.'));
    } finally {
      setBusy(false);
    }
  };

  const loadAgentChoices = async (listingId: number) => {
    setError(null);
    setAgentPickerListing(listingId);
    try {
      const result = await getAgentDirectory(1);
      setAgents(result.agents);
      if (!result.agents.length) setError('There are no active agents available to assign yet.');
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'Active agents could not be loaded.'));
    }
  };

  const inviteAgent = async (listingId: number, agent: AgentDirectoryItem) => {
    setBusyListingId(listingId);
    setError(null);
    try {
      await inviteAgentToOwnerListing(listingId, agent.id);
      setMessage(`Invitation sent to ${agent.firstName} ${agent.lastName}.`);
      setAgentPickerListing(null);
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'The agent invitation could not be sent.'));
    } finally {
      setBusyListingId(null);
    }
  };

  const revokeAgent = (listingId: number, title: string) => {
    void playHaptic('warning');
    Alert.alert('Remove this agent?', `They will lose management access to "${title}".`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove access',
        style: 'destructive',
        onPress: () => {
          setBusyListingId(listingId);
          setError(null);
          void revokeAgentFromOwnerListing(listingId)
            .then(() => {
              void playHaptic('success');
              setMessage('Agent access removed.');
              setRefreshKey((key) => key + 1);
            })
            .catch((requestError: unknown) => {
              void playHaptic('error');
              setError(messageOf(requestError, 'Agent access could not be removed.'));
            })
            .finally(() => setBusyListingId(null));
        },
      },
    ]);
  };

  if (sessionLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Owner workspace', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading owner workspace…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !canUseWorkspace) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Owner workspace', headerShown: true }} />
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Owner access required</Text>
          <Text style={styles.bodyText}>Sign in with an approved property-owner account to manage your organization and properties.</Text>
          <Link href="/(tabs)/account" asChild><Pressable style={styles.primaryButton}><Text style={styles.primaryText}>Open account</Text></Pressable></Link>
        </View>
      </SafeAreaView>
    );
  }

  const organization = dashboard?.organization;
  const existingTypes = new Set(organization?.documents.map((document) => document.documentType) || []);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Owner workspace', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>PROPERTY OWNER</Text>
        <Text accessibilityRole="header" style={styles.title}>Your owner workspace</Text>
        <Text style={styles.bodyText}>Manage properties, organization verification, and the agents who support your listings.</Text>

        <View style={styles.statusCard}>
          <StatusLine label="Identity check" value={dashboard?.identity.status || 'not submitted'} />
          <StatusLine label="Organization" value={organization?.status || 'not submitted'} />
          <StatusLine label="Direct publishing" value={dashboard?.canPublishDirectly ? 'enabled' : 'not enabled'} />
          {!dashboard?.canPublishDirectly ? (
            <Text style={styles.note}>Direct publishing requires administrator approval of your current identity and all three organization documents.</Text>
          ) : null}
        </View>

        <View style={styles.stats}>
          <Stat label="Properties" value={dashboard?.summary.totalListings} />
          <Stat label="Published" value={dashboard?.summary.publishedListings} />
          <Stat label="Awaiting review" value={dashboard?.summary.pendingListings} />
          <Stat label="Team members" value={dashboard?.summary.teamMembers} />
          <Stat label="Booking requests" value={dashboard?.summary.pendingBookings} />
        </View>

        <View style={styles.buttonRow}>
          <Link href={'/agent-listing' as Href} asChild><Pressable style={styles.primaryButton}><Text style={styles.primaryText}>Create a property</Text></Pressable></Link>
          <Link href={'/agent-team' as Href} asChild><Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Manage agents</Text></Pressable></Link>
          <Link href="/notifications" asChild><Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Notification settings</Text></Pressable></Link>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Organization verification</Text>
          <Text style={styles.bodyText}>
            {organization
              ? `Application: ${organization.legalName} · ${organization.status}. Updating a verified application sends it back for review and disables direct publishing until re-approved.`
              : 'Submit your legal registration, TRA/tax certificate, and business license for administrator review.'}
          </Text>
          {organization ? (
            <View style={styles.documentList}>
              {documentOptions.map(({ key, label }) => (
                <Text key={key} style={styles.documentText}>
                  {existingTypes.has(key) ? '✓' : '•'} {label}
                </Text>
              ))}
            </View>
          ) : null}
          <Field label="Registered organization name" value={organizationForm.legalName} onChangeText={(legalName) => setOrganizationForm((current) => ({ ...current, legalName }))} />
          <Field label="Registration number" value={organizationForm.registrationNumber} onChangeText={(registrationNumber) => setOrganizationForm((current) => ({ ...current, registrationNumber }))} />
          <Field label="Business license number" value={organizationForm.licenseNumber} onChangeText={(licenseNumber) => setOrganizationForm((current) => ({ ...current, licenseNumber }))} />
          <Field label="TRA / tax identifier" value={organizationForm.taxIdentifier} onChangeText={(taxIdentifier) => setOrganizationForm((current) => ({ ...current, taxIdentifier }))} />
          <Field label="Country code" value={organizationForm.countryCode} onChangeText={(countryCode) => setOrganizationForm((current) => ({ ...current, countryCode: countryCode.toUpperCase().slice(0, 2) }))} />
          {documentOptions.map(({ key, label }) => (
            <Pressable accessibilityRole="button" key={key} onPress={() => void pickDocument(key)} style={styles.documentButton}>
              <Text style={styles.documentButtonText}>
                {documents[key] ? documents[key]?.filename : `Choose ${label}`}
              </Text>
            </Pressable>
          ))}
          <Text style={styles.note}>Select a clear JPG or PNG scan for each document. Keep the originals available for review.</Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submitOrganization()} style={[styles.primaryButton, busy && styles.disabled]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Submit organization for review</Text>}
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Your properties</Text>
          {dashboard?.listings.length ? dashboard.listings.map((listing) => (
            <View key={listing.id} style={styles.card}>
              <Text style={styles.listingTitle}>{listing.title}</Text>
              <Text style={styles.bodyText}>{listing.city || 'Location not set'} · {listing.status.replace(/_/g, ' ')}</Text>
              <Text style={styles.note}>Property checks: {listing.propertyVerificationStatus.replace(/_/g, ' ')}. Direct publishing does not mark ownership documents as verified.</Text>
              {listing.agentInvitationStatus ? <Text style={styles.note}>Agent invitation: {listing.agentInvitationStatus}</Text> : null}
              {listing.agentInvitationStatus === 'accepted' ? (
                <Pressable accessibilityRole="button" disabled={busyListingId === listing.id} onPress={() => revokeAgent(listing.id, listing.title)} style={styles.dangerButton}>
                  <Text style={styles.dangerText}>Remove agent access</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" disabled={busyListingId === listing.id} onPress={() => void loadAgentChoices(listing.id)} style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>{busyListingId === listing.id ? 'Sending…' : 'Assign existing agent'}</Text>
              </Pressable>
              {agentPickerListing === listing.id ? (
                <View style={styles.agentChoices}>
                  {agents.map((agent) => (
                    <Pressable accessibilityRole="button" key={agent.id} onPress={() => void inviteAgent(listing.id, agent)} style={styles.agentChoice}>
                      <Text style={styles.agentChoiceName}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ')}</Text>
                      <Text style={styles.note}>{agent.city || agent.agencyName || 'Active Makazi Go agent'}</Text>
                    </Pressable>
                  ))}
                  <Pressable accessibilityRole="button" onPress={() => setAgentPickerListing(null)}><Text style={styles.cancelText}>Close agent list</Text></Pressable>
                </View>
              ) : null}
            </View>
          )) : (
            <View style={styles.card}><Text style={styles.bodyText}>No properties yet. Create a property listing to begin.</Text></View>
          )}
        </View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} autoCapitalize="words" onChangeText={onChangeText} style={styles.input} value={value} />
    </View>
  );
}

function StatusLine({ label, value }: { label: string; value: string }) {
  return <Text style={styles.statusLine}>{label}: <Text style={styles.statusValue}>{value.replace(/_/g, ' ')}</Text></Text>;
}

function Stat({ label, value }: { label: string; value: number | undefined }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value ?? '—'}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f6f2' },
  content: { padding: 18, paddingBottom: 42, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: '#102d23', fontSize: 28, fontWeight: '800' },
  sectionTitle: { color: '#102d23', fontSize: 19, fontWeight: '800', marginBottom: 8 },
  bodyText: { color: '#52665c', fontSize: 14, lineHeight: 21 },
  note: { color: '#687a71', fontSize: 12, lineHeight: 18, marginTop: 6 },
  statusCard: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: 'rgba(20,60,44,0.12)', borderWidth: 1, borderRadius: 18, padding: 16, gap: 7 },
  statusLine: { color: '#55695e', fontSize: 14 },
  statusValue: { color: '#102d23', fontWeight: '800' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  stat: { backgroundColor: 'rgba(255,255,255,0.78)', borderColor: 'rgba(20,60,44,0.1)', borderWidth: 1, borderRadius: 14, padding: 12, minWidth: '30%', flexGrow: 1 },
  statValue: { color: '#087f5b', fontSize: 20, fontWeight: '800' },
  statLabel: { color: '#5d7065', fontSize: 11, marginTop: 3 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: { backgroundColor: '#087f5b', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center', minHeight: 46, flexGrow: 1 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: '#cbd8d0', borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8 },
  secondaryText: { color: '#174b38', fontSize: 13, fontWeight: '700' },
  dangerButton: { backgroundColor: '#fff2f0', borderColor: '#e7b6af', borderWidth: 1, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  dangerText: { color: '#9b2c20', fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: 'rgba(20,60,44,0.11)', borderWidth: 1, borderRadius: 18, padding: 16, gap: 9 },
  field: { gap: 5 },
  fieldLabel: { color: '#354d41', fontSize: 12, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: '#d5dfd9', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, color: '#102d23', backgroundColor: '#fff', fontSize: 14 },
  documentList: { gap: 4, paddingVertical: 4 },
  documentText: { color: '#315244', fontSize: 13 },
  documentButton: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#aabdb2', borderRadius: 10, padding: 12, backgroundColor: 'rgba(250,252,250,0.8)' },
  documentButtonText: { color: '#174b38', fontSize: 13, fontWeight: '700' },
  section: { gap: 10 },
  listingTitle: { color: '#102d23', fontSize: 16, fontWeight: '800' },
  agentChoices: { borderTopWidth: 1, borderTopColor: '#e3eae6', paddingTop: 10, gap: 8 },
  agentChoice: { backgroundColor: '#f5f8f6', borderRadius: 10, padding: 11 },
  agentChoiceName: { color: '#174b38', fontWeight: '800' },
  cancelText: { color: '#087f5b', fontWeight: '700', paddingVertical: 7 },
  error: { color: '#b42318', backgroundColor: '#fff2f0', borderRadius: 10, padding: 12 },
  success: { color: '#087f5b', backgroundColor: '#e6f4ec', borderRadius: 10, padding: 12 },
  disabled: { opacity: 0.6 },
});
