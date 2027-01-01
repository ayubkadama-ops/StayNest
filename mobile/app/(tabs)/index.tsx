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
import { SymbolView } from 'expo-symbols';
import { StatusBar } from 'expo-status-bar';
import { Link, useFocusEffect, useRouter, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/components/AuthProvider';
import GlassCard from '@/components/GlassCard';
import GlassSurface from '@/components/GlassSurface';
import MakaziLoadingIndicator from '@/components/MakaziLoadingIndicator';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import VerifiedBadge from '@/components/VerifiedBadge';
import RoleAvatar from '@/components/RoleAvatar';
import Colors from '@/constants/Colors';
import {
  createSearchAlert,
  discoverListings,
  getRecommendedProfessionals,
  resolveMediaUrl,
  setListingNotInterested,
  type DiscoveryFilters,
  type DiscoveryResult,
  type ListingSummary,
  type RecommendedProfessional,
  type SessionUser,
  setListingSaved,
  trackFunnelEvent,
} from '@/constants/marketplaceApi';

const propertyCategories = [
  { value: '', label: 'All properties', title: 'Explore properties', caption: 'Find a space that fits your plans', image: null },
  { value: 'house', label: 'Homes', title: 'Homes', caption: 'A place to settle in', image: require('../../assets/web/makazi-category-home.webp') },
  { value: 'apartment', label: 'Apartments', title: 'Apartments', caption: 'City living, made simple', image: require('../../assets/web/makazi-category-apartment.webp') },
  { value: 'land', label: 'Land', title: 'Land', caption: 'Room to build what is next', image: require('../../assets/web/makazi-category-land.webp') },
  { value: 'hotel', label: 'Hotels', title: 'Hotels', caption: 'Comfort for every stay', image: require('../../assets/web/makazi-category-hotel.webp') },
  { value: 'commercial', label: 'Commercial', title: 'Commercial', caption: 'Space for your business', image: require('../../assets/web/makazi-category-commercial.webp') },
  { value: 'venue', label: 'Venues', title: 'Venues', caption: 'Spaces for gatherings and events', image: require('../../assets/web/makazi-category-hotel.webp') },
] as const;

const initialFilters: DiscoveryFilters = {
  q: '',
  location: '',
  propertyType: '',
  transactionType: '',
  rentalMode: '',
  sort: 'recommended',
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

export default function ExploreScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const listRef = useRef<FlatList<ListingSummary> | null>(null);
  const resultsOffset = useRef(0);
  const discoveryRequestRef = useRef(0);
  const [draft, setDraft] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [refreshKey, setRefreshKey] = useState(0);
  const [listings, setListings] = useState<ListingSummary[]>([]);
  const [recommendedProfessionals, setRecommendedProfessionals] = useState<RecommendedProfessional[]>([]);
  const [professionalRecommendationError, setProfessionalRecommendationError] = useState<string | null>(null);
  const [pagination, setPagination] = useState<DiscoveryResult['pagination']>({
    page: 1,
    limit: 24,
    total: 0,
    totalPages: 0,
    hasPrevious: false,
    hasNext: false,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveSearchMessage, setSaveSearchMessage] = useState('');
  const [savingSearch, setSavingSearch] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const loadingMoreRef = useRef(false);

  useFocusEffect(useCallback(() => {
    setRefreshKey((key) => key + 1);
  }, []));

  useEffect(() => {
    let active = true;
    discoveryRequestRef.current += 1;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoading(true);
    setError(null);

    void discoverListings(filters)
      .then((results) => {
        if (active) {
          setListings(results.listings);
          setPagination(results.pagination);
        }
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setListings([]);
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'Listings could not be loaded. Please try again.',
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
  }, [filters, refreshKey, user?.id]);

  useEffect(() => {
    let active = true;
    setProfessionalRecommendationError(null);
    void getRecommendedProfessionals()
      .then((professionals) => {
        if (active) setRecommendedProfessionals(professionals);
      })
      .catch((requestError: unknown) => {
        if (!active) return;
        setProfessionalRecommendationError(
          requestError instanceof Error
            ? requestError.message
            : 'Local professionals could not be recommended.',
        );
      });
    return () => {
      active = false;
    };
  }, [refreshKey, user?.id]);

  const scrollToResults = () => {
    listRef.current?.scrollToOffset({ offset: resultsOffset.current, animated: true });
  };
  const applyFilters = () => {
    void trackFunnelEvent('search', draft.propertyType || 'all')
      .catch((requestError: unknown) => console.warn('Analytics event could not be recorded.', requestError));
    setFilters({ ...draft });
    setSaveSearchMessage('');
    setListings([]);
    setPagination({
      page: 1,
      limit: 24,
      total: 0,
      totalPages: 0,
      hasPrevious: false,
      hasNext: false,
    });
    setRefreshKey((key) => key + 1);
    setTypePickerOpen(false);
    scrollToResults();
  };
  const chooseCategory = (propertyType: string) => {
    const nextFilters = { ...draft, propertyType };
    void trackFunnelEvent('search', propertyType || 'all')
      .catch((requestError: unknown) => console.warn('Analytics event could not be recorded.', requestError));
    setDraft(nextFilters);
    setFilters(nextFilters);
    setSaveSearchMessage('');
    setListings([]);
    setPagination({
      page: 1,
      limit: 24,
      total: 0,
      totalPages: 0,
      hasPrevious: false,
      hasNext: false,
    });
    setRefreshKey((key) => key + 1);
    setTypePickerOpen(false);
    scrollToResults();
  };
  const openCategoryPage = (propertyType: string) => {
    router.push(`./category/${propertyType}`);
  };
  const refreshListings = () => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  };
  const saveCurrentSearch = async () => {
    if (!user?.roles.includes('tenant')) {
      Alert.alert(
        'Sign in to save searches',
        'A tenant account is required to manage search alerts.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/(tabs)/account') },
        ],
      );
      return;
    }

    const activeFilters = Object.entries(filters).filter(([key, value]) => (
      !['sort', 'currency'].includes(key)
      && (Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim().length > 0)
    ));
    if (!activeFilters.length) {
      setSaveSearchMessage('Apply at least one filter before saving.');
      return;
    }

    const category = propertyCategories.find((item) => item.value === filters.propertyType)?.label;
    const journey = filters.transactionType === 'sale' ? 'Buy'
      : filters.transactionType === 'rent' ? 'Rent'
        : filters.transactionType === 'stay' ? 'Stay' : '';
    const name = [
      filters.location,
      filters.district,
      filters.neighborhood,
      category,
      journey,
    ].filter(Boolean).join(' · ') || 'My property search';
    setSavingSearch(true);
    setSaveSearchMessage('');
    try {
      await createSearchAlert(name, filters);
      setSaveSearchMessage('Search saved.');
    } catch (requestError: unknown) {
      const message = requestError instanceof Error ? requestError.message : 'This search could not be saved.';
      setSaveSearchMessage(/auth|sign in/i.test(message) ? 'Sign in to save this search.' : message);
    } finally {
      setSavingSearch(false);
    }
  };
  const loadMoreListings = () => {
    if (!pagination.hasNext || loadingMoreRef.current) return;
    const requestId = discoveryRequestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);
    void discoverListings(filters, pagination.page + 1)
      .then((results) => {
        if (requestId !== discoveryRequestRef.current) return;
        setListings((current) => {
          const knownIds = new Set(current.map((listing) => listing.id));
          return [...current, ...results.listings.filter((listing) => !knownIds.has(listing.id))];
        });
        setPagination(results.pagination);
      })
      .catch((requestError: unknown) => {
        if (requestId !== discoveryRequestRef.current) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : 'More listings could not be loaded. Please try again.',
        );
      })
      .finally(() => {
        if (requestId !== discoveryRequestRef.current) return;
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  };
  const updateSavedState = (listingId: number, saved: boolean) => {
    setListings((current) => current.map((listing) => (
      listing.id === listingId ? { ...listing, saved } : listing
    )));
  };
  const markNotInterested = async (listingId: number) => {
    try {
      await setListingNotInterested(listingId);
      setListings((current) => current.filter((listing) => listing.id !== listingId));
      setPagination((current) => ({
        ...current,
        total: Math.max(0, current.total - 1),
      }));
    } catch (requestError: unknown) {
      Alert.alert(
        'Feedback could not be saved',
        requestError instanceof Error ? requestError.message : 'Please try again.',
      );
    }
  };
  const selectedCategory = propertyCategories.find(
    (category) => category.value === draft.propertyType,
  ) ?? propertyCategories[0];
  const featuredListings = listings.length > 3 ? listings.slice(0, 3) : [];
  const verticalListings = featuredListings.length ? listings.slice(featuredListings.length) : listings;

  const listHeader = (
    <View>
      <GlassSurface intensity={18} style={[styles.quickNav, {
        backgroundColor: theme.surface,
        borderColor: theme.surfaceBorder,
      }]}>
        <ScrollView
          horizontal
          contentContainerStyle={styles.quickNavContent}
          showsHorizontalScrollIndicator={false}>
          {propertyCategories.slice(1).map((category) => (
            <Pressable
              accessibilityRole="button"
              key={category.value}
              onPress={() => openCategoryPage(category.value)}
              style={({ pressed }) => [styles.quickNavItem, {
                backgroundColor: theme.surface,
                borderColor: theme.surfaceBorder,
              }, pressed && styles.pressed]}>
              <CategorySymbol propertyType={category.value} tintColor={theme.tint} />
              <Text style={[styles.quickNavText, { color: theme.text }]}>{category.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </GlassSurface>

      <View style={[styles.hero, { backgroundColor: 'transparent' }]}>
        <Text style={[styles.heroEyebrow, { color: theme.tint }]}>Find your place. Make your move.</Text>
        <Text accessibilityRole="header" style={[styles.heroTitle, { color: theme.text }]}>
          More than{'\n'}just property.{'\n'}
          <Text style={[styles.heroAccent, { color: theme.tint }]}>It’s a lifestyle.</Text>
        </Text>
        <Text style={[styles.heroDescription, { color: theme.textMuted }]}>
          Find homes, apartments, land, hotels, commercial spaces, and venues across Tanzania,
          with local agents to help you take the next step.
        </Text>

        <GlassSurface intensity={34} style={[styles.searchPanel, {
          backgroundColor: theme.surface,
          borderColor: theme.surfaceBorder,
        }]}>
          <View style={styles.formField}>
            <Text style={[styles.fieldLabel, { color: theme.text }]}>Where</Text>
            <TextInput
              accessibilityLabel="City or neighborhood"
              autoCapitalize="words"
              onChangeText={(location) => setDraft((current) => ({ ...current, location }))}
              onSubmitEditing={applyFilters}
              placeholder="City or neighborhood"
              placeholderTextColor={theme.textMuted}
              returnKeyType="search"
              style={[styles.input, {
                backgroundColor: theme.surface,
                borderColor: theme.surfaceBorder,
                color: theme.text,
              }]}
              value={draft.location}
            />
          </View>
          <View style={styles.formField}>
            <Text style={[styles.fieldLabel, { color: theme.text }]}>Property type</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: typePickerOpen }}
              onPress={() => setTypePickerOpen((open) => !open)}
              style={[styles.selectButton, {
                backgroundColor: theme.surface,
                borderColor: theme.surfaceBorder,
              }]}>
              <Text style={[styles.selectText, { color: theme.text }]}>{selectedCategory.label}</Text>
              <Text style={[styles.selectChevron, { color: theme.textMuted }]}>{typePickerOpen ? '⌃' : '⌄'}</Text>
            </Pressable>
            {typePickerOpen ? (
              <View style={[styles.selectOptions, { backgroundColor: theme.surface, borderColor: theme.surfaceBorder }]}>
                {propertyCategories.map((category) => (
                  <Pressable
                    accessibilityRole="button"
                    key={category.value || 'all'}
                    onPress={() => {
                      setDraft((current) => ({ ...current, propertyType: category.value }));
                      setTypePickerOpen(false);
                    }}
                    style={styles.selectOption}>
                    <Text
                      style={[
                        styles.selectText,
                        { color: draft.propertyType === category.value ? theme.tint : theme.text },
                        draft.propertyType === category.value && styles.selectedSelectText,
                      ]}>
                      {category.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={applyFilters}
            style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]}>
            <Text style={styles.searchButtonText}>Search properties</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: savingSearch }}
            disabled={savingSearch}
            onPress={() => void saveCurrentSearch()}
            style={({ pressed }) => [styles.saveSearchButton, pressed && styles.pressed]}>
            <Text style={styles.saveSearchButtonText}>{savingSearch ? 'Saving search…' : 'Save this search'}</Text>
          </Pressable>
          {saveSearchMessage ? (
            <Text accessibilityRole="alert" style={styles.saveSearchMessage}>{saveSearchMessage}</Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showFilters }}
            onPress={() => setShowFilters((visible) => !visible)}
            style={styles.moreFiltersButton}>
            <Text style={styles.moreFiltersText}>
              {showFilters ? 'Fewer filters' : 'More filters'}
            </Text>
          </Pressable>
          {showFilters ? (
            <View style={styles.advancedFilters}>
              <View style={styles.formField}>
                <Text style={styles.fieldLabel}>Search</Text>
                <TextInput
                  accessibilityLabel="Search city, neighborhood, or property"
                  autoCapitalize="none"
                  onChangeText={(q) => setDraft((current) => ({ ...current, q }))}
                  onSubmitEditing={applyFilters}
                  placeholder="City, neighborhood, or property"
                  placeholderTextColor="#52655a"
                  returnKeyType="search"
                  style={styles.input}
                  value={draft.q}
                />
              </View>
              <SearchField
                label="Region"
                value={draft.region ?? ''}
                onChangeText={(region) => setDraft((current) => ({ ...current, region }))}
                placeholder="Region"
              />
              <SearchField
                label="District"
                value={draft.district ?? ''}
                onChangeText={(district) => setDraft((current) => ({ ...current, district }))}
                placeholder="District"
              />
              <SearchField
                label="Ward"
                value={draft.ward ?? ''}
                onChangeText={(ward) => setDraft((current) => ({ ...current, ward }))}
                placeholder="Ward"
              />
              <SearchField
                label="Neighborhood"
                value={draft.neighborhood ?? ''}
                onChangeText={(neighborhood) => setDraft((current) => ({ ...current, neighborhood }))}
                placeholder="Neighborhood"
              />
              <Text style={styles.fieldLabel}>Property journey</Text>
              <View style={styles.chipRow}>
                <FilterChip
                  label="Any"
                  selected={!draft.transactionType}
                  onPress={() => setDraft((current) => ({ ...current, transactionType: '' }))}
                />
                <FilterChip
                  label="Buy"
                  selected={draft.transactionType === 'sale'}
                  onPress={() => setDraft((current) => ({
                    ...current,
                    transactionType: 'sale',
                    pricePeriod: 'sale',
                  }))}
                />
                <FilterChip
                  label="Rent"
                  selected={draft.transactionType === 'rent'}
                  onPress={() => setDraft((current) => ({
                    ...current,
                    transactionType: 'rent',
                    pricePeriod: current.pricePeriod === 'yearly' ? 'yearly' : 'monthly',
                  }))}
                />
                <FilterChip
                  label="Stay"
                  selected={draft.transactionType === 'stay'}
                  onPress={() => setDraft((current) => ({
                    ...current,
                    transactionType: 'stay',
                    pricePeriod: 'nightly',
                  }))}
                />
              </View>
              <Text style={[styles.fieldLabel, styles.sortLabel]}>Price period</Text>
              <View style={styles.chipRow}>
                {([
                  ['sale', 'Sale'],
                  ['nightly', 'Per night'],
                  ['monthly', 'Per month'],
                  ['yearly', 'Per year'],
                ] as const).map(([pricePeriod, label]) => (
                  <FilterChip
                    key={pricePeriod}
                    label={label}
                    selected={draft.pricePeriod === pricePeriod}
                    onPress={() => setDraft((current) => ({ ...current, pricePeriod }))}
                  />
                ))}
              </View>
              <SearchField
                label="Minimum price (TZS)"
                value={draft.minPrice ?? ''}
                onChangeText={(minPrice) => setDraft((current) => ({ ...current, minPrice }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Maximum price (TZS)"
                value={draft.maxPrice ?? ''}
                onChangeText={(maxPrice) => setDraft((current) => ({ ...current, maxPrice }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Minimum bedrooms"
                value={draft.minBedrooms ?? ''}
                onChangeText={(minBedrooms) => setDraft((current) => ({ ...current, minBedrooms }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Maximum bedrooms"
                value={draft.maxBedrooms ?? ''}
                onChangeText={(maxBedrooms) => setDraft((current) => ({ ...current, maxBedrooms }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Minimum bathrooms"
                value={draft.minBathrooms ?? ''}
                onChangeText={(minBathrooms) => setDraft((current) => ({ ...current, minBathrooms }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Minimum area (m²)"
                value={draft.minSize ?? ''}
                onChangeText={(minSize) => setDraft((current) => ({ ...current, minSize }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <SearchField
                label="Maximum area (m²)"
                value={draft.maxSize ?? ''}
                onChangeText={(maxSize) => setDraft((current) => ({ ...current, maxSize }))}
                placeholder="Any"
                keyboardType="numeric"
              />
              <Text style={[styles.fieldLabel, styles.sortLabel]}>Furnishing</Text>
              <View style={styles.chipRow}>
                {([
                  ['', 'Any'],
                  ['furnished', 'Furnished'],
                  ['partially_furnished', 'Partly furnished'],
                  ['unfurnished', 'Unfurnished'],
                ] as const).map(([furnished, label]) => (
                  <FilterChip
                    key={furnished || 'any-furnishing'}
                    label={label}
                    selected={(draft.furnished ?? '') === furnished}
                    onPress={() => setDraft((current) => ({ ...current, furnished }))}
                  />
                ))}
              </View>
              <Text style={[styles.fieldLabel, styles.sortLabel]}>Agent verification</Text>
              <View style={styles.chipRow}>
                {([
                  ['', 'Any'],
                  ['verified', 'Verified'],
                  ['unverified', 'Not verified'],
                ] as const).map(([verificationStatus, label]) => (
                  <FilterChip
                    key={verificationStatus || 'any-verification'}
                    label={label}
                    selected={(draft.verificationStatus ?? '') === verificationStatus}
                    onPress={() => setDraft((current) => ({ ...current, verificationStatus }))}
                  />
                ))}
              </View>
              <Text style={[styles.fieldLabel, styles.sortLabel]}>Amenities (all selected)</Text>
              <View style={styles.chipRow}>
                {['Parking', 'Wi-Fi', 'Swimming pool', 'Air conditioning', 'Security', 'Garden', 'Water connection', 'Electricity nearby'].map((amenity) => (
                  <FilterChip
                    key={amenity}
                    label={amenity}
                    selected={(draft.amenities ?? []).includes(amenity)}
                    onPress={() => setDraft((current) => {
                      const selected = current.amenities ?? [];
                      return {
                        ...current,
                        amenities: selected.includes(amenity)
                          ? selected.filter((item) => item !== amenity)
                          : [...selected, amenity],
                      };
                    })}
                  />
                ))}
              </View>
              <SearchField
                label="Available from (YYYY-MM-DD)"
                value={draft.availableFrom ?? ''}
                onChangeText={(availableFrom) => setDraft((current) => ({ ...current, availableFrom }))}
                placeholder="YYYY-MM-DD"
              />
              <SearchField
                label="Available until (YYYY-MM-DD)"
                value={draft.availableTo ?? ''}
                onChangeText={(availableTo) => setDraft((current) => ({ ...current, availableTo }))}
                placeholder="YYYY-MM-DD"
              />
              <Text style={[styles.fieldLabel, styles.sortLabel]}>Curate listings</Text>
              <View style={styles.chipRow}>
                <FilterChip
                  label="For you"
                  selected={draft.sort === 'recommended'}
                  onPress={() => setDraft((current) => ({ ...current, sort: 'recommended' }))}
                />
                <FilterChip
                  label="Spotlight"
                  selected={draft.sort === 'spotlight'}
                  onPress={() => setDraft((current) => ({ ...current, sort: 'spotlight' }))}
                />
                <FilterChip
                  label="Newest"
                  selected={draft.sort === 'new'}
                  onPress={() => setDraft((current) => ({ ...current, sort: 'new' }))}
                />
                <FilterChip
                  label="Most reviewed"
                  selected={draft.sort === 'popular'}
                  onPress={() => setDraft((current) => ({ ...current, sort: 'popular' }))}
                />
                <FilterChip
                  label="Price: low to high"
                  selected={draft.sort === 'price_low'}
                  onPress={() => setDraft((current) => ({
                    ...current,
                    sort: 'price_low',
                    pricePeriod: current.pricePeriod || (
                      current.transactionType === 'sale' ? 'sale'
                        : current.transactionType === 'stay' ? 'nightly' : 'monthly'
                    ),
                  }))}
                />
                <FilterChip
                  label="Price: high to low"
                  selected={draft.sort === 'price_high'}
                  onPress={() => setDraft((current) => ({
                    ...current,
                    sort: 'price_high',
                    pricePeriod: current.pricePeriod || (
                      current.transactionType === 'sale' ? 'sale'
                        : current.transactionType === 'stay' ? 'nightly' : 'monthly'
                    ),
                  }))}
                />
                <FilterChip
                  label="Most relevant"
                  selected={draft.sort === 'relevance'}
                  onPress={() => setDraft((current) => ({ ...current, sort: 'relevance' }))}
                />
              </View>
            </View>
          ) : null}
        </GlassSurface>

        <View style={styles.heroTrust}>
          <Text style={[styles.heroTrustText, { color: theme.textMuted }]}>✓ Verified listings</Text>
          <Text style={[styles.heroTrustText, { color: theme.textMuted }]}>✓ Local agents</Text>
          <Text style={[styles.heroTrustText, { color: theme.textMuted }]}>✓ Secure requests</Text>
        </View>
      </View>

      <Image
        accessibilityLabel="Modern home in Tanzania"
        resizeMode="cover"
        source={require('../../assets/web/makazi-go-hero.webp')}
        style={styles.heroImage}
      />

      <View style={styles.categorySection}>
        <Text style={styles.eyebrow}>Explore Makazi Go</Text>
        <Text style={styles.categoryHeading}>Find the perfect space for your needs</Text>
        <View style={styles.categoryGrid}>
          {propertyCategories.slice(1).map((category) => (
            <Pressable
              accessibilityRole="button"
              key={category.value}
              onPress={() => openCategoryPage(category.value)}
              style={({ pressed }) => [styles.categoryCard, pressed && styles.cardPressed]}>
              <Image source={category.image} resizeMode="cover" style={styles.categoryImage} />
              <View pointerEvents="none" style={styles.categoryShade} />
              <View pointerEvents="none" style={styles.categoryCopy}>
                <Text style={styles.categoryTitle}>{category.title}</Text>
                <Text style={styles.categoryCaption}>{category.caption}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>

      {(!user || user.roles.includes('tenant')) ? (
        <View style={styles.professionalRecommendations}>
          <Text style={styles.eyebrow}>LOCAL PEOPLE TO KNOW</Text>
          <Text accessibilityRole="header" style={styles.professionalHeading}>Recommended agents and owners</Text>
          {professionalRecommendationError ? (
            <Text accessibilityRole="alert" style={styles.professionalError}>{professionalRecommendationError}</Text>
          ) : null}
          {recommendedProfessionals.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.professionalRow}>
              {recommendedProfessionals.map((professional) => {
                const name = `${professional.firstName} ${professional.lastName}`.trim() || 'Makazi Go professional';
                return (
                  <Pressable
                    accessibilityRole="link"
                    key={`${professional.role}-${professional.id}`}
                    onPress={() => router.push({ pathname: '/agent-profile', params: { id: String(professional.id) } })}
                    style={({ pressed }) => [styles.professionalCard, pressed && styles.cardPressed]}>
                    <RoleAvatar
                      imageUrl={resolveMediaUrl(professional.profileImageUrl, 120)}
                      name={name}
                      roles={[professional.role]}
                      size={46}
                    />
                    <Text numberOfLines={1} style={styles.professionalName}>{name}</Text>
                    <Text style={styles.professionalRole}>
                      {professional.role === 'property_owner' ? 'Property owner' : 'Agent'}
                      {professional.identityVerified ? ' · Verified' : ''}
                    </Text>
                    <Text numberOfLines={1} style={styles.professionalMeta}>
                      {professional.city || 'Tanzania'} · {professional.rating ? `★ ${professional.rating.toFixed(1)} (${professional.reviewCount})` : `${professional.listingCount} listings`}
                    </Text>
                    <Text numberOfLines={2} style={styles.professionalReason}>{professional.recommendationReason}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : !professionalRecommendationError ? (
            <Text style={styles.professionalMeta}>We’ll show active local professionals as they join.</Text>
          ) : null}
        </View>
      ) : null}

      <View
        onLayout={(event) => {
          resultsOffset.current = event.nativeEvent.layout.y;
        }}
        style={styles.contentSection}>
        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.eyebrow}>
              {filters.sort === 'spotlight' ? 'Popular with home seekers' : filters.sort === 'recommended' ? 'Curated for your area and interests' : 'Current availability'}
            </Text>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {filters.sort === 'spotlight' ? 'Spotlight properties' : filters.sort === 'new' ? 'Recently listed properties' : 'Homes picked for you'}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.push('/listings' as Href)}>
            <Text style={styles.textLink}>Browse all →</Text>
          </Pressable>
        </View>
        <View style={styles.resultMeta}>
          {!loading && !error ? (
            <Text style={styles.resultCount}>{pagination.total} properties found</Text>
          ) : null}
          {filters.propertyType ? (
            <Pressable onPress={() => chooseCategory('')}>
              <Text style={styles.clearFilter}>Clear type filter</Text>
            </Pressable>
          ) : null}
        </View>
        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>We couldn’t load homes</Text>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={refreshListings} style={styles.retryButton}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
        {featuredListings.length ? (
          <View style={styles.featuredFeed}>
            <Text style={[styles.featuredHeading, { color: theme.text }]}>Picked for you</Text>
            <Text style={[styles.featuredDescription, { color: theme.textMuted }]}>
              Suggestions improve from the homes you like, save, view, and search.
            </Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.featuredRow}
              showsHorizontalScrollIndicator={false}>
              {featuredListings.map((listing) => (
                <View key={listing.id} style={styles.featuredCard}>
                  <ListingCard
                    canGiveFeedback={filters.sort === 'recommended' || filters.sort === 'spotlight'}
                    listing={listing}
                    user={user}
                    onNotInterested={markNotInterested}
                    onSavedChange={updateSavedState}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={StyleSheet.flatten([styles.safeArea, { backgroundColor: 'transparent' }])} edges={['top']}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <FlatList
        ref={listRef}
        data={verticalListings}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[styles.listContent, { backgroundColor: 'transparent' }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          loading ? (
            <View style={styles.emptyState}>
              <MakaziLoadingIndicator label="Finding available homes" size={52} />
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>Finding available homes…</Text>
            </View>
          ) : !error ? (
            <View style={styles.emptyState}>
              <Text style={[styles.emptyTitle, { color: theme.text }]}>No homes match these filters</Text>
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>Try a different search or location.</Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          <View>
            {pagination.hasNext ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: loadingMore }}
                disabled={loadingMore}
                onPress={loadMoreListings}
                style={({ pressed }) => [styles.loadMoreButton, pressed && styles.pressed]}>
                {loadingMore ? (
                  <MakaziLoadingIndicator label="Loading more properties" size={26} />
                ) : (
                  <Text style={styles.loadMoreText}>Load more properties</Text>
                )}
              </Pressable>
            ) : null}
            <HomeFooter
              onAccount={() => router.push('/(tabs)/account')}
              onBrowse={() => router.push('/listings' as Href)}
            />
          </View>
        }
        onEndReached={loadMoreListings}
        onEndReachedThreshold={0.45}
        refreshControl={
          <RefreshControl
            onRefresh={refreshListings}
            refreshing={refreshing}
            tintColor="#087f5b"
          />
        }
        renderItem={({ item }) => (
          <ListingCard
            canGiveFeedback={filters.sort === 'recommended' || filters.sort === 'spotlight'}
            listing={item}
            user={user}
            onNotInterested={markNotInterested}
            onSavedChange={updateSavedState}
          />
        )}
      />
    </SafeAreaView>
  );
}

function SearchField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'numeric';
}) {
  return (
    <View style={styles.formField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#52655a"
        style={styles.input}
        value={value}
      />
    </View>
  );
}

function CategorySymbol({ propertyType, tintColor }: { propertyType: string; tintColor: string }) {
  if (propertyType === 'apartment') {
    return (
      <SymbolView
        name={{ ios: 'building.2.fill', android: 'apartment', web: 'apartment' }}
        tintColor={tintColor}
        size={19}
      />
    );
  }
  if (propertyType === 'land') {
    return (
      <SymbolView
        name={{ ios: 'leaf.fill', android: 'landscape', web: 'landscape' }}
        tintColor={tintColor}
        size={19}
      />
    );
  }
  if (propertyType === 'hotel') {
    return (
      <SymbolView
        name={{ ios: 'bed.double.fill', android: 'hotel', web: 'hotel' }}
        tintColor={tintColor}
        size={19}
      />
    );
  }
  if (propertyType === 'commercial') {
    return (
      <SymbolView
        name={{ ios: 'storefront.fill', android: 'store', web: 'store' }}
        tintColor={tintColor}
        size={19}
      />
    );
  }
  if (propertyType === 'venue') {
    return (
      <SymbolView
        name={{ ios: 'calendar', android: 'event', web: 'event' }}
        tintColor={tintColor}
        size={19}
      />
    );
  }
  return (
    <SymbolView
      name={{ ios: 'house.fill', android: 'home', web: 'home' }}
      tintColor={tintColor}
      size={19}
    />
  );
}

function FilterChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.selectedChip,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.chipText, selected && styles.selectedChipText]}>{label}</Text>
    </Pressable>
  );
}

function ListingCard({
  listing,
  user,
  canGiveFeedback,
  onNotInterested,
  onSavedChange,
}: {
  listing: ListingSummary;
  user: SessionUser | null;
  canGiveFeedback: boolean;
  onNotInterested: (listingId: number) => Promise<void>;
  onSavedChange: (listingId: number, saved: boolean) => void;
}) {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];
  const [saved, setSaved] = useState(listing.saved === true);
  const [saving, setSaving] = useState(false);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  useEffect(() => {
    setSaved(listing.saved === true);
  }, [listing.saved]);
  const imageUri = resolveMediaUrl(listing.coverUrl, 900);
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
  const propertyLabel = listing.propertyType
    ? listing.propertyType.replace(/_/g, ' ')
    : 'Property';
  const toggleSaved = async () => {
    if (!user?.roles.includes('tenant')) {
      Alert.alert(
        'Sign in to save properties',
        'A tenant account is required to manage saved properties.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/(tabs)/account') },
        ],
      );
      return;
    }
    if (saving) return;
    const nextSaved = !saved;
    setSaving(true);
    try {
      await setListingSaved(listing.id, nextSaved);
      setSaved(nextSaved);
      onSavedChange(listing.id, nextSaved);
    } catch (requestError: unknown) {
      Alert.alert(
        'Could not update saved properties',
        requestError instanceof Error ? requestError.message : 'Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };
  const submitNotInterested = async () => {
    if (!user) {
      Alert.alert('Sign in to personalize recommendations', 'Your feedback is saved to your Makazi Go account.');
      return;
    }
    if (feedbackSaving) return;
    setFeedbackSaving(true);
    try {
      await onNotInterested(listing.id);
    } finally {
      setFeedbackSaving(false);
    }
  };

  return (
    <View style={[styles.card, {
      backgroundColor: theme.surface,
      borderColor: theme.surfaceBorder,
    }]}>
      <Link href={{ pathname: '/listing', params: { id: String(listing.id) } }} asChild>
        <Pressable
          accessibilityLabel={`View ${listing.title}${listing.city ? ` in ${listing.city}` : ''}`}
          accessibilityRole="button"
          style={({ pressed }) => [styles.cardContent, pressed && styles.cardPressed]}>
          <View style={styles.coverWrap}>
            {imageUri ? (
              <Image source={{ uri: imageUri }} resizeMode="cover" style={styles.cover} />
            ) : (
              <View style={[styles.cover, styles.coverPlaceholder]}>
                <Text style={styles.placeholderText}>Makazi Go</Text>
              </View>
            )}
            <Text style={styles.typeLabel}>{propertyLabel.toUpperCase()}</Text>
            {listing.isFeatured ? <Text style={styles.sponsoredLabel}>Sponsored</Text> : null}
          </View>
          <View style={styles.cardBody}>
            <View style={styles.locationRow}>
              <SymbolView
                name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }}
                size={15}
                tintColor={theme.textMuted}
              />
              <Text numberOfLines={1} style={[styles.location, { color: theme.textMuted }]}>
                {[listing.city, listing.neighborhood].filter(Boolean).join(' · ') || 'Location not listed'}
              </Text>
            </View>
            <Text numberOfLines={2} style={[styles.cardTitle, { color: theme.text }]}>{listing.title}</Text>
            {listing.recommendationReason ? (
              <Text numberOfLines={1} style={[styles.recommendationReason, { color: theme.tint, backgroundColor: theme.tintSoft }]}>
                {listing.recommendationReason}
              </Text>
            ) : null}
            <View style={styles.factsRow}>
              <Text numberOfLines={1} style={[styles.facts, { color: theme.textMuted }]}>
                {[listing.structureType, listing.bedrooms ? `${listing.bedrooms} bedrooms` : null]
                  .filter(Boolean)
                  .join(' · ') || propertyLabel}
              </Text>
              {listing.propertyVerificationStatus === 'verified' ? (
                <VerifiedBadge />
              ) : null}
            </View>
            <View style={styles.priceRow}>
              <Text numberOfLines={1} style={[styles.price, { color: theme.text }]}>
                {price !== null ? `${listing.currency || 'TZS'} ${price.toLocaleString()}` : 'Contact agent'}
              </Text>
              {price !== null && period ? <Text style={[styles.pricePeriod, { color: theme.textMuted }]}>{period}</Text> : null}
            </View>
          </View>
        </Pressable>
      </Link>
      {user && canGiveFeedback ? (
        <Pressable
          accessibilityRole="button"
          disabled={feedbackSaving}
          onPress={() => void submitNotInterested()}
          style={styles.feedbackButton}>
          <Text style={styles.feedbackButtonText}>
            {feedbackSaving ? 'Saving feedback…' : 'Not for me'}
          </Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityLabel={saved ? 'Remove property from saved' : 'Save property'}
        accessibilityRole="button"
        accessibilityState={{ selected: saved, disabled: saving }}
        disabled={saving}
        onPress={() => void toggleSaved()}
        style={styles.saveButton}>
        {saving ? (
          <ActivityIndicator color="#087f5b" size="small" />
        ) : (
          <SymbolView
            name={{ ios: saved ? 'heart.fill' : 'heart', android: saved ? 'favorite' : 'favorite_border', web: saved ? 'favorite' : 'favorite_border' }}
            size={20}
            tintColor={saved ? '#d94a5b' : theme.text}
          />
        )}
      </Pressable>
    </View>
  );
}

function HomeFooter({ onAccount, onBrowse }: { onAccount: () => void; onBrowse: () => void }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <View style={styles.homeFooter}>
      <GlassCard style={[styles.trustSection, {
        backgroundColor: theme.surface,
        borderColor: theme.surfaceBorder,
      }]}>
        <Image
          accessibilityLabel="Family finding their next place to call home"
          resizeMode="cover"
          source={require('../../assets/web/makazi-go-family.webp')}
          style={styles.trustImage}
        />
        <View style={styles.trustCopy}>
          <Text style={[styles.eyebrow, { color: theme.tint }]}>Real people. Real properties.</Text>
          <Text accessibilityRole="header" style={[styles.trustTitle, { color: theme.text }]}>
            The right place{'\n'}for every stage of life.
          </Text>
          <View style={styles.benefitGrid}>
            <Benefit symbol="⌂" title="Wide range of properties">
              From family homes to places to grow a business.
            </Benefit>
            <Benefit symbol="✓" title="Verified and secure listings">
              Clear details and a direct path to the responsible agent.
            </Benefit>
            <Benefit symbol="↔" title="Flexible options">
              Short stays, long-term rentals, and property enquiries.
            </Benefit>
            <Benefit symbol="◉" title="Support from local professionals">
              Ask the agent about availability, viewings, and terms.
            </Benefit>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onBrowse}
            style={({ pressed }) => [styles.footerCta, { backgroundColor: theme.tint }, pressed && styles.pressed]}>
            <Text style={[styles.searchButtonText, { color: colorScheme === 'dark' ? theme.background : '#ffffff' }]}>Browse properties</Text>
          </Pressable>
        </View>
      </GlassCard>

      <GlassCard style={[styles.howSection, {
        backgroundColor: theme.surface,
        borderColor: theme.surfaceBorder,
      }]}>
        <Text style={[styles.eyebrow, { color: theme.tint }]}>A clear path forward</Text>
        <Text accessibilityRole="header" style={[styles.howTitle, { color: theme.text }]}>Search. Compare. Connect.</Text>
        <HowStep number="01" title="Choose what fits">
          Filter by property type, place, and rental term.
        </HowStep>
        <HowStep number="02" title="Review the details">
          Check pricing, media, and the responsible local agent.
        </HowStep>
        <HowStep number="03" title="Make an informed request">
          Request a stay or contact the agent about property terms.
        </HowStep>
      </GlassCard>

      <GlassCard style={[styles.footer, {
        backgroundColor: theme.surface,
        borderColor: theme.surfaceBorder,
      }]}>
        <View style={[styles.footerTop, { borderBottomColor: theme.surfaceBorder }]}>
          <View style={styles.footerBrand}>
            <Image source={require('../../assets/web/makazi-go-icon.png')} style={styles.footerLogo} />
            <Text style={[styles.footerBrandText, { color: theme.text }]}>
              Makazi <Text style={[styles.footerAccent, { color: theme.tint }]}>Go</Text>
            </Text>
          </View>
          <Text style={[styles.footerDescription, { color: theme.textMuted }]}>Find your place. Make your move.</Text>
        </View>
        <View style={styles.footerLinks}>
          <Pressable accessibilityRole="button" onPress={onBrowse} style={[styles.footerLinkButton, { borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong }]}>
            <Text style={[styles.footerLink, { color: theme.text }]}>Browse properties</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onAccount} style={[styles.footerLinkButton, { borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong }]}>
            <Text style={[styles.footerLink, { color: theme.text }]}>Sign in</Text>
          </Pressable>
        </View>
        <View style={[styles.footerDivider, { backgroundColor: theme.surfaceBorder }]} />
        <Text style={[styles.footerCopyright, { color: theme.textMuted }]}>© {new Date().getFullYear()} Makazi Go · Tanzania</Text>
      </GlassCard>
    </View>
  );
}

function Benefit({
  symbol,
  title,
  children,
}: {
  symbol: string;
  title: string;
  children: string;
}) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <View style={styles.benefit}>
      <Text style={[styles.benefitSymbol, { color: theme.tint, backgroundColor: theme.tintSoft }]}>{symbol}</Text>
      <View style={styles.benefitCopy}>
        <Text style={[styles.benefitTitle, { color: theme.text }]}>{title}</Text>
        <Text style={[styles.benefitDescription, { color: theme.textMuted }]}>{children}</Text>
      </View>
    </View>
  );
}

function HowStep({
  number,
  title,
  children,
}: {
  number: string;
  title: string;
  children: string;
}) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme];

  return (
    <GlassCard style={[styles.howStep, {
      backgroundColor: theme.surface,
      borderColor: theme.surfaceBorder,
    }]}>
      <Text style={[styles.stepNumber, { color: theme.tint }]}>{number}</Text>
      <Text style={[styles.stepTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.stepDescription, { color: theme.textMuted }]}>{children}</Text>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  headerNavButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#06694b',
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  listContent: {
    paddingTop: 60,
    paddingBottom: 120,
    backgroundColor: 'transparent',
  },
  featuredFeed: { marginHorizontal: 0, marginTop: 8, marginBottom: 18 },
  featuredHeading: { marginHorizontal: 16, marginBottom: 4, fontSize: 18, fontWeight: '800' },
  featuredDescription: { marginHorizontal: 16, marginBottom: 10, fontSize: 12, lineHeight: 17 },
  featuredRow: { paddingHorizontal: 0 },
  featuredCard: { width: 310 },
  quickNav: {
    minHeight: 68,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 20,
    overflow: 'hidden',
  },
  quickNavContent: {
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
  },
  quickNavItem: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickNavText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  hero: {
    paddingHorizontal: 16,
    paddingTop: 36,
    paddingBottom: 28,
    backgroundColor: '#062b22',
  },
  heroEyebrow: {
    marginBottom: 10,
    color: '#5de0aa',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  heroTitle: {
    color: '#ffffff',
    fontSize: 40,
    lineHeight: 42,
    fontWeight: '800',
    letterSpacing: -1,
  },
  heroAccent: {
    color: '#45d5a0',
    fontSize: 40,
    lineHeight: 42,
    fontWeight: '800',
  },
  heroDescription: {
    marginTop: 12,
    color: '#d3e6dc',
    fontSize: 15,
    lineHeight: 23,
  },
  searchPanel: {
    gap: 10,
    marginTop: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.46)',
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.86)',
    shadowColor: '#00140e',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  formField: {
    gap: 5,
  },
  fieldLabel: {
    color: '#102b24',
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    minHeight: 43,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#dce6e0',
    borderRadius: 12,
    color: '#102b24',
    backgroundColor: '#ffffff',
    fontSize: 14,
  },
  selectButton: {
    minHeight: 43,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#dce6e0',
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  selectText: {
    color: '#102b24',
    fontSize: 14,
  },
  selectChevron: {
    color: '#61736c',
    fontSize: 18,
  },
  selectOptions: {
    borderWidth: 1,
    borderColor: '#dce6e0',
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  selectOption: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  selectedSelectText: {
    color: '#087f5b',
    fontWeight: '700',
  },
  searchButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: '#087f5b',
  },
  searchButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  saveSearchButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.62)',
  },
  saveSearchButtonText: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  saveSearchMessage: {
    color: '#52655a',
    fontSize: 12,
    textAlign: 'center',
  },
  moreFiltersButton: {
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  moreFiltersText: {
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '700',
  },
  advancedFilters: {
    gap: 9,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#dce6e0',
  },
  sortLabel: {
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  chip: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: '#dce6e0',
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  selectedChip: {
    borderColor: '#087f5b',
    backgroundColor: '#e8f3ec',
  },
  chipText: {
    color: '#52655a',
    fontSize: 12,
    fontWeight: '600',
  },
  selectedChipText: {
    color: '#087f5b',
  },
  heroTrust: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 15,
  },
  heroTrustText: {
    color: '#d6ebe1',
    fontSize: 11,
    fontWeight: '700',
  },
  heroImage: {
    width: '100%',
    height: 250,
    backgroundColor: '#0b3b2e',
  },
  categorySection: {
    paddingHorizontal: 16,
    paddingTop: 34,
    paddingBottom: 12,
    backgroundColor: '#eef5f1',
  },
  eyebrow: {
    marginBottom: 8,
    color: '#087f5b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  categoryHeading: {
    maxWidth: 380,
    marginBottom: 17,
    color: '#102b24',
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '800',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  categoryCard: {
    width: '48%',
    height: 190,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.68)',
    borderRadius: 24,
    backgroundColor: 'rgba(10,52,41,0.78)',
    shadowColor: '#06372b',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 5,
  },
  categoryImage: {
    width: '100%',
    height: '100%',
  },
  categoryShade: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: '58%',
    backgroundColor: 'rgba(3, 31, 23, 0.62)',
  },
  categoryCopy: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    left: 10,
    alignItems: 'flex-start',
    gap: 7,
  },
  categoryTitle: {
    overflow: 'hidden',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.97)',
    color: '#0b2c21',
    fontSize: 13,
    fontWeight: '800',
  },
  categoryCaption: {
    overflow: 'hidden',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(3,31,23,0.93)',
    color: '#ffffff',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
  },
  professionalRecommendations: {
    paddingTop: 26,
    paddingBottom: 8,
    backgroundColor: '#eef5f1',
  },
  professionalHeading: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 12,
    color: '#102b24',
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
  },
  professionalRow: {
    paddingHorizontal: 16,
    paddingBottom: 4,
    gap: 12,
  },
  professionalCard: {
    width: 205,
    minHeight: 190,
    alignItems: 'flex-start',
    padding: 15,
    borderWidth: 1,
    borderColor: '#dce8e1',
    borderRadius: 22,
    backgroundColor: '#ffffff',
  },
  professionalName: {
    width: '100%',
    marginTop: 9,
    color: '#102b24',
    fontSize: 15,
    fontWeight: '800',
  },
  professionalRole: {
    marginTop: 3,
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '700',
  },
  professionalMeta: {
    marginTop: 4,
    color: '#61736c',
    fontSize: 11,
  },
  professionalReason: {
    marginTop: 8,
    color: '#60766b',
    fontSize: 11,
    lineHeight: 15,
  },
  professionalError: {
    marginHorizontal: 16,
    marginBottom: 10,
    color: '#9e2929',
    fontSize: 12,
  },
  contentSection: {
    paddingHorizontal: 16,
    paddingTop: 34,
    paddingBottom: 10,
    backgroundColor: '#eef5f1',
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#102b24',
    fontSize: 25,
    lineHeight: 30,
    fontWeight: '800',
  },
  textLink: {
    paddingBottom: 3,
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  resultMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  resultCount: {
    color: '#61736c',
    fontSize: 13,
  },
  loadMoreButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#b7cec2',
    borderRadius: 4,
  },
  loadMoreText: {
    color: '#087f5b',
    fontSize: 14,
    fontWeight: '700',
  },
  clearFilter: {
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '700',
  },
  errorCard: {
    marginBottom: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#f2c7bf',
    borderRadius: 4,
    backgroundColor: '#fff8f6',
  },
  errorTitle: {
    color: '#7b261c',
    fontSize: 16,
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
    marginTop: 9,
    paddingVertical: 6,
  },
  retryText: {
    color: '#087f5b',
    fontWeight: '700',
  },
  emptyState: {
    minHeight: 145,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    paddingVertical: 28,
  },
  emptyTitle: {
    color: '#102b24',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 8,
    color: '#52655a',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  card: {
    position: 'relative',
    overflow: 'hidden',
    marginHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e1e9e4',
    borderRadius: 24,
    backgroundColor: '#ffffff',
    shadowColor: '#06372b',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 9 },
    elevation: 5,
  },
  cardContent: {
    flex: 1,
  },
  cardPressed: {
    opacity: 0.9,
  },
  saveButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.84)',
    backgroundColor: 'rgba(255,255,255,0.92)',
    shadowColor: '#062b22',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  coverWrap: {
    position: 'relative',
    backgroundColor: '#f3f7f4',
  },
  cover: {
    width: '100%',
    height: 238,
  },
  coverPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: '#087f5b',
    fontSize: 18,
    fontWeight: '800',
  },
  typeLabel: {
    position: 'absolute',
    bottom: 13,
    left: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    overflow: 'hidden',
    color: '#ffffff',
    backgroundColor: 'rgba(6,43,34,0.78)',
    fontSize: 10,
    letterSpacing: 0.7,
    fontWeight: '800',
  },
  sponsoredLabel: {
    position: 'absolute',
    top: 13,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    overflow: 'hidden',
    color: '#ffffff',
    backgroundColor: 'rgba(27,39,35,0.82)',
    fontSize: 10,
    fontWeight: '800',
  },
  cardBody: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 17,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
  },
  location: {
    flex: 1,
    color: '#687a70',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  cardTitle: {
    marginTop: 3,
    marginBottom: 11,
    color: '#102b24',
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
  },
  recommendationReason: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginBottom: 9,
    borderRadius: 999,
    fontSize: 10,
    fontWeight: '700',
  },
  factsRow: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  facts: {
    flex: 1,
    color: '#718178',
    fontSize: 12,
    lineHeight: 18,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginTop: 12,
  },
  feedbackButton: {
    alignSelf: 'flex-start',
    marginHorizontal: 16,
    marginTop: -7,
    marginBottom: 10,
    paddingVertical: 5,
    paddingHorizontal: 2,
  },
  feedbackButtonText: {
    color: '#60766b',
    fontSize: 12,
    fontWeight: '700',
  },
  price: {
    flexShrink: 1,
    color: '#062b22',
    fontSize: 16,
    fontWeight: '800',
  },
  pricePeriod: {
    color: '#718178',
    fontSize: 11,
    fontWeight: '600',
  },
  homeFooter: {
    paddingTop: 24,
    paddingBottom: 10,
  },
  trustSection: {
    marginHorizontal: 16,
    marginBottom: 30,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e1e9e4',
    borderRadius: 24,
    backgroundColor: '#ffffff',
    shadowColor: '#06372b',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  trustImage: {
    width: '100%',
    height: 260,
    backgroundColor: '#dce6e0',
  },
  trustCopy: {
    paddingHorizontal: 20,
    paddingTop: 23,
    paddingBottom: 22,
  },
  trustTitle: {
    marginBottom: 22,
    color: '#082d23',
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '800',
  },
  benefitGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginBottom: 23,
  },
  benefit: {
    width: '46%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  benefitSymbol: {
    width: 25,
    height: 25,
    overflow: 'hidden',
    borderRadius: 13,
    color: '#ffffff',
    backgroundColor: '#087f5b',
    fontSize: 13,
    lineHeight: 25,
    textAlign: 'center',
    fontWeight: '800',
  },
  benefitCopy: {
    flex: 1,
    gap: 3,
  },
  benefitTitle: {
    color: '#12392d',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  benefitDescription: {
    color: '#61736c',
    fontSize: 10,
    lineHeight: 14,
  },
  footerCta: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#087f5b',
  },
  howSection: {
    paddingHorizontal: 20,
    marginHorizontal: 16,
    marginBottom: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e1e9e4',
    borderRadius: 24,
    backgroundColor: '#f8fbf9',
  },
  howTitle: {
    marginBottom: 22,
    color: '#102b24',
    fontSize: 26,
    lineHeight: 31,
    fontWeight: '800',
  },
  howStep: {
    marginTop: 9,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e3ece6',
    borderRadius: 16,
    backgroundColor: '#ffffff',
  },
  stepNumber: {
    color: '#087f5b',
    fontSize: 12,
    fontWeight: '800',
  },
  stepTitle: {
    marginTop: 7,
    color: '#102b24',
    fontSize: 16,
    fontWeight: '700',
  },
  stepDescription: {
    marginTop: 4,
    color: '#61736c',
    fontSize: 13,
    lineHeight: 19,
  },
  footer: {
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    borderRadius: 24,
    borderWidth: 1,
  },
  footerTop: {
    paddingBottom: 19,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.16)',
  },
  footerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerLogo: {
    width: 38,
    height: 38,
    borderRadius: 10,
  },
  footerBrandText: {
    color: '#ffffff',
    fontSize: 19,
    fontWeight: '800',
  },
  footerAccent: {
    color: '#20c98b',
  },
  footerDescription: {
    marginTop: 8,
    color: '#c4d7cc',
    fontSize: 13,
  },
  footerLinks: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 17,
  },
  footerLinkButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  footerLink: {
    color: '#f4faf6',
    fontSize: 12,
    fontWeight: '700',
  },
  footerDivider: {
    height: 1,
    marginTop: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  footerCopyright: {
    marginTop: 12,
    color: '#9eb6aa',
    fontSize: 11,
  },
  pressed: {
    opacity: 0.78,
  },
});
