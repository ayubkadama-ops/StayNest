import { useCallback, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Platform,
} from 'react-native';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { Link, Stack, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { playHaptic } from '@/constants/haptics';
import {
  assignOrganizationListingAgent,
  getAgentDirectory,
  getMyEntitlements,
  getOwnerDashboard,
  getOwnerOrganizations,
  inviteAgentToOrganization,
  linkOwnerPropertyToOrganization,
  MarketplaceApiError,
  setOwnerOrganizationPublicity,
  submitOwnerOrganization,
  updateOrganizationAgent,
  type AgentDirectoryItem,
  type OwnerBusinessDocument,
  type OwnerManagedOrganization,
} from '@/constants/marketplaceApi';

type DocumentType = OwnerBusinessDocument['documentType'];
type SelectedDocument = { file: Blob; filename: string };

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
  const params = useLocalSearchParams<{ businessId?: string | string[] }>();
  const rawId = Array.isArray(params.businessId) ? params.businessId[0] : params.businessId;
  const businessId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [organizations, setOrganizations] = useState<OwnerManagedOrganization[]>([]);
  const [organizationLimit, setOrganizationLimit] = useState(1);
  const [ownerPlanName, setOwnerPlanName] = useState('Freemium Owner');
  const [allProperties, setAllProperties] = useState<Awaited<ReturnType<typeof getOwnerDashboard>>['listings']>([]);
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [agentId, setAgentId] = useState<number | null>(null);
  const [agentContact, setAgentContact] = useState('');
  const [organizationRole, setOrganizationRole] = useState<'manager' | 'agent'>('agent');
  const [ownerEntitlements, setOwnerEntitlements] = useState<Awaited<ReturnType<typeof getMyEntitlements>>['audiences']['owners']>(undefined);
  const [manageProperties, setManageProperties] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [documents, setDocuments] = useState<Partial<Record<DocumentType, SelectedDocument>>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyProperty, setBusyProperty] = useState<number | null>(null);
  const [busyAgent, setBusyAgent] = useState<number | null>(null);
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
      const [catalog, dashboard, directory, entitlements] = await Promise.all([
        getOwnerOrganizations(),
        getOwnerDashboard(),
        getAgentDirectory(1),
        getMyEntitlements(),
      ]);
      setOrganizations(catalog.organizations);
      setOrganizationLimit(catalog.organizationLimit);
      setOwnerPlanName(catalog.subscription.planName);
      setAllProperties(dashboard.listings);
      setAgents(directory.agents);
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

  const inviteAgent = async () => {
    if (!organization || (!agentId && !agentContact.trim()) || busy) return;
    setBusy(true);
    setError(null);
    setPlanLimitError(false);
    try {
      await inviteAgentToOrganization(organization.id, {
        ...(agentContact.trim() ? { contact: agentContact.trim() } : { agentId: agentId || undefined }),
        organizationRole,
        canManageProperties: organizationRole === 'manager' || manageProperties,
      });
      void playHaptic('success');
      setMessage('Invitation sent. The agent must accept before appearing on the public organization profile.');
      setAgentId(null);
      setAgentContact('');
      await refresh();
    } catch (requestError: unknown) {
      setPlanLimitError(requestError instanceof MarketplaceApiError && requestError.code === 'PLAN_LIMIT_REACHED');
      void playHaptic('error');
      setError(messageOf(requestError, 'The agent could not be invited.'));
    } finally {
      setBusy(false);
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

  const updateIndependentAgent = async (
    assignmentId: number,
    status: 'suspended' | 'accepted' | 'revoked',
  ) => {
    if (!organization || busyAgent !== null) return;
    setBusyAgent(assignmentId);
    setError(null);
    try {
      await updateOrganizationAgent(organization.id, assignmentId, { status });
      void playHaptic('success');
      setMessage(status === 'accepted' ? 'Agent access reactivated.' : status === 'suspended' ? 'Agent access suspended.' : 'Agent removed.');
      await refresh();
    } catch (requestError: unknown) {
      void playHaptic('error');
      setError(messageOf(requestError, 'Agent access could not be updated.'));
    } finally {
      setBusyAgent(null);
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
      <Stack.Screen options={{ title: businessId ? 'Manage organization' : 'Register organization', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>OWNER WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>{organization?.legalName || 'Register an organization'}</Text>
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

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Registration and verification</Text>
          {organization?.documents.map((document) => (
            <Text key={document.id} style={styles.meta}>✓ {document.documentType.replace(/_/g, ' ')} · {document.filename}</Text>
          ))}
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
          <Text style={styles.note}>Upload current, legible copies. Updating a verified application sends it back for review and hides its public profile until re-approved.</Text>
          {requiredDocuments.map(({ key, label }) => (
            <Pressable accessibilityRole="button" key={key} onPress={() => void pickDocument(key)} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>{documents[key]?.filename || `Choose ${label}`}</Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            disabled={busy || (!organization && organizations.length >= organizationLimit)}
            onPress={() => void saveOrganization()}
            style={[styles.primaryButton, (busy || (!organization && organizations.length >= organizationLimit)) && styles.disabled]}>
            {busy
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.primaryText}>
                {organization
                  ? 'Update registration documents'
                  : organizations.length >= organizationLimit ? 'Organization plan limit reached' : 'Submit organization registration'}
              </Text>}
          </Pressable>
        </View>

        {organization ? (
          <>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Public organization profile</Text>
              <Text style={styles.bodyText}>
                {organization.status === 'verified'
                  ? 'Only verified organizations can be public. The public view shows published properties and agents who have accepted an invitation.'
                  : 'Visibility becomes available after your registration documents are verified.'}
              </Text>
              <Field label="Public description" value={form.publicDescription} onChangeText={(publicDescription) => setForm((current) => ({ ...current, publicDescription }))} multiline />
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void savePublicDescription()} style={[styles.secondaryButton, busy && styles.disabled]}>
                <Text style={styles.secondaryText}>Save public description</Text>
              </Pressable>
              <Pressable
                accessibilityRole="switch"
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
              <Text style={styles.bodyText}>Invite an independent Makazi Go agent, or create a managed team account. Independent agents must accept before the public profile shows them.</Text>
              <Link href={`/agent-team?businessId=${organization.id}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Create or manage owner-created agents</Text>
                </Pressable>
              </Link>
              {organization.agents.map((agent) => (
                <View key={`${agent.source}-${agent.assignmentId}`} style={styles.agentRow}>
                  <View style={styles.propertyCopy}>
                    <Text style={styles.propertyTitle}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.label}</Text>
                    <Text style={styles.meta}>{agent.email} · {agent.status.replace(/_/g, ' ')}</Text>
                    <Text style={styles.meta}>{agent.source === 'owner_created' ? 'Owner-created account' : 'Independent system agent'}</Text>
                    {agent.source === 'independent' ? <Text style={styles.meta}>Role: {agent.organizationRole}</Text> : null}
                  </View>
                  {agent.source === 'independent' && agent.status !== 'revoked' ? (
                    <View style={styles.agentActions}>
                      {agent.status === 'accepted' ? (
                        <Pressable accessibilityRole="button" disabled={busyAgent === agent.assignmentId} onPress={() => void updateIndependentAgent(agent.assignmentId, 'suspended')} style={styles.secondaryButton}>
                          <Text style={styles.secondaryText}>Suspend</Text>
                        </Pressable>
                      ) : agent.status === 'suspended' ? (
                        <Pressable accessibilityRole="button" disabled={busyAgent === agent.assignmentId} onPress={() => void updateIndependentAgent(agent.assignmentId, 'accepted')} style={styles.secondaryButton}>
                          <Text style={styles.secondaryText}>Reactivate</Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyAgent === agent.assignmentId}
                        onPress={() => void updateIndependentAgent(agent.assignmentId, 'revoked')}
                        style={styles.dangerButton}>
                        <Text style={styles.dangerText}>{busyAgent === agent.assignmentId ? 'Saving…' : 'Remove'}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              ))}
              <Field
                label="Invite by registered agent email or phone"
                value={agentContact}
                onChangeText={setAgentContact}
              />
              <Text style={styles.note}>The email or phone must belong to an active Makazi Go agent account. Pending invitations count toward your plan's agent seats.</Text>
              {agents.filter((item) => item.id !== user.id).map((agent) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: agentId === agent.id }}
                  key={agent.id}
                  onPress={() => setAgentId(agent.id)}
                  style={[styles.agentChoice, agentId === agent.id && styles.agentChoiceSelected]}>
                  <Text style={styles.propertyTitle}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ')}</Text>
                  <Text style={styles.meta}>{agent.city || agent.agencyName || 'Independent Makazi Go agent'}</Text>
                </Pressable>
              ))}
              {agentId || agentContact.trim() ? (
                <>
                  <Pressable accessibilityRole="button" onPress={() => setOrganizationRole((role) => role === 'agent' ? 'manager' : 'agent')} style={styles.checkRow}>
                    <Text style={styles.checkbox}>{organizationRole === 'manager' ? '✓' : '•'}</Text><Text style={styles.bodyText}>Organization role: {organizationRole} (tap to change)</Text>
                  </Pressable>
                  {organizationRole === 'agent' ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: manageProperties }} onPress={() => setManageProperties((value) => !value)} style={styles.checkRow}>
                    <Text style={styles.checkbox}>{manageProperties ? '☑' : '☐'}</Text><Text style={styles.bodyText}>May manage linked properties</Text>
                  </Pressable> : null}
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void inviteAgent()} style={[styles.primaryButton, busy && styles.disabled]}>
                    <Text style={styles.primaryText}>Invite agent · {organizationRole}</Text>
                  </Pressable>
                </>
              ) : null}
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
  content: { padding: 18, paddingBottom: 42, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#16352b', fontSize: 26, fontWeight: '800' },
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
  agentActions: { gap: 6 },
  propertyCopy: { flex: 1, gap: 3 },
  propertyTitle: { color: '#19392d', fontSize: 14, fontWeight: '700' },
  agentChoice: { padding: 11, borderWidth: 1, borderColor: '#dce8df', borderRadius: 10 },
  agentChoiceSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  checkbox: { color: '#087f5b', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  error: { backgroundColor: '#fff1ef', borderRadius: 12, gap: 10, padding: 14 },
  errorText: { color: '#a33227', fontSize: 13, lineHeight: 19 },
  success: { color: '#087f5b', fontSize: 13 },
});
