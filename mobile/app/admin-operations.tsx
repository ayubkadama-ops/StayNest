import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import AdminImagePreview from '@/components/AdminImagePreview';
import { useAuth } from '@/components/AuthProvider';
import AdminWorkspaceHeader from '@/components/AdminWorkspaceHeader';
import {
  assignAdminAgentBadge,
  decideAdminBusiness,
  decideAdminPropertyVerification,
  decideAdminPasswordRecovery,
  decideAdminIdentityVerification,
  getAdminAgentBadges,
  getAdminAuditLogs,
  getAdminBusinessDocumentUrl,
  getAdminBusinesses,
  getAdminBookings,
  getAdminIdentityDocumentUrl,
  getAdminIdentityVerifications,
  getAdminListingVerificationHistory,
  getAdminLoginSecurity,
  getAdminPasswordRecoveryRequests,
  getAdminReports,
  getAdminReviews,
  getAdminSecurityAlerts,
  issueAdminTemporaryPassword,
  moderateAdminReview,
  removeAdminAgentBadge,
  recordOfflineBookingPayment,
  setAdminOwnerDirectPublishing,
  triggerAdminSecurityAlertTest,
  updateAdminBookingStatus,
  updateAdminReportStatus,
  updateAdminSecurityAlertStatus,
  unlockAdminUser,
  type AdminAgentBadge,
  type AdminAuditLog,
  type AdminAuditPage,
  type AdminBusiness,
  type AdminBusinessStatus,
  type AdminBooking,
  type AdminBookingStatus,
  type AdminIdentityVerification,
  type AdminPropertyVerificationCheck,
  type AdminPropertyVerificationHistory,
  type AdminLoginSecurity,
  type AdminPasswordRecoveryRequest,
  type AdminReport,
  type AdminReportStatus,
  type AdminReview,
  type AdminSecurityAlert,
  type AdminSecurityAlertPage,
  type AdminSecurityAlertSeverity,
  type AdminSecurityAlertStatus,
  type AdminSecurityAlertType,
} from '@/constants/marketplaceApi';

const sections = [
  { key: 'bookings', label: 'Bookings' },
  { key: 'businesses', label: 'Organizations' },
  { key: 'verifications', label: 'Identity' },
  { key: 'reports', label: 'Reports' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'badges', label: 'Agent badges' },
  { key: 'audit', label: 'Audit log' },
  { key: 'security-alerts', label: 'Security alerts' },
  { key: 'property-checks', label: 'Listing checks' },
  { key: 'login-security', label: 'Login security' },
  { key: 'recovery', label: 'Password recovery' },
] as const;

type AdminOperationsSection = (typeof sections)[number]['key'];

function isAdminOperationsSection(value: string | undefined): value is AdminOperationsSection {
  return sections.some((item) => item.key === value);
}

