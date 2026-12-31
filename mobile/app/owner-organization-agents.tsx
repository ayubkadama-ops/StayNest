import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch } from 'react-native';
import { Link, Stack, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import RoleAvatar from '@/components/RoleAvatar';
import {
  getAgentDirectory,
  getOwnerOrganizations,
  inviteAgentToOrganization,
  updateOrganizationAgent,
  type AgentDirectoryItem,
  type OwnerManagedOrganization,
} from '@/constants/marketplaceApi';

export default function OwnerOrganizationAgentsScreen() {
  const params = useLocalSearchParams<{ businessId?: string | string[] }>();
  const rawId = Array.isArray(params.businessId) ? params.businessId[0] : params.businessId;
  const businessId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const { user, loading: authLoading } = useAuth();
  const [organizations, setOrganizations] = useState<OwnerManagedOrganization[]>([]);
  const [directory, setDirectory] = useState<AgentDirectoryItem[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [role, setRole] = useState<'agent' | 'manager'>('agent');
  const [canManageProperties, setCanManageProperties] = useState(true);
  const [accessDrafts, setAccessDrafts] = useState<Record<number, { organizationRole: 'agent' | 'manager'; canManageProperties: boolean }>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyAssignment, setBusyAssignment] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const isOwner = user?.roles.includes('property_owner') === true;
  const organization = organizations.find((item) => item.id === businessId) || null;

  const refresh = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [catalog, agents] = await Promise.all([getOwnerOrganizations(), getAgentDirectory(1)]);
      setOrganizations(catalog.organizations);
      setDirectory(agents.agents.filter((agent) => agent.id !== user?.id));
      if (businessId && !catalog.organizations.some((item) => item.id === businessId)) {
        throw new Error('This organization is not available in your owner workspace.');
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Organization agents could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [businessId, isOwner, user?.id]);

  useFocusEffect(useCallback(() => {
    if (authLoading) return undefined;
    void refresh();
    return undefined;
  }, [authLoading, refresh]));

  const inviteAgent = async () => {
    if (!organization || !selectedAgentId || busy) return;
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      await inviteAgentToOrganization(organization.id, {
        agentId: selectedAgentId,
        organizationRole: role,
        canManageProperties: role === 'manager' || canManageProperties,
      });
      setSelectedAgentId(null);
      setMessage('Invitation sent. The agent must accept before appearing on the public organization profile.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The agent invitation could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  const updateAgent = async (assignmentId: number, status: 'accepted' | 'suspended' | 'revoked') => {
    if (!organization || busyAssignment !== null) return;
    setBusyAssignment(assignmentId);
    setError(null);
    setMessage('');
    try {
      await updateOrganizationAgent(organization.id, assignmentId, { status });
      setMessage(status === 'accepted' ? 'Agent access reactivated.' : status === 'suspended' ? 'Agent access suspended.' : 'Agent removed.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Agent access could not be updated.');
    } finally {
      setBusyAssignment(null);
    }
  };

  const saveAgentAccess = async (agent: OwnerManagedOrganization['agents'][number]) => {
    if (!organization || agent.source !== 'independent' || busyAssignment !== null) return;
    const draft = accessDrafts[agent.assignmentId] || {
      organizationRole: agent.organizationRole,
      canManageProperties: agent.canManageProperties,
    };
    setBusyAssignment(agent.assignmentId);
    setError(null);
    setMessage('');
    try {
      await updateOrganizationAgent(organization.id, agent.assignmentId, {
        organizationRole: draft.organizationRole,
        canManageOrganization: draft.organizationRole === 'manager',
        canManageProperties: draft.organizationRole === 'manager' || draft.canManageProperties,
      });
      setAccessDrafts((current) => {
        const next = { ...current };
        delete next[agent.assignmentId];
        return next;
      });
      setMessage(`${[agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Agent'} access updated.`);
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Agent role and access could not be updated.');
    } finally {
      setBusyAssignment(null);
    }
  };

  const resolveAccessRequest = async (
    agent: OwnerManagedOrganization['agents'][number],
    decision: 'approved' | 'declined',
  ) => {
    if (!organization || busyAssignment !== null) return;
    setBusyAssignment(agent.assignmentId);
    setError(null);
    setMessage('');
    try {
      await updateOrganizationAgent(organization.id, agent.assignmentId, { accessRequestDecision: decision });
      setMessage(decision === 'approved' ? 'Additional organization access approved.' : 'Access request declined.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The access request could not be resolved.');
    } finally {
      setBusyAssignment(null);
    }
  };

  if (authLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization agents', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading organization agents…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !isOwner) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization agents', headerShown: true }} />
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Owner access required</Text>
          <Text style={styles.bodyText}>Only the organization owner can invite and manage organization agents.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Organization agents', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>OWNER WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>Manage organization agents</Text>
        {organization ? (
          <>
            <View style={styles.card}>
              <Image source={organization.profileImageUrl ? { uri: organization.profileImageUrl } : require('../assets/images/makazi-go-icon.png')} style={styles.organizationAvatar} />
              <Text style={styles.sectionTitle}>{organization.legalName}</Text>
              <Text style={styles.bodyText}>Invite existing agents, review access, and manage owner-created team accounts separately from organization registration.</Text>
              <Link href={`/owner-organization?businessId=${organization.id}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>Organization profile and settings</Text></Pressable>
              </Link>
              <Link href={`/agent-team?businessId=${organization.id}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>Create or manage owner-created team accounts</Text></Pressable>
              </Link>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Current agents</Text>
              {organization.agents.map((agent) => (
                <View key={`${agent.source}-${agent.assignmentId}`} style={styles.agentRow}>
                  <RoleAvatar
                    imageUrl={agent.profileImageUrl}
                    name={[agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.label}
                    roles={['agent']}
                    size={38}
                  />
                  <View style={styles.agentCopy}>
                    <Text style={styles.agentName}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.label}</Text>
                    <Text style={styles.meta}>{agent.email} · {agent.status.replace(/_/g, ' ')}</Text>
                    <Text style={styles.meta}>{agent.source === 'owner_created' ? 'Owner-created account' : `Independent agent · ${agent.organizationRole}`}</Text>
                    {agent.accessRequestStatus ? (
                      <Text style={styles.meta}>
                        Additional access request: {agent.accessRequestStatus}
                        {agent.requestedOrganizationRole === 'manager' ? ' · organization manager' : ''}
                        {agent.requestedCanManageProperties ? ' · property management' : ''}
                      </Text>
                    ) : null}
                  </View>
                  <Link
                    href={{
                      pathname: '/compose-message',
                      params: {
                        id: String(agent.userId),
                        name: [agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.label,
                      },
                    }}
                    asChild>
                    <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Message</Text>
                    </Pressable>
                  </Link>
                  {agent.source === 'independent' && agent.status !== 'revoked' ? (
                    <View style={styles.accessEditor}>
                      {agent.accessRequestStatus === 'pending' ? (
                        <View style={styles.requestCard}>
                          <Text style={styles.agentName}>Additional access requested</Text>
                          <Text style={styles.meta}>
                            Requested role: {agent.requestedOrganizationRole || agent.organizationRole}
                            {agent.requestedCanManageProperties ? ' · Manage linked properties' : ''}
                          </Text>
                          <View style={styles.actions}>
                            <Pressable
                              accessibilityRole="button"
                              disabled={busyAssignment !== null}
                              onPress={() => void resolveAccessRequest(agent, 'approved')}
                              style={[styles.primaryButton, busyAssignment !== null && styles.disabled]}>
                              <Text style={styles.primaryText}>
                                {busyAssignment === agent.assignmentId ? 'Saving…' : 'Approve request'}
                              </Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              disabled={busyAssignment !== null}
                              onPress={() => void resolveAccessRequest(agent, 'declined')}
                              style={[styles.dangerButton, busyAssignment !== null && styles.disabled]}>
                              <Text style={styles.dangerText}>Decline request</Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : null}
                      {(() => {
                        const draft = accessDrafts[agent.assignmentId] || {
                          organizationRole: agent.organizationRole,
                          canManageProperties: agent.canManageProperties,
                        };
                        return (
                          <>
                            <Text style={styles.meta}>Organization role</Text>
                            <View style={styles.roleChoices}>
                              {(['agent', 'manager'] as const).map((value) => (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: draft.organizationRole === value }}
                                  key={value}
                                  onPress={() => setAccessDrafts((current) => ({
                                    ...current,
                                    [agent.assignmentId]: { ...draft, organizationRole: value },
                                  }))}
                                  style={[styles.roleChoice, draft.organizationRole === value && styles.roleChoiceSelected]}>
                                  <Text style={[styles.roleChoiceText, draft.organizationRole === value && styles.roleChoiceTextSelected]}>
                                    {value === 'manager' ? 'Manager' : 'Agent'}
                                  </Text>
                                </Pressable>
                              ))}
                            </View>
                            {draft.organizationRole === 'manager' ? (
                              <Text style={styles.meta}>Managers can manage organization settings and linked properties.</Text>
                            ) : (
                              <View style={styles.permissionRow}>
                                <Text style={styles.meta}>May manage linked properties</Text>
                                <Switch
                                  accessibilityLabel="May manage linked properties"
                                  onValueChange={(value) => setAccessDrafts((current) => ({
                                    ...current,
                                    [agent.assignmentId]: { ...draft, canManageProperties: value },
                                  }))}
                                  value={draft.canManageProperties}
                                />
                              </View>
                            )}
                            <Pressable
                              accessibilityRole="button"
                              disabled={busyAssignment !== null}
                              onPress={() => void saveAgentAccess(agent)}
                              style={[styles.secondaryButton, busyAssignment !== null && styles.disabled]}>
                              <Text style={styles.secondaryText}>{busyAssignment === agent.assignmentId ? 'Saving access…' : 'Save role and access'}</Text>
                            </Pressable>
                          </>
                        );
                      })()}
                      <View style={styles.actions}>
                        {agent.status === 'accepted' ? (
                          <Pressable disabled={busyAssignment !== null} onPress={() => void updateAgent(agent.assignmentId, 'suspended')} style={styles.secondaryButton}>
                            <Text style={styles.secondaryText}>Suspend access</Text>
                          </Pressable>
                        ) : agent.status === 'suspended' ? (
                          <Pressable disabled={busyAssignment !== null} onPress={() => void updateAgent(agent.assignmentId, 'accepted')} style={styles.secondaryButton}>
                            <Text style={styles.secondaryText}>Reactivate access</Text>
                          </Pressable>
                        ) : null}
                        <Pressable disabled={busyAssignment !== null} onPress={() => void updateAgent(agent.assignmentId, 'revoked')} style={styles.dangerButton}>
                          <Text style={styles.dangerText}>{busyAssignment === agent.assignmentId ? 'Saving…' : 'Remove'}</Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                </View>
              ))}
              {!organization.agents.length ? <Text style={styles.meta}>No agents are assigned to this organization yet.</Text> : null}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Invite an existing agent</Text>
              <Text style={styles.bodyText}>Agent name, location, and profile photo are shown before you select someone.</Text>
              {directory.map((agent) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedAgentId === agent.id }}
                  key={agent.id}
                  onPress={() => setSelectedAgentId(agent.id)}
                  style={[styles.choice, selectedAgentId === agent.id && styles.choiceSelected]}>
                  <RoleAvatar
                    imageUrl={agent.profileImageUrl}
                    name={[agent.firstName, agent.lastName].filter(Boolean).join(' ')}
                    roles={['agent']}
                    size={38}
                  />
                  <View style={styles.agentCopy}>
                    <Text style={styles.agentName}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ')}</Text>
                    <Text style={styles.meta}>{agent.city || agent.agencyName || 'Independent Makazi Go agent'}</Text>
                  </View>
                  <Text style={styles.selectMark}>{selectedAgentId === agent.id ? '✓' : ''}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setRole((current) => current === 'agent' ? 'manager' : 'agent')} style={styles.toggle}>
                <Text style={styles.bodyText}>Organization role: {role} · tap to change</Text>
              </Pressable>
              {role === 'agent' ? (
                <Pressable onPress={() => setCanManageProperties((current) => !current)} style={styles.toggle}>
                  <Text style={styles.bodyText}>{canManageProperties ? '☑' : '☐'} May manage linked properties</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" disabled={busy || !selectedAgentId} onPress={() => void inviteAgent()} style={[styles.primaryButton, (busy || !selectedAgentId) && styles.disabled]}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Invite selected agent</Text>}
              </Pressable>
              {!directory.length ? <Text style={styles.meta}>No other active agents are available to invite.</Text> : null}
            </View>
          </>
        ) : (
          <View style={styles.card}>
            <Text style={styles.bodyText}>Choose an organization to manage its agent access.</Text>
            {organizations.map((item) => (
              <Link key={item.id} href={`/owner-organization-agents?businessId=${item.id}` as Href} asChild>
                <Pressable style={styles.choice}>
                  <Image source={item.profileImageUrl ? { uri: item.profileImageUrl } : require('../assets/images/makazi-go-icon.png')} style={styles.avatar} />
                  <Text style={styles.agentName}>{item.legalName}</Text>
                </Pressable>
              </Link>
            ))}
            {!organizations.length ? (
              <Link href="/owner-organization" asChild><Pressable style={styles.primaryButton}><Text style={styles.primaryText}>Register an organization</Text></Pressable></Link>
            ) : null}
          </View>
        )}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#16352b', fontSize: 26, fontWeight: '800' },
  sectionTitle: { color: '#16352b', fontSize: 18, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  meta: { color: '#68796f', fontSize: 12, lineHeight: 18 },
  card: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 10 },
  organizationAvatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#edf2ee' },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#edf2ee' },
  agentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  agentCopy: { flex: 1, gap: 3 },
  agentName: { color: '#19392d', fontSize: 14, fontWeight: '700' },
  actions: { gap: 6 },
  accessEditor: { width: '100%', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  requestCard: { gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#d8e7dc', backgroundColor: '#f5fbf6' },
  roleChoices: { flexDirection: 'row', gap: 8 },
  roleChoice: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: '#b5c9c0', backgroundColor: '#fff' },
  roleChoiceSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  roleChoiceText: { color: '#53665b', fontSize: 12, fontWeight: '700' },
  roleChoiceTextSelected: { color: '#087f5b' },
  permissionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderWidth: 1, borderColor: '#dce8df', borderRadius: 11 },
  choiceSelected: { borderColor: '#087f5b', backgroundColor: '#edf8f1' },
  selectMark: { color: '#087f5b', fontWeight: '800' },
  toggle: { paddingVertical: 6 },
  primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: '#b5c9c0', borderRadius: 10, backgroundColor: '#f4faf6' },
  secondaryText: { color: '#245343', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  dangerButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: '#edc8c3', borderRadius: 10, backgroundColor: '#fff4f2' },
  dangerText: { color: '#a33227', fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  error: { color: '#a33227', backgroundColor: '#fff1ef', padding: 12, borderRadius: 10 },
  success: { color: '#087f5b', fontSize: 13 },
});
