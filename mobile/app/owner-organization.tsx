import { useCallback, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Platform,
} from 'react-native';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Link, Stack, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { playHaptic } from '@/constants/haptics';
import {
  assignOrganizationListingAgent,
  getMyEntitlements,
  getOwnerDashboard,
  getOwnerOrganizations,
  linkOwnerPropertyToOrganization,
  MarketplaceApiError,
  setOwnerOrganizationPublicity,
  submitOwnerOrganization,
  uploadOwnerOrganizationProfileImage,
  type OwnerBusinessDocument,
  type OwnerManagedOrganization,
} from '@/constants/marketplaceApi';

type DocumentType = OwnerBusinessDocument['documentType'];
type SelectedDocument = { file: Blob; filename: string };
type SelectedProfileImage = SelectedDocument & { uri: string };

const requiredDocuments: { key: DocumentType; label: string }[] = [
  { key: 'registration_certificate', label: 'Organization registration certificate' },
  { key: 'tax_certificate', label: 'TRA / tax certificate' },
  { key: 'business_license', label: 'Business license' },
];

const emptyForm = {
  legalName: '',
  registrationNumber: '',
  licenseNumber: '',
  taxIdentifier: '',
  countryCode: 'TZ',
  publicDescription: '',
};

function messageOf(error: unknown, fallback: string) {
  if (error instanceof MarketplaceApiError && error.code === 'PLAN_LIMIT_REACHED') {
    const limit = error.limit?.replaceAll('_', ' ') || 'this plan feature';
    const value = typeof error.limitValue === 'number' ? ` (${error.currentUsage} of ${error.limitValue} used)` : '';
    return `You've reached your ${limit} limit${value}. Upgrade your plan to continue.`;
  }
  return error instanceof Error ? error.message : fallback;
}

async function selectedDocument(asset: DocumentPicker.DocumentPickerAsset): Promise<SelectedDocument> {
  const mimeType = asset.mimeType?.toLowerCase() || '';
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) {
    throw new Error('Choose a PDF, JPG, or PNG organization document.');
  }
  if (asset.size && asset.size > 8 * 1024 * 1024) throw new Error('Each document must be 8 MB or smaller.');
  const file = Platform.OS === 'web'
    ? new globalThis.File([await fetch(asset.uri).then((response) => {
      if (!response.ok) throw new Error('The selected document could not be read.');
      return response.blob();
    })], asset.name, { type: mimeType })
    : new File(asset.uri);
  if (file.size > 8 * 1024 * 1024) throw new Error('Each document must be 8 MB or smaller.');
  return { file, filename: asset.name };
}

