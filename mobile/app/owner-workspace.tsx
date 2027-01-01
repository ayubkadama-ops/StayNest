import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Link, Stack, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import RoleAvatar from '@/components/RoleAvatar';
import { Text, View } from '@/components/Themed';
import { playHaptic } from '@/constants/haptics';
import {
  getAgentDirectory,
  getMyEntitlements,
  getOwnerDashboard,
  getOwnerListingAccessRequests,
  getOwnerOrganizations,
  getOwnerPropertyGroups,
  inviteAgentToOwnerListing,
  revokeAgentFromOwnerListing,
  decideOwnerListingAccessRequest,
  setOwnerPublicProfileEnabled,
  type AgentDirectoryItem,
  type OwnerDashboard,
  type OwnerManagedOrganization,
  type OwnerPropertyGroup,
  type OwnerListingAccessRequest,
  type AudienceEntitlements,
} from '@/constants/marketplaceApi';

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export default function OwnerWorkspaceScreen() {
  const { user, loading: sessionLoading } = useAuth();
  const [dashboard, setDashboard] = useState<OwnerDashboard | null>(null);
  const [organizations, setOrganizations] = useState<OwnerManagedOrganization[]>([]);
  const [propertyGroups, setPropertyGroups] = useState<OwnerPropertyGroup[]>([]);
  const [accessRequests, setAccessRequests] = useState<OwnerListingAccessRequest[]>([]);
  const [organizationLimit, setOrganizationLimit] = useState(1);
  const [entitlements, setEntitlements] = useState<AudienceEntitlements | null>(null);
  const [agents, setAgents] = useState<AgentDirectoryItem[]>([]);
  const [agentPickerListing, setAgentPickerListing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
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
    void Promise.all([getOwnerDashboard(), getOwnerOrganizations(), getOwnerPropertyGroups(), getMyEntitlements(), getOwnerListingAccessRequests()])
      .then(([result, catalog, groups, entitlementData, requests]) => {
        if (!active) return;
        setDashboard(result);
        setOrganizations(catalog.organizations);
        setPropertyGroups(groups);
        setAccessRequests(requests);
        setOrganizationLimit(catalog.organizationLimit);
        setEntitlements(entitlementData.audiences.owners || null);
      })
      .catch((requestError: unknown) => {
        if (active) setError(messageOf(requestError, 'Owner workspace could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [canUseWorkspace, refreshKey, sessionLoading]));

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
  const updateOwnerProfileVisibility = async () => {
    if (!dashboard) return;
    const enabled = !dashboard.publicProfileEnabled;
    setError(null);
    try {
      await setOwnerPublicProfileEnabled(enabled);
      setDashboard((current) => current ? { ...current, publicProfileEnabled: enabled } : current);
      setMessage(enabled ? 'Your public owner profile is now visible.' : 'Your public owner profile is private.');
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'Owner profile visibility could not be updated.'));
    }
  };
  const decideAccessRequest = async (request: OwnerListingAccessRequest, status: 'accepted' | 'declined', permissions: string[] = []) => {
    setBusyListingId(request.listingId);
    setError(null);
    try {
      await decideOwnerListingAccessRequest(request.id, status, permissions);
      setMessage(status === 'accepted' ? `Access approved for ${[request.firstName, request.lastName].filter(Boolean).join(' ') || 'the agent'}.` : 'The access request was declined.');
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(messageOf(requestError, 'The agent access request could not be updated.'));
    } finally {
      setBusyListingId(null);
    }
  };
  const chooseAccessLevel = (request: OwnerListingAccessRequest) => {
    const agentName = [request.firstName, request.lastName].filter(Boolean).join(' ') || 'This agent';
    Alert.alert('Choose access level', `For ${agentName} · ${request.title}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Property and media', onPress: () => { void decideAccessRequest(request, 'accepted', ['listings.manage', 'media.manage']); } },
      { text: 'Full access', onPress: () => { void decideAccessRequest(request, 'accepted', ['listings.manage', 'media.manage', 'bookings.view', 'bookings.manage', 'messages.send']); } },
    ]);
  };
  const reviewAccessRequest = (request: OwnerListingAccessRequest) => {
    const agentName = [request.firstName, request.lastName].filter(Boolean).join(' ') || 'This agent';
    Alert.alert(`Review ${agentName}'s request`, `Property: ${request.title}${request.city ? ` · ${request.city}` : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => { void decideAccessRequest(request, 'declined'); } },
      { text: 'Approve', onPress: () => chooseAccessLevel(request) },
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

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Owner workspace', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>PROPERTY OWNER</Text>
        <Text accessibilityRole="header" style={styles.title}>Your owner workspace</Text>
        <Text style={styles.bodyText}>Manage properties, organization verification, and the agents who support your listings.</Text>

        {entitlements ? (
          <View style={styles.statusCard}>
            <Text style={styles.sectionTitle}>{entitlements.plan.name} · {entitlements.plan.status}</Text>
            {entitlements.plan.status === 'grace' && entitlements.plan.graceEndsAt ? (
              <Text style={styles.note}>Your paid limits remain active through {entitlements.plan.graceEndsAt.slice(0, 10)}.</Text>
            ) : null}
            <UsageLine label="Listings" used={entitlements.usage.activeListings} limit={entitlements.limits.max_active_listings} />
            <UsageLine label="Organizations" used={entitlements.usage.organizations} limit={entitlements.limits.max_organizations} />
            <UsageLine label="Agents" used={entitlements.usage.agents} limit={entitlements.limits.max_agents_across_organizations} />
            <UsageLine label="Booking requests this month" used={entitlements.usage.requestsThisMonth} limit={entitlements.limits.max_booking_requests_per_month} />
            <Link href={'/subscription-plans?audience=owners' as Href} asChild>
              <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>Compare owner plans</Text></Pressable>
            </Link>
          </View>
        ) : null}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Public owner profile</Text>
            <Text style={styles.bodyText}>Choose whether other members can view your owner profile and published properties. Only verified organizations you mark public appear on the profile.</Text>
            <View style={styles.organizationActions}>
              <Text style={styles.statusLine}>Profile: <Text style={styles.statusValue}>{dashboard?.publicProfileEnabled ? 'public' : 'private'}</Text></Text>
              <Pressable accessibilityRole="button" disabled={busyListingId !== null} onPress={() => void updateOwnerProfileVisibility()} style={styles.secondaryButton}>
                <Text style={styles.secondaryText}>{dashboard?.publicProfileEnabled ? 'Make private' : 'Make public'}</Text>
              </Pressable>
              {dashboard?.publicProfileEnabled ? (
                <Link href={`/agent-profile?id=${user.id}` as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>View public profile</Text></Pressable>
                </Link>
              ) : null}
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Agent access requests</Text>
            {accessRequests.length ? accessRequests.map((request) => (
              <View key={request.id} style={styles.card}>
                <View style={styles.agentRequestRow}>
                  <RoleAvatar imageUrl={request.profileImageUrl} name={[request.firstName, request.lastName].filter(Boolean).join(' ')} roles={['agent']} size={34} />
                  <View style={styles.agentRequestCopy}>
                    <Text style={styles.listingTitle}>{[request.firstName, request.lastName].filter(Boolean).join(' ') || request.email || 'Agent'}</Text>
                    <Text style={styles.bodyText}>{request.email || 'Agent account'} · {request.title}{request.city ? ` · ${request.city}` : ''}</Text>
                  </View>
                </View>
                <Pressable accessibilityRole="button" disabled={busyListingId === request.listingId} onPress={() => reviewAccessRequest(request)} style={styles.primaryButton}>
                  <Text style={styles.primaryText}>{busyListingId === request.listingId ? 'Saving…' : 'Review permissions'}</Text>
                </Pressable>
              </View>
            )) : <View style={styles.card}><Text style={styles.bodyText}>No agent access requests are waiting for your decision.</Text></View>}
          </View>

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
          <Link href="/inventory?audience=owners" asChild><Pressable style={styles.primaryButton}><Text style={styles.primaryText}>Manage inventory</Text></Pressable></Link>
          <Link href={{ pathname: '/agent', params: { audience: 'owners', section: 'bookings' } } as Href} asChild>
            <Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Bookings received</Text></Pressable>
          </Link>
          <Link href={'/owner-property-group' as Href} asChild><Pressable style={styles.primaryButton}><Text style={styles.primaryText}>Create a named property</Text></Pressable></Link>
          <Link href={'/owner-organization-agents' as Href} asChild><Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Manage organization agents</Text></Pressable></Link>
          <Link href="/notifications" asChild><Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Notification settings</Text></Pressable></Link>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Named properties</Text>
          <Text style={styles.bodyText}>Group separate homes, rooms, venues, or other units under one public property name.</Text>
          {propertyGroups.length ? propertyGroups.map((group) => (
            <View key={group.id} style={styles.card}>
              <Text style={styles.listingTitle}>{group.name}</Text>
              <Text style={styles.bodyText}>
                {group.propertyType} · {group.unitCount} units · {group.publishedUnitCount} published
                {group.businessName ? ` · ${group.businessName}` : ''}
              </Text>
              <Link
                href={`/agent-listing?propertyGroupId=${group.id}&category=${encodeURIComponent(group.propertyType)}${group.businessId ? `&businessId=${group.businessId}` : ''}` as Href}
                asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Add a unit</Text>
                </Pressable>
              </Link>
            </View>
          )) : (
            <View style={styles.card}><Text style={styles.bodyText}>No named properties yet. Create one, then add its first unit.</Text></View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Organizations</Text>
          <Text style={styles.bodyText}>
            {organizations.length} of {organizationLimit} organization(s) used on your current owner plan.
          </Text>
          <Link href={'/subscription-plans' as Href} asChild>
            <Pressable accessibilityRole="link" style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>View plans and organization limits</Text>
            </Pressable>
          </Link>
          {organizations.map((item) => (
            <View key={item.id} style={styles.organizationCard}>
              <Text style={styles.listingTitle}>{item.legalName}</Text>
              <Text style={styles.bodyText}>
                {item.status.replace(/_/g, ' ')} · {item.properties.length} properties · {item.agents.length} agents
              </Text>
              <Text style={styles.note}>
                Public profile: {item.publicProfileEnabled ? 'visible' : 'private'}
              </Text>
              <View style={styles.organizationActions}>
                <Link href={`/owner-organization?businessId=${item.id}` as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.primaryButton}>
                    <Text style={styles.primaryText}>Manage</Text>
                  </Pressable>
                </Link>
                {item.publicProfileEnabled ? (
                  <Link href={`/organization?id=${item.id}` as Href} asChild>
                    <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Public profile</Text>
                    </Pressable>
                  </Link>
                ) : null}
              </View>
            </View>
          ))}
          {organizations.length < organizationLimit ? (
            <Link href={'/owner-organization' as Href} asChild>
              <Pressable accessibilityRole="link" style={styles.primaryButton}>
                <Text style={styles.primaryText}>Register another organization</Text>
              </Pressable>
            </Link>
          ) : (
            <Text style={styles.note}>Your organization limit is reached. Choose a plan with a higher limit to register another.</Text>
          )}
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
                      <View style={styles.agentRequestRow}>
                        <RoleAvatar imageUrl={agent.profileImageUrl} name={[agent.firstName, agent.lastName].filter(Boolean).join(' ')} roles={['agent']} size={34} />
                        <View style={styles.agentRequestCopy}>
                          <Text style={styles.agentChoiceName}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ')}</Text>
                          <Text style={styles.note}>{agent.city || agent.agencyName || 'Active Makazi Go agent'}</Text>
                        </View>
                      </View>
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

function UsageLine({ label, used, limit }: { label: string; used: number; limit: number | undefined }) {
  const maximum = Number.isSafeInteger(limit) ? Number(limit) : null;
  return (
    <View style={styles.usageLine}>
      <Text style={styles.bodyText}>{label}</Text>
      <Text style={styles.meta}>{used} of {maximum ?? 'unlimited'}</Text>
      {maximum !== null ? (
        <View style={styles.usageTrack}>
          <View style={[styles.usageFill, { width: `${maximum > 0 ? Math.min(100, used / maximum * 100) : 100}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f6f2' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: '#102d23', fontSize: 28, fontWeight: '800' },
  sectionTitle: { color: '#102d23', fontSize: 19, fontWeight: '800', marginBottom: 8 },
  bodyText: { color: '#52665c', fontSize: 14, lineHeight: 21 },
  meta: { color: '#687a71', fontSize: 12, lineHeight: 18 },
  note: { color: '#687a71', fontSize: 12, lineHeight: 18, marginTop: 6 },
  statusCard: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: 'rgba(20,60,44,0.12)', borderWidth: 1, borderRadius: 18, padding: 16, gap: 7 },
  usageLine: { gap: 3 },
  usageTrack: { height: 6, backgroundColor: '#e3ece6', borderRadius: 99, overflow: 'hidden' },
  usageFill: { height: 6, backgroundColor: '#087f5b', borderRadius: 99 },
  statusLine: { color: '#55695e', fontSize: 14 },
  statusValue: { color: '#102d23', fontWeight: '800' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  stat: { backgroundColor: 'rgba(255,255,255,0.78)', borderColor: 'rgba(20,60,44,0.1)', borderWidth: 1, borderRadius: 14, padding: 12, minWidth: '30%', flexGrow: 1 },
  statValue: { color: '#087f5b', fontSize: 20, fontWeight: '800' },
  statLabel: { color: '#5d7065', fontSize: 11, marginTop: 3 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  organizationCard: { padding: 12, borderWidth: 1, borderColor: '#e1e9e4', borderRadius: 12, backgroundColor: 'rgba(248,251,249,0.9)', gap: 7 },
  organizationActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  primaryButton: { backgroundColor: '#087f5b', borderRadius: 12, paddingVertical: 13, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center', minHeight: 46, flexGrow: 1 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: '#cbd8d0', borderWidth: 1, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8 },
  secondaryText: { color: '#174b38', fontSize: 13, fontWeight: '700' },
  dangerButton: { backgroundColor: '#fff2f0', borderColor: '#e7b6af', borderWidth: 1, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  dangerText: { color: '#9b2c20', fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: 'rgba(255,255,255,0.82)', borderColor: 'rgba(20,60,44,0.11)', borderWidth: 1, borderRadius: 18, padding: 16, gap: 9 },
  section: { gap: 10 },
  listingTitle: { color: '#102d23', fontSize: 16, fontWeight: '800' },
  agentChoices: { borderTopWidth: 1, borderTopColor: '#e3eae6', paddingTop: 10, gap: 8 },
  agentChoice: { backgroundColor: '#f5f8f6', borderRadius: 10, padding: 11 },
  agentRequestRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  agentRequestCopy: { flex: 1, gap: 2 },
  agentAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#e5eee8' },
  agentChoiceName: { color: '#174b38', fontWeight: '800' },
  cancelText: { color: '#087f5b', fontWeight: '700', paddingVertical: 7 },
  error: { color: '#b42318', backgroundColor: '#fff2f0', borderRadius: 10, padding: 12 },
  success: { color: '#087f5b', backgroundColor: '#e6f4ec', borderRadius: 10, padding: 12 },
  disabled: { opacity: 0.6 },
});
