import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Href, Link, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import AdminImagePreview from '@/components/AdminImagePreview';
import AdminWorkspaceHeader from '@/components/AdminWorkspaceHeader';
import {
  getAdminUsers,
  assignAdminUserRole,
  removeAdminUserRole,
  resolveMediaUrl,
  resetAdminUserMfa,
  startAdminImpersonation,
  updateAdminUserStatus,
  verifyAdminUserEmail,
  type AdminUser,
  type AdminUserStatus,
} from '@/constants/marketplaceApi';

const userStatuses: { label: string; value: AdminUserStatus | 'all' }[] = [
  { label: 'All users', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Active', value: 'active' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Deleted', value: 'deleted' },
];

const roleLabels: Record<string, string> = {
  tenant: 'Tenant',
  property_owner: 'Property owner',
  agent: 'Agent',
  agency: 'Agency',
  developer: 'Developer',
  verification_officer: 'Verification officer',
  administrator: 'Administrator',
};

export default function AdminUsersScreen() {
  const { user, loading: authLoading, refresh: refreshSession } = useAuth();
  const router = useRouter();
  const isAdministrator = Boolean(user?.roles.includes('administrator'));
  const isFounderConsole = isAdministrator && user?.id === null;
  const [status, setStatus] = useState<AdminUserStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const listRequestIdRef = useRef(0);
  const loadingMoreRequestRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const requestId = ++listRequestIdRef.current;
    loadingMoreRequestRef.current = null;
    setLoadingMore(false);
    if (authLoading || !isAdministrator) {
      setLoading(authLoading);
      setUsers([]);
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setUsers([]);
    setHasMore(false);
    setError(null);
    void getAdminUsers(status, appliedQuery, 0)
      .then((result) => {
        if (active) {
          setUsers(result.users);
          setHasMore(result.hasMore);
        }
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setUsers([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'Administrator accounts could not be loaded.',
        );
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [authLoading, isAdministrator, refreshKey, status, appliedQuery]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };

  const loadMoreUsers = useCallback(async () => {
    const requestId = listRequestIdRef.current;
    if (!isAdministrator || !hasMore || loading || refreshing || loadingMoreRequestRef.current === requestId) return;
    loadingMoreRequestRef.current = requestId;
    setLoadingMore(true);
    try {
      const result = await getAdminUsers(status, appliedQuery, users.length);
      if (requestId !== listRequestIdRef.current) return;
      setUsers((current) => [...current, ...result.users]);
      setHasMore(result.hasMore);
    } catch (requestError: unknown) {
      if (requestId !== listRequestIdRef.current) return;
      setError(requestError instanceof Error ? requestError.message : 'More accounts could not be loaded.');
    } finally {
      if (loadingMoreRequestRef.current === requestId) {
        loadingMoreRequestRef.current = null;
        setLoadingMore(false);
      }
    }
  }, [appliedQuery, hasMore, isAdministrator, loading, refreshing, status, users.length]);

  const runUserAction = async (account: AdminUser, action: 'activate' | 'suspend' | 'delete' | 'reset-mfa' | 'verify-email') => {
    setBusyUserId(account.id);
    setActionError(null);
    try {
      if (action === 'activate') await updateAdminUserStatus(account.id, 'active');
      if (action === 'suspend') await updateAdminUserStatus(account.id, 'suspended');
      if (action === 'delete') await updateAdminUserStatus(account.id, 'deleted');
      if (action === 'reset-mfa') await resetAdminUserMfa(account.id);
      if (action === 'verify-email') await verifyAdminUserEmail(account.id);
      refresh();
    } catch (requestError: unknown) {
      setActionError(requestError instanceof Error ? requestError.message : 'The account action could not be completed.');
    } finally {
      setBusyUserId(null);
    }
  };

  const confirmUserAction = (account: AdminUser, action: 'activate' | 'suspend' | 'delete' | 'reset-mfa' | 'verify-email') => {
    const descriptions = {
      activate: 'This will reactivate the account.',
      suspend: 'This will suspend the account and revoke its sessions.',
      delete: 'This will deactivate the account and revoke its sessions. The API retains the record for audit and recovery.',
      'reset-mfa': 'This will disable MFA for the account.',
      'verify-email': 'This will mark the account email as verified.',
    };
    Alert.alert('Confirm account action', descriptions[action], [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Confirm',
        style: action === 'suspend' ? 'destructive' : 'default',
        onPress: () => { void runUserAction(account, action); },
      },
    ]);
  };

  if (authLoading) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Checking administrator access…</Text>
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
          <Text style={styles.bodyText}>
            Sign in with an administrator account or console credentials to inspect accounts.
          </Text>
          <Link href="/(tabs)/account" asChild>
            <Pressable accessibilityRole="button" style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Open account sign-in</Text>
            </Pressable>
          </Link>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <FlatList
        data={users}
        keyExtractor={(account) => String(account.id)}
        onEndReached={() => { void loadMoreUsers(); }}
        onEndReachedThreshold={0.45}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          <View style={styles.header}>
            <AdminWorkspaceHeader />
            <Text style={styles.eyebrow}>ADMIN WORKSPACE</Text>
            <Text accessibilityRole="header" style={styles.title}>People and access</Text>
            <Text style={styles.bodyText}>
              Search shared account records by name, email, or phone. Account actions are confirmed and enforced by the shared API.
            </Text>
            {actionError ? (
              <View accessibilityRole="alert" style={styles.errorCard}>
                <Text style={styles.errorText}>{actionError}</Text>
              </View>
            ) : null}
            <View style={styles.searchRow}>
              <TextInput
                accessibilityLabel="Search accounts"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={100}
                onChangeText={setQuery}
                onSubmitEditing={() => setAppliedQuery(query.trim().slice(0, 100))}
                placeholder="Name, email, or phone"
                placeholderTextColor="#52655a"
                returnKeyType="search"
                style={styles.searchInput}
                value={query}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setAppliedQuery(query.trim().slice(0, 100))}
                style={styles.searchButton}>
                <Text style={styles.searchButtonText}>Search</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              contentContainerStyle={styles.statusRow}
              showsHorizontalScrollIndicator={false}>
              {userStatuses.map((item) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: status === item.value }}
                  key={item.value}
                  onPress={() => setStatus(item.value)}
                  style={[styles.statusChip, status === item.value && styles.statusChipSelected]}>
                  <Text style={[styles.statusChipText, status === item.value && styles.statusChipTextSelected]}>
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Link href="/(tabs)/admin" asChild>
              <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Admin overview</Text>
              </Pressable>
            </Link>
            {error ? (
              <View accessibilityRole="alert" style={styles.errorCard}>
                <Text style={styles.errorTitle}>Could not load accounts</Text>
                <Text style={styles.errorText}>{error}</Text>
                <Pressable accessibilityRole="button" onPress={refresh} style={styles.retryButton}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.centered}>
              <ActivityIndicator color="#087f5b" size="large" />
              <Text style={styles.bodyText}>Loading accounts…</Text>
            </View>
          ) : !error ? (
            <View style={styles.empty}>
              <Text style={styles.cardTitle}>No accounts in this section</Text>
              <Text style={styles.bodyText}>Choose another status or adjust your search.</Text>
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            onRefresh={refresh}
            refreshing={refreshing}
            tintColor="#087f5b"
          />
        }
        renderItem={({ item }) => (
          <AdminUserCard
            account={item}
            founder={isFounderConsole}
            busy={busyUserId === item.id}
            onAction={(action) => confirmUserAction(item, action)}
            onViewDetails={() => router.push(`/admin-user-detail?id=${item.id}` as Href)}
            onRoleAction={async (role, operation) => {
              setBusyUserId(item.id);
              setActionError(null);
              try {
                if (operation === 'assign') await assignAdminUserRole(item.id, role);
                else await removeAdminUserRole(item.id, role);
                refresh();
              } catch (requestError: unknown) {
                setActionError(requestError instanceof Error ? requestError.message : 'The role change could not be completed.');
              } finally {
                setBusyUserId(null);
              }
            }}
            onImpersonate={isFounderConsole ? async () => {
              Alert.alert(
                'Start impersonation?',
                `Your admin session will switch to ${[item.firstName, item.lastName].filter(Boolean).join(' ') || item.email || `account #${item.id}`}.`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Continue',
                    style: 'destructive',
                    onPress: () => {
                      void startAdminImpersonation(item.id)
                        .then(async () => {
                          await refreshSession();
                          router.replace('/(tabs)/account');
                        })
                        .catch((requestError: unknown) => setActionError(requestError instanceof Error ? requestError.message : 'Impersonation could not be started.'));
                    },
                  },
                ],
              );
            } : undefined}
          />
        )}
        ListFooterComponent={loadingMore ? <ActivityIndicator color="#087f5b" style={styles.actionLoading} /> : undefined}
      />
    </SafeAreaView>
  );
}