export default function OwnerOrganizationScreen() {
  const params = useLocalSearchParams<{ businessId?: string | string[]; mode?: string | string[] }>();
  const rawId = Array.isArray(params.businessId) ? params.businessId[0] : params.businessId;
  const rawMode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const businessId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const registrationMode = !businessId || rawMode === 'registration';
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [organizations, setOrganizations] = useState<OwnerManagedOrganization[]>([]);
  const [organizationLimit, setOrganizationLimit] = useState(1);
  const [ownerPlanName, setOwnerPlanName] = useState('Freemium Owner');
  const [allProperties, setAllProperties] = useState<Awaited<ReturnType<typeof getOwnerDashboard>>['listings']>([]);
  const [ownerEntitlements, setOwnerEntitlements] = useState<Awaited<ReturnType<typeof getMyEntitlements>>['audiences']['owners']>(undefined);
  const [form, setForm] = useState(emptyForm);
  const [documents, setDocuments] = useState<Partial<Record<DocumentType, SelectedDocument>>>({});
  const [profileImage, setProfileImage] = useState<SelectedProfileImage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyProperty, setBusyProperty] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planLimitError, setPlanLimitError] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const isOwner = user?.roles.includes('property_owner') === true;
  const organization = organizations.find((item) => item.id === businessId) || null;
  const linkedPropertyIds = new Set(organization?.properties.map((property) => property.id) || []);

  const refresh = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [catalog, dashboard, entitlements] = await Promise.all([
        getOwnerOrganizations(),
        getOwnerDashboard(),
        getMyEntitlements(),
      ]);
      setOrganizations(catalog.organizations);
      setOrganizationLimit(catalog.organizationLimit);
      setOwnerPlanName(catalog.subscription.planName);
      setAllProperties(dashboard.listings);
      setOwnerEntitlements(entitlements.audiences.owners);
      if (businessId) {
        const selected = catalog.organizations.find((item) => item.id === businessId);
        if (!selected) throw new Error('This organization is not available in your owner workspace.');
        setForm({
          legalName: selected.legalName,
          registrationNumber: selected.registrationNumber || '',
          licenseNumber: selected.licenseNumber || '',
          taxIdentifier: selected.taxIdentifier || '',
          countryCode: selected.countryCode || 'TZ',
          publicDescription: selected.publicDescription,
        });
      } else {
        setForm(emptyForm);
      }
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'Organization management could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [businessId, isOwner]);

  useFocusEffect(useCallback(() => {
    if (authLoading) return undefined;
    void refresh();
    return undefined;
  }, [authLoading, refresh]));

  const pickDocument = async (type: DocumentType) => {
    setError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (!result.canceled && result.assets[0]) {
        const document = await selectedDocument(result.assets[0]);
        setDocuments((current) => ({ ...current, [type]: document }));
      }
    } catch (pickerError: unknown) {
      setError(messageOf(pickerError, 'The organization document could not be selected.'));
    }
  };

  const pickProfileImage = async () => {
    setError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType?.toLowerCase() || 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(mimeType)) {
        throw new Error('Choose a JPG, PNG, WebP, or AVIF organization profile image.');
      }
      const file = Platform.OS === 'web'
        ? new globalThis.File([await fetch(asset.uri).then((response) => {
          if (!response.ok) throw new Error('The selected profile image could not be read.');
          return response.blob();
        })], asset.fileName || 'organization-profile.jpg', { type: mimeType })
        : new File(asset.uri);
      if (file.size > 5 * 1024 * 1024) throw new Error('The organization profile image must be 5 MB or smaller.');
      setProfileImage({ file, filename: asset.fileName || 'organization-profile.jpg', uri: asset.uri });
    } catch (pickerError: unknown) {
      setError(messageOf(pickerError, 'The organization profile image could not be selected.'));
    }
  };

  const saveProfileImage = async () => {
    if (!organization || !profileImage || busy) return;
    setBusy(true);
    setError(null);
    try {
      await uploadOwnerOrganizationProfileImage(organization.id, profileImage.file, profileImage.filename);
      setProfileImage(null);
      setMessage('Organization profile photo updated.');
      await refresh();
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'The organization profile image could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const saveOrganization = async () => {
    if (busy) return;
    if (!organization && organizations.length >= organizationLimit) {
      setError(`Your current plan allows ${organizationLimit} organization${organizationLimit === 1 ? '' : 's'}. View available plans to change your limit.`);
      return;
    }
    const missing = requiredDocuments.find(({ key }) => !documents[key]);
    if (missing) {
      setError(`Upload the ${missing.label.toLowerCase()} before submitting.`);
      return;
    }
    setBusy(true);
    setError(null);
    setPlanLimitError(false);
    setMessage(null);
    try {
      const saved = await submitOwnerOrganization({
        ...(organization ? { businessId: organization.id } : {}),
        ...form,
        documents: documents as Record<DocumentType, SelectedDocument>,
      });
      setDocuments({});
      setMessage(`Organization documents submitted. Current status: ${saved.status}.`);
      if (!organization) {
        router.replace(`/owner-organization?businessId=${saved.id}` as Href);
      } else {
        await refresh();
      }
    } catch (requestError: unknown) {
      setPlanLimitError(requestError instanceof MarketplaceApiError && requestError.code === 'PLAN_LIMIT_REACHED');
      void playHaptic('error');
      setError(messageOf(requestError, 'Organization documents could not be submitted.'));
    } finally {
      setBusy(false);
    }
  };

  const toggleProperty = async (listingId: number) => {
    if (!organization || busyProperty !== null) return;
    setBusyProperty(listingId);
    setError(null);
    try {
      await linkOwnerPropertyToOrganization(organization.id, listingId, !linkedPropertyIds.has(listingId));
      void playHaptic('success');
      setMessage(linkedPropertyIds.has(listingId) ? 'Property removed from the organization.' : 'Property linked to the organization.');
      await refresh();
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'The property assignment could not be updated.'));
    } finally {
      setBusyProperty(null);
    }
  };

  const toggleVisibility = async () => {
    if (!organization || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setOwnerOrganizationPublicity(
        organization.id,
        !organization.publicProfileEnabled,
        form.publicDescription,
      );
      void playHaptic('success');
      setMessage(organization.publicProfileEnabled
        ? 'The organization is no longer public.'
        : 'The public organization profile is now visible.');
      await refresh();
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'Organization visibility could not be updated.'));
    } finally {
      setBusy(false);
    }
  };

  const savePublicDescription = async () => {
    if (!organization || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setOwnerOrganizationPublicity(
        organization.id,
        organization.publicProfileEnabled,
        form.publicDescription,
      );
      setMessage('Public organization description saved.');
      await refresh();
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'The public organization description could not be saved.'));
    } finally {
      setBusy(false);
    }
  };

  const assignProperty = async (listingId: number, assignedAgentId: number | null) => {
    if (!organization || busyProperty !== null) return;
    setBusyProperty(listingId);
    setError(null);
    try {
      await assignOrganizationListingAgent(organization.id, listingId, assignedAgentId);
      void playHaptic('success');
      setMessage('Listing assignment updated.');
      await refresh();
    } catch (requestError: unknown) {
      void playHaptic('error');
      setError(messageOf(requestError, 'The listing assignment could not be updated.'));
    } finally {
      setBusyProperty(null);
    }
  };

  if (authLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization management', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading organization workspace…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !isOwner) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization', headerShown: true }} />
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Owner access required</Text>
          <Text style={styles.bodyText}>Organization registration and management are available to the owning property-owner account.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (businessId && !organization && !error) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization management', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading organization…</Text></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: registrationMode ? 'Organization registration' : 'Organization settings', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>OWNER WORKSPACE</Text>
        {organization ? (
          <View style={styles.organizationProfileHeading}>
            <Image
              accessibilityLabel={`${organization.legalName} profile photo`}
              source={organization.profileImageUrl ? { uri: organization.profileImageUrl } : require('../assets/images/makazi-go-icon.png')}
              style={styles.organizationHeadingAvatar}
            />
            <View style={styles.organizationHeadingCopy}>
              <Text accessibilityRole="header" style={styles.title}>{organization.legalName}</Text>
              <Text style={styles.meta}>{organization.status.replace(/_/g, ' ')} · {organization.agents.length} agents · {organization.properties.length} properties</Text>
            </View>
          </View>
        ) : (
          <Text accessibilityRole="header" style={styles.title}>Register an organization</Text>
        )}
        <Text style={styles.bodyText}>
          {organization
            ? `Registration status: ${organization.status.replace(/_/g, ' ')}. Registration documents are private and reviewed by Makazi Go administrators.`
            : 'Register a company or organization with its official registration documents before linking company properties or agents.'}
        </Text>

        {!businessId ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Organization plan limit</Text>
            <Text style={styles.bodyText}>
              {organizations.length} of {organizationLimit} organization(s) used on {ownerPlanName}.
            </Text>
                {ownerEntitlements ? (
                  <>
                    <Text style={styles.meta}>Plan status: {ownerEntitlements.plan.status}
                      {ownerEntitlements.plan.status === 'grace' && ownerEntitlements.plan.graceEndsAt
                        ? ` · grace ends ${ownerEntitlements.plan.graceEndsAt.slice(0, 10)}`
                        : ''}
                    </Text>
                    <Text style={styles.meta}>Listings: {ownerEntitlements.usage.activeListings} of {ownerEntitlements.limits.max_active_listings ?? 'unlimited'}</Text>
                    <Text style={styles.meta}>Agents: {ownerEntitlements.usage.agents} of {ownerEntitlements.limits.max_agents_across_organizations ?? 'unlimited'}</Text>
                    <Text style={styles.meta}>Requests this month: {ownerEntitlements.usage.requestsThisMonth} of {ownerEntitlements.limits.max_booking_requests_per_month ?? 'unlimited'}</Text>
                  </>
                ) : null}
            <Link href={'/subscription-plans' as Href} asChild>
              <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>View plan details and organization limits</Text>
              </Pressable>
            </Link>
          </View>
        ) : null}

        {registrationMode ? organization ? (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Submitted registration · view only</Text>
            <Text style={styles.meta}>Registered name: {organization.legalName}</Text>
            <Text style={styles.meta}>Registration number: {organization.registrationNumber || 'Not provided'}</Text>
            <Text style={styles.meta}>Business license: {organization.licenseNumber || 'Not provided'}</Text>
            <Text style={styles.meta}>TRA / tax identifier: {organization.taxIdentifier || 'Not provided'}</Text>
            <Text style={styles.meta}>Country: {organization.countryCode || 'Not provided'}</Text>
            {organization.documents.map((document) => (
              <Text key={document.id} style={styles.meta}>✓ {document.documentType.replace(/_/g, ' ')} · {document.filename}</Text>
            ))}
            <Text style={styles.note}>Submitted registration details and documents are locked while this application is under review.</Text>
            <Link href={`/owner-organization?businessId=${organization.id}` as Href} asChild>
              <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>Back to organization settings</Text>
              </Pressable>
            </Link>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Registration and verification</Text>
            {([
              ['Registered organization name', 'legalName'],
              ['Registration number', 'registrationNumber'],
              ['Business license number', 'licenseNumber'],
              ['TRA / tax identifier', 'taxIdentifier'],
              ['Country code', 'countryCode'],
            ] as const).map(([label, key]) => (
              <Field
                key={key}
                label={label}
                value={form[key as keyof typeof form]}
                onChangeText={(value) => setForm((current) => ({ ...current, [key]: key === 'countryCode' ? value.toUpperCase().slice(0, 2) : value }))}
              />
            ))}
            <Text style={styles.note}>Upload current, legible copies. Submitted organization details cannot be edited.</Text>
            {requiredDocuments.map(({ key, label }) => (
              <Pressable accessibilityRole="button" key={key} onPress={() => void pickDocument(key)} style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>{documents[key]?.filename || `Choose ${label}`}</Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              disabled={busy || organizations.length >= organizationLimit}
              onPress={() => void saveOrganization()}
              style={[styles.primaryButton, (busy || organizations.length >= organizationLimit) && styles.disabled]}>
              {busy
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryText}>
                  {organizations.length >= organizationLimit ? 'Organization plan limit reached' : 'Submit organization registration'}
                </Text>}
            </Pressable>
          </View>
        ) : null}

        {organization && !registrationMode ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Organization settings</Text>
              <Text style={styles.bodyText}>Manage your public profile, organization properties, and agent access here. Registration documents are handled on a separate screen.</Text>
              <Link href={`/owner-organization?businessId=${organization.id}&mode=registration` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Registration and verification documents</Text>
                </Pressable>
              </Link>
            </View>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Public organization profile</Text>
              <Image
                accessibilityLabel={`${organization.legalName} profile photo`}
                source={profileImage ? { uri: profileImage.uri } : organization.profileImageUrl ? { uri: organization.profileImageUrl } : require('../assets/images/makazi-go-icon.png')}
                style={styles.organizationAvatar}
              />
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void pickProfileImage()} style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>{profileImage ? 'Choose a different organization photo' : 'Choose organization profile photo'}</Text>
              </Pressable>
              {profileImage ? (
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void saveProfileImage()} style={[styles.primaryButton, busy && styles.disabled]}>
                  <Text style={styles.primaryText}>{busy ? 'Saving photo…' : 'Save organization photo'}</Text>
                </Pressable>
              ) : null}
              <Text style={styles.bodyText}>
                {organization.status === 'verified'
                  ? 'Only verified organizations can be public. The public view shows published properties and agents who have accepted an invitation.'
                  : `The organization is ${organization.status.replace(/_/g, ' ')}. Public sharing unlocks after Makazi Go administrators verify the submitted registration documents.`}
              </Text>
              <Field label="Public description" value={form.publicDescription} onChangeText={(publicDescription) => setForm((current) => ({ ...current, publicDescription }))} multiline />
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void savePublicDescription()} style={[styles.secondaryButton, busy && styles.disabled]}>
                <Text style={styles.secondaryText}>Save public description</Text>
              </Pressable>
              <Pressable
                accessibilityRole="switch"
                accessibilityHint={organization.status === 'verified'
                  ? 'Controls whether this verified organization appears on your public owner profile.'
                  : 'Organization visibility is locked until the submitted documents are verified.'}
                accessibilityState={{ checked: organization.publicProfileEnabled }}
                disabled={busy || organization.status !== 'verified'}
                onPress={() => void toggleVisibility()}
                style={[styles.primaryButton, (busy || organization.status !== 'verified') && styles.disabled]}>
                <Text style={styles.primaryText}>{organization.publicProfileEnabled ? 'Turn off public profile' : 'Make organization public'}</Text>
              </Pressable>
              {organization.publicProfileEnabled ? (
                <Link href={`/organization?id=${organization.id}` as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>Preview read-only public profile</Text></Pressable>
                </Link>
              ) : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Properties under this organization</Text>
              <Text style={styles.note}>Booking and payment behavior stays determined by each property category and booking mode.</Text>
              <Link href={`/agent-listing?businessId=${organization.id}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.primaryButton}><Text style={styles.primaryText}>Create a property under this organization</Text></Pressable>
              </Link>
              {allProperties.map((property) => {
                const linked = linkedPropertyIds.has(property.id);
                return (
                  <View key={property.id} style={styles.propertyRow}>
                    <View style={styles.propertyCopy}>
                      <Text style={styles.propertyTitle}>{property.title}</Text>
                      <Text style={styles.meta}>{property.city || 'Location not set'} · {property.status.replace(/_/g, ' ')}</Text>
                      {linked ? <Text style={styles.meta}>Assigned agent: {organization.agents.find((agent) => agent.userId === organization.properties.find((item) => item.id === property.id)?.agentUserId)?.firstName || (organization.properties.find((item) => item.id === property.id)?.agentUserId ? 'Assigned' : 'Unassigned')}</Text> : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyProperty === property.id}
                      onPress={() => void toggleProperty(property.id)}
                      style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>
                        {busyProperty === property.id ? 'Saving…' : linked ? 'Remove' : 'Link property'}
                      </Text>
                    </Pressable>
                    {linked ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyProperty === property.id}
                        onPress={() => {
                          const eligible = organization.agents.filter((agent) => agent.source === 'independent' && agent.status === 'accepted');
                          const actions = eligible.map((agent) => ({
                            text: [agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.email,
                            onPress: () => void assignProperty(property.id, agent.userId),
                          }));
                          actions.push({ text: 'Unassign', onPress: () => void assignProperty(property.id, null) });
                          Alert.alert('Assign listing to agent', property.title, [
                            { text: 'Cancel', style: 'cancel' },
                            ...actions,
                          ]);
                        }}
                        style={styles.secondaryButton}>
                        <Text style={styles.secondaryText}>Assign agent</Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
              {!allProperties.length ? <Text style={styles.meta}>Create a property and link it here.</Text> : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Organization agents</Text>
              <Text style={styles.bodyText}>Invitations, agent access, and owner-created team accounts are managed on a dedicated screen.</Text>
              <Link href={`/owner-organization-agents?businessId=${organization.id}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.primaryButton}>
                  <Text style={styles.primaryText}>Manage organization agents</Text>
                </Pressable>
              </Link>
            </View>
          </>
        ) : null}
        {error ? (
          <View accessibilityRole="alert" style={styles.error}>
            <Text style={styles.errorText}>{error}</Text>
            {planLimitError || error.toLowerCase().includes('plan limit') || error.toLowerCase().includes('plan allows') ? (
              <Link href={'/subscription-plans?audience=owners' as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.primaryButton}><Text style={styles.primaryText}>Upgrade plan</Text></Pressable>
              </Link>
            ) : null}
          </View>
        ) : null}
        {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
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
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={label === 'Country code' ? 'characters' : 'words'}
        multiline={multiline}
        onChangeText={onChangeText}
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#16352b', fontSize: 26, fontWeight: '800' },
  organizationProfileHeading: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6 },
  organizationHeadingAvatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#edf2ee' },
  organizationHeadingCopy: { flex: 1, gap: 5 },
  sectionTitle: { color: '#16352b', fontSize: 18, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  meta: { color: '#68796f', fontSize: 13, lineHeight: 19 },
  note: { color: '#68796f', fontSize: 12, lineHeight: 18 },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 10 },
  field: { gap: 6 },
  fieldLabel: { color: '#314b3d', fontSize: 13, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: '#d1ded5', borderRadius: 10, backgroundColor: '#fff', color: '#16352b' },
  multiline: { minHeight: 90, paddingVertical: 10, textAlignVertical: 'top' },
  primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#b5c9c0', borderRadius: 10, backgroundColor: '#f4faf6' },
  secondaryText: { color: '#245343', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  dangerButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#edc8c3', borderRadius: 10, backgroundColor: '#fff4f2' },
  dangerText: { color: '#a33227', fontSize: 13, fontWeight: '700' },
  propertyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  agentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  agentAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#edf2ee' },
  organizationAvatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#edf2ee', alignSelf: 'flex-start' },
  agentActions: { gap: 6 },
  propertyCopy: { flex: 1, gap: 3 },
  propertyTitle: { color: '#19392d', fontSize: 14, fontWeight: '700' },
  agentChoice: { padding: 11, borderWidth: 1, borderColor: '#dce8df', borderRadius: 10 },
  agentChoiceCopy: { flex: 1, gap: 3 },
  agentChoiceSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  checkbox: { color: '#087f5b', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  error: { backgroundColor: '#fff1ef', borderRadius: 12, gap: 10, padding: 14 },
  errorText: { color: '#a33227', fontSize: 13, lineHeight: 19 },
  success: { color: '#087f5b', fontSize: 13 },
});
