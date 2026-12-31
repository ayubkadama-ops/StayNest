import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Link, Stack, useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from '@/components/AuthProvider';
import { Text, View } from '@/components/Themed';
import { playHaptic } from '@/constants/haptics';
import {
  createAgentSubscriptionCheckout,
  getAgentMonetizationPlans,
  getAgentSubscriptions,
  getMyEntitlements,
  getPublicSubscriptionPlans,
  getTenantSubscriptions,
  type AgentMonetizationPlan,
  type AgentSubscription,
  type AudienceEntitlements,
} from '@/constants/marketplaceApi';

const audienceLabels: Record<string, string> = {
  tenants: 'Tenants',
  owners: 'Property owners',
  agents: 'Agents',
  agencies: 'Agencies',
  developers: 'Developers',
};

const audienceRole: Record<string, string> = {
  owners: 'property_owner',
  agents: 'agent',
  agencies: 'agency',
  developers: 'developer',
};

function featureRows(features: unknown) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return [];
  return Object.entries(features).map(([key, value]) => ({
    label: key.replaceAll('_', ' '),
    value: value === true ? 'included' : value === false ? 'not included' : String(value),
  }));
}

function intervalLabel(interval: AgentMonetizationPlan['billingInterval']) {
  return interval === 'one_time' ? 'one time' : `per ${interval.replaceAll('_', ' ')}`;
}

