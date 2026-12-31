import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { Text, View } from '@/components/Themed';
import {
  createTenantSubscriptionCheckout,
  getSelcomPaymentStatus,
  getTenantMonetizationPlans,
  getTenantSubscriptions,
  type AgentMonetizationPlan,
  type AgentSubscription,
} from '@/constants/marketplaceApi';

export default function TenantSubscriptionsScreen() {
  const [plans, setPlans] = useState<AgentMonetizationPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<AgentSubscription[]>([]);
  const [checkoutAvailable, setCheckoutAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catalog, history] = await Promise.all([
        getTenantMonetizationPlans(),
        getTenantSubscriptions(),
      ]);
      setPlans(catalog.plans);
      setCheckoutAvailable(catalog.checkoutAvailable);
      setSubscriptions(history);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Subscription details could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const purchase = async (planKey: string, method: 'hosted' | 'wallet_push') => {
    setBusy(planKey);
    try {
      const checkout = await createTenantSubscriptionCheckout(planKey, method);
      if (checkout.method === 'hosted' && checkout.checkoutUrl) {
        const url = new URL(checkout.checkoutUrl);
        if (url.protocol !== 'https:') throw new Error('Selcom returned an unsafe checkout URL.');
        await Linking.openURL(url.toString());
      } else {
        Alert.alert('Approve payment', checkout.message || 'Approve the payment request on your mobile phone.');
      }
      await refresh();
    } catch (requestError) {
      Alert.alert('Could not start payment', requestError instanceof Error ? requestError.message : 'Try again or contact support.');
    } finally {
      setBusy(null);
    }
  };

  const checkPayment = async (subscription: AgentSubscription) => {
    if (!subscription.pendingPaymentOrderId) return;
    setBusy(subscription.planKey);
    try {
      const payment = await getSelcomPaymentStatus(subscription.pendingPaymentOrderId);
      await refresh();
      Alert.alert(
        payment.status === 'succeeded' ? 'Subscription active' : payment.status === 'failed' ? 'Payment not completed' : 'Payment processing',
        payment.status === 'succeeded' ? 'Your plan is active.' : payment.status === 'failed' ? 'No charge was confirmed. You can try again.' : 'Check again shortly for the final payment status.',
      );
    } catch (requestError) {
      Alert.alert('Payment status unavailable', requestError instanceof Error ? requestError.message : 'Try again shortly.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>Tenant membership</Text>
        <Text accessibilityRole="header" style={styles.title}>Plans & subscriptions</Text>
        <Text style={styles.description}>Choose a plan for saved homes and search alerts. Renewals are manual; Makazi Go does not charge automatically.</Text>
        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void refresh()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {loading ? <ActivityIndicator color="#087f5b" /> : null}
        {subscriptions.some((subscription) => subscription.status === 'active') ? (
          <View style={styles.currentPlan}>
            <Text style={styles.sectionTitle}>Current plan</Text>
            <Text style={styles.planTitle}>{subscriptions.find((subscription) => subscription.status === 'active')?.planName}</Text>
            <Text style={styles.meta}>
              {subscriptions.find((subscription) => subscription.status === 'active')?.currency}{' '}
              {subscriptions.find((subscription) => subscription.status === 'active')?.amount.toLocaleString()} · Active
            </Text>
          </View>
        ) : null}
        {subscriptions.length ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Your subscription history</Text>
            {subscriptions.map((subscription) => (
              <View key={subscription.id} style={styles.planCard}>
                <Text style={styles.planTitle}>{subscription.planName}</Text>
                <Text style={styles.meta}>{subscription.currency} {subscription.amount.toLocaleString()} · {subscription.billingInterval.replace('_', ' ')} · {subscription.status.replace(/_/g, ' ')}</Text>
                {subscription.expiresAt ? <Text style={styles.meta}>Expires {subscription.expiresAt.slice(0, 10)} · renew manually</Text> : null}
                {subscription.pendingPaymentOrderId ? (
                  <View style={styles.actions}>
                    {subscription.pendingPaymentMethod === 'hosted' && subscription.pendingPaymentCheckoutUrl ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          const url = new URL(subscription.pendingPaymentCheckoutUrl!);
                          if (url.protocol !== 'https:') return Alert.alert('Unsafe checkout URL');
                          void Linking.openURL(url.toString());
                        }}
                        style={styles.secondaryButton}>
                        <Text style={styles.secondaryText}>Continue to Selcom</Text>
                      </Pressable>
                    ) : null}
                    <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void checkPayment(subscription)} style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>{busy === subscription.planKey ? 'Checking…' : 'Check payment'}</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Available plans</Text>
          {!checkoutAvailable ? (
            <View style={styles.noticeCard}><Text style={styles.meta}>Selcom is not configured. Freemium remains available; contact the platform administrator before buying a paid plan.</Text></View>
          ) : null}
          {!loading && plans.length === 0 ? <Text style={styles.meta}>No plans are available right now.</Text> : null}
          {plans.map((plan) => (
            <View key={plan.planKey} style={styles.planCard}>
              <Text style={styles.planTitle}>{plan.name}</Text>
              <Text style={styles.meta}>{plan.description}</Text>
              {featureRows(plan.features).map((feature) => (
                <Text key={feature.label} style={styles.meta}>
                  {feature.label}: {feature.value}
                </Text>
              ))}
              <Text style={styles.price}>{plan.currency} {plan.priceAmount.toLocaleString()} / {plan.billingInterval.replace('_', ' ')}</Text>
              {plan.priceAmount > 0 && checkoutAvailable ? (
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void purchase(plan.planKey, 'hosted')} style={[styles.primaryButton, busy !== null && styles.disabled]}>
                    <Text style={styles.primaryText}>{busy === plan.planKey ? 'Starting…' : 'Pay with Selcom'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void purchase(plan.planKey, 'wallet_push')} style={[styles.secondaryButton, busy !== null && styles.disabled]}>
                    <Text style={styles.secondaryText}>Mobile money</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function featureRows(features: unknown) {
  if (!features || typeof features !== 'object' || Array.isArray(features)) return [];
  return Object.entries(features).map(([key, value]) => ({
    label: key.replaceAll('_', ' '),
    value: value === true ? 'included' : value === false ? 'not included' : String(value),
  }));
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f5f8f6' },
  content: { padding: 20, paddingTop: 64, paddingBottom: 120, gap: 14 },
  eyebrow: { color: '#087f5b', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  title: { color: '#16352b', fontSize: 28, fontWeight: '800' },
  description: { color: '#63756e', fontSize: 15, lineHeight: 22 },
  section: { gap: 12, marginTop: 10 },
  sectionTitle: { color: '#16352b', fontSize: 19, fontWeight: '700' },
  currentPlan: { backgroundColor: '#edf4f0', borderColor: '#cfe2d7', borderRadius: 16, borderWidth: 1, gap: 8, padding: 16 },
  planCard: { backgroundColor: '#fff', borderColor: '#e1eae5', borderRadius: 18, borderWidth: 1, gap: 8, padding: 16 },
  planTitle: { color: '#16352b', fontSize: 17, fontWeight: '700' },
  meta: { color: '#63756e', fontSize: 14, lineHeight: 20 },
  price: { color: '#087f5b', fontSize: 17, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  primaryButton: { alignItems: 'center', backgroundColor: '#087f5b', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  primaryText: { color: '#fff', fontWeight: '700' },
  secondaryButton: { alignItems: 'center', borderColor: '#b5c9c0', borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  secondaryText: { color: '#245343', fontWeight: '700' },
  disabled: { opacity: 0.5 },
  noticeCard: { backgroundColor: '#edf4f0', borderRadius: 12, padding: 14 },
  errorCard: { backgroundColor: '#fff1ef', borderRadius: 12, gap: 10, padding: 14 },
  errorText: { color: '#a33227' },
});
