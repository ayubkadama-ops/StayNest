import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Link, useFocusEffect, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Text, View } from '@/components/Themed';
import AnimatedPressable from '@/components/AnimatedPressable';
import { playHaptic } from '@/constants/haptics';
import {
  discoverListings,
  resolveMediaUrl,
  setListingSaved,
  type DiscoveryFilters,
  type DiscoveryResult,
  type ListingSummary,
} from '@/constants/marketplaceApi';
import { useAuth } from '@/components/AuthProvider';
import { listingCategories, type ListingCategory } from '@/constants/listingCategories';

const transactionOptions = [
  { value: '', label: 'Any' },
  { value: 'sale', label: 'Buy' },
  { value: 'rent', label: 'Rent' },
  { value: 'stay', label: 'Stay' },
] as const;

const sortOptions = [
  { value: 'new', label: 'Newest' },
  { value: 'relevance', label: 'Most relevant' },
  { value: 'price_low', label: 'Price: low to high' },
  { value: 'price_high', label: 'Price: high to low' },
  { value: 'popular', label: 'Most reviewed' },
] as const;

const amenityOptions = [
  'Parking',
  'Wi-Fi',
  'Swimming pool',
  'Air conditioning',
  'Security',
  'Garden',
  'Water connection',
  'Electricity nearby',
];

function createFilters(propertyType = ''): DiscoveryFilters {
  return {
    q: '',
    location: '',
    propertyType,
    transactionType: '',
    rentalMode: '',
    sort: 'new',
    region: '',
    district: '',
    ward: '',
    neighborhood: '',
    pricePeriod: '',
    currency: 'TZS',
    minPrice: '',
    maxPrice: '',
    minBedrooms: '',
    maxBedrooms: '',
    minBathrooms: '',
    minSize: '',
    maxSize: '',
    furnished: '',
    verificationStatus: '',
    amenities: [],
    availableFrom: '',
    availableTo: '',
  };
}

function priceLabel(listing: ListingSummary): string {
  const amount = listing.salePrice ?? listing.nightlyPrice ?? listing.monthlyPrice ?? listing.yearlyPrice;
  if (amount === null) return 'Contact agent for price';
  const period = listing.salePrice !== null
    ? ' · for sale'
    : listing.nightlyPrice !== null
      ? ' / night'
      : listing.monthlyPrice !== null
        ? ' / month'
        : ' / year';
  return `${listing.currency || 'TZS'} ${new Intl.NumberFormat('en-TZ', {
    maximumFractionDigits: 0,
  }).format(amount)}${period}`;
}

type Props = {
  category?: string;
  mode: 'properties' | 'listings' | 'category';
};

