import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { Link, Stack, useFocusEffect, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import {
  decideOrganizationInvitation,
  getOrganizationInvitations,
  type OrganizationInvitation,
} from '@/constants/marketplaceApi';

export default function AgentOrganizationInvitationsScreen() {
  const { user, loading: authLoading } = useAuth();
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isAgent = user?.roles.includes('agent') === true;

  const refresh = useCallback(async () => {
    if (!isAgent) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      setInvitations(await getOrganizationInvitations());
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Organization invitations could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAgent]);

  useFocusEffect(useCallback(() => {
    if (authLoading) return undefined;
    setLoading(true);
    void refresh();
    return undefined;
  }, [authLoading, refresh]));

  const respond = async (invitation: OrganizationInvitation, status: 'accepted' | 'declined') => {
    setBusyId(invitation.id);
    setError(null);
    setMessage(null);
    try {
      await decideOrganizationInvitation(invitation.id, status);
      setMessage(status === 'accepted' ? 'Invitation accepted. Organization access is active.' : 'Invitation declined.');
      await refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The invitation response could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  const refreshList = () => {
    setRefreshing(true);
    void refresh();
  };

  const pending = invitations.filter((invitation) => invitation.status === 'pending');
  const accepted = invitations.filter((invitation) => invitation.status === 'accepted');
  const history = invitations.filter((invitation) => !['pending', 'accepted'].includes(invitation.status));

  if (authLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization access', headerShown: true }} />
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Loading organization access…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !isAgent) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Organization access', headerShown: true }} />
        <View style={styles.centered}>
          <Text accessibilityRole="header" style={styles.title}>Agent access required</Text>
          <Text style={styles.bodyText}>Organization invitations and membership are available to agent accounts.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Organization access', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl onRefresh={refreshList} refreshing={refreshing} tintColor="#087f5b" />}>
        <Text style={styles.eyebrow}>AGENT WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>Organizations & invitations</Text>
        <Text style={styles.bodyText}>Review invitation decisions, check membership status, and manage each accepted organization on its own page.</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {message ? <Text accessibilityRole="status" style={styles.success}>{message}</Text> : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Invitations to review</Text>
          {pending.map((invitation) => (
            <View key={invitation.id} style={styles.card}>
              <OrganizationHeading invitation={invitation} />
              <Text style={styles.meta}>Invited by {invitation.inviterName} · {invitation.organizationRole}</Text>
              <Text style={styles.meta}>
                Access offered: {invitation.canManageOrganization ? 'organization management' : 'agent access'}
                {invitation.canManageProperties ? ' and property management' : ''}
              </Text>
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null}
                  onPress={() => void respond(invitation, 'accepted')}
                  style={[styles.primaryButton, busyId !== null && styles.disabled]}>
                  <Text style={styles.primaryText}>{busyId === invitation.id ? 'Saving…' : 'Accept invitation'}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null}
                  onPress={() => void respond(invitation, 'declined')}
                  style={[styles.dangerButton, busyId !== null && styles.disabled]}>
                  <Text style={styles.dangerText}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ))}
          {!pending.length ? <Text style={styles.meta}>No invitations are waiting for your response.</Text> : null}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Accepted organizations</Text>
          {accepted.map((invitation) => (
            <View key={invitation.id} style={styles.card}>
              <OrganizationHeading invitation={invitation} />
              <Text style={styles.meta}>
                {invitation.organizationRole === 'manager' || invitation.canManageOrganization
                  ? 'Organization manager'
                  : 'Agent'}
                {invitation.canManageProperties ? ' · Can manage linked properties' : ' · Assigned properties only'}
              </Text>
              {invitation.accessRequestStatus ? (
                <Text style={styles.meta}>
                  Additional access request: {invitation.accessRequestStatus}
                  {invitation.requestedOrganizationRole === 'manager' ? ' · organization manager' : ''}
                  {invitation.requestedCanManageProperties ? ' · property management' : ''}
                </Text>
              ) : null}
              <Link href={`/agent-organization?id=${invitation.organizationId}` as Href} asChild>
                <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Open organization workspace</Text>
                </Pressable>
              </Link>
            </View>
          ))}
          {!accepted.length ? <Text style={styles.meta}>Accepted organizations will appear here with their current access.</Text> : null}
        </View>

        {history.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Invitation history</Text>
            {history.map((invitation) => (
              <View key={invitation.id} style={styles.historyRow}>
                <Text style={styles.agentName}>{invitation.organizationName}</Text>
                <Text style={styles.meta}>{invitation.status.replace(/_/g, ' ')} · {invitation.ownerName}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrganizationHeading({ invitation }: { invitation: OrganizationInvitation }) {
  return (
    <View style={styles.organizationHeading}>
      <Image
        source={invitation.profileImageUrl ? { uri: invitation.profileImageUrl } : require('../assets/images/makazi-go-icon.png')}
        style={styles.avatar}
      />
      <View style={styles.organizationCopy}>
        <Text style={styles.agentName}>{invitation.organizationName}</Text>
        <Text style={styles.meta}>{invitation.ownerName} · {invitation.organizationStatus.replace(/_/g, ' ')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 16 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#16352b', fontSize: 26, fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 14, lineHeight: 21 },
  section: { gap: 10 },
  sectionTitle: { color: '#16352b', fontSize: 18, fontWeight: '800' },
  card: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 9 },
  organizationHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  organizationCopy: { flex: 1, gap: 3 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#edf2ee' },
  agentName: { color: '#19392d', fontSize: 15, fontWeight: '700' },
  meta: { color: '#68796f', fontSize: 12, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  primaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  secondaryButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: '#b5c9c0', backgroundColor: '#f4faf6' },
  secondaryText: { color: '#245343', fontSize: 12, fontWeight: '700' },
  dangerButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: '#edc8c3', backgroundColor: '#fff4f2' },
  dangerText: { color: '#a33227', fontSize: 13, fontWeight: '700' },
  historyRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#e8eeea', gap: 3 },
  disabled: { opacity: 0.55 },
  error: { color: '#a33227', padding: 12, backgroundColor: '#fff1ef', borderRadius: 10 },
  success: { color: '#087f5b', fontSize: 13 },
});