export default function AdminOperationsScreen() {
  const { user, loading } = useAuth();
  const params = useLocalSearchParams<{ section?: string | string[]; listingId?: string | string[] }>();
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const requestedListingId = Array.isArray(params.listingId) ? params.listingId[0] : params.listingId;
  const [section, setSection] = useState<AdminOperationsSection>('bookings');
  const isAdministrator = Boolean(user?.roles.includes('administrator'));

  useEffect(() => {
    if (isAdminOperationsSection(requestedSection)) setSection(requestedSection);
    else setSection('bookings');
  }, [requestedSection]);

  if (loading) {
    return <LoadingScreen label="Checking administrator access…" />;
  }
  if (!isAdministrator) {
    return <AccessRequired />;
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AdminWorkspaceHeader />
        <Text style={styles.eyebrow}>ADMIN WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>Operations</Text>
        <Text style={styles.bodyText}>
          Review shared records. Each change is sent to the server and subject to the same administrator permissions as the web console.
        </Text>
        <Link href="/(tabs)/admin" asChild>
          <Pressable accessibilityRole="button" style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Admin overview</Text>
          </Pressable>
        </Link>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionRow}>
          {sections.map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: section === item.key }}
              key={item.key}
              onPress={() => setSection(item.key)}
              style={[styles.sectionChip, section === item.key && styles.sectionChipSelected]}>
              <Text style={[styles.sectionChipText, section === item.key && styles.sectionChipTextSelected]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {section === 'bookings' ? <BookingsPanel /> : null}
        {section === 'businesses' ? <OrganizationsPanel /> : null}
        {section === 'verifications' ? <VerificationsPanel /> : null}
        {section === 'reports' ? <ReportsPanel /> : null}
        {section === 'reviews' ? <ReviewsPanel /> : null}
        {section === 'badges' ? <BadgesPanel /> : null}
        {section === 'audit' ? <AuditPanel /> : null}
        {section === 'security-alerts' ? <SecurityAlertsPanel /> : null}
        {section === 'property-checks' ? <PropertyVerificationPanel initialListingId={requestedListingId} /> : null}
        {section === 'login-security' ? <LoginSecurityPanel /> : null}
        {section === 'recovery' ? <PasswordRecoveryPanel /> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function BookingsPanel() {
  const statuses: { label: string; value: AdminBookingStatus | 'all' }[] = [
    { label: 'All', value: 'all' },
    { label: 'Pending', value: 'pending' },
    { label: 'Payment pending', value: 'payment_pending' },
    { label: 'Confirmed', value: 'confirmed' },
    { label: 'Completed', value: 'completed' },
    { label: 'Cancelled', value: 'cancelled' },
    { label: 'Declined', value: 'declined' },
  ];
  const [status, setStatus] = useState<AdminBookingStatus | 'all'>('pending');
  const [records, setRecords] = useState<AdminBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminBookings(status === 'all' ? undefined : status)
      .then((result) => { if (active) setRecords(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Bookings could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [status, refreshKey]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const changeStatus = (booking: AdminBooking, next: 'confirmed' | 'declined' | 'cancelled' | 'completed') => {
    Alert.alert('Update booking?', `Booking ${booking.bookingCode || `#${booking.id}`} will be marked ${next}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: next[0].toUpperCase() + next.slice(1),
        style: next === 'declined' || next === 'cancelled' ? 'destructive' : 'default',
        onPress: () => {
          setBusyId(booking.id);
          setError(null);
          void updateAdminBookingStatus(booking.id, next)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Booking status could not be updated.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  const recordOfflinePayment = (booking: AdminBooking) => {
    Alert.alert(
      'Record payment received?',
      `Record the full ${booking.currency || 'TZS'} ${booking.totalAmount?.toLocaleString() || ''} booking payment as received? This does not charge the guest.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Record payment',
          onPress: () => {
            setBusyId(booking.id);
            setError(null);
            void recordOfflineBookingPayment(booking.id, true)
              .then(refresh)
              .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Offline payment could not be recorded.'))
              .finally(() => setBusyId(null));
          },
        },
      ],
    );
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Booking oversight</Text>
      <Text style={styles.bodyText}>Status updates affect the same reservation records used by customers and hosts.</Text>
      <ActionButton label={refreshing ? 'Refreshing…' : 'Refresh bookings'} disabled={refreshing} onPress={refresh} />
      <FilterRow items={statuses} selected={status} onSelect={setStatus} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading bookings…" /> : records.length === 0 && !error ? <EmptyState label="No bookings in this status." /> : null}
      {records.map((booking) => (
        <View key={booking.id} style={styles.card}>
          <CardHeading label={booking.status.replace('_', ' ')} id={booking.bookingCode || `Booking #${booking.id}`} />
          <Text style={styles.cardTitle}>{booking.title}</Text>
          <Text style={styles.bodyText}>Guest: {booking.guestName} · account #{booking.guestId}</Text>
          <Text style={styles.bodyText}>Host: {booking.hostName}{booking.hostId ? ` · account #${booking.hostId}` : ''}</Text>
          <Text style={styles.bodyText}>
            {booking.checkIn || 'Date unavailable'}{booking.checkOut ? ` to ${booking.checkOut}` : ''}
            {booking.guests !== null ? ` · ${booking.guests} guest${booking.guests === 1 ? '' : 's'}` : ''}
          </Text>
          <Text style={styles.bodyText}>
            {booking.totalAmount !== null ? `${booking.currency || 'TZS'} ${booking.totalAmount.toLocaleString()}` : 'Amount unavailable'}
          </Text>
          {booking.bookingKind === 'stay' || booking.bookingKind === 'venue' ? (
            <Text style={styles.bodyText}>Payment: {booking.paymentStatus.replace(/_/g, ' ')}</Text>
          ) : null}
          {busyId === booking.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
            <View style={styles.actionRow}>
              {booking.status === 'pending' ? (
                <>
                  <ActionButton label="Confirm" onPress={() => changeStatus(booking, 'confirmed')} />
                  <ActionButton label="Decline" destructive onPress={() => changeStatus(booking, 'declined')} />
                </>
              ) : null}
              {booking.status === 'payment_pending' ? (
                <ActionButton label="Cancel booking" destructive onPress={() => changeStatus(booking, 'cancelled')} />
              ) : null}
              {booking.status === 'confirmed' ? (
                <>
                  <ActionButton label="Complete" onPress={() => changeStatus(booking, 'completed')} />
                  <ActionButton label="Cancel" destructive onPress={() => changeStatus(booking, 'cancelled')} />
                </>
              ) : null}
              {['stay', 'venue'].includes(booking.bookingKind)
                && ['confirmed', 'completed', 'payment_pending'].includes(booking.status)
                && ['unpaid', 'failed'].includes(booking.paymentStatus)
                && !booking.pendingPaymentOrderId ? (
                  <ActionButton label="Record offline payment" onPress={() => recordOfflinePayment(booking)} />
                ) : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function OrganizationsPanel() {
  const statuses: { label: string; value: AdminBusinessStatus | 'all' }[] = [
    { label: 'Pending', value: 'pending' },
    { label: 'Verified', value: 'verified' },
    { label: 'Rejected', value: 'rejected' },
    { label: 'All', value: 'all' },
  ];
  const [status, setStatus] = useState<AdminBusinessStatus | 'all'>('pending');
  const [records, setRecords] = useState<AdminBusiness[]>([]);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminBusinesses(status === 'all' ? undefined : status)
      .then((result) => { if (active) setRecords(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Organization applications could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [status, refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const decide = (business: AdminBusiness, nextStatus: 'verified' | 'rejected') => {
    const reason = reasons[business.id]?.trim() || '';
    if (nextStatus === 'rejected' && !reason) {
      setError('Enter a reason before rejecting an organization.');
      return;
    }
    Alert.alert('Confirm organization decision', `${business.legalName} will be ${nextStatus}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: nextStatus === 'verified' ? 'Verify' : 'Reject',
        style: nextStatus === 'rejected' ? 'destructive' : 'default',
        onPress: () => {
          setBusyId(business.id);
          setError(null);
          void decideAdminBusiness(business.id, nextStatus, reason)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Organization decision could not be saved.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  const setDirectPublishing = (business: AdminBusiness) => {
    const enabled = !business.directPublishEnabled;
    Alert.alert(
      enabled ? 'Enable direct publishing?' : 'Disable direct publishing?',
      enabled
        ? 'This gives the verified owner permission to publish eligible listings without per-listing administrator review.'
        : 'The owner will need administrator review for new listings.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: enabled ? 'Enable' : 'Disable',
          style: enabled ? 'default' : 'destructive',
          onPress: () => {
            setBusyId(business.id);
            setError(null);
            void setAdminOwnerDirectPublishing(business.id, enabled)
              .then(refresh)
              .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Direct-publishing access could not be updated.'))
              .finally(() => setBusyId(null));
          },
        },
      ],
    );
  };
  const openDocument = async (documentId: number) => {
    setError(null);
    try {
      const url = await getAdminBusinessDocumentUrl(documentId);
      if (!await Linking.canOpenURL(url)) throw new Error('This device cannot open the secure organization document link.');
      await Linking.openURL(url);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The organization document could not be opened.');
    }
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Owner, agency, and developer verification</Text>
      <Text style={styles.bodyText}>Review owner identity and organization documents before granting direct publishing. Every document link is short-lived, single-use, and audited.</Text>
      <ActionButton label="Refresh organizations" onPress={refresh} />
      <FilterRow items={statuses} selected={status} onSelect={setStatus} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading organization applications…" /> : null}
      {!loading && records.length === 0 && !error ? <EmptyState label="No organization applications in this status." /> : null}
      {records.map((business) => (
        <View key={business.id} style={styles.card}>
          <CardHeading label={business.status} id={`${business.type} #${business.id}`} />
          <Text style={styles.cardTitle}>{business.legalName}</Text>
          <Text style={styles.bodyText}>Owner: {business.ownerName} · account #{business.ownerUserId}</Text>
          <Text style={styles.bodyText}>{business.email}</Text>
          {business.registrationNumber ? <Text style={styles.bodyText}>Registration: {business.registrationNumber}</Text> : null}
          {business.type === 'owner' ? (
            <Text style={styles.bodyText}>
              Identity: {business.identityStatus || 'not submitted'} · Public profile: {business.publicProfileEnabled ? 'visible' : 'private'} · Direct publishing: {business.directPublishEnabled ? 'enabled' : 'disabled'}
            </Text>
          ) : null}
          {business.documents.length ? (
            <View style={styles.actionRow}>
              {business.documents.map((document) => (
                <ActionButton
                  key={document.id}
                  label={`View ${document.documentType.replaceAll('_', ' ')}`}
                  onPress={() => void openDocument(document.id)}
                />
              ))}
            </View>
          ) : business.type === 'owner' ? (
            <Text style={styles.bodyText}>No current organization documents were submitted.</Text>
          ) : null}
          {business.createdAt ? <Text style={styles.bodyText}>{business.createdAt}</Text> : null}
          <TextInput
            accessibilityLabel={`Decision reason for organization ${business.id}`}
            maxLength={500}
            multiline
            onChangeText={(value) => setReasons((previous) => ({ ...previous, [business.id]: value }))}
            placeholder="Reason required when rejecting"
            placeholderTextColor="#68796f"
            style={styles.reasonInput}
            value={reasons[business.id] || ''}
          />
          {busyId === business.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
            <>
              <View style={styles.actionRow}>
                {business.status !== 'verified' ? (
                  <ActionButton label="Verify" onPress={() => decide(business, 'verified')} />
                ) : null}
                {business.status !== 'rejected' ? (
                  <ActionButton label="Reject" destructive onPress={() => decide(business, 'rejected')} />
                ) : null}
              </View>
              {business.type === 'owner' && business.status === 'verified' ? (
                <ActionButton
                  label={business.directPublishEnabled ? 'Disable direct publishing' : 'Enable direct publishing'}
                  destructive={business.directPublishEnabled}
                  onPress={() => setDirectPublishing(business)}
                />
              ) : null}
            </>
          )}
        </View>
      ))}
    </View>
  );
}

function VerificationsPanel() {
  const statuses: { label: string; value: AdminIdentityVerification['status'] | 'all' }[] = [
    { label: 'Pending', value: 'pending' },
    { label: 'Needs resubmission', value: 'needs_resubmission' },
    { label: 'Approved', value: 'approved' },
    { label: 'Rejected', value: 'rejected' },
    { label: 'Expired', value: 'expired' },
    { label: 'All', value: 'all' },
  ];
  const [status, setStatus] = useState<AdminIdentityVerification['status'] | 'all'>('pending');
  const [records, setRecords] = useState<AdminIdentityVerification[]>([]);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminIdentityVerifications(status === 'all' ? undefined : status)
      .then((result) => { if (active) setRecords(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Identity verifications could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [status, refreshKey]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const decide = (record: AdminIdentityVerification, decision: 'approved' | 'rejected' | 'needs_resubmission') => {
    const reason = reasons[record.id]?.trim() || '';
    if (decision !== 'approved' && !reason) {
      setError('Enter a reason before rejecting a verification or requesting resubmission.');
      return;
    }
    const action = decision === 'approved' ? 'approve' : decision === 'rejected' ? 'reject' : 'request resubmission for';
    Alert.alert('Confirm identity decision', `Do you want to ${action} ${record.applicantName}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: decision === 'approved' ? 'Approve' : decision === 'rejected' ? 'Reject' : 'Request resubmission',
        style: decision === 'rejected' ? 'destructive' : 'default',
        onPress: () => {
          setBusyId(record.id);
          setError(null);
          void decideAdminIdentityVerification(record.id, decision, reason)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Verification decision could not be saved.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  const openDocumentExternally = async (record: AdminIdentityVerification, kind: 'front' | 'back' | 'selfie') => {
    const url = await getAdminIdentityDocumentUrl(record.id, kind);
    await Linking.openURL(url);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Identity verification</Text>
      <Text style={styles.bodyText}>Document links are short-lived, single-use, and issued only after server-side administrator authorization.</Text>
      <ActionButton label={refreshing ? 'Refreshing…' : 'Refresh verifications'} disabled={refreshing} onPress={refresh} />
      <FilterRow items={statuses} selected={status} onSelect={setStatus} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading verification records…" /> : records.length === 0 && !error ? <EmptyState label="No identity records in this status." /> : null}
      {records.map((record) => (
        <View key={record.id} style={styles.card}>
          <CardHeading label={record.status.replace('_', ' ')} id={`Verification #${record.id}`} />
          <Text style={styles.cardTitle}>{record.applicantName}</Text>
          <Text style={styles.bodyText}>{record.email}</Text>
          <Text style={styles.bodyText}>
            {record.documentType}{record.documentLast4 ? ` · ending ${record.documentLast4}` : ''}
            {record.createdAt ? ` · ${record.createdAt}` : ''}
          </Text>
          <View style={styles.actionRow}>
            {(['front', 'back', 'selfie'] as const).map((kind) => (
              <AdminImagePreview
                key={kind}
                title={`${kind} identity image · ${record.applicantName}`}
                getImageUrl={() => getAdminIdentityDocumentUrl(record.id, kind)}
                openOriginal={() => openDocumentExternally(record, kind)}>
                <View style={styles.actionButton}>
                  <Text style={styles.actionButtonText}>Review {kind}</Text>
                </View>
              </AdminImagePreview>
            ))}
          </View>
          {record.status === 'pending' || record.status === 'needs_resubmission' ? (
            <>
              <TextInput
                accessibilityLabel={`Decision reason for verification ${record.id}`}
                maxLength={500}
                multiline
                onChangeText={(value) => setReasons((previous) => ({ ...previous, [record.id]: value }))}
                placeholder="Reason required for rejection or resubmission"
                placeholderTextColor="#68796f"
                style={styles.reasonInput}
                value={reasons[record.id] || ''}
              />
              {busyId === record.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
                <View style={styles.actionRow}>
                  <ActionButton label="Approve" onPress={() => decide(record, 'approved')} />
                  <ActionButton label="Needs resubmission" onPress={() => decide(record, 'needs_resubmission')} />
                  <ActionButton label="Reject" destructive onPress={() => decide(record, 'rejected')} />
                </View>
              )}
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function ReportsPanel() {
  const statuses: { label: string; value: AdminReportStatus | 'all' }[] = [
    { label: 'Open', value: 'open' },
    { label: 'Reviewing', value: 'reviewing' },
    { label: 'Resolved', value: 'resolved' },
    { label: 'Dismissed', value: 'dismissed' },
    { label: 'All', value: 'all' },
  ];
  const [status, setStatus] = useState<AdminReportStatus | 'all'>('open');
  const [records, setRecords] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminReports(status === 'all' ? undefined : status)
      .then((result) => { if (active) setRecords(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Safety reports could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [status, refreshKey]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const decide = (record: AdminReport, next: AdminReportStatus) => {
    Alert.alert('Update safety report?', `Report #${record.id} will be marked ${next}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: next[0].toUpperCase() + next.slice(1),
        style: next === 'dismissed' ? 'destructive' : 'default',
        onPress: () => {
          setBusyId(record.id);
          setError(null);
          void updateAdminReportStatus(record.id, next)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Report status could not be updated.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Safety reports</Text>
      <Text style={styles.bodyText}>Review the reported item and reporter details, then record the moderation outcome.</Text>
      <ActionButton label={refreshing ? 'Refreshing…' : 'Refresh reports'} disabled={refreshing} onPress={refresh} />
      <FilterRow items={statuses} selected={status} onSelect={setStatus} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading reports…" /> : records.length === 0 && !error ? <EmptyState label="No reports in this status." /> : null}
      {records.map((record) => (
        <View key={record.id} style={styles.card}>
          <CardHeading label={record.status} id={`Report #${record.id}`} />
          <Text style={styles.cardTitle}>{record.entityType} #{record.entityId || 'unknown'}</Text>
          <Text style={styles.bodyText}>Reason: {record.reason}</Text>
          {record.details ? <Text style={styles.bodyText}>{record.details}</Text> : null}
          <Text style={styles.bodyText}>Reported by {record.reporterName}{record.reporterEmail ? ` · ${record.reporterEmail}` : ''}</Text>
          {record.targetName || record.targetEmail ? (
            <Text style={styles.bodyText}>Account: {record.targetName || record.targetEmail}{record.targetName && record.targetEmail ? ` · ${record.targetEmail}` : ''}</Text>
          ) : null}
          {record.createdAt ? <Text style={styles.bodyText}>Submitted {record.createdAt}</Text> : null}
          {busyId === record.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
            <View style={styles.actionRow}>
              {record.status !== 'reviewing' ? <ActionButton label="Mark reviewing" onPress={() => decide(record, 'reviewing')} /> : null}
              {record.status !== 'resolved' ? <ActionButton label="Resolve" onPress={() => decide(record, 'resolved')} /> : null}
              {record.status !== 'dismissed' ? <ActionButton label="Dismiss" destructive onPress={() => decide(record, 'dismissed')} /> : null}
              {record.status !== 'open' ? <ActionButton label="Reopen" onPress={() => decide(record, 'open')} /> : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function ReviewsPanel() {
  const [records, setRecords] = useState<AdminReview[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('pending_review');
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminReviews()
      .then((result) => { if (active) setRecords(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Reviews could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const visibleRecords = records.filter((review) => status === 'all' || review.status === status);
  const decide = (review: AdminReview, nextStatus: 'published' | 'hidden') => {
    const key = `${review.type}-${review.id}`;
    const reason = reasons[key]?.trim() || '';
    if (nextStatus === 'hidden' && !reason) {
      setError('Add a reason before hiding a review.');
      return;
    }
    const action = nextStatus === 'published' ? 'publish' : 'hide';
    Alert.alert('Confirm review moderation', `Do you want to ${action} this ${review.type} review?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action[0].toUpperCase() + action.slice(1),
        style: nextStatus === 'hidden' ? 'destructive' : 'default',
        onPress: () => {
          setBusyKey(key);
          setError(null);
          void moderateAdminReview(review, nextStatus, reason)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Review moderation could not be saved.'))
            .finally(() => setBusyKey(null));
        },
      },
    ]);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Verified-interaction reviews</Text>
      <Text style={styles.bodyText}>Publish or hide property and agent reviews. Hiding requires a reason; property rating totals are recalculated by the server.</Text>
      <ActionButton label="Refresh reviews" onPress={refresh} />
      <FilterRow
        items={[
          { label: 'Pending', value: 'pending_review' },
          { label: 'Reported', value: 'reported' },
          { label: 'Published', value: 'published' },
          { label: 'Hidden', value: 'hidden' },
          { label: 'All', value: 'all' },
        ]}
        selected={status}
        onSelect={setStatus}
      />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading reviews…" /> : null}
      {!loading && visibleRecords.length === 0 && !error ? <EmptyState label="No reviews in this status." /> : null}
      {visibleRecords.map((review) => {
        const key = `${review.type}-${review.id}`;
        return (
          <View key={key} style={styles.card}>
            <CardHeading label={`${review.type} · ${review.status.replace('_', ' ')}`} id={`Review #${review.id}`} />
            <Text style={styles.cardTitle}>{review.targetName}</Text>
            <Text style={styles.bodyText}>By {review.reviewerName}{review.rating === null ? '' : ` · ${review.rating}/5`}</Text>
            <Text style={styles.bodyText}>{review.targetDetail}</Text>
            {review.comment ? <Text style={styles.bodyText}>{review.comment}</Text> : null}
            {review.createdAt ? <Text style={styles.bodyText}>{review.createdAt}</Text> : null}
            {review.status !== 'published' && review.status !== 'hidden' ? (
              <>
                <TextInput
                  accessibilityLabel={`Moderation reason for ${review.type} review ${review.id}`}
                  maxLength={1000}
                  multiline
                  onChangeText={(value) => setReasons((previous) => ({ ...previous, [key]: value }))}
                  placeholder="Reason required when hiding"
                  placeholderTextColor="#68796f"
                  style={styles.reasonInput}
                  value={reasons[key] || ''}
                />
                {busyKey === key ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
                  <View style={styles.actionRow}>
                    <ActionButton label="Publish" onPress={() => decide(review, 'published')} />
                    <ActionButton label="Hide" destructive onPress={() => decide(review, 'hidden')} />
                  </View>
                )}
              </>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function BadgesPanel() {
  const durations: { label: string; value: '7' | '30' | '90' | '365' | 'forever' }[] = [
    { label: '7 days', value: '7' },
    { label: '30 days', value: '30' },
    { label: '90 days', value: '90' },
    { label: '1 year', value: '365' },
    { label: 'Forever', value: 'forever' },
  ];
  const [agents, setAgents] = useState<AdminAgentBadge[]>([]);
  const [labels, setLabels] = useState<Record<number, string>>({});
  const [duration, setDuration] = useState<'7' | '30' | '90' | '365' | 'forever'>('30');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminAgentBadges()
      .then((result) => { if (active) setAgents(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Agent badges could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [refreshKey]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const assign = async (agent: AdminAgentBadge) => {
    setBusyId(agent.id);
    setError(null);
    try {
      await assignAdminAgentBadge(agent.id, labels[agent.id] || agent.badgeLabel || 'Featured agent', duration);
      refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Agent badge could not be assigned.');
    } finally {
      setBusyId(null);
    }
  };
  const remove = (agent: AdminAgentBadge) => {
    Alert.alert('Remove agent badge?', `The current badge for ${agent.name} will expire immediately.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove badge',
        style: 'destructive',
        onPress: () => {
          setBusyId(agent.id);
          setError(null);
          void removeAdminAgentBadge(agent.id)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'The badge could not be removed.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Agent badges</Text>
      <Text style={styles.bodyText}>Assign a featured badge for a bounded duration, or expire the current badge immediately.</Text>
      <ActionButton label={refreshing ? 'Refreshing…' : 'Refresh agents'} disabled={refreshing} onPress={refresh} />
      <FilterRow items={durations} selected={duration} onSelect={setDuration} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading agents…" /> : agents.length === 0 && !error ? <EmptyState label="No active agents found." /> : null}
      {agents.map((agent) => (
        <View key={agent.id} style={styles.card}>
          <CardHeading label={agent.badgeLabel ? 'Badge active' : 'No active badge'} id={`Agent #${agent.id}`} />
          <Text style={styles.cardTitle}>{agent.name}</Text>
          <Text style={styles.bodyText}>{agent.email}</Text>
          {agent.badgeLabel ? <Text style={styles.bodyText}>{agent.badgeLabel}{agent.badgeExpiresAt ? ` · expires ${agent.badgeExpiresAt}` : ' · no expiry'}</Text> : null}
          <TextInput
            accessibilityLabel={`Badge label for ${agent.name}`}
            maxLength={80}
            onChangeText={(value) => setLabels((previous) => ({ ...previous, [agent.id]: value }))}
            placeholder="Featured agent"
            placeholderTextColor="#68796f"
            style={styles.input}
            value={labels[agent.id] ?? agent.badgeLabel ?? ''}
          />
          {busyId === agent.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
            <View style={styles.actionRow}>
              <ActionButton label="Save badge" onPress={() => { void assign(agent); }} />
              {agent.badgeLabel ? <ActionButton label="Remove badge" destructive onPress={() => remove(agent)} /> : null}
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function AuditPanel() {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminAuditPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminAuditLogs({ page, query: appliedQuery })
      .then((result) => { if (active) setData(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Audit history could not be loaded.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => { active = false; };
  }, [page, appliedQuery, refreshKey]);

  const refresh = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const applySearch = () => {
    setPage(1);
    setAppliedQuery(query.trim().slice(0, 100));
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Audit history</Text>
      <Text style={styles.bodyText}>Search audit actions and entities. IP addresses and request metadata are visible only where provided by the API.</Text>
      <ActionButton label={refreshing ? 'Refreshing…' : 'Refresh audit log'} disabled={refreshing} onPress={refresh} />
      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel="Search audit history"
          autoCapitalize="none"
          onChangeText={setQuery}
          onSubmitEditing={applySearch}
          placeholder="Action, entity, ID, or actor"
          placeholderTextColor="#68796f"
          returnKeyType="search"
          style={styles.input}
          value={query}
        />
        <ActionButton label="Search" onPress={applySearch} />
      </View>
      {data ? <Text style={styles.bodyText}>{data.total.toLocaleString()} matching events</Text> : null}
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading audit history…" /> : data?.logs.length === 0 && !error ? <EmptyState label="No audit events match." /> : null}
      {data?.logs.map((log) => <AuditCard key={log.id} log={log} />)}
      {data && data.pages > 1 ? (
        <View style={styles.paginationRow}>
          <ActionButton label="Previous" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))} />
          <Text style={styles.bodyText}>Page {data.page} of {data.pages}</Text>
          <ActionButton label="Next" disabled={page >= data.pages} onPress={() => setPage((current) => Math.min(data.pages, current + 1))} />
        </View>
      ) : null}
    </View>
  );
}

function SecurityAlertsPanel() {
  const [status, setStatus] = useState<AdminSecurityAlertStatus | 'all'>('new');
  const [severity, setSeverity] = useState<AdminSecurityAlertSeverity | 'all'>('all');
  const [source, setSource] = useState('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminSecurityAlertPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [testType, setTestType] = useState<AdminSecurityAlertType>('server_error');
  const testTypes: { label: string; value: AdminSecurityAlertType }[] = [
    { label: 'Server error', value: 'server_error' },
    { label: 'Client crash', value: 'client_crash' },
    { label: 'Failed logins', value: 'repeated_failed_login' },
    { label: 'Rate limit', value: 'suspicious_rate' },
    { label: 'Access denied', value: 'unauthorized_access' },
    { label: 'New device', value: 'new_device_login' },
    { label: 'Password change', value: 'password_changed' },
    { label: 'Service down', value: 'service_down' },
  ];
  const statusOptions: { label: string; value: AdminSecurityAlertStatus | 'all' }[] = [
    { label: 'New', value: 'new' },
    { label: 'Acknowledged', value: 'acknowledged' },
    { label: 'Resolved', value: 'resolved' },
    { label: 'All', value: 'all' },
  ];
  const severityOptions: { label: string; value: AdminSecurityAlertSeverity | 'all' }[] = [
    { label: 'All severity', value: 'all' },
    { label: 'Low', value: 'low' },
    { label: 'Medium', value: 'medium' },
    { label: 'High', value: 'high' },
    { label: 'Critical', value: 'critical' },
  ];
  const sourceOptions = [
    { label: 'All sources', value: 'all' },
    { label: 'API', value: 'api' },
    { label: 'Auth', value: 'auth' },
    { label: 'Web', value: 'client_web' },
    { label: 'Mobile', value: 'client_mobile' },
    { label: 'Monitor', value: 'monitor' },
    { label: 'Test', value: 'test' },
  ];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminSecurityAlerts({
      page,
      status,
      severity: severity === 'all' ? undefined : severity,
      source: source === 'all' ? undefined : source,
    })
      .then((result) => { if (active) setData(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Security alerts could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, status, severity, source, refreshKey]);

  const refresh = () => setRefreshKey((key) => key + 1);
  const updateStatus = async (alert: AdminSecurityAlert, nextStatus: 'acknowledged' | 'resolved') => {
    setBusyId(alert.id);
    setError(null);
    try {
      await updateAdminSecurityAlertStatus(alert.id, nextStatus);
      refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The security alert could not be updated.');
    } finally {
      setBusyId(null);
    }
  };
  const triggerTest = async () => {
    setBusyId(-1);
    setError(null);
    try {
      await triggerAdminSecurityAlertTest(testType);
      refresh();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The synthetic security alert could not be created.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Technical security alerts</Text>
      <Text style={styles.bodyText}>
        Admin-only grouped events. Personal account notifications remain separate and contain no technical details.
      </Text>
      <FilterRow items={statusOptions} selected={status} onSelect={(value) => { setStatus(value); setPage(1); }} />
      <FilterRow items={severityOptions} selected={severity} onSelect={(value) => { setSeverity(value); setPage(1); }} />
      <FilterRow items={sourceOptions} selected={source} onSelect={(value) => { setSource(value); setPage(1); }} />
      <ActionButton label="Refresh alerts" disabled={loading} onPress={refresh} />
      {data ? <Text style={styles.bodyText}>{data.total.toLocaleString()} matching alert groups</Text> : null}
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading security alerts…" /> : null}
      {data?.alerts.length === 0 && !loading && !error ? <EmptyState label="No security alerts match these filters." /> : null}
      {data?.alerts.map((alert) => (
        <View key={alert.id} style={styles.card}>
          <CardHeading label={`${alert.severity.toUpperCase()} · ${alert.status}`} id={`Alert #${alert.id}`} />
          <Text style={styles.statusLabel}>{alert.type.replaceAll('_', ' ')}</Text>
          <Text style={styles.bodyText}>{alert.summary}</Text>
          <Text style={styles.bodyText}>
            Source: {alert.source.replaceAll('_', ' ')}{alert.route ? ` · ${alert.route}` : ''}
          </Text>
          <Text style={styles.bodyText}>
            First: {alert.firstSeenAt} · Latest: {alert.lastSeenAt}
          </Text>
          <Text style={styles.bodyText}>
            {alert.occurrenceCount.toLocaleString()} occurrences · {alert.incidentCount.toLocaleString()} incidents
            {alert.requestId ? ` · Request ${alert.requestId}` : ''}
          </Text>
          {alert.status === 'new' ? (
            <ActionButton
              label={busyId === alert.id ? 'Saving…' : 'Acknowledge'}
              disabled={busyId !== null}
              onPress={() => { void updateStatus(alert, 'acknowledged'); }}
            />
          ) : null}
          {alert.status !== 'resolved' ? (
            <ActionButton
              label={busyId === alert.id ? 'Saving…' : 'Resolve'}
              destructive
              disabled={busyId !== null}
              onPress={() => { void updateStatus(alert, 'resolved'); }}
            />
          ) : null}
        </View>
      ))}
      {data && data.pages > 1 ? (
        <View style={styles.paginationRow}>
          <ActionButton label="Previous" disabled={page <= 1} onPress={() => setPage((current) => Math.max(1, current - 1))} />
          <Text style={styles.bodyText}>Page {data.page} of {data.pages}</Text>
          <ActionButton label="Next" disabled={page >= data.pages} onPress={() => setPage((current) => Math.min(data.pages, current + 1))} />
        </View>
      ) : null}
      {data?.testEnabled ? (
        <View style={styles.card}>
          <Text style={styles.statusLabel}>Synthetic alert test</Text>
          <Text style={styles.bodyText}>Creates a grouped test record; high/critical types also test configured administrator delivery.</Text>
          <FilterRow items={testTypes} selected={testType} onSelect={setTestType} />
          <ActionButton
            label={busyId === -1 ? 'Creating test…' : 'Trigger selected test'}
            disabled={busyId !== null}
            onPress={() => { void triggerTest(); }}
          />
        </View>
      ) : null}
    </View>
  );
}

function PropertyVerificationPanel({ initialListingId }: { initialListingId?: string }) {
  const [listingIdInput, setListingIdInput] = useState(initialListingId || '');
  const [history, setHistory] = useState<AdminPropertyVerificationHistory | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checks: {
    key: AdminPropertyVerificationCheck;
    label: string;
    value: string;
  }[] = history ? [
    { key: 'identity_status', label: 'Identity', value: history.listing.identityStatus },
    { key: 'location_status', label: 'Location', value: history.listing.locationStatus },
    { key: 'authority_status', label: 'Advertising authority', value: history.listing.authorityStatus },
    { key: 'documents_status', label: 'Documents', value: history.listing.documentsStatus },
  ] : [];
  const nextCheck = checks.find((check) => check.value !== 'checked');
  const load = async (value = listingIdInput) => {
    const listingId = Number(value);
    if (!Number.isSafeInteger(listingId) || listingId < 1) {
      setError('Enter a valid listing ID.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setHistory(await getAdminListingVerificationHistory(listingId));
    } catch (requestError: unknown) {
      setHistory(null);
      setError(requestError instanceof Error ? requestError.message : 'Listing verification history could not be loaded.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (initialListingId) void load(initialListingId);
  }, [initialListingId]);
  const decide = (status: 'checked' | 'rejected') => {
    if (!history || !nextCheck) return;
    if (status === 'rejected' && !reason.trim()) {
      setError('Enter a reason before rejecting a check.');
      return;
    }
    Alert.alert('Record property verification?', `${nextCheck.label} will be marked ${status}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status === 'checked' ? 'Mark checked' : 'Reject check',
        style: status === 'rejected' ? 'destructive' : 'default',
        onPress: () => {
          setBusy(true);
          setError(null);
          void decideAdminPropertyVerification(history.listing.id, nextCheck.key, status, reason)
            .then(() => load())
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Property check could not be saved.'))
            .finally(() => setBusy(false));
        },
      },
    ]);
  };
  return (
    <View>
      <Text style={styles.sectionTitle}>Listing verification checks</Text>
      <Text style={styles.bodyText}>Enter a listing ID to review ordered identity, location, authority, and document checks. The API enforces sequence and publication requirements.</Text>
      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel="Listing ID for verification"
          keyboardType="number-pad"
          onChangeText={setListingIdInput}
          onSubmitEditing={() => { void load(); }}
          placeholder="Listing ID"
          placeholderTextColor="#68796f"
          style={styles.input}
          value={listingIdInput}
        />
        <ActionButton label={loading ? 'Loading…' : 'Load'} disabled={loading} onPress={() => { void load(); }} />
      </View>
      {error ? <ErrorCard message={error} onRetry={() => { void load(); }} /> : null}
      {history ? (
        <View style={styles.card}>
          <CardHeading label={history.listing.verificationStatus.replace('_', ' ')} id={`Listing #${history.listing.id}`} />
          <Text style={styles.cardTitle}>{history.listing.title}</Text>
          <Text style={styles.bodyText}>Approval progress: {checks.filter((check) => check.value === 'checked').length} of {checks.length} checks complete</Text>
          {checks.map((check, index) => (
            <Text key={check.key} style={check.value === 'checked' ? styles.successText : styles.bodyText}>
              {check.value === 'checked' ? '✓' : `${index + 1}.`} {check.label}: {check.value.replace('_', ' ')}
            </Text>
          ))}
          {history.listing.verifiedAt ? <Text style={styles.bodyText}>Verified: {history.listing.verifiedAt}</Text> : null}
          {history.listing.expiresAt ? <Text style={styles.bodyText}>Expires: {history.listing.expiresAt}</Text> : null}
          {nextCheck ? (
            <>
              <Text style={styles.fieldLabel}>Next: {nextCheck.label}</Text>
              <TextInput
                accessibilityLabel="Property verification rejection reason"
                maxLength={500}
                multiline
                onChangeText={setReason}
                placeholder="Reason required if rejecting"
                placeholderTextColor="#68796f"
                style={styles.reasonInput}
                value={reason}
              />
              {busy ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
                <View style={styles.actionRow}>
                  <ActionButton label="Mark checked" onPress={() => decide('checked')} />
                  <ActionButton label="Reject check" destructive onPress={() => decide('rejected')} />
                </View>
              )}
            </>
          ) : <Text style={styles.successText}>All verification checks are complete.</Text>}
          <Text style={styles.sectionTitle}>Decision history</Text>
          {history.events.length === 0 ? <Text style={styles.bodyText}>No decisions recorded.</Text> : history.events.map((event, index) => (
            <View key={`${event.checkName}-${event.createdAt}-${index}`} style={styles.eventRow}>
              <Text style={styles.fieldLabel}>{event.checkName.replace('_status', '').replace('_', ' ')}: {event.newStatus}</Text>
              <Text style={styles.bodyText}>{event.actorName}{event.createdAt ? ` · ${event.createdAt}` : ''}</Text>
              {event.reason ? <Text style={styles.bodyText}>Reason: {event.reason}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LoginSecurityPanel() {
  const [data, setData] = useState<AdminLoginSecurity | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminLoginSecurity()
      .then((result) => { if (active) setData(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Login security could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);
  const refresh = () => setRefreshKey((key) => key + 1);
  const unlock = (account: AdminLoginSecurity['locked'][number]) => {
    Alert.alert('Unlock account?', `Clear the sign-in lockout for ${account.email || account.phone || `account #${account.id}`}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlock',
        onPress: () => {
          setBusyId(account.id);
          setError(null);
          void unlockAdminUser(account.id)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Account could not be unlocked.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  return (
    <View>
      <Text style={styles.sectionTitle}>Login security</Text>
      <ActionButton label="Refresh security events" onPress={refresh} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {loading ? <InlineLoading label="Loading login security…" /> : null}
      <Text style={styles.fieldLabel}>Locked and at-risk accounts</Text>
      {!loading && !data?.locked.length ? <EmptyState label="No accounts are currently locked or flagged." /> : null}
      {data?.locked.map((account) => (
        <View key={account.id} style={styles.card}>
          <CardHeading label="Sign-in risk" id={`Account #${account.id}`} />
          <Text style={styles.cardTitle}>{[account.firstName, account.lastName].filter(Boolean).join(' ') || account.email || 'Unknown account'}</Text>
          <Text style={styles.bodyText}>{account.email || account.phone || ''}</Text>
          <Text style={styles.bodyText}>{account.failedLoginCount} failed attempts{account.lockUntil ? ` · locked until ${account.lockUntil}` : ''}</Text>
          {busyId === account.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
            <ActionButton label="Unlock account" onPress={() => unlock(account)} />
          )}
        </View>
      ))}
      <Text style={styles.sectionTitle}>Recent sign-in attempts</Text>
      {data?.history.slice(0, 40).map((attempt) => (
        <View key={attempt.id} style={styles.eventRow}>
          <Text style={styles.fieldLabel}>{attempt.successful ? 'Successful sign-in' : 'Failed sign-in'}</Text>
          <Text style={styles.bodyText}>
            {[attempt.firstName, attempt.lastName].filter(Boolean).join(' ') || (attempt.userId ? `Account #${attempt.userId}` : 'Unknown account')}
            {attempt.attemptedAt ? ` · ${attempt.attemptedAt}` : ''}
          </Text>
        </View>
      ))}
    </View>
  );
}

function PasswordRecoveryPanel() {
  const [requests, setRequests] = useState<AdminPasswordRecoveryRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<{ password: string; expiresInHours: number; warning: string } | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void getAdminPasswordRecoveryRequests()
      .then((result) => { if (active) setRequests(result); })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Password recovery requests could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);
  const refresh = () => setRefreshKey((key) => key + 1);
  const issue = (request: AdminPasswordRecoveryRequest) => {
    Alert.alert('Issue a temporary password?', 'The generated password is shown once. Share it through a secure channel only.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Issue password',
        onPress: () => {
          setBusyId(request.id);
          setError(null);
          setTemporaryPassword(null);
          void issueAdminTemporaryPassword(request.id)
            .then((result) => {
              setTemporaryPassword({ password: result.temporaryPassword, expiresInHours: result.expiresInHours, warning: result.warning });
              refresh();
            })
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Temporary password could not be issued.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  const decide = (request: AdminPasswordRecoveryRequest, status: 'rejected' | 'expired') => {
    Alert.alert('Close recovery request?', `Mark request #${request.id} as ${status}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: status === 'rejected' ? 'Reject' : 'Expire',
        style: 'destructive',
        onPress: () => {
          setBusyId(request.id);
          setError(null);
          void decideAdminPasswordRecovery(request.id, status)
            .then(refresh)
            .catch((requestError: unknown) => setError(requestError instanceof Error ? requestError.message : 'Recovery request could not be updated.'))
            .finally(() => setBusyId(null));
        },
      },
    ]);
  };
  return (
    <View>
      <Text style={styles.sectionTitle}>Password recovery requests</Text>
      <Text style={styles.bodyText}>Temporary passwords are displayed only once in this in-memory screen and expire after the server-defined interval.</Text>
      <ActionButton label="Refresh recovery requests" onPress={refresh} />
      {error ? <ErrorCard message={error} onRetry={refresh} /> : null}
      {temporaryPassword ? (
        <View style={styles.secretCard}>
          <Text style={styles.fieldLabel}>One-time temporary password</Text>
          <Text selectable style={styles.secretText}>{temporaryPassword.password}</Text>
          <Text style={styles.bodyText}>Expires in {temporaryPassword.expiresInHours} hours. {temporaryPassword.warning}</Text>
          <ActionButton label="Hide password" destructive onPress={() => setTemporaryPassword(null)} />
        </View>
      ) : null}
      {loading ? <InlineLoading label="Loading recovery requests…" /> : null}
      {!loading && requests.length === 0 ? <EmptyState label="No password recovery requests." /> : null}
      {requests.map((request) => (
        <View key={request.id} style={styles.card}>
          <CardHeading label={request.status} id={`Request #${request.id}`} />
          <Text style={styles.cardTitle}>{[request.firstName, request.lastName].filter(Boolean).join(' ') || request.email || 'Unknown account'}</Text>
          <Text style={styles.bodyText}>{request.email || request.phone || 'No contact detail'}</Text>
          {request.requestedAt ? <Text style={styles.bodyText}>Requested {request.requestedAt}</Text> : null}
          {request.note ? <Text style={styles.bodyText}>Note: {request.note}</Text> : null}
          {request.status === 'pending' || request.status === 'approved' ? (
            busyId === request.id ? <ActivityIndicator color="#087f5b" style={styles.loader} /> : (
              <View style={styles.actionRow}>
                <ActionButton label="Issue temporary password" onPress={() => issue(request)} />
                <ActionButton label="Reject" destructive onPress={() => decide(request, 'rejected')} />
                {request.status === 'pending' ? <ActionButton label="Expire" destructive onPress={() => decide(request, 'expired')} /> : null}
              </View>
            )
          ) : null}
        </View>
      ))}
    </View>
  );
}

function AuditCard({ log }: { log: AdminAuditLog }) {
  return (
    <View style={styles.card}>
      <CardHeading label={log.action.replaceAll('_', ' ')} id={`Audit #${log.id}`} />
      <Text style={styles.bodyText}>{log.actorName} · {log.entityType}{log.entityId !== null ? ` #${log.entityId}` : ''}</Text>
      {log.createdAt ? <Text style={styles.bodyText}>{log.createdAt}</Text> : null}
      {log.ipAddress ? <Text style={styles.bodyText}>IP: {log.ipAddress}</Text> : null}
      {log.metadata ? <Text selectable style={styles.metadata}>{log.metadata}</Text> : null}
    </View>
  );
}

function FilterRow<T extends string>({
  items,
  selected,
  onSelect,
}: {
  items: { label: string; value: T }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
      {items.map((item) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: selected === item.value }}
          key={item.value}
          onPress={() => onSelect(item.value)}
          style={[styles.filterChip, selected === item.value && styles.filterChipSelected]}>
          <Text style={[styles.filterText, selected === item.value && styles.filterTextSelected]}>{item.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function CardHeading({ label, id }: { label: string; id: string }) {
  return (
    <View style={styles.cardHeader}>
      <Text style={styles.statusLabel}>{label}</Text>
      <Text style={styles.recordId}>{id}</Text>
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  destructive = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, destructive && styles.destructiveButton, disabled && styles.disabledButton]}>
      <Text style={[styles.actionButtonText, destructive && styles.destructiveButtonText]}>{label}</Text>
    </Pressable>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorText}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  );
}

function InlineLoading({ label }: { label: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator color="#087f5b" />
      <Text style={styles.bodyText}>{label}</Text>
    </View>
  );
}

function EmptyState({ label }: { label: string }) {
  return <Text style={styles.emptyText}>{label}</Text>;
}

function LoadingScreen({ label }: { label: string }) {
  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.centered}>
        <ActivityIndicator color="#087f5b" size="large" />
        <Text style={styles.bodyText}>{label}</Text>
      </View>
    </SafeAreaView>
  );
}

function AccessRequired() {
  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.centered}>
        <Text style={styles.title}>Administrator access required</Text>
        <Text style={styles.bodyText}>Sign in with an administrator account to open operations.</Text>
        <Link href="/(tabs)/account" asChild>
          <Pressable accessibilityRole="button" style={styles.primaryButton}>
            <Text style={styles.primaryButtonText}>Open account sign-in</Text>
          </Pressable>
        </Link>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f7f5' },
  content: { paddingHorizontal: 18, paddingTop: 64, paddingBottom: 120 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 8, color: '#173222', fontSize: 28, lineHeight: 34, fontWeight: '800' },
  sectionTitle: { marginTop: 18, color: '#173222', fontSize: 19, fontWeight: '800' },
  bodyText: { marginTop: 6, color: '#53665b', fontSize: 13, lineHeight: 19 },
  sectionRow: { gap: 8, paddingTop: 14, paddingBottom: 6 },
  sectionChip: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  sectionChipSelected: { borderColor: '#087f5b', backgroundColor: '#087f5b' },
  sectionChipText: { color: '#466153', fontSize: 12, fontWeight: '700' },
  sectionChipTextSelected: { color: '#fff' },
  filterRow: { gap: 7, paddingVertical: 12 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  filterChipSelected: { backgroundColor: '#e5f3eb', borderColor: '#087f5b' },
  filterText: { color: '#52655a', fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: '#087f5b' },
  secondaryButton: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  secondaryButtonText: { color: '#087f5b', fontSize: 12, fontWeight: '700' },
  card: { marginTop: 12, padding: 14, borderRadius: 15, borderWidth: 1, borderColor: '#dce8df', backgroundColor: '#fff' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  statusLabel: { color: '#087f5b', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  recordId: { color: '#627368', fontSize: 11 },
  cardTitle: { marginTop: 8, color: '#173222', fontSize: 16, fontWeight: '800' },
  fieldLabel: { color: '#173222', fontSize: 12, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  actionButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 999, backgroundColor: '#087f5b' },
  actionButtonText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  destructiveButton: { backgroundColor: '#fff0ed' },
  destructiveButtonText: { color: '#a43b2a' },
  disabledButton: { opacity: 0.5 },
  input: { flex: 1, minHeight: 42, borderWidth: 1, borderColor: '#dce8df', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, color: '#173222', backgroundColor: '#fff' },
  reasonInput: { minHeight: 70, marginTop: 12, borderWidth: 1, borderColor: '#dce8df', borderRadius: 12, padding: 11, color: '#173222', backgroundColor: '#fff', textAlignVertical: 'top' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  loader: { alignSelf: 'flex-start', marginTop: 12 },
  errorCard: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: '#fff3f0' },
  errorText: { color: '#8a3125', fontSize: 12, lineHeight: 18 },
  retryButton: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 5 },
  retryText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  emptyText: { marginTop: 14, padding: 14, color: '#627368', textAlign: 'center', borderRadius: 12, backgroundColor: '#fff' },
  centered: { alignItems: 'center', justifyContent: 'center', padding: 18 },
  metadata: { marginTop: 8, color: '#627368', fontSize: 11, lineHeight: 16 },
  paginationRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 14 },
  eventRow: { marginTop: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#e5ece7' },
  secretCard: { marginTop: 12, padding: 14, borderRadius: 13, borderWidth: 1, borderColor: '#cde4d5', backgroundColor: '#f2faf4' },
  secretText: { marginTop: 8, color: '#173222', fontSize: 17, fontWeight: '800' },
  successText: { marginTop: 10, color: '#087f5b', fontWeight: '800' },
  primaryButton: { marginTop: 16, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 999, backgroundColor: '#087f5b' },
  primaryButtonText: { color: '#fff', fontWeight: '800' },
});
