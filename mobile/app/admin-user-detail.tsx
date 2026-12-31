import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import AdminImagePreview from '@/components/AdminImagePreview';
import AdminWorkspaceHeader from '@/components/AdminWorkspaceHeader';
import RoleAvatar from '@/components/RoleAvatar';
import {
  assignAdminUserRole,
  decideAdminBusiness,
  getAdminBusinessDocumentUrl,
  getAdminUserDetail,
  permanentlyDeleteAdminUser,
  removeAdminUserRole,
  resolveMediaUrl,
  startAdminImpersonation,
  updateAdminUserStatus,
  type AdminUserDetail,
  type AdminUserStatus,
} from '@/constants/marketplaceApi';

const founderRoles = [
  'tenant',
  'property_owner',
  'agent',
  'agency',
  'developer',
  'verification_officer',
  'administrator',
];
const standardAdminRoles = ['tenant', 'property_owner', 'agent'];
const roleLabels: Record<string, string> = {
  tenant: 'Tenant',
  property_owner: 'Property owner',
  agent: 'Agent',
  agency: 'Agency',
  developer: 'Developer',
  verification_officer: 'Verification officer',
  administrator: 'Administrator',
};

function routeId(value: string | string[] | undefined): number | null {
  const parsed = Number(Array.isArray(value) ? value[0] : value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function formatValue(value: string | null | undefined): string {
  if (!value) return 'Not provided';
  const date = new Date(value);
  if (!Number.isNaN(date.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return date.toLocaleString();
  }
  return value;
}

export default function AdminUserDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const userId = routeId(params.id);
  const router = useRouter();
  const { user, loading: authLoading, refresh: refreshSession } = useAuth();
  const isAdministrator = Boolean(user?.roles.includes('administrator'));
  const isFounderConsole = isAdministrator && user?.id === null;
  const [account, setAccount] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (authLoading) return () => { active = false; };
    if (!isAdministrator) {
      setLoading(false);
      setAccount(null);
      return () => { active = false; };
    }
    if (!userId) {
      setAccount(null);
      setError('Choose a valid user account.');
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setAccount(null);
    setError(null);
    void getAdminUserDetail(userId)
      .then((result) => { if (active) setAccount(result); })
      .catch((requestError: unknown) => {
        if (active) {
          setAccount(null);
          setError(requestError instanceof Error ? requestError.message : 'Account details could not be loaded.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [authLoading, isAdministrator, refreshKey, userId]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  }, []);

  const changeStatus = async (status: AdminUserStatus) => {
    if (!account || busy) return;
    setBusy(true);
    setError(null);
    try {
      await updateAdminUserStatus(account.id, status);
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The account status could not be changed.');
    } finally {
      setBusy(false);
    }
  };

  const confirmStatusChange = (status: AdminUserStatus) => {
    if (!account) return;
    const description = status === 'active'
      ? 'This will reactivate the account.'
      : status === 'suspended'
        ? 'This will suspend the account and revoke its sessions.'
        : 'This will mark the account as deleted, revoke its sessions, and retain its record for audit and recovery.';
    Alert.alert(`Set account to ${status}?`, description, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status === 'deleted' ? 'Mark deleted' : 'Confirm',
        style: status === 'deleted' || status === 'suspended' ? 'destructive' : 'default',
        onPress: () => { void changeStatus(status); },
      },
    ]);
  };

  const confirmPermanentDeletion = () => {
    if (!account || busy) return;
    Alert.alert(
      'Permanently delete this account?',
      'This irreversibly removes the account and its linked records. Audit history is retained where possible. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Final confirmation', `Permanently delete ${account.email || `account #${account.id}`}?`, [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Permanently delete',
                style: 'destructive',
                onPress: () => {
                  setBusy(true);
                  setError(null);
                  void permanentlyDeleteAdminUser(account.id)
                    .then(() => router.replace('/admin-users'))
                    .catch((requestError: unknown) => {
                      setError(requestError instanceof Error ? requestError.message : 'The account could not be permanently deleted.');
                    })
                    .finally(() => setBusy(false));
                },
              },
            ]);
          },
        },
      ],
    );
  };

  if (authLoading || loading && isAdministrator) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading full account details…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAdministrator) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.centered}>
          <Text style={styles.title}>Administrator access required</Text>
          <Text style={styles.bodyText}>Sign in with an administrator account to inspect user details.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!account) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.centered}>
          <Text style={styles.title}>{error ? 'Could not load user details' : 'Account not found'}</Text>
          <Text accessibilityRole="alert" style={styles.bodyText}>{error || 'The account could not be found.'}</Text>
          {error ? (
            <Pressable
              accessibilityRole="button"
              disabled={loading}
              onPress={refresh}
              style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Try again</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={() => router.replace('/admin-users')} style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Back to users</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const fullName = [account.firstName, account.lastName].filter(Boolean).join(' ');
  const avatar = resolveMediaUrl(account.avatarUrl, 240);
  const canManageAccount = isFounderConsole || !account.roles.includes('administrator');
  const roleOptions = isFounderConsole ? founderRoles : standardAdminRoles;
  const changeRole = async (role: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (account.roles.includes(role)) await removeAdminUserRole(account.id, role);
      else await assignAdminUserRole(account.id, role);
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The role could not be changed.');
    } finally {
      setBusy(false);
    }
  };
  const confirmRoleChange = (role: string) => {
    const assigned = account.roles.includes(role);
    const label = roleLabels[role] || role;
    Alert.alert(
      `${assigned ? 'Remove' : 'Assign'} role?`,
      `${label} ${assigned ? 'will be removed from' : 'will be assigned to'} this account.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: assigned ? 'Remove' : 'Assign',
          style: assigned ? 'destructive' : 'default',
          onPress: () => { void changeRole(role); },
        },
      ],
    );
  };
  const confirmImpersonation = () => {
    if (!isFounderConsole || account.status !== 'active' || busy) return;
    Alert.alert(
      'Start impersonation?',
      `Your administrator session will switch to ${fullName || account.email || `account #${account.id}`}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            setBusy(true);
            setError(null);
            void startAdminImpersonation(account.id)
              .then(async () => {
                await refreshSession();
                router.replace('/(tabs)/account');
              })
              .catch((requestError: unknown) => {
                setError(requestError instanceof Error ? requestError.message : 'Impersonation could not be started.');
              })
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  };
  const reviewOrganization = async (businessId: number, status: 'verified' | 'rejected') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await decideAdminBusiness(
        businessId,
        status,
        status === 'rejected' ? 'Rejected by administrator after reviewing the organization documents.' : '',
      );
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The organization decision could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  const confirmOrganizationDecision = (businessId: number, status: 'verified' | 'rejected') => {
    Alert.alert(
      `${status === 'verified' ? 'Approve' : 'Reject'} organization?`,
      status === 'verified'
        ? 'This verifies the organization and allows eligible owner features.'
        : 'This rejects the organization. The owner can submit corrected documents later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: status === 'verified' ? 'Approve' : 'Reject',
          style: status === 'rejected' ? 'destructive' : 'default',
          onPress: () => { void reviewOrganization(businessId, status); },
        },
      ],
    );
  };
  const openOrganizationDocument = async (documentId: number) => {
    try {
      await Linking.openURL(await getAdminBusinessDocumentUrl(documentId));
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The organization document could not be opened.');
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'User details', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl onRefresh={refresh} refreshing={refreshing} tintColor="#087f5b" />}>
        <AdminWorkspaceHeader />
        <View style={styles.profileHeader}>
          {avatar ? (
            <AdminImagePreview title={`${fullName || 'User'} profile photo`} imageUrl={avatar}>
              <RoleAvatar imageUrl={avatar} name={fullName} roles={account.roles} size={72} />
            </AdminImagePreview>
          ) : (
            <RoleAvatar name={fullName} roles={account.roles} size={72} />
          )}
          <View style={styles.profileCopy}>
            <Text style={styles.eyebrow}>ACCOUNT #{account.id}</Text>
            <Text accessibilityRole="header" style={styles.title}>{account.displayName || fullName || account.email || 'Unnamed account'}</Text>
            <Text style={styles.bodyText}>{account.status.toUpperCase()} · {account.roles.join(', ') || 'No assigned roles'}</Text>
          </View>
        </View>

        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {busy ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : null}
        <View style={styles.actions}>
          {canManageAccount ? (
            <>
              {account.status === 'active' ? (
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirmStatusChange('suspended')} style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Suspend</Text>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirmStatusChange('active')} style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Reactivate</Text>
                </Pressable>
              )}
              {account.status !== 'deleted' ? (
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirmStatusChange('deleted')} style={styles.secondaryButton}>
                  <Text style={styles.secondaryText}>Mark deleted</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" disabled={busy} onPress={confirmPermanentDeletion} style={styles.dangerButton}>
                <Text style={styles.dangerText}>Permanently delete</Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.note}>Only the founder administrator can manage another administrator account.</Text>
          )}
          {isFounderConsole && account.status === 'active' ? (
            <Pressable accessibilityRole="button" disabled={busy} onPress={confirmImpersonation} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Impersonate user</Text>
            </Pressable>
          ) : null}
          {!isFounderConsole ? (
            <Text style={styles.note}>Impersonation requires the founder administrator session.</Text>
          ) : account.status !== 'active' ? (
            <Text style={styles.note}>Only active accounts can be impersonated.</Text>
          ) : null}
        </View>

        <DetailSection title="Contact and profile">
          <DetailRow label="Email" value={account.email} />
          <DetailRow label="Phone" value={account.phone} />
          <DetailRow label="Username" value={account.username} />
          <DetailRow label="Address" value={[account.addressLine1, account.addressLine2, account.city, account.countryCode].filter(Boolean).join(', ') || null} />
          <DetailRow label="Profile biography" value={account.bio} />
          <DetailRow label="Language / currency" value={[account.preferredLanguage, account.preferredCurrency].filter(Boolean).join(' / ') || null} />
          <DetailRow label="Timezone" value={account.timezone} />
        </DetailSection>

        <DetailSection title="Account and security">
          <DetailRow label="Email verified" value={formatValue(account.emailVerifiedAt)} />
          <DetailRow label="Phone verified" value={formatValue(account.phoneVerifiedAt)} />
          <DetailRow label="MFA" value={account.mfaEnabled ? 'Enabled' : 'Not enabled'} />
          <DetailRow label="Last sign-in" value={formatValue(account.lastLoginAt)} />
          <DetailRow label="Created" value={formatValue(account.createdAt)} />
          <DetailRow label="Last updated" value={formatValue(account.updatedAt)} />
          <DetailRow label="Deleted" value={formatValue(account.deletedAt)} />
        </DetailSection>

        <DetailSection title="Roles and access">
          {canManageAccount ? roleOptions.map((role) => {
            const assigned = account.roles.includes(role);
            return (
              <View key={role} style={styles.roleRow}>
                <Text style={styles.detailValue}>{roleLabels[role] || role}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${assigned ? 'Remove' : 'Assign'} ${roleLabels[role] || role} role`}
                  disabled={busy}
                  onPress={() => confirmRoleChange(role)}
                  style={[styles.roleButton, assigned && styles.roleRemoveButton]}>
                  <Text style={[styles.roleButtonText, assigned && styles.roleRemoveText]}>
                    {assigned ? 'Remove' : 'Assign'}
                  </Text>
                </Pressable>
              </View>
            );
          }) : (
            <Text style={styles.note}>Only the founder administrator can change roles on another administrator account.</Text>
          )}
          {!isFounderConsole ? (
            <Text style={styles.note}>Role changes require Role and security access. Administrator, agency, developer, and verification-officer roles require founder access.</Text>
          ) : null}
        </DetailSection>

        <DetailSection title="Professional and marketplace activity">
          <DetailRow label="Agency" value={account.agencyName} />
          <DetailRow label="Agent phone" value={account.agentPhone} />
          <DetailRow label="Agent biography" value={account.agentBio} />
          <DetailRow label="Listings" value={String(account.listingCount)} />
          <DetailRow label="Bookings" value={String(account.bookingCount)} />
        </DetailSection>

        <DetailSection title="Identity verification">
          <DetailRow label="Status" value={account.identityVerificationStatus} />
          <DetailRow label="Document type" value={account.identityDocumentType} />
          <DetailRow label="Document ending" value={account.identityDocumentLast4 ? `•••• ${account.identityDocumentLast4}` : null} />
          <Text style={styles.note}>Document images and full identification numbers are intentionally not shown on this screen.</Text>
        </DetailSection>

        {account.roles.includes('property_owner') ? (
          <DetailSection title="Owner organizations">
            {account.ownerOrganizations.length ? account.ownerOrganizations.map((organization) => (
              <View key={organization.id} style={styles.organizationCard}>
                <View style={styles.organizationHeading}>
                  {organization.profileImageUrl ? (
                    <AdminImagePreview title={`${organization.legalName} profile photo`} imageUrl={resolveMediaUrl(organization.profileImageUrl, 120)}>
                      <Image source={{ uri: resolveMediaUrl(organization.profileImageUrl, 120) || undefined }} style={styles.organizationAvatar} />
                    </AdminImagePreview>
                  ) : null}
                  <View style={styles.organizationCopy}>
                    <Text style={styles.detailValue}>{organization.legalName}</Text>
                    <Text style={styles.meta}>{`#${organization.id} · ${organization.status.toUpperCase()} · ${organization.publicProfileEnabled ? 'Public profile' : 'Private profile'}`}</Text>
                    <Text style={styles.meta}>{`Registration: ${organization.registrationNumber || 'Not provided'}`}</Text>
                  </View>
                </View>
                {organization.documents.length ? organization.documents.map((document) => (
                  <View key={document.id} style={styles.organizationRow}>
                    <View style={styles.organizationCopy}>
                      <Text style={styles.detailValue}>{document.documentType.replaceAll('_', ' ')}</Text>
                      <Text style={styles.meta}>{document.filename || formatValue(document.createdAt)}</Text>
                    </View>
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void openOrganizationDocument(document.id); }} style={styles.roleButton}>
                      <Text style={styles.roleButtonText}>View</Text>
                    </Pressable>
                  </View>
                )) : <Text style={styles.note}>No current organization documents.</Text>}
                <Text style={styles.meta}>{`${organization.properties.length} properties · ${organization.agents.length} agents`}</Text>
                {organization.properties.map((property) => (
                  <View key={property.id} style={styles.activityRow}>
                    <Text style={styles.activityTitle}>{property.title}</Text>
                    <Text style={styles.meta}>{[property.propertyType, property.city, property.status.replaceAll('_', ' ')].filter(Boolean).join(' · ')}</Text>
                  </View>
                ))}
                {organization.agents.length ? organization.agents.map((agent) => (
                  <View key={`${organization.id}-${agent.userId}`} style={styles.agentRow}>
                    {agent.profileImageUrl ? (
                      <RoleAvatar
                        imageUrl={resolveMediaUrl(agent.profileImageUrl, 80)}
                        name={[agent.firstName, agent.lastName].filter(Boolean).join(' ')}
                        roles={['agent']}
                        size={34}
                      />
                    ) : null}
                    <View style={styles.organizationCopy}>
                      <Text style={styles.detailValue}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ') || agent.email || `Agent #${agent.userId}`}</Text>
                      <Text style={styles.meta}>{[agent.city, agent.organizationRole, agent.status].filter(Boolean).join(' · ')}</Text>
                      <Text style={styles.meta}>{`Organization access: ${agent.canManageOrganization ? 'manage' : 'no'} · Property access: ${agent.canManageProperties ? 'manage' : 'no'}`}</Text>
                    </View>
                  </View>
                )) : null}
                {organization.status !== 'verified' ? (
                  <View style={styles.organizationActions}>
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirmOrganizationDecision(organization.id, 'verified')} style={styles.roleButton}>
                      <Text style={styles.roleButtonText}>Approve organization</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => confirmOrganizationDecision(organization.id, 'rejected')} style={[styles.roleButton, styles.roleRemoveButton]}>
                      <Text style={[styles.roleButtonText, styles.roleRemoveText]}>Reject</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            )) : <Text style={styles.bodyText}>This owner has not registered an organization.</Text>}
          </DetailSection>
        ) : null}

        <DetailSection title="Recent account history">
          {account.activity.length ? account.activity.map((item, index) => (
            <View key={`${item.action}-${item.entityId ?? 'none'}-${item.createdAt ?? index}`} style={styles.activityRow}>
              <Text style={styles.activityTitle}>{item.action.replaceAll('_', ' ')}</Text>
              <Text style={styles.meta}>{`${item.entityType}${item.entityId ? ` #${item.entityId}` : ''} · ${formatValue(item.createdAt)}`}</Text>
            </View>
          )) : <Text style={styles.bodyText}>No recorded account activity.</Text>}
        </DetailSection>

        <Pressable accessibilityRole="button" onPress={() => router.replace('/admin-users')} style={styles.backButton}>
          <Text style={styles.secondaryText}>Back to people and access</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{formatValue(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { padding: 18, paddingTop: 64, paddingBottom: 120, gap: 12 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  profileCopy: { flex: 1 },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#e5eee8' },
  avatarFallback: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 36, backgroundColor: '#e5eee8' },
  avatarText: { color: '#087f5b', fontSize: 22, fontWeight: '800' },
  eyebrow: { color: '#087f5b', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { marginTop: 4, color: '#173222', fontSize: 22, lineHeight: 28, fontWeight: '800' },
  bodyText: { marginTop: 5, color: '#53665b', fontSize: 13, lineHeight: 19 },
  error: { padding: 12, borderRadius: 12, backgroundColor: '#fff2ef', color: '#a12622', fontSize: 13, lineHeight: 19 },
  loader: { marginVertical: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  secondaryButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: '#c7d8cd', backgroundColor: '#fff' },
  secondaryText: { color: '#365347', fontSize: 12, fontWeight: '700' },
  dangerButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#a12622' },
  dangerText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  section: { padding: 15, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff', gap: 10 },
  organizationCard: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e5eee8', gap: 10 },
  organizationHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  organizationAvatar: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#e5eee8' },
  organizationCopy: { flex: 1, gap: 2 },
  organizationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  organizationActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  agentRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#edf2ee' },
  agentAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#e5eee8' },
  sectionTitle: { color: '#173222', fontSize: 15, fontWeight: '800' },
  roleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#edf2ee' },
  roleButton: { minWidth: 70, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#087f5b' },
  roleRemoveButton: { backgroundColor: '#fff0ed' },
  roleButtonText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  roleRemoveText: { color: '#a43b2a' },
  detailRow: { gap: 3 },
  detailLabel: { color: '#718178', fontSize: 11, fontWeight: '700' },
  detailValue: { color: '#253d31', fontSize: 13, lineHeight: 19 },
  note: { color: '#718178', fontSize: 11, lineHeight: 16 },
  activityRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#edf2ee' },
  activityTitle: { color: '#253d31', fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  meta: { marginTop: 3, color: '#718178', fontSize: 11, lineHeight: 16 },
  backButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#c7d8cd', backgroundColor: '#fff' },
  primaryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 14, paddingHorizontal: 18, borderRadius: 999, backgroundColor: '#087f5b' },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
});