export default function PropertyBrowseScreen({ category, mode }: Props) {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const selectedCategory = listingCategories.find((item) => item.value === category);
  const initial = createFilters(selectedCategory?.value ?? '');
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [filtersVisible, setFiltersVisible] = useState(false);
  const [results, setResults] = useState<DiscoveryResult | null>(null);
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [savingListingIds, setSavingListingIds] = useState<Record<number, boolean>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const requestId = useRef(0);
  const hasHostRole = user?.roles.some((role) => (
    ['agent', 'property_owner', 'agency', 'developer'].includes(role)
  )) === true;
  const canCreateListing = hasHostRole
    && (!user?.isSubAgent || user.permissions.includes('listings.create'));

  useEffect(() => {
    const activeRequest = ++requestId.current;
    let active = true;
    setLoading(true);
    setError(null);
    void discoverListings(filters)
      .then((result) => {
        if (!active || activeRequest !== requestId.current) return;
        setResults(result);
        setListings(result.listings);
      })
      .catch((requestError: unknown) => {
        if (!active || activeRequest !== requestId.current) return;
        setResults(null);
        setListings([]);
        setError(requestError instanceof Error ? requestError.message : 'Properties could not be loaded.');
      })
      .finally(() => {
        if (active && activeRequest === requestId.current) setLoading(false);
      });
    return () => { active = false; };
  }, [filters, retryKey]);

  useFocusEffect(useCallback(() => {
    let active = true;
    let requestInFlight = false;
    const refreshLatestListings = async () => {
      if (!active || requestInFlight || AppState.currentState !== 'active') return;
      requestInFlight = true;
      try {
        const latest = await discoverListings(filters);
        if (!active) return;
        const latestIds = new Set(latest.listings.map((item) => item.id));
        setListings((current) => [
          ...latest.listings,
          ...current.filter((item) => !latestIds.has(item.id)),
        ]);
        setResults((current) => {
          if (!current) return latest;
          const page = current.pagination.page;
          return {
            ...current,
            pagination: {
              ...latest.pagination,
              page,
              hasPrevious: page > 1,
              hasNext: page < latest.pagination.totalPages,
            },
          };
        });
      } catch (requestError: unknown) {
        if (active) console.warn('Live property updates could not be loaded:', requestError);
      } finally {
        requestInFlight = false;
      }
    };

    const interval = setInterval(() => { void refreshLatestListings(); }, 30_000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshLatestListings();
    });
    return () => {
      active = false;
      clearInterval(interval);
      appState.remove();
    };
  }, [filters]));

  const patchFilter = <K extends keyof DiscoveryFilters>(key: K, value: DiscoveryFilters[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const startListing = (selected: ListingCategory) => {
    setCategoryPickerVisible(false);
    if (authLoading) {
      Alert.alert('Checking your account', 'Please wait while your sign-in status is checked.');
      return;
    }
    if (!user) {
      router.push({
        pathname: '/(tabs)/account',
        params: { returnListingCategory: selected },
      });
      return;
    }
    if (!canCreateListing) {
      Alert.alert(
        'Host access required',
        user.isSubAgent
          ? 'Ask your main agent to grant listing creation permission.'
          : 'Use an active agent, property owner, agency, or developer account to host a listing.',
      );
      return;
    }
    router.push(`../agent-listing?category=${selected}`);
  };
  const toggleAmenity = (amenity: string) => {
    const selected = draft.amenities ?? [];
    patchFilter(
      'amenities',
      selected.includes(amenity)
        ? selected.filter((item) => item !== amenity)
        : [...selected, amenity],
    );
  };
  const applyFilters = () => {
    void playHaptic('tap');
    setFilters({
      ...draft,
      propertyType: selectedCategory?.value ?? draft.propertyType,
      pricePeriod: draft.transactionType === 'sale'
        ? 'sale'
        : draft.transactionType === 'stay'
          ? 'nightly'
          : draft.transactionType === 'rent'
            ? draft.pricePeriod === 'yearly' ? 'yearly' : 'monthly'
            : draft.pricePeriod,
    });
    setFiltersVisible(false);
  };
  const clearFilters = () => {
    void playHaptic('tap');
    const reset = createFilters(selectedCategory?.value ?? '');
    setDraft(reset);
    setFilters(reset);
  };
  const toggleSaved = async (item: ListingSummary) => {
    if (!user) {
      router.push('/(tabs)/account');
      return;
    }
    if (savingListingIds[item.id]) return;
    setSavingListingIds((current) => ({ ...current, [item.id]: true }));
    setSaveError(null);
    try {
      await setListingSaved(item.id, !item.saved);
      setListings((current) => current.map((listing) => (
        listing.id === item.id ? { ...listing, saved: !item.saved } : listing
      )));
    } catch (requestError: unknown) {
      void playHaptic('error');
      setSaveError(requestError instanceof Error ? requestError.message : 'The property could not be saved.');
    } finally {
      setSavingListingIds((current) => ({ ...current, [item.id]: false }));
    }
  };
  const loadMore = async () => {
    if (!results?.pagination.hasNext || loadingMore) return;
    const activeRequest = requestId.current;
    setLoadingMore(true);
    setError(null);
    try {
      const next = await discoverListings(filters, results.pagination.page + 1);
      if (activeRequest !== requestId.current) return;
      setListings((current) => {
        const knownIds = new Set(current.map((item) => item.id));
        return [...current, ...next.listings.filter((item) => !knownIds.has(item.id))];
      });
      setResults(next);
    } catch (requestError: unknown) {
      if (activeRequest === requestId.current) {
        setError(requestError instanceof Error ? requestError.message : 'More properties could not be loaded.');
      }
    } finally {
      if (activeRequest === requestId.current) setLoadingMore(false);
    }
  };

  const title = selectedCategory
    ? `${selectedCategory.label} for every plan`
    : mode === 'listings' ? 'Latest property listings' : 'Find your next property';
  const description = selectedCategory
    ? `Browse ${selectedCategory.label.toLowerCase()} across Tanzania. Refine the results by location, price, bedrooms, and more.`
    : mode === 'listings'
      ? 'Explore available properties and use the filters to find the right listing.'
      : 'Search homes, apartments, land, hotels, commercial spaces, and venues using detailed filters.';

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>MAKAZI GO · PROPERTY SEARCH</Text>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        <Text style={styles.description}>{description}</Text>

        {!selectedCategory ? (
          <View style={styles.categoryRow}>
            {listingCategories.map((item) => (
              <Link
                href={`../category/${item.value}`}
                key={item.value}
                asChild>
                <Pressable accessibilityRole="button" style={styles.pill}>
                  <Text style={styles.pillText}>{item.label}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        )         : (
          <View style={styles.selectedPill}>
            <Text style={styles.selectedPillText}>{selectedCategory.label}</Text>
          </View>
        )}

        <View style={styles.filterToggleRow}>
          <View style={styles.filterToggleCopy}>
            <Text style={styles.filterToggleTitle}>Refine results</Text>
            <Text style={styles.filterToggleSubtitle}>
              {results ? `${results.pagination.total} properties · ` : ''}{filtersVisible ? 'Filters are open' : 'Filters are hidden'}
            </Text>
          </View>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityState={{ expanded: filtersVisible }}
            onPress={() => setFiltersVisible((current) => !current)}
            style={styles.filterToggleButton}>
            <Text style={styles.filterToggleButtonText}>{filtersVisible ? 'Hide filters' : 'Show filters'}</Text>
          </AnimatedPressable>
        </View>
        {filtersVisible ? <View style={styles.filterCard}>
          <Text style={styles.cardTitle}>Search filters</Text>
          <Text style={styles.label}>Keywords</Text>
          <TextInput
            accessibilityLabel="Search keywords"
            onChangeText={(value) => patchFilter('q', value)}
            placeholder="Property, neighborhood, or feature"
            placeholderTextColor="#718176"
            returnKeyType="search"
            style={styles.input}
            value={draft.q}
          />
          <Text style={styles.label}>City or location</Text>
          <TextInput
            accessibilityLabel="City or location"
            onChangeText={(value) => patchFilter('location', value)}
            placeholder="Dar es Salaam"
            placeholderTextColor="#718176"
            style={styles.input}
            value={draft.location}
          />
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Region</Text>
              <TextInput
                accessibilityLabel="Region"
                onChangeText={(value) => patchFilter('region', value)}
                placeholder="Region"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.region}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>District</Text>
              <TextInput
                accessibilityLabel="District"
                onChangeText={(value) => patchFilter('district', value)}
                placeholder="District"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.district}
              />
            </View>
          </View>
          <Text style={styles.label}>Neighborhood</Text>
          <TextInput
            accessibilityLabel="Neighborhood"
            onChangeText={(value) => patchFilter('neighborhood', value)}
            placeholder="Neighborhood"
            placeholderTextColor="#718176"
            style={styles.input}
            value={draft.neighborhood}
          />
          <Text style={styles.label}>Ward</Text>
          <TextInput
            accessibilityLabel="Ward"
            onChangeText={(value) => patchFilter('ward', value)}
            placeholder="Ward"
            placeholderTextColor="#718176"
            style={styles.input}
            value={draft.ward}
          />
          {!selectedCategory ? (
            <>
              <Text style={styles.label}>Property category</Text>
              <View style={styles.pillRow}>
                <Pressable onPress={() => patchFilter('propertyType', '')} style={[styles.pill, !draft.propertyType && styles.pillActive]}>
                  <Text style={[styles.pillText, !draft.propertyType && styles.pillTextActive]}>Any</Text>
                </Pressable>
                {listingCategories.map((item) => (
                  <Pressable
                    key={item.value}
                    onPress={() => patchFilter('propertyType', item.value)}
                    style={[styles.pill, draft.propertyType === item.value && styles.pillActive]}>
                    <Text style={[styles.pillText, draft.propertyType === item.value && styles.pillTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          <Text style={styles.label}>Looking to</Text>
          <View style={styles.pillRow}>
            {transactionOptions.map((option) => (
              <Pressable
                key={option.value || 'any'}
                onPress={() => patchFilter('transactionType', option.value)}
                style={[styles.pill, draft.transactionType === option.value && styles.pillActive]}>
                <Text style={[styles.pillText, draft.transactionType === option.value && styles.pillTextActive]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {draft.transactionType === 'rent' ? (
            <>
              <Text style={styles.label}>Rental term</Text>
              <View style={styles.pillRow}>
                {([
                  ['', 'Any term'],
                  ['short_term', 'Short-term'],
                  ['long_term', 'Long-term'],
                ] as const).map(([value, label]) => (
                  <Pressable
                    key={value || 'any-term'}
                    onPress={() => patchFilter('rentalMode', value)}
                    style={[styles.pill, draft.rentalMode === value && styles.pillActive]}>
                    <Text style={[styles.pillText, draft.rentalMode === value && styles.pillTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          <Text style={styles.label}>Currency</Text>
          <View style={styles.pillRow}>
            {['TZS', 'USD'].map((currency) => (
              <Pressable
                key={currency}
                onPress={() => patchFilter('currency', currency)}
                style={[styles.pill, draft.currency === currency && styles.pillActive]}>
                <Text style={[styles.pillText, draft.currency === currency && styles.pillTextActive]}>{currency}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Price period</Text>
          <View style={styles.pillRow}>
            {([
              ['', 'Any'],
              ['sale', 'Sale price'],
              ['nightly', 'Per night'],
              ['monthly', 'Per month'],
              ['yearly', 'Per year'],
            ] as const).map(([value, label]) => {
              const incompatible = (draft.transactionType === 'sale' && value !== '' && value !== 'sale')
                || (draft.transactionType === 'rent' && ['sale', 'nightly'].includes(value))
                || (draft.transactionType === 'stay' && value !== '' && value !== 'nightly');
              return (
                <Pressable
                  accessibilityState={{ disabled: incompatible }}
                  disabled={incompatible}
                  key={value || 'any-period'}
                  onPress={() => patchFilter('pricePeriod', value)}
                  style={[styles.pill, draft.pricePeriod === value && styles.pillActive, incompatible && styles.pillDisabled]}>
                  <Text style={[styles.pillText, draft.pricePeriod === value && styles.pillTextActive, incompatible && styles.pillTextDisabled]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Minimum price (TZS)</Text>
              <TextInput
                accessibilityLabel="Minimum price"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('minPrice', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.minPrice}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Maximum price (TZS)</Text>
              <TextInput
                accessibilityLabel="Maximum price"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('maxPrice', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.maxPrice}
              />
            </View>
          </View>
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Minimum bedrooms</Text>
              <TextInput
                accessibilityLabel="Minimum bedrooms"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('minBedrooms', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.minBedrooms}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Maximum bedrooms</Text>
              <TextInput
                accessibilityLabel="Maximum bedrooms"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('maxBedrooms', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.maxBedrooms}
              />
            </View>
          </View>
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Minimum bathrooms</Text>
              <TextInput
                accessibilityLabel="Minimum bathrooms"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('minBathrooms', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.minBathrooms}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Furnishing</Text>
              <View style={styles.pillRow}>
                {([
                  ['', 'Any'],
                  ['furnished', 'Furnished'],
                  ['partially_furnished', 'Partly furnished'],
                  ['unfurnished', 'Unfurnished'],
                ] as const).map(([value, label]) => (
                  <Pressable
                    key={value || 'any'}
                    onPress={() => patchFilter('furnished', value)}
                    style={[styles.pill, draft.furnished === value && styles.pillActive]}>
                    <Text style={[styles.pillText, draft.furnished === value && styles.pillTextActive]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Minimum size (m²)</Text>
              <TextInput
                accessibilityLabel="Minimum size in square metres"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('minSize', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.minSize}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Maximum size (m²)</Text>
              <TextInput
                accessibilityLabel="Maximum size in square metres"
                keyboardType="numeric"
                onChangeText={(value) => patchFilter('maxSize', value.replace(/\D/g, ''))}
                placeholder="Any"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.maxSize}
              />
            </View>
          </View>
          <Text style={styles.label}>Agent verification</Text>
          <View style={styles.pillRow}>
            {([
              ['', 'Any'],
              ['verified', 'Verified'],
              ['unverified', 'Not verified'],
            ] as const).map(([value, label]) => (
              <Pressable
                key={value || 'any-verification'}
                onPress={() => patchFilter('verificationStatus', value)}
                style={[styles.pill, draft.verificationStatus === value && styles.pillActive]}>
                <Text style={[styles.pillText, draft.verificationStatus === value && styles.pillTextActive]}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>Amenities</Text>
          <View style={styles.pillRow}>
            {amenityOptions.map((amenity) => {
              const selectedAmenities = draft.amenities ?? [];
              const selected = selectedAmenities.includes(amenity);
              return (
              <Pressable
                key={amenity}
                onPress={() => toggleAmenity(amenity)}
                style={[styles.pill, selected && styles.pillActive]}>
                <Text style={[styles.pillText, selected && styles.pillTextActive]}>
                  {amenity}
                </Text>
              </Pressable>
              );
            })}
          </View>
          <View style={styles.inputRow}>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Available from</Text>
              <TextInput
                accessibilityLabel="Available from"
                keyboardType="numbers-and-punctuation"
                onChangeText={(value) => patchFilter('availableFrom', value)}
                accessibilityHint="Use YYYY-MM-DD format"
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.availableFrom}
              />
            </View>
            <View style={styles.inputColumn}>
              <Text style={styles.label}>Available to</Text>
              <TextInput
                accessibilityLabel="Available to"
                keyboardType="numbers-and-punctuation"
                onChangeText={(value) => patchFilter('availableTo', value)}
                accessibilityHint="Use YYYY-MM-DD format"
                placeholder="YYYY-MM-DD"
                placeholderTextColor="#718176"
                style={styles.input}
                value={draft.availableTo}
              />
            </View>
          </View>
          <Text style={styles.label}>Sort results</Text>
          <View style={styles.pillRow}>
            {sortOptions.map((option) => (
              <Pressable
                key={option.value}
                onPress={() => patchFilter('sort', option.value)}
                style={[styles.pill, draft.sort === option.value && styles.pillActive]}>
                <Text style={[styles.pillText, draft.sort === option.value && styles.pillTextActive]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.actionRow}>
            <Pressable accessibilityRole="button" onPress={applyFilters} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Apply filters</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={clearFilters} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Clear</Text>
            </Pressable>
          </View>
        </View> : null}

        <View style={styles.resultsHeading}>
          <View>
            <Text style={styles.cardTitle}>Available properties</Text>
            <Text style={styles.resultCount}>
              {loading ? 'Searching…' : `${results?.pagination.total ?? 0} properties found`}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setRetryKey((current) => current + 1)} style={styles.refreshButton}>
            <Text style={styles.secondaryButtonText}>Refresh</Text>
          </Pressable>
        </View>
        {saveError ? (
          <View accessibilityRole="alert" style={styles.saveErrorCard}>
            <Text style={styles.errorText}>{saveError}</Text>
          </View>
        ) : null}
        {loading ? (
          <View style={styles.listingList}>
            {[0, 1, 2].map((item) => (
              <View key={item} accessibilityLabel="Loading property" style={styles.skeletonCard}>
                <View style={styles.skeletonImage} />
                <View style={styles.skeletonCopy}>
                  <View style={styles.skeletonTitle} />
                  <View style={styles.skeletonLine} />
                  <View style={styles.skeletonPrice} />
                  <View style={styles.skeletonLineShort} />
                </View>
              </View>
            ))}
          </View>
        ) : error ? (
          <View style={styles.stateCard}>
            <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => setRetryKey((current) => current + 1)} style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Try again</Text>
            </Pressable>
          </View>
        ) : listings.length ? (
          <View style={styles.listingList}>
            {listings.map((item, index) => {
              const listingHref = item.propertyGroupId
                ? `/property-group?id=${item.propertyGroupId}` as Href
                : { pathname: '/listing' as const, params: { id: String(item.id) } };
              const agentName = [item.agentFirstName, item.agentLastName].filter(Boolean).join(' ')
                || item.agencyName
                || 'Makazi Go agent';
              const facts = [
                item.propertyType || 'Property',
                item.bedrooms !== null ? `${item.bedrooms} bedrooms` : null,
                item.bathrooms !== null ? `${item.bathrooms} bathrooms` : null,
                item.maxGuests ? `Up to ${item.maxGuests} guests` : null,
              ].filter(Boolean).join(' · ');
              return (
                <Animated.View
                  entering={FadeInDown.delay(Math.min(index, 6) * 55).duration(340)}
                  key={item.id}
                  style={styles.listingCard}>
                  <View style={styles.listingPhotoWrap}>
                    <Link href={listingHref} asChild>
                      <Pressable accessibilityRole="link">
                        {item.coverUrl ? (
                          <Animated.Image
                            accessibilityLabel={`${item.title} property`}
                            sharedTransitionTag={`listing-image-${item.id}`}
                            source={{ uri: resolveMediaUrl(item.coverUrl, 600) ?? undefined }}
                            style={styles.listingImage}
                          />
                        ) : (
                          <View style={[styles.listingImage, styles.imageFallback]}>
                            <Text style={styles.imageFallbackText}>Makazi Go</Text>
                          </View>
                        )}
                      </Pressable>
                    </Link>
                    <View style={styles.listingTypeBadge}>
                      <Text style={styles.listingTypeText}>{item.propertyType || 'Property'}</Text>
                    </View>
                    {!item.propertyGroupId ? (
                      <AnimatedPressable
                        accessibilityRole="button"
                        accessibilityLabel={item.saved ? `Remove ${item.title} from saved properties` : `Save ${item.title}`}
                        accessibilityState={{ disabled: Boolean(savingListingIds[item.id]), selected: Boolean(item.saved) }}
                        disabled={Boolean(savingListingIds[item.id])}
                        onPress={() => void toggleSaved(item)}
                        style={styles.saveButton}>
                        <Text style={[styles.saveButtonText, item.saved && styles.saveButtonActive]}>
                          {savingListingIds[item.id] ? '…' : item.saved ? '♥' : '♡'}
                        </Text>
                      </AnimatedPressable>
                    ) : null}
                  </View>
                  <Link href={listingHref} asChild>
                    <Pressable accessibilityRole="link" style={styles.listingCopy}>
                      <Text numberOfLines={1} style={styles.listingTitle}>{item.title}</Text>
                      <Text numberOfLines={1} style={styles.listingLocation}>
                        {[item.neighborhood, item.city].filter(Boolean).join(', ') || 'Tanzania'}
                      </Text>
                      <Text style={styles.listingPrice}>{priceLabel(item)}</Text>
                      <Text style={styles.listingMeta}>
                        {item.propertyGroupId
                          ? `${item.propertyGroupUnitCount || 0} properties · ${item.propertyType || 'Property'}`
                          : facts}
                      </Text>
                      <Text style={styles.listingMeta}>
                        {item.rating && item.rating > 0
                          ? `★ ${item.rating.toFixed(1)} (${item.reviewCount ?? 0} reviews)`
                          : 'No guest reviews yet'}
                      </Text>
                      {item.propertyVerificationStatus === 'verified' ? (
                        <Text style={styles.verificationLabel}>Makazi Go property checks complete</Text>
                      ) : null}
                      <Text numberOfLines={1} style={styles.postedBy}>
                        {item.propertyGroupId
                          ? `Owned by ${item.propertyGroupOwnerName || 'Property owner'}`
                          : `Posted by ${agentName}`}
                      </Text>
                    </Pressable>
                  </Link>
                </Animated.View>
              );
            })}
          </View>
        ) : (
          <View style={styles.stateCard}>
            <Text style={styles.cardTitle}>No properties match these filters</Text>
            <Text style={styles.resultCount}>Try a different location or clear a filter.</Text>
          </View>
        )}
        {results?.pagination.hasNext ? (
          <Pressable
            accessibilityRole="button"
            disabled={loadingMore}
            onPress={() => void loadMore()}
            style={[styles.primaryButton, styles.loadMoreButton]}>
            {loadingMore ? <ActivityIndicator color="#ffffff" /> : null}
            <Text style={styles.primaryButtonText}>{loadingMore ? 'Loading…' : 'Load more properties'}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      {mode === 'listings' ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create a listing"
            onPress={() => setCategoryPickerVisible(true)}
            style={styles.addListingButton}>
            <Text style={styles.addListingPlus}>+</Text>
          </Pressable>
          <Modal
            animationType="slide"
            onRequestClose={() => setCategoryPickerVisible(false)}
            transparent
            visible={categoryPickerVisible}>
            <View style={styles.modalBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close category picker"
                onPress={() => setCategoryPickerVisible(false)}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.categorySheet}>
                <View style={styles.categorySheetHeader}>
                  <View>
                    <Text style={styles.cardTitle}>Host a new listing</Text>
                    <Text style={styles.resultCount}>Choose the property category to continue.</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    onPress={() => setCategoryPickerVisible(false)}
                    style={styles.closePickerButton}>
                    <Text style={styles.closePickerText}>×</Text>
                  </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.categoryOptions}>
                  {listingCategories.map((item) => (
                    <Pressable
                      accessibilityRole="button"
                      key={item.value}
                      onPress={() => startListing(item.value)}
                      style={styles.categoryOption}>
                      <Text style={styles.categoryOptionText}>{item.label}</Text>
                      <Text style={styles.categoryOptionArrow}>›</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            </View>
          </Modal>
        </>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f1f6f2' },
  content: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 112 },
  addListingButton: { position: 'absolute', right: 20, bottom: 92, width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: '#087f5b', shadowColor: '#06372b', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 8, zIndex: 5 },
  addListingPlus: { color: '#fff', fontSize: 34, lineHeight: 40, fontWeight: '500' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(8,31,24,0.32)' },
  categorySheet: { width: '100%', maxWidth: 560, maxHeight: '82%', padding: 20, paddingBottom: 28, gap: 14, borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(255,255,255,0.74)', borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: 'rgba(247,251,248,0.88)' },
  categorySheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  closePickerButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#e5eee8' },
  closePickerText: { color: '#365347', fontSize: 26, lineHeight: 30 },
  categoryOptions: { gap: 9, paddingBottom: 10 },
  categoryOption: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(16,63,47,0.12)', backgroundColor: 'rgba(255,255,255,0.82)' },
  categoryOptionText: { color: '#173222', fontSize: 14, fontWeight: '700' },
  categoryOptionArrow: { color: '#087f5b', fontSize: 24, lineHeight: 28 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  title: { marginTop: 7, color: '#102b24', fontSize: 28, lineHeight: 34, fontWeight: '800' },
  description: { marginTop: 8, color: '#52655a', fontSize: 14, lineHeight: 21 },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  pill: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(16,63,47,0.14)', backgroundColor: 'rgba(255,255,255,0.72)' },
  pillText: { color: '#365347', fontSize: 12, fontWeight: '700' },
  pillActive: { borderColor: 'rgba(8,127,91,0.44)', backgroundColor: 'rgba(229,243,234,0.84)' },
  pillTextActive: { color: '#087f5b' },
  pillDisabled: { opacity: 0.45 },
  pillTextDisabled: { color: '#718176' },
  selectedPill: { alignSelf: 'flex-start', marginTop: 16, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#dff1e6' },
  selectedPillText: { color: '#087f5b', fontSize: 12, fontWeight: '800' },
  filterToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 18, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(16,63,47,0.12)', backgroundColor: 'rgba(255,255,255,0.78)' },
  filterToggleCopy: { flex: 1, gap: 3 },
  filterToggleTitle: { color: '#173222', fontSize: 15, fontWeight: '800' },
  filterToggleSubtitle: { color: '#64776c', fontSize: 12 },
  filterToggleButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: '#087f5b' },
  filterToggleButtonText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  filterCard: { marginTop: 18, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(16,63,47,0.12)', backgroundColor: 'rgba(255,255,255,0.82)' },
  cardTitle: { color: '#173222', fontSize: 17, fontWeight: '800' },
  label: { marginTop: 12, marginBottom: 6, color: '#365347', fontSize: 12, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 13, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(16,63,47,0.14)', backgroundColor: 'rgba(255,255,255,0.76)', color: '#173222', fontSize: 14 },
  inputRow: { flexDirection: 'row', gap: 10 },
  inputColumn: { flex: 1 },
  actionRow: { flexDirection: 'row', gap: 9, marginTop: 18 },
  primaryButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 17, borderRadius: 999, backgroundColor: '#087f5b' },
  primaryButtonText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  secondaryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(16,63,47,0.14)', backgroundColor: 'rgba(255,255,255,0.76)' },
  secondaryButtonText: { color: '#365347', fontSize: 12, fontWeight: '800' },
  resultsHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  resultCount: { marginTop: 4, color: '#64776c', fontSize: 12, lineHeight: 18 },
  refreshButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#c7d8cd', backgroundColor: '#fff' },
  stateCard: { alignItems: 'center', gap: 10, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(16,63,47,0.1)', backgroundColor: 'rgba(255,255,255,0.82)' },
  errorText: { color: '#a12622', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  saveErrorCard: { padding: 12, borderRadius: 12, backgroundColor: '#fff4f1' },
  listingList: { gap: 10 },
  skeletonCard: { overflow: 'hidden', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(16,63,47,0.1)', backgroundColor: 'rgba(255,255,255,0.78)' },
  skeletonImage: { height: 190, backgroundColor: '#e5eae6' },
  skeletonCopy: { gap: 10, padding: 15 },
  skeletonTitle: { width: '72%', height: 18, borderRadius: 9, backgroundColor: '#e5eae6' },
  skeletonLine: { width: '52%', height: 12, borderRadius: 6, backgroundColor: '#edf0ed' },
  skeletonPrice: { width: '38%', height: 15, borderRadius: 7, backgroundColor: '#e5eae6' },
  skeletonLineShort: { width: '68%', height: 12, borderRadius: 6, backgroundColor: '#edf0ed' },
  listingCard: { overflow: 'hidden', borderRadius: 22, borderWidth: 1, borderColor: 'rgba(16,63,47,0.12)', backgroundColor: 'rgba(255,255,255,0.78)', shadowColor: '#06372b', shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  listingPhotoWrap: { position: 'relative' },
  listingImage: { width: '100%', height: 190, backgroundColor: '#dfe9e2' },
  imageFallback: { alignItems: 'center', justifyContent: 'center' },
  imageFallbackText: { color: '#087f5b', fontSize: 15, fontWeight: '800' },
  listingTypeBadge: { position: 'absolute', left: 12, bottom: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(16,43,36,0.88)' },
  listingTypeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  saveButton: { position: 'absolute', top: 10, right: 10, width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.96)' },
  saveButtonText: { color: '#173222', fontSize: 24, lineHeight: 29 },
  saveButtonActive: { color: '#d94959' },
  listingCopy: { padding: 14, gap: 4 },
  listingTitle: { color: '#173222', fontSize: 16, fontWeight: '800' },
  listingLocation: { marginTop: 4, color: '#64776c', fontSize: 12 },
  listingPrice: { marginTop: 9, color: '#087f5b', fontSize: 14, fontWeight: '800' },
  listingMeta: { marginTop: 7, color: '#64776c', fontSize: 11 },
  verificationLabel: { color: '#087f5b', fontSize: 11, fontWeight: '700' },
  postedBy: { marginTop: 3, color: '#53665b', fontSize: 11 },
  loadMoreButton: { alignSelf: 'center', marginTop: 16 },
});
