import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Link, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import RoleAvatar from '@/components/RoleAvatar';
import { Text, View } from '@/components/Themed';
import {
  archiveAgentListing,
  addBlockedDateRange,
  getAgentDirectory,
  getAgentListings,
  getBlockedDateRanges,
  inviteAgentToOwnerListing,
  revokeAgentFromOwnerListing,
  removeBlockedDateRange,
  updateAgentListingAvailability,
  type AgentDirectoryItem,
  type AgentListing,
  type BlockedDateRange,
} from '@/constants/marketplaceApi';

const inventoryStatuses = [
  { value: 'all', label: 'All statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'pending_review', label: 'Pending review' },
  { value: 'published', label: 'Published' },
  { value: 'unavailable', label: 'Unavailable' },
  { value: 'booked', label: 'Booked now' },
  { value: 'archived', label: 'Archived' },
] as const;

function statusLabel(status: string): string {
  const known = inventoryStatuses.find((option) => option.value === status);
  return known?.label || status.replace(/_/g, ' ');
}

function listingPrice(listing: AgentListing): string {
  const price = listing.salePrice ?? listing.nightlyPrice ?? listing.monthlyPrice ?? listing.yearlyPrice;
  if (price === null) return 'Price not listed';
  const period = listing.salePrice !== null
    ? 'for sale'
    : listing.nightlyPrice !== null
      ? 'per night'
      : listing.monthlyPrice !== null
        ? 'per month'
        : 'per year';
  return `${listing.currency || 'TZS'} ${price.toLocaleString()} ${period}`;
}

export default function InventoryScreen() {
  const params = useLocalSearchParams<{ audience?: string | string[] }>();
  const requestedAudience = Array.isArray(params.audience) ? params.audience[0] : params.audience;
  const { user, loading: sessionLoading } = useAuth();
  const audience = requestedAudience === 'owners' || requestedAudience === 'agents'
    ? requestedAudience
    : user?.activeRole === 'property_owner' ? 'owners' : 'agents';
  const isOwnerInventory = audience === 'owners';
  const hasAudienceRole = isOwnerInventory
    ? user?.roles.includes('property_owner') === true && !user.isSubAgent
    : user?.roles.includes('agent') === true;
  const canManageListings = hasAudienceRole
    && (!user?.isSubAgent || user.permissions.includes('listings.manage'));
  const canCreateListings = hasAudienceRole
    && (!user?.isSubAgent || user.permissions.includes('listings.create'));
  const [listings, setListings] = useState<AgentListing[]>([]);
  const [agentChoices, setAgentChoices] = useState<AgentDirectoryItem[]>([]);
  const [agentPickerListingId, setAgentPickerListingId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<(typeof inventoryStatuses)[number]['value']>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [hasLoadedInventory, setHasLoadedInventory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyListingId, setBusyListingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [calendarListingId, setCalendarListingId] = useState<number | null>(null);
  const [blockedDates, setBlockedDates] = useState<BlockedDateRange[]>([]);
  const [blockedFrom, setBlockedFrom] = useState('');
  const [blockedTo, setBlockedTo] = useState('');
  const [blockedNote, setBlockedNote] = useState('');
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarNotice, setCalendarNotice] = useState<string | null>(null);

  const loadInventory = useCallback(async (refresh = false) => {
    if (!canManageListings) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setListings(await getAgentListings(audience));
      setHasLoadedInventory(true);
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Inventory could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [audience, canManageListings]);

  useFocusEffect(useCallback(() => {
    if (sessionLoading) return undefined;
    void loadInventory();
    return undefined;
  }, [loadInventory, refreshKey, sessionLoading]));

  const categories = useMemo(
    () => [...new Set(listings.map((listing) => listing.propertyType).filter((value): value is string => Boolean(value)))].sort(),
    [listings],
  );
  const visibleListings = useMemo(() => {
    const search = query.trim().toLowerCase();
    return listings.filter((listing) => {
      if (statusFilter !== 'all' && listing.inventoryStatus !== statusFilter) return false;
      if (categoryFilter !== 'all' && listing.propertyType !== categoryFilter) return false;
      if (!search) return true;
      return [
        listing.title,
        listing.propertyType,
        listing.city,
        listing.region,
        listing.district,
        listing.neighborhood,
        listing.assignedAgentName,
      ].some((value) => value?.toLowerCase().includes(search));
    });
  }, [categoryFilter, listings, query, statusFilter]);

  const retry = () => {
    setRefreshKey((key) => key + 1);
  };

  const toggleCalendar = async (listingId: number) => {
    if (calendarListingId === listingId) {
      setCalendarListingId(null);
      setCalendarError(null);
      setCalendarNotice(null);
      return;
    }
    setCalendarListingId(listingId);
    setCalendarError(null);
    setCalendarNotice(null);
    setCalendarBusy(true);
    try {
      setBlockedDates(await getBlockedDateRanges(listingId));
    } catch (requestError: unknown) {
      setCalendarError(requestError instanceof Error ? requestError.message : 'Availability could not be loaded.');
    } finally {
      setCalendarBusy(false);
    }
  };

  const addBlockedRange = async (listingId: number) => {
    if (calendarBusy) return;
    setCalendarBusy(true);
    setCalendarError(null);
    setCalendarNotice(null);
    try {
      const range = await addBlockedDateRange({
        listingId,
        availableFrom: blockedFrom,
        availableTo: blockedTo,
        note: blockedNote,
      });
      setBlockedDates((current) => [...current, range].sort((a, b) => a.availableFrom.localeCompare(b.availableFrom)));
      setBlockedFrom('');
      setBlockedTo('');
      setBlockedNote('');
      setCalendarNotice('Dates blocked. New stay, rental, and venue requests will be checked against this range.');
    } catch (requestError: unknown) {
      setCalendarError(requestError instanceof Error ? requestError.message : 'The date range could not be blocked.');
    } finally {
      setCalendarBusy(false);
    }
  };

  const removeBlockedRange = async (listingId: number, availabilityId: number) => {
    if (calendarBusy) return;
    setCalendarBusy(true);
    setCalendarError(null);
    setCalendarNotice(null);
    try {
      await removeBlockedDateRange(listingId, availabilityId);
      setBlockedDates((current) => current.filter((range) => range.id !== availabilityId));
      setCalendarNotice('Blocked dates removed.');
    } catch (requestError: unknown) {
      setCalendarError(requestError instanceof Error ? requestError.message : 'The blocked dates could not be removed.');
    } finally {
      setCalendarBusy(false);
    }
  };

  const chooseAgent = async (listingId: number) => {
    setAgentPickerListingId(listingId);
    setError(null);
    try {
      const directory = await getAgentDirectory(1);
      setAgentChoices(directory.agents);
      if (!directory.agents.length) setError('There are no active agents available to assign yet.');
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Active agents could not be loaded.');
    }
  };

  const inviteAgent = async (listing: AgentListing, agent: AgentDirectoryItem) => {
    setBusyListingId(listing.id);
    setError(null);
    setNotice(null);
    try {
      await inviteAgentToOwnerListing(listing.id, agent.id);
      setAgentPickerListingId(null);
      setNotice(`Invitation sent to ${[agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'the agent'}. Access starts after they accept.`);
      retry();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The agent invitation could not be sent.');
    } finally {
      setBusyListingId(null);
    }
  };

  const removeAgent = (listing: AgentListing) => {
    Alert.alert('Remove assigned agent?', `The agent will lose access to "${listing.title}".`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove access',
        style: 'destructive',
        onPress: () => {
          setBusyListingId(listing.id);
          setError(null);
          setNotice(null);
          void revokeAgentFromOwnerListing(listing.id)
            .then(() => {
              setNotice('Agent access removed.');
              retry();
            })
            .catch((requestError: unknown) => {
              setError(requestError instanceof Error ? requestError.message : 'Agent access could not be removed.');
            })
            .finally(() => setBusyListingId(null));
        },
      },
    ]);
  };

  const changeAvailability = async (listing: AgentListing) => {
    const available = listing.status === 'unpublished';
    setBusyListingId(listing.id);
    setError(null);
    setNotice(null);
    try {
      const status = await updateAgentListingAvailability(listing.id, available);
      setNotice(status === 'published'
        ? 'The property is available again.'
        : status === 'pending_review'
          ? 'The property was sent for review before becoming available again.'
          : 'The property is now unavailable for new requests.');
      retry();
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'Property availability could not be changed.');
    } finally {
      setBusyListingId(null);
    }
  };

  const archive = (listing: AgentListing) => {
    Alert.alert('Archive this property?', `${listing.title} will be removed from active management and public discovery.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        style: 'destructive',
        onPress: () => {
          setBusyListingId(listing.id);
          setError(null);
          setNotice(null);
          void archiveAgentListing(listing.id)
            .then(() => {
              setNotice('Property archived.');
              retry();
            })
            .catch((requestError: unknown) => {
              setError(requestError instanceof Error ? requestError.message : 'The property could not be archived.');
            })
            .finally(() => setBusyListingId(null));
        },
      },
    ]);
  };

  if (sessionLoading || loading && !user) {
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading inventory…</Text></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Inventory', headerShown: true }} />
      <StatusBar style="dark" />
      <FlatList
        data={visibleListings}
        keyExtractor={(listing) => String(listing.id)}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl onRefresh={() => void loadInventory(true)} refreshing={refreshing} tintColor="#087f5b" />}
        ListHeaderComponent={(
          <View style={styles.header}>
            <Text style={styles.eyebrow}>{isOwnerInventory ? 'PROPERTY OWNER' : 'AGENT'}</Text>
            <Text accessibilityRole="header" style={styles.title}>{isOwnerInventory ? 'Your inventory' : 'Assigned inventory'}</Text>
            <Text style={styles.bodyText}>
              {isOwnerInventory
                ? 'View and manage your properties and units, including those linked to your organizations.'
                : 'View and manage your own listings and properties assigned to you.'}
            </Text>
            {!canManageListings ? (
              <View style={styles.card}>
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {user ? 'This account does not have access to this inventory.' : 'Sign in with the appropriate professional account to view inventory.'}
                </Text>
                {!user ? <Link href="/(tabs)/account" asChild><Pressable style={styles.secondaryButton}><Text style={styles.secondaryText}>Open account</Text></Pressable></Link> : null}
              </View>
            ) : (
              <>
                <TextInput
                  accessibilityLabel="Search inventory"
                  autoCapitalize="none"
                  onChangeText={setQuery}
                  placeholder="Search title, category, location, or agent"
                  placeholderTextColor="#68796f"
                  style={styles.search}
                  value={query}
                />
                <Text style={styles.filterLabel}>Status</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                  {inventoryStatuses.map((option) => (
                    <FilterChip
                      key={option.value}
                      label={option.label}
                      selected={statusFilter === option.value}
                      onPress={() => setStatusFilter(option.value)}
                    />
                  ))}
                </ScrollView>
                {categories.length ? (
                  <>
                    <Text style={styles.filterLabel}>Category</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                      <FilterChip label="All categories" selected={categoryFilter === 'all'} onPress={() => setCategoryFilter('all')} />
                      {categories.map((category) => (
                        <FilterChip
                          key={category}
                          label={category.replace(/_/g, ' ')}
                          selected={categoryFilter === category}
                          onPress={() => setCategoryFilter(category)}
                        />
                      ))}
                    </ScrollView>
                  </>
                ) : null}
                {error ? (
                  <View accessibilityRole="alert" style={styles.errorCard}>
                    <Text style={styles.errorText}>{error}</Text>
                    <Pressable accessibilityRole="button" onPress={retry} style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Try again</Text>
                    </Pressable>
                  </View>
                ) : null}
                {notice ? <Text accessibilityRole="status" style={styles.notice}>{notice}</Text> : null}
                <View style={styles.headerActions}>
                  <Pressable accessibilityRole="button" onPress={() => void loadInventory(true)} style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>Refresh inventory</Text>
                  </Pressable>
                  {canCreateListings ? (
                    <Link href="/agent-listing" asChild>
                      <Pressable accessibilityRole="link" style={styles.primaryButton}>
                        <Text style={styles.primaryText}>Add property</Text>
                      </Pressable>
                    </Link>
                  ) : null}
                </View>
              </>
            )}
          </View>
        )}
        ListEmptyComponent={(
          <View style={styles.card}>
            {loading ? (
              <View style={styles.loadingRow}><ActivityIndicator color="#087f5b" /><Text style={styles.bodyText}>Loading properties…</Text></View>
            ) : canManageListings && hasLoadedInventory ? (
              <>
                <Text style={styles.cardTitle}>{listings.length ? 'No matching properties' : 'No properties yet'}</Text>
                <Text style={styles.bodyText}>
                  {listings.length ? 'Try another search or filter.' : 'Add a property to start building your inventory.'}
                </Text>
                {listings.length === 0 && canCreateListings ? (
                  <Link href="/agent-listing" asChild>
                    <Pressable accessibilityRole="link" style={styles.primaryButton}><Text style={styles.primaryText}>Add property</Text></Pressable>
                  </Link>
                ) : null}
              </>
            ) : null}
          </View>
        )}
        renderItem={({ item }) => {
          const busy = busyListingId === item.id;
          const location = [item.neighborhood, item.city, item.region].filter(Boolean).join(', ') || 'Location not set';
          return (
            <View style={styles.card}>
              <View style={styles.cardHeading}>
                <View style={styles.titleWrap}>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.category}>{item.propertyType?.replace(/_/g, ' ') || 'Property'}</Text>
                </View>
                <View style={[styles.badge, item.inventoryStatus === 'published' && styles.publishedBadge]}>
                  <Text style={styles.badgeText}>{statusLabel(item.inventoryStatus)}</Text>
                </View>
              </View>
              <Text style={styles.meta}>{location}</Text>
              <Text style={styles.price}>{listingPrice(item)}</Text>
              {item.assignedAgentName ? (
                <View style={styles.agentRow}>
                  <RoleAvatar imageUrl={null} name={item.assignedAgentName} roles={['agent']} size={28} />
                  <Text style={styles.meta}>Assigned agent: {item.assignedAgentName}</Text>
                </View>
              ) : (
                <Text style={styles.meta}>No assigned agent</Text>
              )}
              {item.agentInvitationStatus === 'pending' ? <Text style={styles.meta}>Agent invitation pending</Text> : null}
              <View style={styles.actions}>
                {item.inventoryStatus !== 'archived' ? (
                  <Link href={{ pathname: '/agent-listing', params: { id: String(item.id) } }} asChild>
                    <Pressable accessibilityRole="link" style={styles.secondaryButton}><Text style={styles.secondaryText}>Edit</Text></Pressable>
                  </Link>
                ) : null}
                {item.status === 'published' || item.status === 'unpublished' ? (
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void changeAvailability(item)} style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>
                      {busy ? 'Saving…' : item.status === 'published' ? 'Make unavailable' : 'Request availability'}
                    </Text>
                  </Pressable>
                ) : null}
                {item.inventoryStatus !== 'archived' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={calendarBusy}
                    onPress={() => void toggleCalendar(item.id)}
                    style={styles.secondaryButton}>
                    <Text style={styles.secondaryText}>
                      {calendarListingId === item.id ? 'Close calendar' : 'Availability calendar'}
                    </Text>
                  </Pressable>
                ) : null}
                {item.inventoryStatus !== 'archived' ? (
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => archive(item)} style={styles.dangerButton}>
                    <Text style={styles.dangerText}>{busy ? 'Saving…' : 'Archive'}</Text>
                  </Pressable>
                ) : null}
                {isOwnerInventory ? (
                  <>
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => void chooseAgent(item.id)} style={styles.secondaryButton}>
                      <Text style={styles.secondaryText}>Assign agent</Text>
                    </Pressable>
                    {item.assignedAgentId ? (
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => removeAgent(item)} style={styles.dangerButton}>
                        <Text style={styles.dangerText}>Remove agent</Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null}
              </View>
              {calendarListingId === item.id ? (
                <View style={styles.calendarPanel}>
                  <Text style={styles.calendarTitle}>Block unavailable dates</Text>
                  <Text style={styles.meta}>Use YYYY-MM-DD. The end date is not included; active bookings cannot be blocked.</Text>
                  <View style={styles.dateInputs}>
                    <TextInput accessibilityLabel="Unavailable start date" autoCapitalize="none" onChangeText={setBlockedFrom} placeholder="Start · 2026-10-01" style={styles.dateInput} value={blockedFrom} />
                    <TextInput accessibilityLabel="Unavailable end date, not included" autoCapitalize="none" onChangeText={setBlockedTo} placeholder="End · 2026-10-03" style={styles.dateInput} value={blockedTo} />
                  </View>
                  <TextInput accessibilityLabel="Optional unavailable dates note" onChangeText={setBlockedNote} placeholder="Optional note" style={styles.dateInput} value={blockedNote} />
                  <Pressable accessibilityRole="button" disabled={calendarBusy} onPress={() => void addBlockedRange(item.id)} style={[styles.primaryButton, calendarBusy && styles.disabledButton]}>
                    <Text style={styles.primaryText}>{calendarBusy ? 'Saving…' : 'Block date range'}</Text>
                  </Pressable>
                  {calendarBusy && !blockedDates.length ? <ActivityIndicator color="#087f5b" /> : null}
                  {blockedDates.map((range) => (
                    <View key={range.id} style={styles.blockedDateRow}>
                      <View style={styles.titleWrap}>
                        <Text style={styles.secondaryText}>{range.availableFrom} to {range.availableTo} (end excluded)</Text>
                        {range.note ? <Text style={styles.meta}>{range.note}</Text> : null}
                      </View>
                      <Pressable accessibilityRole="button" disabled={calendarBusy} onPress={() => void removeBlockedRange(item.id, range.id)} style={styles.dangerButton}>
                        <Text style={styles.dangerText}>Unblock</Text>
                      </Pressable>
                    </View>
                  ))}
                  {calendarError ? <Text accessibilityRole="alert" style={styles.errorText}>{calendarError}</Text> : null}
                  {calendarNotice ? <Text accessibilityRole="status" style={styles.notice}>{calendarNotice}</Text> : null}
                </View>
              ) : null}
              {agentPickerListingId === item.id ? (
                <View style={styles.agentChoices}>
                  {agentChoices.map((agent) => (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      key={agent.id}
                      onPress={() => void inviteAgent(item, agent)}
                      style={styles.agentChoice}>
                      <RoleAvatar imageUrl={agent.profileImageUrl} name={[agent.firstName, agent.lastName].filter(Boolean).join(' ')} roles={['agent']} size={32} />
                      <View style={styles.agentCopy}>
                        <Text style={styles.secondaryText}>{[agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Agent'}</Text>
                        <Text style={styles.meta}>{agent.city || agent.agencyName || 'Active Makazi Go agent'}</Text>
                      </View>
                      {busy ? <ActivityIndicator color="#087f5b" /> : null}
                    </Pressable>
                  ))}
                  <Pressable accessibilityRole="button" onPress={() => setAgentPickerListingId(null)} style={styles.closePicker}>
                    <Text style={styles.secondaryText}>Close agent list</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.filterChip, selected && styles.selectedFilterChip]}>
      <Text style={[styles.filterText, selected && styles.selectedFilterText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f3f6f2' },
  content: { padding: 16, paddingTop: 64, paddingBottom: 120, gap: 12 },
  header: { gap: 10, marginBottom: 6 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: '#102d23', fontSize: 27, fontWeight: '800' },
  bodyText: { color: '#52665c', fontSize: 14, lineHeight: 21 },
  search: { minHeight: 46, paddingHorizontal: 13, borderWidth: 1, borderColor: '#d8e2db', borderRadius: 13, backgroundColor: '#fff', color: '#173222' },
  filterLabel: { color: '#53665b', fontSize: 12, fontWeight: '800' },
  filters: { alignItems: 'center', flexGrow: 0, gap: 8, paddingBottom: 2 },
  filterChip: { height: 34, flexShrink: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#d6e0d9', borderRadius: 18, backgroundColor: '#fff' },
  selectedFilterChip: { borderColor: '#087f5b', backgroundColor: '#eaf4ed' },
  filterText: { color: '#53665b', fontSize: 12, fontWeight: '700' },
  selectedFilterText: { color: '#087f5b' },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { gap: 9, padding: 14, borderWidth: 1, borderColor: '#dfe7df', borderRadius: 16, backgroundColor: '#fff' },
  cardHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  titleWrap: { flex: 1, gap: 3 },
  cardTitle: { color: '#102d23', fontSize: 16, fontWeight: '800' },
  category: { color: '#687a71', fontSize: 12, textTransform: 'capitalize' },
  badge: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 12, backgroundColor: '#edf0ed' },
  publishedBadge: { backgroundColor: '#e6f4ec' },
  badgeText: { color: '#52665c', fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  meta: { color: '#687a71', fontSize: 12, lineHeight: 18 },
  price: { color: '#174b38', fontSize: 14, fontWeight: '800' },
  agentRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
  primaryButton: { minHeight: 40, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 13, borderRadius: 10, backgroundColor: '#087f5b' },
  primaryText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  secondaryButton: { minHeight: 38, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#cbd8d0', borderRadius: 10, backgroundColor: '#fff' },
  secondaryText: { color: '#174b38', fontSize: 12, fontWeight: '700' },
  dangerButton: { minHeight: 38, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#e7b6af', borderRadius: 10, backgroundColor: '#fff2f0' },
  dangerText: { color: '#9b2c20', fontSize: 12, fontWeight: '700' },
  agentChoices: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#e3eae6' },
  calendarPanel: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#e3eae6' },
  calendarTitle: { color: '#174b38', fontSize: 14, fontWeight: '800' },
  dateInputs: { flexDirection: 'row', gap: 8 },
  dateInput: { minHeight: 40, flex: 1, paddingHorizontal: 10, borderWidth: 1, borderColor: '#d8e2db', borderRadius: 10, color: '#173222', backgroundColor: '#fff' },
  blockedDateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: '#edf1ee' },
  disabledButton: { opacity: 0.6 },
  agentChoice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#f5f8f6' },
  agentCopy: { flex: 1, gap: 2 },
  closePicker: { alignSelf: 'flex-start', paddingVertical: 6 },
  errorCard: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: '#fff2f0' },
  errorText: { color: '#9b2c20', fontSize: 13, lineHeight: 19 },
  notice: { padding: 11, borderRadius: 11, backgroundColor: '#e6f4ec', color: '#087f5b', fontSize: 13 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
