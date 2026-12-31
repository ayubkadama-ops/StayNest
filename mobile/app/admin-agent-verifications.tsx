import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import AdminWorkspaceHeader from '@/components/AdminWorkspaceHeader';
import {
  decideAdminAgentVerification,
  getAdminAgentVerifications,
  type AdminAgentVerification,
} from '@/constants/marketplaceApi';

export default function AdminAgentVerificationsScreen() {
  const { user, loading: authLoading } = useAuth();
  const isAdministrator = Boolean(user?.roles.includes('administrator'));
  const [records, setRecords] = useState<AdminAgentVerification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (authLoading || !isAdministrator) {
      setLoading(authLoading);
      setRecords([]);
      return () => { active = false; };
    }

    setLoading(true);
    setError(null);
    void getAdminAgentVerifications()
      .then((result) => {
        if (active) setRecords(result);
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setRecords([]);
        setError(requestError instanceof Error ? requestError.message : 'Agent verifications could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [authLoading, isAdministrator, refreshKey]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  }, []);

  const applyDecision = async (record: AdminAgentVerification, status: 'approved' | 'rejected') => {
    setBusyId(record.id);
    setError(null);
    try {
      await decideAdminAgentVerification(record.id, status);
      refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The verification decision could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDecision = (record: AdminAgentVerification, status: 'approved' | 'rejected') => {
    const action = status === 'approved' ? 'Approve' : 'Reject';
    const accountLabel = record.type === 'subagent'
      ? 'the sub-agent'
      : record.type === 'owner'
        ? 'the property owner'
        : 'the agent';
    Alert.alert(`${action} account?`, `This will ${action.toLowerCase()} ${accountLabel} account.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action,
        style: status === 'rejected' ? 'destructive' : 'default',
        onPress: () => { void applyDecision(record, status); },
      },
    ]);
  };

  if (authLoading || loading && isAdministrator) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.bodyText}>Loading professional approvals…</Text>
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
          <Text style={styles.bodyText}>Sign in with an administrator account to review agent registrations.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <FlatList
        data={records}
        keyExtractor={(record) => `${record.type}-${record.id}`}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl onRefresh={refresh} refreshing={refreshing} tintColor="#087f5b" />}
        ListHeaderComponent={
          <View style={styles.header}>
            <AdminWorkspaceHeader />
            <Text style={styles.eyebrow}>ADMIN WORKSPACE</Text>
            <Text accessibilityRole="header" style={styles.title}>Professional approvals</Text>
            <Text style={styles.bodyText}>Review agent, property-owner, and sub-agent registrations and record an audited decision.</Text>
            <Link href="/(tabs)/admin" asChild>
              <Pressable accessibilityRole="button" style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Admin overview</Text>
              </Pressable>
            </Link>
            {error ? (
              <View accessibilityRole="alert" style={styles.errorCard}>
                <Text style={styles.errorText}>{error}</Text>
                <Pressable accessibilityRole="button" onPress={refresh} style={styles.retryButton}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={!error ? (
          <View style={styles.empty}>
            <Text style={styles.cardTitle}>No professional approvals</Text>
            <Text style={styles.bodyText}>Pending agent, owner, and sub-agent registrations will appear here.</Text>
          </View>
        ) : undefined}
        renderItem={({ item }) => {
          const name = [item.firstName, item.lastName].filter(Boolean).join(' ');
          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.status}>{item.status}</Text>
                <Text style={styles.recordId}>
                  {item.type === 'subagent' ? 'Sub-agent' : item.type === 'owner' ? 'Property owner' : 'Agent'} #{item.id}
                </Text>
              </View>
              <Text style={styles.cardTitle}>{item.accountLabel || name || item.email || 'Unnamed account'}</Text>
              {item.email ? <Text style={styles.bodyText}>{item.email}</Text> : null}
              {item.phone ? <Text style={styles.bodyText}>{item.phone}</Text> : null}
              {item.city ? <Text style={styles.bodyText}>City: {item.city}</Text> : null}
              {item.managerName ? <Text style={styles.bodyText}>Main agent: {item.managerName}</Text> : null}
              {item.createdAt ? <Text style={styles.bodyText}>Registered {item.createdAt}</Text> : null}
              {item.status === 'pending' ? (
                busyId === item.id ? (
                  <ActivityIndicator color="#087f5b" style={styles.loader} />
                ) : (
                  <View style={styles.actionRow}>
                    <Pressable accessibilityRole="button" onPress={() => confirmDecision(item, 'approved')} style={styles.approveButton}>
                      <Text style={styles.approveText}>Approve</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => confirmDecision(item, 'rejected')} style={styles.rejectButton}>
                      <Text style={styles.rejectText}>Reject</Text>
                    </Pressable>
                  </View>
                )
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  listContent: { flexGrow: 1, paddingTop: 64, paddingBottom: 120 },
  header: { paddingHorizontal: 20, paddingTop: 64 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 8, color: '#173222', fontSize: 28, lineHeight: 34, fontWeight: '800' },
  bodyText: { marginTop: 7, color: '#53665b', fontSize: 13, lineHeight: 19 },
  secondaryButton: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  secondaryButtonText: { color: '#087f5b', fontSize: 13, fontWeight: '700' },
  errorCard: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: '#fff8f6' },
  errorText: { color: '#7b261c', fontSize: 13 },
  retryButton: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 5 },
  retryText: { color: '#087f5b', fontWeight: '700' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26 },
  empty: { alignItems: 'center', padding: 26 },
  card: { marginHorizontal: 16, marginTop: 13, padding: 15, borderRadius: 16, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  status: { color: '#087f5b', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  recordId: { color: '#52655a', fontSize: 12 },
  cardTitle: { marginTop: 8, color: '#173222', fontSize: 17, lineHeight: 22, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 9, marginTop: 14 },
  approveButton: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 9, backgroundColor: '#087f5b' },
  approveText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  rejectButton: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 9, backgroundColor: '#fff0ed' },
  rejectText: { color: '#a43b2a', fontSize: 12, fontWeight: '700' },
  loader: { alignSelf: 'flex-start', marginTop: 14 },
});
