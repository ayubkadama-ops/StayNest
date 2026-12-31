import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Switch } from 'react-native';
import { Link, Stack, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import RoleAvatar from '@/components/RoleAvatar';
import {
  assignOrganizationListingAgent,
  getAgentDirectory,
  getAgentOrganization,
  inviteAgentToOrganization,
  requestAgentOrganizationAccess,
  updateOrganizationAgent,
  type AgentDirectoryItem,
  type AgentOrganizationDetails,
} from '@/constants/marketplaceApi';

type MemberDraft = { organizationRole: 'agent' | 'manager'; canManageProperties: boolean };

export default function AgentOrganizationScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const organizationId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const { user, loading: authLoading } = useAuth();
  const [details, setDetails] = useState<AgentOrganizationDetails | null>(null);
  const [directory, setDirectory] = useState<AgentDirectoryItem[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [inviteRole, setInviteRole] = useState<'agent' | 'manager'>('agent');
  const [inviteCanManageProperties, setInviteCanManageProperties] = useState(true);
  const [requestManager, setRequestManager] = useState(false);
  const [requestProperties, setRequestProperties] = useState(false);
  const [memberDrafts, setMemberDrafts] = useState<Record<number, MemberDraft>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isAgent = user?.roles.includes('agent') === true;
  const canManageOrganization = details?.access.canManageOrganization === true;

  const refresh = useCallback(async () => {
    if (!isAgent || !organizationId) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const currentDetails = await getAgentOrganization(organizationId);
      setDetails(currentDetails);
      setRequestManager(currentDetails.access.organizationRole !== 'manager');
      setRequestProperties(!currentDetails.access.canManageProperties);
      if (currentDetails.access.canManageOrganization) {
        const catalog = await getAgentDirectory(1);
        setDirectory(catalog.agents.filter((agent) => agent.id !== user?.id));
      } else {
        setDirectory([]);
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The organization workspace could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAgent, organizationId, user?.id]);

  useFocusEffect(useCallback(() => {
    if (authLoading) return undefined;
    setLoading(true);
    void refresh();
    return undefined;
  }, [authLoading, refresh]));

  const sendAccessRequest = async () => {
    if (!details || !organizationId || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await requestAgentOrganizationAccess(organizationId, {
        organizationRole: requestManager ? 'manager' : details.access.organizationRole,
        canManageProperties: requestProperties || details.access.canManageProperties,
      });
      setMessage('Your additional access request was sent to the organization owner and managers.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The access request could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  const inviteAgent = async () => {
    if (!details || !organizationId || !selectedAgentId || busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await inviteAgentToOrganization(organizationId, {
        agentId: selectedAgentId,
        organizationRole: inviteRole,
        canManageProperties: inviteRole === 'manager' || inviteCanManageProperties,
      });
      setSelectedAgentId(null);
      setMessage('Organization invitation sent.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The agent invitation could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  const updateMember = async (
    memberId: number,
    input: Parameters<typeof updateOrganizationAgent>[2],
    successMessage: string,
  ) => {
    if (!organizationId || busyMemberId !== null) return;
    setBusyMemberId(memberId);
    setError(null);
    setMessage(null);
    try {
      await updateOrganizationAgent(organizationId, memberId, input);
      setMessage(successMessage);
      setMemberDrafts((current) => {
        const next = { ...current };
        delete next[memberId];
        return next;
      });
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The organization access update could not be saved.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const assignProperty = async (propertyId: number, agentId: number | null) => {
    if (!organizationId || busyMemberId !== null) return;
    setBusyMemberId(propertyId);
    setError(null);
    setMessage(null);
    try {
      await assignOrganizationListingAgent(organizationId, propertyId, agentId);
      setMessage('Property assignment updated.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The property assignment could not be updated.');
    } finally {
      setBusyMemberId(null);
    }
  };

  const refreshPage = () => {
    setRefreshing(true);
    void refresh();
  };

  if (authLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization workspace', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading organization workspace…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !isAgent || !details) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization workspace', headerShown: true }} />
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Organization unavailable</Text>
          <Text style={styles.bodyText}>{error || 'This page is available only to an agent with accepted organization access.'}</Text>
          <Link href="/agent-organization-invitations" asChild>
            <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>View invitations and organizations</Text></Pressable>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  const activeMembers = details.members.filter((member) => member.status === 'accepted');

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: details.organization.legalName, headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl onRefresh={refreshPage} refreshing={refreshing} tintColor="#087f5b" />}>
        <View style={styles.heading}>
          <Image
            source={details.organization.profileImageUrl ? { uri: details.organization.profileImageUrl } : require('../assets/images/makazi-go-icon.png')}
            style={styles.organizationAvatar}
          />
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>AGENT ORGANIZATION WORKSPACE</Text>
            <Text accessibilityRole="header" style={styles.title}>{details.organization.legalName}</Text>
            <Text style={styles.meta}>Owner: {details.organization.ownerName} · {details.organization.status.replace(/_/g, ' ')}</Text>
          </View>
        </View>
        <Pressable accessibilityRole="button" onPress={refreshPage} style={styles.refreshButton}>
          <Text style={styles.refreshText}>{refreshing ? 'Refreshing…' : 'Refresh organization'}</Text>
        </Pressable>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Your current access</Text>
          <View style={styles.accessPills}>
            <AccessPill label={details.access.organizationRole === 'manager' || details.access.canManageOrganization ? 'Organization manager' : 'Agent'} active />
            <AccessPill label={details.access.canManageProperties ? 'Manage linked properties' : 'Assigned properties only'} active={details.access.canManageProperties} />
          </View>
          <Text style={styles.bodyText}>
            The owner controls your role and permissions. You can review your current scope here and request an upgrade when needed.
          </Text>
          {details.access.accessRequestStatus === 'pending' ? (
            <View style={styles.requestNotice}>
              <Text style={styles.agentName}>Access request pending</Text>
              <Text style={styles.meta}>
                Requested: {details.access.requestedOrganizationRole || details.access.organizationRole}
                {details.access.requestedCanManageProperties ? ' · property management' : ''}
              </Text>
            </View>
          ) : !details.access.canManageOrganization || !details.access.canManageProperties ? (
            <View style={styles.requestCard}>
              <Text style={styles.agentName}>Request additional access</Text>
              {details.access.organizationRole !== 'manager' && !details.access.canManageOrganization ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: requestManager }}
                  onPress={() => setRequestManager((value) => !value)}
                  style={styles.checkRow}>
                  <Text style={styles.checkMark}>{requestManager ? '✓' : '○'}</Text>
                  <Text style={styles.bodyText}>Organization manager access</Text>
                </Pressable>
              ) : null}
              {!details.access.canManageProperties ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: requestProperties }}
                  onPress={() => setRequestProperties((value) => !value)}
                  style={styles.checkRow}>
                  <Text style={styles.checkMark}>{requestProperties ? '✓' : '○'}</Text>
                  <Text style={styles.bodyText}>Manage linked properties</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={busy || (!requestManager && !requestProperties)}
                onPress={() => void sendAccessRequest()}
                style={[styles.primaryButton, (busy || (!requestManager && !requestProperties)) && styles.disabled]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Send access request</Text>}
              </Pressable>
            </View>
          ) : null}
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>Organization properties</Text>
          {details.properties.map((property) => (
            <View key={property.id} style={styles.itemCard}>
              <View style={styles.itemHeading}>
                <Text style={styles.agentName}>{property.title}</Text>
                <Text style={styles.status}>{property.status.replace(/_/g, ' ')}</Text>
              </View>
              <Text style={styles.meta}>{[property.propertyType, property.city, property.transactionType].filter(Boolean).join(' · ')}</Text>
              {property.canManage ? <Text style={styles.meta}>You can manage this property.</Text> : <Text style={styles.meta}>Assigned to you by the organization owner.</Text>}
              {property.canManage ? (
                <Link href={{ pathname: '/agent-listing', params: { id: String(property.id) } } as Href} asChild>
                  <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>Open property controls</Text>
                  </Pressable>
                </Link>
              ) : null}
              {canManageOrganization ? (
                <View style={styles.assignmentList}>
                  <Text style={styles.meta}>Assign property to an active member</Text>
                  <View style={styles.assignmentChoices}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyMemberId !== null}
                      onPress={() => void assignProperty(property.id, null)}
                      style={[styles.assignmentChoice, property.assignedAgentId === null && styles.assignmentSelected]}>
                      <Text style={styles.assignmentText}>Unassigned</Text>
                    </Pressable>
                    {activeMembers.map((member) => (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyMemberId !== null}
                        key={member.id}
                        onPress={() => void assignProperty(property.id, member.userId)}
                        style={[styles.assignmentChoice, property.assignedAgentId === member.userId && styles.assignmentSelected]}>
                        <Text style={styles.assignmentText}>{member.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          ))}
          {!details.properties.length ? <Text style={styles.meta}>No properties are linked to this organization.</Text> : null}
        </View>

        {canManageOrganization ? (
          <>
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Invitations and members</Text>
              {details.members.map((member) => {
                const draft = memberDrafts[member.id] || {
                  organizationRole: member.organizationRole,
                  canManageProperties: member.canManageProperties,
                };
                return (
                  <View key={member.id} style={styles.itemCard}>
                    <View style={styles.memberHeading}>
                      <RoleAvatar imageUrl={member.profileImageUrl} name={member.name} roles={['agent']} size={34} />
                      <View style={styles.memberCopy}>
                        <Text style={styles.agentName}>{member.name}</Text>
                        <Text style={styles.meta}>{member.status.replace(/_/g, ' ')} · {member.organizationRole}</Text>
                      </View>
                    </View>
                    {member.accessRequestStatus === 'pending' ? (
                      <View style={styles.requestNotice}>
                        <Text style={styles.agentName}>Requested additional access</Text>
                        <Text style={styles.meta}>
                          {member.requestedOrganizationRole || member.organizationRole}
                          {member.requestedCanManageProperties ? ' · property management' : ''}
                        </Text>
                        <View style={styles.actions}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busyMemberId !== null}
                            onPress={() => void updateMember(member.id, { accessRequestDecision: 'approved' }, 'Additional access approved.')}
                            style={[styles.primaryButton, busyMemberId !== null && styles.disabled]}>
                            <Text style={styles.primaryText}>Approve</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busyMemberId !== null}
                            onPress={() => void updateMember(member.id, { accessRequestDecision: 'declined' }, 'Access request declined.')}
                            style={[styles.dangerButton, busyMemberId !== null && styles.disabled]}>
                            <Text style={styles.dangerText}>Decline</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                    {member.status === 'accepted' ? (
                      <>
                        <View style={styles.permissionRow}>
                          <Text style={styles.meta}>Organization role</Text>
                          <View style={styles.roleChoices}>
                            {(['agent', 'manager'] as const).map((role) => (
                              <Pressable
                                accessibilityRole="button"
                                accessibilityState={{ selected: draft.organizationRole === role }}
                                key={role}
                                onPress={() => setMemberDrafts((current) => ({
                                  ...current,
                                  [member.id]: { ...draft, organizationRole: role },
                                }))}
                                style={[styles.roleChoice, draft.organizationRole === role && styles.roleChoiceSelected]}>
                                <Text style={[styles.roleText, draft.organizationRole === role && styles.roleTextSelected]}>{role}</Text>
                              </Pressable>
                            ))}
                          </View>
                        </View>
                        {draft.organizationRole === 'agent' ? (
                          <View style={styles.permissionRow}>
                            <Text style={styles.meta}>Manage linked properties</Text>
                            <Switch
                              onValueChange={(value) => setMemberDrafts((current) => ({
                                ...current,
                                [member.id]: { ...draft, canManageProperties: value },
                              }))}
                              value={draft.canManageProperties}
                            />
                          </View>
                        ) : <Text style={styles.meta}>Managers can manage organization settings and linked properties.</Text>}
                        <Pressable
                          accessibilityRole="button"
                          disabled={busyMemberId !== null}
                          onPress={() => void updateMember(member.id, {
                            organizationRole: draft.organizationRole,
                            canManageOrganization: draft.organizationRole === 'manager',
                            canManageProperties: draft.organizationRole === 'manager' || draft.canManageProperties,
                          }, 'Member permissions updated.')}
                          style={[styles.secondaryButton, busyMemberId !== null && styles.disabled]}>
                          <Text style={styles.secondaryText}>Save role and permissions</Text>
                        </Pressable>
                      </>
                    ) : null}
                    <View style={styles.actions}>
                      {member.status === 'accepted' ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={busyMemberId !== null}
                          onPress={() => void updateMember(member.id, { status: 'suspended' }, 'Member access suspended.')}
                          style={styles.secondaryButton}>
                          <Text style={styles.secondaryText}>Suspend</Text>
                        </Pressable>
                      ) : member.status === 'suspended' ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={busyMemberId !== null}
                          onPress={() => void updateMember(member.id, { status: 'accepted' }, 'Member access restored.')}
                          style={styles.secondaryButton}>
                          <Text style={styles.secondaryText}>Reactivate</Text>
                        </Pressable>
                      ) : null}
                      {['accepted', 'pending', 'suspended'].includes(member.status) ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={busyMemberId !== null}
                          onPress={() => void updateMember(member.id, { status: 'revoked' }, 'Member removed from the organization.')}
                          style={styles.dangerButton}>
                          <Text style={styles.dangerText}>Remove</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
              {!details.members.length ? <Text style={styles.meta}>No agents are currently invited or assigned.</Text> : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Invite an agent</Text>
              {directory.map((agent) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedAgentId === agent.id }}
                  key={agent.id}
                  onPress={() => setSelectedAgentId(agent.id)}
                  style={[styles.directoryChoice, selectedAgentId === agent.id && styles.roleChoiceSelected]}>
                  <RoleAvatar
                    imageUrl={agent.profileImageUrl}
                    name={[agent.firstName, agent.lastName].filter(Boolean).join(' ')}
                    roles={['agent']}
                    size={34}
                  />
                  <View style={styles.memberCopy}>
                    <Text style={styles.agentName}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ')}</Text>
                    <Text style={styles.meta}>{agent.city || agent.agencyName || 'Independent agent'}</Text>
                  </View>
                  <Text style={styles.checkMark}>{selectedAgentId === agent.id ? '✓' : ''}</Text>
                </Pressable>
              ))}
              <View style={styles.permissionRow}>
                <Text style={styles.meta}>Invitation role</Text>
                <View style={styles.roleChoices}>
                  {(['agent', 'manager'] as const).map((role) => (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: inviteRole === role }}
                      key={role}
                      onPress={() => setInviteRole(role)}
                      style={[styles.roleChoice, inviteRole === role && styles.roleChoiceSelected]}>
                      <Text style={[styles.roleText, inviteRole === role && styles.roleTextSelected]}>{role}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              {inviteRole === 'agent' ? (
                <View style={styles.permissionRow}>
                  <Text style={styles.meta}>Manage linked properties</Text>
                  <Switch onValueChange={setInviteCanManageProperties} value={inviteCanManageProperties} />
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={busy || !selectedAgentId}
                onPress={() => void inviteAgent()}
                style={[styles.primaryButton, (busy || !selectedAgentId) && styles.disabled]}>
                <Text style={styles.primaryText}>{busy ? 'Sending invitation…' : 'Send organization invitation'}</Text>
              </Pressable>
            </View>
          </>
        ) : null}

        <Link href="/agent-organization-invitations" asChild>
          <Pressable accessibilityRole="link" style={styles.secondaryButton}>
            <Text style={styles.secondaryText}>Back to invitations and organizations</Text>
          </Pressable>
        </Link>
      </ScrollView>
    </SafeAreaView>
  );
}

function AccessPill({ label, active }: { label: string; active: boolean }) {
  return (
    <View style={[styles.accessPill, active ? styles.accessPillActive : styles.accessPillMuted]}>
      <Text style={[styles.accessPillText, active ? styles.accessPillTextActive : styles.accessPillTextMuted]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  headingCopy: { flex: 1, gap: 4 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: '#16352b', fontSize: 24, fontWeight: '800' },
  sectionTitle: { color: '#16352b', fontSize: 18, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  meta: { color: '#68796f', fontSize: 12, lineHeight: 18 },
  organizationAvatar: { width: 62, height: 62, borderRadius: 31, backgroundColor: '#edf2ee' },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#edf2ee' },
  card: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 10 },
  section: { gap: 10 },
  itemCard: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 9 },
  itemHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  memberHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  memberCopy: { flex: 1, gap: 3 },
  agentName: { color: '#19392d', fontSize: 14, fontWeight: '700' },
  status: { color: '#087f5b', fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  accessPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  accessPill: { borderRadius: 30, paddingHorizontal: 10, paddingVertical: 6 },
  accessPillActive: { backgroundColor: '#eaf7ef' },
  accessPillMuted: { backgroundColor: '#f1f3f2' },
  accessPillText: { fontSize: 11, fontWeight: '700' },
  accessPillTextActive: { color: '#087f5b' },
  accessPillTextMuted: { color: '#68796f' },
  requestCard: { gap: 9, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#d8e7dc', backgroundColor: '#f5fbf6' },
  requestNotice: { gap: 5, padding: 11, borderRadius: 11, backgroundColor: '#f3f8f4' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 },
  checkMark: { color: '#087f5b', fontSize: 17, fontWeight: '800', width: 22 },
  primaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { minHeight: 39, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#b5c9c0', backgroundColor: '#f4faf6' },
  secondaryText: { color: '#245343', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  dangerButton: { minHeight: 39, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: '#edc8c3', backgroundColor: '#fff4f2' },
  dangerText: { color: '#a33227', fontSize: 12, fontWeight: '700' },
  refreshButton: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: '#eaf7ef' },
  refreshText: { color: '#087f5b', fontSize: 12, fontWeight: '700' },
  permissionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  roleChoices: { flexDirection: 'row', gap: 7 },
  roleChoice: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 9, borderWidth: 1, borderColor: '#b5c9c0', backgroundColor: '#fff' },
  roleChoiceSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  roleText: { color: '#53665b', fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  roleTextSelected: { color: '#087f5b' },
  actions: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' },
  assignmentList: { gap: 7, paddingTop: 7, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  assignmentChoices: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  assignmentChoice: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: '#d4e0d8', backgroundColor: '#fff' },
  assignmentSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  assignmentText: { color: '#365347', fontSize: 11, fontWeight: '700' },
  directoryChoice: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 9, borderWidth: 1, borderColor: '#dce8df', borderRadius: 11 },
  disabled: { opacity: 0.55 },
  error: { color: '#a33227', padding: 12, backgroundColor: '#fff1ef', borderRadius: 10 },
  success: { color: '#087f5b', fontSize: 13 },
});