export default function SubscriptionPlansScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ returnTo?: string | string[]; audience?: string | string[] }>();
  const { user } = useAuth();
  const [plans, setPlans] = useState<AgentMonetizationPlan[]>([]);
  const [currentPlan, setCurrentPlan] = useState<AgentSubscription | null>(null);
  const [entitlements, setEntitlements] = useState<AudienceEntitlements | null>(null);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const previousPlanKey = useRef<string | null>(null);
  const requestedAudience = Array.isArray(params.audience) ? params.audience[0] : params.audience;

  useEffect(() => {
    const date = new Date();
    const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    void AsyncStorage.setItem(`makazigo.subscriptionPlans.lastShown.${user?.id ?? 'guest'}`, today)
      .catch((storageError: unknown) => console.error('Subscription plan visit could not be saved:', storageError));
  }, [user?.id]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const availablePlans = await getPublicSubscriptionPlans();
      setPlans(availablePlans);
      setCurrentPlan(null);
      setEntitlements(null);
      setCheckoutAvailable(false);
      if (user?.roles.some((role) => Object.values(audienceRole).includes(role))) {
        const roleAudience = Object.entries(audienceRole).find(([, role]) => user.roles.includes(role))?.[0];
        const audience = requestedAudience
          && Object.prototype.hasOwnProperty.call(audienceRole, requestedAudience)
          && user.roles.includes(audienceRole[requestedAudience])
          ? requestedAudience
          : roleAudience;
        const [catalog, subscriptions, entitlementData] = await Promise.all([
          getAgentMonetizationPlans(audience),
          getAgentSubscriptions(audience),
          getMyEntitlements(),
        ]);
        setPlans(catalog.plans);
        setCheckoutAvailable(catalog.checkoutAvailable);
        setCurrentPlan(subscriptions.find((subscription) => subscription.status === 'active') ?? null);
        const currentEntitlements = entitlementData.audiences[audience as 'owners' | 'agents'];
        setEntitlements(currentEntitlements || null);
        if (currentEntitlements?.plan.status === 'active'
          && previousPlanKey.current
          && previousPlanKey.current !== currentEntitlements.plan.planKey) {
          void playHaptic('success');
          setNotice(`${currentEntitlements.plan.name} is now active.`);
        }
        previousPlanKey.current = currentEntitlements?.plan.planKey || null;
      } else if (user?.roles.includes('tenant')) {
        const subscriptions = await getTenantSubscriptions();
        setCurrentPlan(subscriptions.find((subscription) => subscription.status === 'active') ?? null);
      }
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Subscription plans could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [requestedAudience, user?.id, user?.roles]);

  useFocusEffect(useCallback(() => {
    void refresh();
    return undefined;
  }, [refresh]));

  const startCheckout = async (plan: AgentMonetizationPlan) => {
    if (busyPlan || !checkoutAvailable) return;
    setBusyPlan(plan.planKey);
    setError(null);
    setNotice(null);
    try {
      const checkout = await createAgentSubscriptionCheckout(plan.planKey, 'hosted');
      if (checkout.checkoutUrl) {
        await Linking.openURL(checkout.checkoutUrl);
        setNotice('Payment checkout opened. Your plan and limits update after payment is confirmed.');
      } else {
        setNotice(checkout.message || 'Payment request created. Your plan updates after payment is confirmed.');
      }
      await refresh();
    } catch (requestError: unknown) {
      void playHaptic('error');
      setError(requestError instanceof Error ? requestError.message : 'Checkout could not be started.');
      await getMyEntitlements().then((data) => {
        const audience = entitlements?.audience;
        if (audience) setEntitlements(data.audiences[audience] || null);
      }).catch((refreshError: unknown) => console.error('Entitlements could not refresh after checkout error:', refreshError));
    } finally {
      setBusyPlan(null);
    }
  };

  const canChoosePlan = (plan: AgentMonetizationPlan) => {
    if (!user) return false;
    if (plan.audience === 'tenants') return user.roles.includes('tenant');
    const role = audienceRole[plan.audience];
    return Boolean(role && user.roles.includes(role));
  };

  const rawReturnTo = Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo;
  const returnTo = rawReturnTo?.startsWith('/')
    && !rawReturnTo.startsWith('//')
    && !rawReturnTo.startsWith('/subscription-plans')
    ? rawReturnTo
    : '/';

  const openPlanManager = (audience: string) => {
    router.push(audience === 'tenants'
      ? '/tenant-subscriptions' as Href
      : { pathname: '/agent', params: { audience } } as Href);
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Plans & pricing', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>Makazi Go memberships</Text>
          <Text accessibilityRole="header" style={styles.title}>A plan for your next move</Text>
          <Text style={styles.description}>Compare the plans, monthly and annual prices, feature limits, and current usage for your role. Paid plans activate after payment confirmation.</Text>
          <Link href={returnTo as Href} asChild>
            <Pressable accessibilityRole="link" style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Continue to Makazi Go</Text>
            </Pressable>
          </Link>
        </View>

        {entitlements ? (
          <View style={styles.currentPlan}>
            <Text style={styles.eyebrow}>Current plan · {entitlements.plan.status}</Text>
            <Text style={styles.planTitle}>{entitlements.plan.name}</Text>
            <Text style={styles.meta}>
              {entitlements.plan.currency} {entitlements.plan.priceAmount.toLocaleString()} · {intervalLabel(entitlements.plan.billingInterval)}
              {entitlements.plan.expiresAt ? ` · ends ${entitlements.plan.expiresAt.slice(0, 10)}` : ''}
            </Text>
            {entitlements.plan.status === 'grace' && entitlements.plan.graceEndsAt ? (
              <Text style={styles.warning}>Grace period ends {entitlements.plan.graceEndsAt.slice(0, 10)}. Paid limits remain available until then.</Text>
            ) : null}
            {[
              ['Active listings', entitlements.usage.activeListings, entitlements.limits.max_active_listings],
              ['Organizations', entitlements.usage.organizations, entitlements.limits.max_organizations],
              ['Agents', entitlements.usage.agents, entitlements.limits.max_agents_across_organizations],
              ['Requests this month', entitlements.usage.requestsThisMonth, entitlements.limits.max_booking_requests_per_month],
            ].map(([label, used, limit]) => {
              const maximum = typeof limit === 'number' ? limit : null;
              const current = Number(used);
              return (
                <View key={String(label)} style={styles.usageMeter}>
                  <View style={styles.usageHeading}>
                    <Text style={styles.meta}>{label}</Text>
                    <Text style={styles.meta}>{current} of {maximum ?? 'unlimited'}</Text>
                  </View>
                  {maximum !== null ? (
                    <View style={styles.usageTrack}>
                      <View style={[styles.usageFill, { width: `${maximum > 0 ? Math.min(100, current / maximum * 100) : 100}%` }]} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : currentPlan ? (
          <View style={styles.currentPlan}>
            <Text style={styles.eyebrow}>Your current plan</Text>
            <Text style={styles.planTitle}>{currentPlan.planName}</Text>
            <Text style={styles.meta}>
              {currentPlan.status.replace(/_/g, ' ')} · {currentPlan.currency} {currentPlan.amount.toLocaleString()}
              {currentPlan.expiresAt ? ` · renew by ${currentPlan.expiresAt.slice(0, 10)}` : ''}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => openPlanManager(
                user?.roles.some((role) => Object.values(audienceRole).includes(role))
                  ? Object.entries(audienceRole).find(([, role]) => user.roles.includes(role))?.[0] || 'professional'
                  : 'tenants',
              )}
              style={styles.primaryButton}>
              <Text style={styles.primaryText}>Manage or change plan</Text>
            </Pressable>
          </View>
        ) : null}
        {notice ? <View accessibilityRole="status" style={styles.noticeCard}><Text style={styles.noticeText}>{notice}</Text></View> : null}

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {loading ? <ActivityIndicator color="#087f5b" size="large" /> : null}
        {!loading && !error && plans.length === 0 ? (
          <Text style={styles.meta}>No plans are currently available.</Text>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>All plans &amp; prices</Text>
          {plans.map((plan) => {
            const isCurrent = entitlements?.plan.planKey === plan.planKey
              || (currentPlan?.planKey === plan.planKey && currentPlan.status === 'active');
            const rows = featureRows(plan.features);
            return (
              <View key={`${plan.audience}-${plan.planKey}`} style={styles.planCard}>
                <Text style={styles.audience}>{audienceLabels[plan.audience] || plan.audience}</Text>
                <Text style={styles.planTitle}>{plan.name}</Text>
                <Text style={styles.meta}>{plan.description}</Text>
                <Text style={styles.price}>
                  {plan.priceAmount === 0 ? 'Free' : `${plan.currency} ${plan.priceAmount.toLocaleString()}`}
                  {plan.priceAmount > 0 ? ` ${intervalLabel(plan.billingInterval)}` : ''}
                </Text>
                {rows.length ? rows.map((row) => (
                  <Text key={row.label} style={styles.feature}>✓  {row.label}: {row.value}</Text>
                )) : null}
                {isCurrent ? <Text style={styles.currentLabel}>Your current plan</Text> : null}
                {canChoosePlan(plan) ? (
                  plan.audience === 'owners' || plan.audience === 'agents' ? (
                    plan.priceAmount > 0 && !checkoutAvailable ? (
                      <Text style={styles.lockedBadge}>🔒 Payment coming soon</Text>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busyPlan !== null || isCurrent}
                        onPress={() => plan.priceAmount > 0
                          ? void startCheckout(plan)
                          : openPlanManager(plan.audience)}
                        style={[isCurrent ? styles.secondaryButton : styles.primaryButton, busyPlan !== null && styles.disabled]}>
                        <Text style={isCurrent ? styles.secondaryText : styles.primaryText}>
                          {busyPlan === plan.planKey ? 'Starting checkout…' : isCurrent
                            ? 'Current plan'
                            : plan.priceAmount === 0 ? 'View free plan' : 'Upgrade · start payment'}
                        </Text>
                      </Pressable>
                    )
                  ) : (
                    <Pressable accessibilityRole="button" onPress={() => openPlanManager(plan.audience)} style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Manage this plan</Text>
                    </Pressable>
                  )
                ) : user ? (
                  <Text style={styles.audienceNote}>Available to {audienceLabels[plan.audience] || 'eligible'} accounts.</Text>
                ) : (
                  <Link href={{ pathname: '/(tabs)/account', params: { returnTo: '/subscription-plans' } }} asChild>
                    <Pressable accessibilityRole="link" style={styles.primaryButton}>
                      <Text style={styles.primaryText}>Sign in to choose</Text>
                    </Pressable>
                  </Link>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f8f5' },
  content: { alignSelf: 'center', width: '100%', maxWidth: 820, padding: 18, paddingTop: 64, paddingBottom: 120, gap: 16 },
  hero: { alignItems: 'flex-start', backgroundColor: 'rgba(255,255,255,0.78)', borderColor: 'rgba(16,63,47,0.12)', borderRadius: 24, borderWidth: 1, gap: 12, padding: 22, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 7 }, elevation: 2 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: '#16352b', fontSize: 30, fontWeight: '800', lineHeight: 36 },
  description: { color: '#63756e', fontSize: 15, lineHeight: 22 },
  currentPlan: { backgroundColor: 'rgba(255,255,255,0.84)', borderColor: 'rgba(8,127,91,0.24)', borderRadius: 22, borderWidth: 1, gap: 9, padding: 17, shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 7 }, elevation: 2 },
  warning: { color: '#8a5b05', backgroundColor: '#fff6db', borderRadius: 10, padding: 10 },
  usageMeter: { gap: 5 },
  usageHeading: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  usageTrack: { height: 6, backgroundColor: '#e3ece6', borderRadius: 99, overflow: 'hidden' },
  usageFill: { height: 6, backgroundColor: '#087f5b', borderRadius: 99 },
  noticeCard: { backgroundColor: 'rgba(222,241,230,0.82)', borderColor: 'rgba(8,127,91,0.12)', borderRadius: 18, borderWidth: 1, padding: 14 },
  noticeText: { color: '#245343', fontSize: 14 },
  section: { gap: 12, marginTop: 6 },
  sectionTitle: { color: '#16352b', fontSize: 21, fontWeight: '800' },
  planCard: { backgroundColor: 'rgba(255,255,255,0.76)', borderColor: 'rgba(16,63,47,0.12)', borderRadius: 22, borderWidth: 1, gap: 9, padding: 17, shadowColor: '#06372b', shadowOpacity: 0.05, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  audience: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  planTitle: { color: '#16352b', fontSize: 18, fontWeight: '800' },
  meta: { color: '#63756e', fontSize: 14, lineHeight: 20 },
  price: { color: '#087f5b', fontSize: 18, fontWeight: '800' },
  feature: { color: '#50635a', fontSize: 13, lineHeight: 19 },
  currentLabel: { color: '#087f5b', fontSize: 13, fontWeight: '800' },
  audienceNote: { color: '#63756e', fontSize: 12 },
  lockedBadge: { color: '#63756e', fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  primaryButton: { alignItems: 'center', alignSelf: 'flex-start', backgroundColor: '#087f5b', borderRadius: 999, marginTop: 5, paddingHorizontal: 17, paddingVertical: 12 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  secondaryButton: { alignItems: 'center', alignSelf: 'flex-start', borderColor: '#b5c9bd', borderRadius: 999, borderWidth: 1, marginTop: 5, paddingHorizontal: 17, paddingVertical: 11 },
  secondaryText: { color: '#245343', fontSize: 13, fontWeight: '800' },
  errorCard: { backgroundColor: 'rgba(255,241,239,0.9)', borderColor: 'rgba(163,50,39,0.16)', borderRadius: 18, borderWidth: 1, gap: 10, padding: 14 },
  errorText: { color: '#a33227' },
});
