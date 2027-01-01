import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Link, useLocalSearchParams, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { formatBookingAppointment, formatBookingDate } from '@/constants/bookingDates';
import { playHaptic } from '@/constants/haptics';
import {
  decideAgentBooking,
  archiveAgentListing,
  createAgentSubscriptionCheckout,
  getAgentMonetizationPlans,
  getAgentBookings,
  getAgentListings,
  getAgentSummary,
  getAgentSubscriptions,
  getSelcomPaymentStatus,
  type AgentBooking,
  type AgentBookingDecision,
  type AgentListing,
  type AgentMonetizationPlan,
  type AgentSubscription,
  type AgentSummary,
} from '@/constants/marketplaceApi';

const audienceByRole: Record<string, string> = {
  property_owner: 'owners',
  agent: 'agents',
  agency: 'agencies',
  developer: 'developers',
};

const audienceLabels: Record<string, string> = {
  owners: 'Property owners',
  agents: 'Agents',
  agencies: 'Agencies',
  developers: 'Developers',
};

function featureRows(features: unknown) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return [];
  return Object.entries(features).map(([key, value]) => ({
    label: key.replaceAll('_', ' '),
    value: value === true ? 'included' : value === false ? 'not included' : String(value),
  }));
}

export default function AgentWorkspaceScreen() {
  const params = useLocalSearchParams<{ audience?: string | string[]; bookingId?: string | string[]; section?: string | string[] }>();
  const { user, loading: sessionLoading, error: sessionError } = useAuth();
  const rawSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const requestedSection = rawSection === 'bookings' ? 'bookings' : null;
  const rawBookingId = Array.isArray(params.bookingId) ? params.bookingId[0] : params.bookingId;
  const parsedBookingId = rawBookingId && /^[1-9]\d*$/.test(rawBookingId) ? Number(rawBookingId) : null;
  const requestedBookingId = parsedBookingId !== null && Number.isSafeInteger(parsedBookingId)
    ? parsedBookingId
    : null;
  const [summary, setSummary] = useState<AgentSummary | null>(null);
  const [listings, setListings] = useState<AgentListing[]>([]);
  const [bookings, setBookings] = useState<AgentBooking[]>([]);
  const [plans, setPlans] = useState<AgentMonetizationPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<AgentSubscription[]>([]);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [plansLoading, setPlansLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [listingsError, setListingsError] = useState<string | null>(null);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyBookingId, setBusyBookingId] = useState<number | null>(null);
  const [busyListingId, setBusyListingId] = useState<number | null>(null);
  const [busyPlanKey, setBusyPlanKey] = useState<string | null>(null);
  const [bookingsSectionY, setBookingsSectionY] = useState<number | null>(null);
  const workspaceScroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const canUseWorkspace = user?.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role)) === true;
  const professionalAudiences = [...new Set(user?.roles.map((role) => audienceByRole[role]).filter(Boolean) ?? [])];
  const requestedAudience = Array.isArray(params.audience) ? params.audience[0] : params.audience;
  const defaultAudience = professionalAudiences.includes('agents') ? 'agents' : professionalAudiences[0];
  const selectedAudience = professionalAudiences.includes(requestedAudience ?? '')
    ? requestedAudience!
    : defaultAudience;
  const canManageListings = canUseWorkspace && (!user.isSubAgent || user.permissions.includes('listings.manage'));
  const canViewBookings = canUseWorkspace && (!user.isSubAgent || user.permissions.includes('bookings.view'));
  const canManageBookings = canUseWorkspace && (!user.isSubAgent || user.permissions.includes('bookings.manage'));
  const canManageProfile = canUseWorkspace && (!user.isSubAgent || user.permissions.includes('profile.manage'));

  useEffect(() => {
    if (requestedSection !== 'bookings' || bookingsSectionY === null || summaryLoading || listingsLoading) return undefined;
    const timeout = setTimeout(() => {
      workspaceScroll.current?.scrollTo({ y: Math.max(0, bookingsSectionY - 12), animated: true });
    }, 0);
    return () => clearTimeout(timeout);
  }, [bookingsSectionY, listingsLoading, requestedSection, summaryLoading]);

  useEffect(() => {
    if (sessionLoading) return;
    if (!canUseWorkspace) {
      setSummaryLoading(false);
      setListingsLoading(false);
      setBookingsLoading(false);
      setPlansLoading(false);
      setRefreshing(false);
      return;
    }

    let active = true;
    setSummaryLoading(true);
    setListingsLoading(canManageListings);
    setBookingsLoading(canViewBookings);
    setPlansLoading(canManageProfile);
    setSummaryError(null);
    setListingsError(null);
    setBookingsError(null);
    setPlansError(null);

    const requests: Promise<void>[] = [
      getAgentSummary()
        .then((result) => {
          if (active) setSummary(result);
        })
        .catch((requestError: unknown) => {
          if (active) setSummaryError(errorMessage(requestError, 'Agent summary could not be loaded.'));
        })
        .finally(() => {
          if (active) setSummaryLoading(false);
        }),
    ];

    if (canManageListings) {
      requests.push(
        getAgentListings()
          .then((result) => {
            if (active) setListings(result);
          })
          .catch((requestError: unknown) => {
            if (active) setListingsError(errorMessage(requestError, 'Properties could not be loaded.'));
          })
          .finally(() => {
            if (active) setListingsLoading(false);
          }),
      );
    } else {
      setListings([]);
      setListingsError('Your account does not have permission to manage agent listings.');
    }

    if (canViewBookings) {
      requests.push(
        getAgentBookings(requestedBookingId ?? undefined)
          .then((result) => {
            if (active) setBookings(result);
          })
          .catch((requestError: unknown) => {
            if (active) setBookingsError(errorMessage(requestError, 'Booking requests could not be loaded.'));
          })
          .finally(() => {
            if (active) setBookingsLoading(false);
          }),
      );
    } else {
      setBookings([]);
      setBookingsError('Your account does not have permission to view booking requests.');
    }

    if (canManageProfile) {
      requests.push(
        Promise.all([getAgentMonetizationPlans(selectedAudience), getAgentSubscriptions(selectedAudience)])
          .then(([catalog, activeSubscriptions]) => {
            if (active) {
              setPlans(catalog.plans);
              setCheckoutAvailable(catalog.checkoutAvailable);
              setSubscriptions(activeSubscriptions);
            }
          })
          .catch((requestError: unknown) => {
            if (active) setPlansError(errorMessage(requestError, 'Professional plans could not be loaded.'));
          })
          .finally(() => {
            if (active) setPlansLoading(false);
          }),
      );
    } else {
      setPlans([]);
      setSubscriptions([]);
      setPlansLoading(false);
    }

    void Promise.all(requests).finally(() => {
      if (active) setRefreshing(false);
    });

    return () => {
      active = false;
    };
  }, [canManageListings, canManageProfile, canViewBookings, canUseWorkspace, refreshKey, requestedBookingId, selectedAudience, sessionLoading]);

  const refreshWorkspace = () => {
    if (!canUseWorkspace) return;
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };

  const submitDecision = async (booking: AgentBooking, status: AgentBookingDecision) => {
    setBusyBookingId(booking.id);
    setActionError(null);
    try {
      await decideAgentBooking(booking.id, status);
      void playHaptic(status === 'confirmed' ? 'success' : 'warning');
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      void playHaptic('error');
      setActionError(errorMessage(requestError, 'The booking decision could not be saved.'));
    } finally {
      setBusyBookingId(null);
    }
  };

  const purchasePlan = async (planKey: string, method: 'hosted' | 'wallet_push') => {
    setBusyPlanKey(planKey);
    setPlanNotice(null);
    setActionError(null);
    try {
      const checkout = await createAgentSubscriptionCheckout(planKey, method);
      setPlanNotice(checkout.message || 'Plan payment is waiting for completion.');
      setRefreshKey((key) => key + 1);
      if (checkout.method === 'hosted' && checkout.checkoutUrl) {
        await Linking.openURL(checkout.checkoutUrl);
      }
    } catch (requestError: unknown) {
      setActionError(errorMessage(requestError, 'Professional plan checkout could not be started.'));
    } finally {
      setBusyPlanKey(null);
    }
  };

  const checkSubscriptionPayment = async (subscription: AgentSubscription) => {
    if (!subscription.pendingPaymentOrderId) return;
    setBusyPlanKey(subscription.planKey);
    setActionError(null);
    try {
      const payment = await getSelcomPaymentStatus(subscription.pendingPaymentOrderId);
      setPlanNotice(payment.status === 'succeeded'
        ? `${subscription.planName} is active.`
        : payment.status === 'failed'
          ? `${subscription.planName} payment was not completed. You can try checkout again.`
          : `${subscription.planName} payment is still processing.`);
      setRefreshKey((key) => key + 1);
    } catch (requestError: unknown) {
      setActionError(errorMessage(requestError, 'Plan payment status could not be checked.'));
    } finally {
      setBusyPlanKey(null);
    }
  };

  const confirmDecision = (booking: AgentBooking, status: AgentBookingDecision) => {
    const action = status === 'confirmed' ? 'approve' : 'decline';
    void playHaptic('warning');
    Alert.alert(
      `${action === 'approve' ? 'Approve' : 'Decline'} this request?`,
      `${booking.title}${booking.bookingCode ? ` · ${booking.bookingCode}` : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: action === 'approve' ? 'Approve' : 'Decline',
          style: action === 'decline' ? 'destructive' : 'default',
          onPress: () => {
            void submitDecision(booking, status);
          },
        },
      ],
    );
  };

  const confirmArchive = (listing: AgentListing) => {
    void playHaptic('warning');
    Alert.alert(
      'Archive this property?',
      `${listing.title} will be removed from active management and public discovery.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          style: 'destructive',
          onPress: () => {
            setBusyListingId(listing.id);
            void archiveAgentListing(listing.id)
              .then(() => {
                void playHaptic('success');
                setRefreshKey((key) => key + 1);
              })
              .catch((requestError: unknown) => {
                void playHaptic('error');
                setActionError(errorMessage(requestError, 'The property could not be archived.'));
              })
              .finally(() => setBusyListingId(null));
          },
        },
      ],
    );
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        ref={workspaceScroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            onRefresh={refreshWorkspace}
            refreshing={refreshing}
            tintColor="#087f5b"
          />
        }>
        <Link href="/" asChild>
          <Pressable accessibilityRole="button" style={styles.backLink}>
            <Text style={styles.backLinkText}>‹ Explore</Text>
          </Pressable>
        </Link>
        <View style={styles.pageHeading}>
          <Text style={styles.eyebrow}>{user?.roles.includes('agent') ? 'Agent workspace' : 'Property workspace'}</Text>
          <Text accessibilityRole="header" style={styles.title}>
            {user ? `Good to see you, ${user.firstName || 'there'}.` : 'Your workspace'}
          </Text>
          <Text style={styles.subtitle}>
            Manage your properties and respond to customer requests.
          </Text>
        </View>
        {canUseWorkspace ? (
          <View style={styles.workspaceLinks}>
            {user.roles.includes('property_owner') ? (
              <Link href={'/owner-workspace' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                  <Text style={styles.workspaceLinkText}>Owner dashboard</Text>
                </Pressable>
              </Link>
            ) : null}
            {user.roles.includes('agent') ? (
              <Link href={'/agent-organization-invitations' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                  <Text style={styles.workspaceLinkText}>Organizations &amp; invitations</Text>
                </Pressable>
              </Link>
            ) : null}
            {(!user.isSubAgent || user.permissions.includes('profile.manage')) ? (
              <Link href={'/agent-profile-edit' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                  <Text style={styles.workspaceLinkText}>Edit professional profile</Text>
                </Pressable>
              </Link>
            ) : null}
            <Link href="/agents" asChild>
              <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                <Text style={styles.workspaceLinkText}>Browse agent directory</Text>
              </Pressable>
            </Link>
            {(!user.isSubAgent && user.roles.some((role) => ['agent', 'property_owner', 'agency', 'developer'].includes(role))) ? (
              <Link href={'/agent-team' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                  <Text style={styles.workspaceLinkText}>Manage team</Text>
                </Pressable>
              </Link>
            ) : null}
            {(!user.isSubAgent || user.permissions.includes('listings.create')) ? (
              <Link href={'/agent-post' as Href} asChild>
                <Pressable accessibilityRole="button" style={styles.workspaceLink}>
                  <Text style={styles.workspaceLinkText}>Create showcase post</Text>
                </Pressable>
              </Link>
            ) : null}
          </View>
        ) : null}

        {sessionLoading ? (
          <LoadingState message="Checking your session…" />
        ) : !user ? (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Sign in to continue</Text>
            <Text style={styles.bodyText}>
              {sessionError || 'Workspace access requires an active agent, owner, or organization account.'}
            </Text>
            <Link href="/(tabs)/account" asChild>
              <Pressable accessibilityRole="button" style={styles.primaryButton}>
                <Text style={styles.primaryButtonText}>Open account</Text>
              </Pressable>
            </Link>
          </View>
        ) : !canUseWorkspace ? (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeTitle}>Agent access required</Text>
            <Text style={styles.bodyText}>
              This workspace is available to property professionals and owners. Your current role is {user.roles.join(', ') || 'account'}.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.stats}>
              <StatCard
                label="Your listings"
                value={summary?.assignedListings}
                loading={summaryLoading}
                error={summaryError}
              />
              <StatCard
                label="Requests to review"
                value={summary?.pendingBookings}
                loading={summaryLoading}
                error={summaryError}
              />
              <StatCard
                label="Verifications pending"
                value={summary?.verificationStatus}
                loading={summaryLoading}
                error={summaryError}
              />
            </View>
            {summaryError ? <ErrorCard message={summaryError} onRetry={refreshWorkspace} /> : null}

            {canManageProfile ? (
              <View style={styles.section}>
                <View style={styles.sectionHeading}>
                  <View>
                    <Text style={styles.eyebrow}>Professional services</Text>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Plans & subscriptions</Text>
                  </View>
                </View>
                {planNotice ? <Notice message={planNotice} /> : null}
                {plansError ? <ErrorCard message={plansError} onRetry={refreshWorkspace} /> : null}
                {plansLoading ? (
                  <LoadingState message="Loading professional plans…" />
                ) : (
                  <>
                    {professionalAudiences.length > 1 ? (
                      <View style={styles.planAudiencePicker}>
                        {professionalAudiences.map((audience) => (
                          <Link
                            key={audience}
                            href={{ pathname: '/agent', params: { audience } } as Href}
                            asChild>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: selectedAudience === audience }}
                              style={StyleSheet.flatten([styles.planAudienceButton, selectedAudience === audience && styles.planAudienceButtonSelected])}>
                              <Text style={[styles.planAudienceText, selectedAudience === audience && styles.planAudienceTextSelected]}>
                                {audienceLabels[audience] || audience}
                              </Text>
                            </Pressable>
                          </Link>
                        ))}
                      </View>
                    ) : null}
                    <Link href={'/subscription-plans' as Href} asChild>
                      <Pressable accessibilityRole="link" style={styles.secondaryButton}>
                        <Text style={styles.secondaryButtonText}>Browse all plans &amp; prices</Text>
                      </Pressable>
                    </Link>
                    {subscriptions.map((subscription) => (
                      <View key={subscription.id} style={styles.planCard}>
                        <Text style={styles.itemTitle}>{subscription.planName}</Text>
                        <Text style={styles.itemMeta}>
                          {subscription.currency} {subscription.amount.toLocaleString()} · {subscription.billingInterval} · {subscription.status.replace(/_/g, ' ')}
                        </Text>
                        {subscription.expiresAt ? (
                          <Text style={styles.itemMeta}>Renews manually before {subscription.expiresAt.slice(0, 10)}. No automatic charge is enabled.</Text>
                        ) : subscription.status === 'active' ? (
                          <Text style={styles.itemMeta}>This plan has no automatic renewal.</Text>
                        ) : null}
                        {subscription.pendingPaymentOrderId ? (
                          <>
                            {subscription.pendingPaymentMethod === 'hosted' && subscription.pendingPaymentCheckoutUrl ? (
                              <Pressable
                                accessibilityRole="button"
                                disabled={busyPlanKey === subscription.planKey}
                                onPress={() => {
                                  const url = new URL(subscription.pendingPaymentCheckoutUrl!);
                                  if (url.protocol !== 'https:') {
                                    setActionError('Selcom returned an unsafe checkout URL.');
                                    return;
                                  }
                                  void Linking.openURL(url.toString());
                                }}
                                style={[styles.secondaryButton, busyPlanKey === subscription.planKey && styles.disabled]}>
                                <Text style={styles.secondaryButtonText}>Continue to Selcom</Text>
                              </Pressable>
                            ) : null}
                            <Pressable
                              accessibilityRole="button"
                              disabled={busyPlanKey === subscription.planKey}
                              onPress={() => void checkSubscriptionPayment(subscription)}
                              style={[styles.secondaryButton, busyPlanKey === subscription.planKey && styles.disabled]}>
                              <Text style={styles.secondaryButtonText}>Check plan payment</Text>
                            </Pressable>
                          </>
                        ) : null}
                      </View>
                    ))}
                    {!checkoutAvailable ? (
                      <Notice message="Selcom checkout is not configured yet. Plans can be prepared by an administrator; purchases will appear here after merchant credentials are installed." />
                    ) : plans.length === 0 ? (
                      <View style={styles.emptyCard}>
                        <Text style={styles.bodyText}>No plans are currently available for your professional account.</Text>
                      </View>
                    ) : plans.map((plan) => (
                      <View key={plan.planKey} style={styles.planCard}>
                        <Text style={styles.itemTitle}>{plan.name}</Text>
                        <Text style={styles.itemMeta}>{plan.description}</Text>
                        {featureRows(plan.features).map((feature) => (
                          <Text key={feature.label} style={styles.itemMeta}>
                            {feature.label}: {feature.value}
                          </Text>
                        ))}
                        <Text style={styles.planPrice}>
                          {plan.currency} {plan.priceAmount.toLocaleString()} / {plan.billingInterval.replace('_', ' ')}
                        </Text>
                        {plan.priceAmount === 0 ? (
                          <Text style={styles.itemMeta}>
                            {subscriptions.some((subscription) => subscription.planKey === plan.planKey && subscription.status === 'active')
                              ? 'Included in your current Freemium plan'
                              : 'Free plan · activated automatically'}
                          </Text>
                        ) : (
                        <View style={styles.planActions}>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busyPlanKey !== null}
                            onPress={() => void purchasePlan(plan.planKey, 'hosted')}
                            style={[styles.primaryButton, busyPlanKey !== null && styles.disabled]}>
                            {busyPlanKey === plan.planKey
                              ? <ActivityIndicator color="#fff" />
                              : <Text style={styles.primaryButtonText}>Pay with Selcom</Text>}
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busyPlanKey !== null}
                            onPress={() => void purchasePlan(plan.planKey, 'wallet_push')}
                            style={[styles.secondaryButton, busyPlanKey !== null && styles.disabled]}>
                            <Text style={styles.secondaryButtonText}>Mobile money</Text>
                          </Pressable>
                        </View>
                        )}
                      </View>
                    ))}
                  </>
                )}
              </View>
            ) : null}

            <View style={styles.section}>
              <View style={styles.sectionHeading}>
                <View>
                  <Text style={styles.eyebrow}>Your inventory</Text>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>Properties</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={refreshing}
                  onPress={refreshWorkspace}
                  style={styles.refreshButton}>
                  <Text style={styles.refreshText}>Refresh</Text>
                </Pressable>
              </View>
              {!canManageListings ? (
                <Notice message={listingsError || 'Listing access is not available for this account.'} />
              ) : listingsLoading ? (
                <LoadingState message="Loading your properties…" />
              ) : listingsError ? (
                <ErrorCard message={listingsError} onRetry={refreshWorkspace} />
              ) : listings.length ? (
                listings.map((listing) => (
                  <AgentListingCard
                    key={listing.id}
                    listing={listing}
                    canManage={canManageListings}
                    busy={busyListingId === listing.id}
                    onArchive={confirmArchive}
                  />
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Text style={styles.bodyText}>You have no properties yet. Create a listing to get started.</Text>
                </View>
              )}
              {canUseWorkspace && (!user.isSubAgent || user.permissions.includes('listings.create')) ? (
                <Link href="./agent-listing" asChild>
                  <Pressable accessibilityRole="button" style={styles.primaryButton}>
                    <Text style={styles.primaryButtonText}>Create a property</Text>
                  </Pressable>
                </Link>
              ) : null}
            </View>

            <View
              style={styles.section}
              onLayout={(event) => setBookingsSectionY(event.nativeEvent.layout.y)}>
              <View style={styles.sectionHeading}>
                <View>
                  <Text style={styles.eyebrow}>Customer requests</Text>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>Booking requests</Text>
                </View>
                <Link href="/bookings" asChild>
                  <Pressable accessibilityRole="button" style={styles.sectionAction}>
                    <Text style={styles.sectionActionText}>Bookings made</Text>
                  </Pressable>
                </Link>
              </View>
              {actionError ? <ErrorCard message={actionError} /> : null}
              {!canViewBookings ? (
                <Notice message={bookingsError || 'Booking access is not available for this account.'} />
              ) : bookingsLoading ? (
                <LoadingState message="Loading booking requests…" />
              ) : bookingsError ? (
                <ErrorCard message={bookingsError} onRetry={refreshWorkspace} />
              ) : bookings.length ? (
                bookings.map((booking) => (
                  <AgentBookingCard
                    key={booking.id}
                    booking={booking}
                    canManage={canManageBookings}
                    busy={busyBookingId === booking.id}
                    onDecision={confirmDecision}
                  />
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Text style={styles.bodyText}>
                    {requestedBookingId
                      ? 'This booking request is no longer available or you do not have access to manage it.'
                      : 'No booking requests yet.'}
                  </Text>
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function StatCard({
  label,
  value,
  loading,
  error,
}: {
  label: string;
  value: number | undefined;
  loading: boolean;
  error: string | null;
}) {
  return (
    <View style={styles.statCard}>
      {loading ? (
        <ActivityIndicator color="#087f5b" size="small" />
      ) : error ? (
        <Text style={styles.statUnavailable}>—</Text>
      ) : (
        <Text style={styles.statValue}>{value ?? 0}</Text>
      )}
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function AgentListingCard({
  listing,
  canManage,
  busy,
  onArchive,
}: {
  listing: AgentListing;
  canManage: boolean;
  busy: boolean;
  onArchive: (listing: AgentListing) => void;
}) {
  const price = listing.salePrice ?? listing.nightlyPrice ?? listing.monthlyPrice ?? listing.yearlyPrice;
  const period = listing.salePrice !== null
    ? 'for sale'
    : listing.nightlyPrice !== null
      ? 'night'
      : listing.monthlyPrice !== null
        ? 'month'
        : listing.yearlyPrice !== null
          ? 'year'
          : null;

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHeading}>
        <Text numberOfLines={2} style={styles.itemTitle}>{listing.title}</Text>
        <StatusBadge status={listing.status} />
      </View>
      <Text style={styles.itemMeta}>
        {[listing.rentalMode?.replace(/_/g, ' '), listing.currency, price !== null && period ? `${price.toLocaleString()} / ${period}` : null]
          .filter(Boolean)
          .join(' · ') || 'Pricing not listed'}
      </Text>
      {listing.updatedAt ? (
        <Text style={styles.itemDate}>Updated {formatDate(listing.updatedAt)}</Text>
      ) : null}
      {canManage && listing.status !== 'archived' ? (
        <View style={styles.decisionRow}>
          <Link href={{ pathname: './agent-listing', params: { id: String(listing.id) } }} asChild>
            <Pressable accessibilityRole="button" style={styles.refreshButton}>
              <Text style={styles.refreshText}>Edit property</Text>
            </Pressable>
          </Link>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => onArchive(listing)} style={styles.declineButton}>
            <Text style={styles.declineText}>{busy ? 'Archiving…' : 'Archive'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function AgentBookingCard({
  booking,
  canManage,
  busy,
  onDecision,
}: {
  booking: AgentBooking;
  canManage: boolean;
  busy: boolean;
  onDecision: (booking: AgentBooking, status: AgentBookingDecision) => void;
}) {
  const customerName = [booking.firstName, booking.lastName].filter(Boolean).join(' ') || 'Customer';
  const venueSchedule = [
    booking.checkIn ? formatBookingDate(booking.checkIn) : null,
    booking.startTime && booking.endTime
      ? `${booking.startTime.slice(0, 5)} to ${booking.endTime.slice(0, 5)}`
      : null,
  ].filter(Boolean).join(' · ');
  const dates = booking.bookingKind === 'venue'
    ? `Venue · ${venueSchedule || 'Schedule not provided'}`
    : booking.bookingKind === 'rental'
      ? `Rental · ${booking.rentalPeriods ?? '—'} ${booking.rentalPeriod || 'period'}${booking.rentalPeriods === 1 ? '' : 's'} · ${booking.checkIn ? formatBookingDate(booking.checkIn) : 'Start date pending'} to ${booking.checkOut ? formatBookingDate(booking.checkOut) : 'End date pending'}`
    : booking.appointmentAt
    ? `Viewing · ${formatBookingAppointment(booking.appointmentAt)}`
    : booking.checkIn && booking.checkOut
      ? `${formatBookingDate(booking.checkIn)} to ${formatBookingDate(booking.checkOut)}`
      : 'Dates not provided';

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHeading}>
        <Text numberOfLines={2} style={styles.itemTitle}>{booking.title}</Text>
        <StatusBadge status={booking.status} />
      </View>
      <Text style={styles.customerName}>{customerName}</Text>
      <Text style={styles.itemMeta}>{[booking.city, dates].filter(Boolean).join(' · ')}</Text>
      <View style={styles.bookingDetails}>
        {booking.bookingCode ? <Text style={styles.itemMeta}>Request {booking.bookingCode}</Text> : null}
        {booking.eventType ? <Text style={styles.itemMeta}>Event: {booking.eventType}</Text> : null}
        {booking.guests !== null && booking.bookingKind !== 'rental' ? (
          <Text style={styles.itemMeta}>
            {booking.guests} {booking.bookingKind === 'venue' ? 'attendees' : 'guests'}
          </Text>
        ) : null}
        {booking.bookingKind === 'rental' && booking.rentalRate !== null ? (
          <Text style={styles.itemMeta}>
            Quoted rate: {booking.currency || 'TZS'} {booking.rentalRate.toLocaleString()} / {booking.rentalPeriod || 'period'}
          </Text>
        ) : null}
        {booking.totalAmount !== null ? (
          <Text style={styles.bookingAmount}>
            {booking.currency || 'TZS'} {booking.totalAmount.toLocaleString()}
          </Text>
        ) : null}
      </View>
      {canManage && booking.status === 'pending' ? (
        <View style={styles.decisionRow}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onDecision(booking, 'confirmed')}
            style={[styles.approveButton, busy && styles.disabledButton]}>
            <Text style={styles.approveText}>{busy ? 'Saving…' : 'Approve'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onDecision(booking, 'declined')}
            style={[styles.declineButton, busy && styles.disabledButton]}>
            <Text style={styles.declineText}>Decline</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <View style={[styles.statusBadge, status === 'pending' && styles.pendingBadge]}>
      <Text style={[styles.statusText, status === 'pending' && styles.pendingText]}>
        {status.replace(/_/g, ' ')}
      </Text>
    </View>
  );
}

function LoadingState({ message }: { message: string }) {
  return (
    <View style={styles.loadingState}>
      <ActivityIndicator color="#087f5b" />
      <Text style={styles.bodyText}>{message}</Text>
    </View>
  );
}

function Notice({ message }: { message: string }) {
  return (
    <View style={styles.noticeCard}>
      <Text style={styles.bodyText}>{message}</Text>
    </View>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View accessibilityRole="alert" style={styles.errorCard}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retryButton}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function formatDate(value: string): string {
  return value.replace('T', ' ').replace('Z', '').slice(0, 16);
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f3f8f5',
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 64,
    paddingBottom: 120,
    backgroundColor: 'transparent',
  },
  backLink: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  backLinkText: {
    color: '#087f5b',
    fontSize: 14,
    fontWeight: '700',
  },
  pageHeading: {
    paddingTop: 14,
    paddingBottom: 20,
  },
  workspaceLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  workspaceLink: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 12,
    backgroundColor: '#f5faf7',
  },
  workspaceLinkText: {
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '700',
  },
  eyebrow: {
    marginBottom: 7,
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  title: {
    color: '#102b24',
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 7,
    color: '#61736c',
    fontSize: 14,
    lineHeight: 21,
  },
  stats: {
    gap: 12,
    marginBottom: 10,
  },
  statCard: {
    minHeight: 82,
    justifyContent: 'center',
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.78)',
    shadowColor: '#06372b',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  statValue: {
    color: '#062b22',
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '800',
  },
  statUnavailable: {
    color: '#61736c',
    fontSize: 25,
    fontWeight: '700',
  },
  statLabel: {
    marginTop: 3,
    color: '#61736c',
    fontSize: 13,
  },
  section: {
    marginTop: 26,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
  },
  sectionTitle: {
    color: '#102b24',
    fontSize: 24,
    lineHeight: 29,
    fontWeight: '800',
  },
  sectionAction: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.78)',
  },
  sectionActionText: {
    color: '#176b48',
    fontSize: 12,
    fontWeight: '700',
  },
  refreshButton: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 999,
  },
  refreshText: {
    color: '#062b22',
    fontSize: 12,
    fontWeight: '700',
  },
  itemCard: {
    marginBottom: 12,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.78)',
    shadowColor: '#06372b',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  itemHeading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  itemTitle: {
    flex: 1,
    color: '#102b24',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#edf2ef',
  },
  pendingBadge: {
    backgroundColor: '#fff2d6',
  },
  statusText: {
    color: '#52655a',
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  pendingText: {
    color: '#785500',
  },
  itemMeta: {
    marginTop: 7,
    color: '#61736c',
    fontSize: 12,
    lineHeight: 18,
  },
  itemDate: {
    marginTop: 5,
    color: '#52655a',
    fontSize: 11,
  },
  customerName: {
    marginTop: 8,
    color: '#12392d',
    fontSize: 14,
    fontWeight: '700',
  },
  bookingDetails: {
    gap: 1,
    marginTop: 4,
  },
  bookingAmount: {
    marginTop: 6,
    color: '#062b22',
    fontSize: 14,
    fontWeight: '800',
  },
  decisionRow: {
    flexDirection: 'row',
    gap: 9,
    marginTop: 14,
  },
  approveButton: {
    minHeight: 40,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  approveText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  declineButton: {
    minHeight: 40,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.76)',
  },
  declineText: {
    color: '#7b261c',
    fontSize: 13,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.55,
  },
  emptyCard: {
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.8)',
  },
  noticeCard: {
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.8)',
  },
  noticeTitle: {
    marginBottom: 6,
    color: '#102b24',
    fontSize: 17,
    fontWeight: '700',
  },
  bodyText: {
    color: '#61736c',
    fontSize: 13,
    lineHeight: 20,
  },
  planCard: {
    marginBottom: 11,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(16,63,47,0.12)',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.78)',
    shadowColor: '#06372b',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  planAudiencePicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  planAudienceButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 20,
    backgroundColor: '#f4faf6',
  },
  planAudienceButtonSelected: {
    borderColor: '#087f5b',
    backgroundColor: '#e5f3eb',
  },
  planAudienceText: {
    color: '#176b48',
    fontSize: 13,
    fontWeight: '600',
  },
  planAudienceTextSelected: {
    color: '#07583f',
    fontWeight: '800',
  },
  planPrice: {
    marginTop: 9,
    color: '#087f5b',
    fontSize: 15,
    fontWeight: '800',
  },
  planActions: {
    gap: 8,
  },
  secondaryButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 9,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.78)',
  },
  secondaryButtonText: {
    color: '#176b48',
    fontSize: 13,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.55,
  },
  primaryButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 13,
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  loadingState: {
    minHeight: 90,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  errorCard: {
    marginBottom: 11,
    padding: 14,
    borderWidth: 1,
    borderColor: '#f2c7bf',
    borderRadius: 18,
    backgroundColor: 'rgba(255,248,246,0.9)',
  },
  errorText: {
    color: '#7b261c',
    fontSize: 13,
    lineHeight: 19,
  },
  retryButton: {
    alignSelf: 'flex-start',
    paddingTop: 9,
    paddingBottom: 2,
  },
  retryText: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
});