function AdminUserCard({
  account,
  founder,
  busy,
  onAction,
  onViewDetails,
  onRoleAction,
  onImpersonate,
}: {
  account: AdminUser;
  founder: boolean;
  busy: boolean;
  onAction: (action: 'activate' | 'suspend' | 'delete' | 'reset-mfa' | 'verify-email') => void;
  onViewDetails: () => void;
  onRoleAction: (role: string, operation: 'assign' | 'remove') => void | Promise<void>;
  onImpersonate?: () => void;
}) {
  const [accessOpen, setAccessOpen] = useState(false);
  const name = [account.firstName, account.lastName].filter(Boolean).join(' ');
  const roleOptions = founder
    ? ['tenant', 'property_owner', 'agent', 'agency', 'developer', 'verification_officer', 'administrator']
    : ['tenant', 'property_owner', 'agent'];
  const canManageAccount = founder || !account.roles.includes('administrator');
  const avatar = resolveMediaUrl(account.avatarUrl, 120);
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.statusLabel}>{account.status}</Text>
        <Text style={styles.recordId}>Account #{account.id}</Text>
      </View>
      <View style={styles.identityRow}>
        {avatar ? (
          <AdminImagePreview title={`${name || 'User'} profile photo`} imageUrl={avatar}>
            <Image accessibilityLabel={`${name || 'User'} profile photo`} source={{ uri: avatar }} style={styles.avatar} />
          </AdminImagePreview>
        ) : (
          <View style={styles.avatarFallback}>
            <Text style={styles.avatarText}>{`${account.firstName[0] || ''}${account.lastName[0] || ''}`.toUpperCase() || 'U'}</Text>
          </View>
        )}
        <View style={styles.identityCopy}>
          <Text style={[styles.cardTitle, styles.identityTitle]}>{name || account.email || 'Unnamed account'}</Text>
          {account.email ? <Text style={styles.bodyText}>{account.email}</Text> : null}
          {account.phone ? <Text style={styles.bodyText}>{account.phone}</Text> : null}
        </View>
      </View>
      <Text style={styles.bodyText}>
        Roles: {account.roles.length > 0 ? account.roles.join(', ') : 'None assigned'}
      </Text>
      <Text style={styles.bodyText}>MFA: {account.mfaEnabled ? 'Enabled' : 'Not enabled'}</Text>
      {account.emailVerifiedAt ? <Text style={styles.bodyText}>Email verified</Text> : null}
      {account.createdAt ? <Text style={styles.bodyText}>Created {account.createdAt}</Text> : null}
      {account.lastLoginAt ? <Text style={styles.bodyText}>Last sign-in {account.lastLoginAt}</Text> : null}
      {busy ? (
        <ActivityIndicator color="#087f5b" style={styles.actionLoading} />
      ) : (
        <View style={styles.actionRow}>
          <Pressable accessibilityRole="button" onPress={onViewDetails} style={styles.actionButton}>
            <Text style={styles.actionText}>Full details and history</Text>
          </Pressable>
          {canManageAccount && account.status !== 'active' ? (
            <Pressable accessibilityRole="button" onPress={() => onAction('activate')} style={styles.actionButton}>
              <Text style={styles.actionText}>Activate</Text>
            </Pressable>
          ) : canManageAccount ? (
            <Pressable accessibilityRole="button" onPress={() => onAction('suspend')} style={styles.actionButton}>
              <Text style={styles.actionText}>Suspend</Text>
            </Pressable>
          ) : null}
          {canManageAccount && account.status !== 'deleted' ? (
            <Pressable accessibilityRole="button" onPress={() => onAction('delete')} style={styles.actionButton}>
              <Text style={styles.actionText}>Mark deleted</Text>
            </Pressable>
          ) : null}
          {canManageAccount && account.mfaEnabled ? (
            <Pressable accessibilityRole="button" onPress={() => onAction('reset-mfa')} style={styles.actionButton}>
              <Text style={styles.actionText}>Reset MFA</Text>
            </Pressable>
          ) : null}
          {canManageAccount && !account.emailVerifiedAt && account.email ? (
            <Pressable accessibilityRole="button" onPress={() => onAction('verify-email')} style={styles.actionButton}>
              <Text style={styles.actionText}>Verify email</Text>
            </Pressable>
          ) : null}
          {canManageAccount ? (
            <Pressable accessibilityRole="button" onPress={() => setAccessOpen((open) => !open)} style={styles.actionButton}>
              <Text style={styles.actionText}>{accessOpen ? 'Hide roles' : 'Manage roles'}</Text>
            </Pressable>
          ) : null}
          {onImpersonate && account.status === 'active' ? (
            <Pressable accessibilityRole="button" onPress={onImpersonate} style={styles.actionButton}>
              <Text style={styles.actionText}>Impersonate</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {accessOpen && !busy ? (
        <View style={styles.roleList}>
          <Text style={styles.roleHeader}>Role assignments</Text>
          {roleOptions.map((role) => {
            const assigned = account.roles.includes(role);
            return (
              <View key={role} style={styles.roleRow}>
                <Text style={styles.roleName}>{roleLabels[role] || role}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const action = assigned ? 'remove' : 'assign';
                    Alert.alert(`${assigned ? 'Remove' : 'Assign'} role?`, `${roleLabels[role] || role} ${assigned ? 'will be removed from' : 'will be assigned to'} this account.`, [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: assigned ? 'Remove' : 'Assign',
                        style: assigned ? 'destructive' : 'default',
                        onPress: () => { void onRoleAction(role, action); },
                      },
                    ]);
                  }}
                  style={[styles.roleButton, assigned && styles.roleRemoveButton]}>
                  <Text style={[styles.roleButtonText, assigned && styles.roleRemoveText]}>{assigned ? 'Remove' : 'Assign'}</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f5f7f5',
  },
  listContent: {
    flexGrow: 1,
    paddingBottom: 30,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  eyebrow: {
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
  },
  title: {
    marginTop: 8,
    color: '#173222',
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
  },
  bodyText: {
    marginTop: 7,
    color: '#53665b',
    fontSize: 13,
    lineHeight: 19,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dce8df',
    color: '#173222',
    backgroundColor: '#ffffff',
    fontSize: 14,
  },
  searchButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#087f5b',
  },
  searchButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  statusRow: {
    gap: 8,
    paddingVertical: 16,
  },
  statusChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  statusChipSelected: {
    borderColor: '#087f5b',
    backgroundColor: '#e8f3ec',
  },
  statusChipText: {
    color: '#53665b',
    fontSize: 12,
    fontWeight: '600',
  },
  statusChipTextSelected: {
    color: '#087f5b',
  },
  secondaryButton: {
    alignSelf: 'flex-start',
    minHeight: 40,
    justifyContent: 'center',
    marginBottom: 14,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  secondaryButtonText: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  errorCard: {
    marginBottom: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#f2c7bf',
    backgroundColor: '#fff8f6',
  },
  errorTitle: {
    color: '#7b261c',
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    marginTop: 5,
    color: '#6f4a45',
    fontSize: 13,
    lineHeight: 19,
  },
  retryButton: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 5,
  },
  retryText: {
    color: '#087f5b',
    fontWeight: '700',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
  },
  empty: {
    alignItems: 'center',
    padding: 26,
  },
  card: {
    marginHorizontal: 16,
    marginBottom: 13,
    padding: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  identityCopy: {
    flex: 1,
  },
  identityTitle: {
    marginTop: 0,
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#e5eee8',
  },
  avatarFallback: {
    width: 58,
    height: 58,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 29,
    backgroundColor: '#e5eee8',
  },
  avatarText: {
    color: '#087f5b',
    fontSize: 18,
    fontWeight: '800',
  },
  statusLabel: {
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  recordId: {
    color: '#52655a',
    fontSize: 12,
  },
  cardTitle: {
    marginTop: 8,
    color: '#173222',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  actionButton: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: '#e8f3ec',
  },
  actionText: {
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '700',
  },
  roleList: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f5f8f6',
  },
  roleHeader: {
    color: '#173222',
    fontSize: 12,
    fontWeight: '800',
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e5ece7',
  },
  roleName: {
    color: '#53665b',
    fontSize: 12,
    textTransform: 'capitalize',
  },
  roleButton: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  roleRemoveButton: {
    backgroundColor: '#fff0ed',
  },
  roleButtonText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  roleRemoveText: {
    color: '#a43b2a',
  },
  actionLoading: {
    marginTop: 12,
    alignSelf: 'flex-start',
  },
  primaryButton: {
    minHeight: 46,
    justifyContent: 'center',
    marginTop: 18,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#087f5b',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
});
