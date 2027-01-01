import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import CalendarDateField from '@/components/CalendarDateField';
import AnimatedPressable from '@/components/AnimatedPressable';
import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import { playHaptic } from '@/constants/haptics';
import {
  createBookingRequest,
  getListingDetails,
  replyToListingReview,
  reportReview,
  reportListing,
  resolveMediaUrl,
  setListingLiked,
  setListingSaved,
  type BookingRequestReceipt,
  type ListingDetails,
} from '@/constants/marketplaceApi';

export default function ListingScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const router = useRouter();
  const { user } = useAuth();
  const [details, setDetails] = useState<ListingDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMedia, setSelectedMedia] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [mapError, setMapError] = useState<string | null>(null);
  const [bookingKind, setBookingKind] = useState<'stay' | 'rental' | 'viewing' | 'venue'>('stay');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [rentalStartDate, setRentalStartDate] = useState('');
  const [rentalPeriod, setRentalPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [rentalPeriods, setRentalPeriods] = useState('1');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [appointmentTime, setAppointmentTime] = useState('');
  const [venueDate, setVenueDate] = useState('');
  const [venueStartTime, setVenueStartTime] = useState('');
  const [venueEndTime, setVenueEndTime] = useState('');
  const [venueEventType, setVenueEventType] = useState('');
  const [venueAddons, setVenueAddons] = useState('');
  const [guestCount, setGuestCount] = useState('1');
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingReceipt, setBookingReceipt] = useState<BookingRequestReceipt | null>(null);
  const [confirmationDismissed, setConfirmationDismissed] = useState(false);
  const [savingListing, setSavingListing] = useState(false);
  const [updatingLike, setUpdatingLike] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [replyingToReview, setReplyingToReview] = useState<number | null>(null);
  const idempotencyKey = useRef<string | null>(null);
  const bookingInFlight = useRef(false);
  const confirmationScale = useRef(new Animated.Value(0)).current;
  const likeScale = useRef(new Animated.Value(1)).current;
  const galleryScale = useSharedValue(1);
  const galleryBaseScale = useSharedValue(1);

  useEffect(() => {
    if (!bookingReceipt) return;
    setConfirmationDismissed(false);
    confirmationScale.setValue(0);
    Animated.spring(confirmationScale, {
      toValue: 1,
      damping: 12,
      stiffness: 180,
      useNativeDriver: true,
    }).start();
    void playHaptic('success');
  }, [bookingReceipt, confirmationScale]);
  const promptSignIn = () => {
    router.push({
      pathname: '/(tabs)/account',
      params: { returnTo: `/listing?id=${encodeURIComponent(String(id || ''))}` },
    });
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setDetails(null);
    setBookingKind('stay');
    setCheckIn('');
    setCheckOut('');
    setRentalStartDate('');
    setRentalPeriod('monthly');
    setRentalPeriods('1');
    setAppointmentDate('');
    setAppointmentTime('');
    setVenueDate('');
    setVenueStartTime('');
    setVenueEndTime('');
    setVenueEventType('');
    setVenueAddons('');
    setGuestCount('1');
    setBookingError(null);
    setBookingReceipt(null);
    setBookingSubmitting(false);
    idempotencyKey.current = null;

    if (!id) {
      setError('Choose a valid property to view.');
      setLoading(false);
      return () => {
        active = false;
      };
    }

    void getListingDetails(id)
      .then((result) => {
        if (active) {
          setDetails(result);
          setRentalPeriod(result.listing.monthlyPrice && result.listing.monthlyPrice > 0 ? 'monthly' : 'yearly');
          setSelectedMedia(result.media.find((item) => item.mediaType !== 'video')?.mediaUrl
            ?? result.listing.coverUrl);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Property details could not be loaded.',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, retryKey, user?.id]);

  const listing = details?.listing;
  const mediaItems = useMemo(
    () => details?.media.filter((item) => item.mediaType !== 'video') ?? [],
    [details?.media],
  );
  const selectedImage = resolveMediaUrl(selectedMedia, 1200);
  const price = listing?.salePrice ?? listing?.nightlyPrice ?? listing?.monthlyPrice ?? listing?.yearlyPrice ?? null;
  const period = listing?.salePrice !== null && listing?.salePrice !== undefined
    ? 'for sale'
    : listing?.nightlyPrice !== null && listing?.nightlyPrice !== undefined
      ? 'night'
      : listing?.monthlyPrice !== null && listing?.monthlyPrice !== undefined
        ? 'month'
        : listing?.yearlyPrice !== null && listing?.yearlyPrice !== undefined
          ? 'year'
          : null;
  const amenities = listing?.amenities?.split(',').map((amenity) => amenity.trim()).filter(Boolean) ?? [];
  const galleryImageStyle = useAnimatedStyle(() => ({
    transform: [{ scale: galleryScale.value }],
  }));
  const stepGallery = useCallback((direction: number) => {
    if (mediaItems.length < 2) return;
    const activeIndex = mediaItems.findIndex((item) => item.mediaUrl === selectedMedia);
    const nextIndex = (Math.max(0, activeIndex) + direction + mediaItems.length) % mediaItems.length;
    setSelectedMedia(mediaItems[nextIndex].mediaUrl);
  }, [mediaItems, selectedMedia]);
  const galleryGesture = useMemo(() => Gesture.Simultaneous(
    Gesture.Pinch()
      .onUpdate((event) => {
        galleryScale.value = Math.max(1, Math.min(4, galleryBaseScale.value * event.scale));
      })
      .onEnd(() => { galleryBaseScale.value = galleryScale.value; }),
    Gesture.Pan().onEnd((event) => {
      if (galleryScale.value > 1.05 || Math.abs(event.translationX) < 70) return;
      runOnJS(stepGallery)(event.translationX < 0 ? 1 : -1);
    }),
  ), [galleryBaseScale, galleryScale, stepGallery]);
  useEffect(() => {
    galleryScale.value = withSpring(1);
    galleryBaseScale.value = 1;
  }, [galleryBaseScale, galleryScale, selectedMedia]);
  const agentName = [listing?.agentFirstName, listing?.agentLastName].filter(Boolean).join(' ');
  const canRequestStay = ['stay', 'both'].includes(listing?.transactionType || '');
  const canRequestRental = ['rent', 'both'].includes(listing?.transactionType || '')
    && ['long_term', 'both'].includes(listing?.rentalMode || '')
    && ((listing?.monthlyPrice ?? 0) > 0 || (listing?.yearlyPrice ?? 0) > 0);
  const isVenue = listing?.propertyType === 'venue';
  const activeBookingKind = isVenue
    ? 'venue'
    : canRequestStay && canRequestRental
      ? bookingKind === 'rental' || bookingKind === 'viewing' ? bookingKind : 'stay'
      : canRequestStay
        ? bookingKind === 'viewing' ? 'viewing' : 'stay'
        : canRequestRental
          ? bookingKind === 'viewing' ? 'viewing' : 'rental'
          : 'viewing';
  const stayQuote = getStayQuote(checkIn, checkOut, listing?.nightlyPrice, listing?.cleaningFee, listing?.minStayNights);
  const rentalRate = rentalPeriod === 'monthly' ? listing?.monthlyPrice : listing?.yearlyPrice;
  const rentalQuote = getRentalQuote(rentalStartDate, rentalPeriod, rentalPeriods, rentalRate);
  const rentalPeriodsNumber = Number(rentalPeriods);
  const guestCountNumber = Number(guestCount);
  const venueCapacity = Math.max(listing?.seatedCapacity ?? 0, listing?.standingCapacity ?? 0);
  const guestCountLimit = Math.min(100, listing?.maxGuests ?? venueCapacity);
  const guestCountValid = /^\d+$/.test(guestCount)
    && Number.isSafeInteger(guestCountNumber)
    && guestCountNumber >= 1
    && guestCountLimit >= 1
    && guestCountNumber <= guestCountLimit;
  const changeBookingField = (update: () => void) => {
    idempotencyKey.current = null;
    setBookingReceipt(null);
    setBookingError(null);
    update();
  };
  const submitBookingRequest = async () => {
    if (!listing) return;
    if (!user) {
      Alert.alert(
        'Sign in to continue',
        'A tenant or professional account is required to send a booking or viewing request. Your property will remain open when you return.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: promptSignIn },
        ],
      );
      return;
    }
    if (!user.roles.some((role) => ['tenant', 'agent', 'property_owner', 'agency', 'developer'].includes(role))) {
      setBookingError('Sign in with a tenant or professional account to send booking and viewing requests.');
      return;
    }
    if (bookingInFlight.current) return;
    bookingInFlight.current = true;
    setBookingSubmitting(true);
    setBookingError(null);
    try {
      const requestKey = idempotencyKey.current
        || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
      idempotencyKey.current = requestKey;
      const receipt = activeBookingKind === 'stay'
        ? await createBookingRequest({
          listingId: listing.id,
          bookingKind: 'stay',
          checkIn,
          checkOut,
          guests: Number(guestCount),
          idempotencyKey: requestKey,
        })
        : activeBookingKind === 'rental'
          ? await createBookingRequest({
            listingId: listing.id,
            bookingKind: 'rental',
            startDate: rentalStartDate,
            rentalPeriod,
            rentalPeriods: rentalPeriodsNumber,
            idempotencyKey: requestKey,
          })
        : activeBookingKind === 'venue'
          ? await createBookingRequest({
            listingId: listing.id,
            bookingKind: 'venue',
            date: venueDate,
            startTime: venueStartTime,
            endTime: venueEndTime,
            guests: Number(guestCount),
            eventType: venueEventType,
            addons: venueAddons.split(',').map((addon) => addon.trim()).filter(Boolean),
            idempotencyKey: requestKey,
          })
          : await createBookingRequest({
          listingId: listing.id,
          bookingKind: 'viewing',
          appointmentAt: createLocalAppointmentIso(appointmentDate, appointmentTime),
          idempotencyKey: requestKey,
        });
      setBookingReceipt(receipt);
      idempotencyKey.current = null;
    } catch (requestError: unknown) {
      void playHaptic('error');
      setBookingError(
        requestError instanceof Error ? requestError.message : 'The request could not be sent. Please try again.',
      );
    } finally {
      bookingInFlight.current = false;
      setBookingSubmitting(false);
    }
  };
  const toggleSavedListing = async () => {
    if (!listing) return;
    if (!user?.roles.includes('tenant')) {
      Alert.alert(
        'Sign in to save properties',
        'A tenant account is required to manage saved properties.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: promptSignIn },
        ],
      );
      return;
    }
    if (savingListing) return;
    const saved = listing.saved !== true;
    setSavingListing(true);
    try {
      await setListingSaved(listing.id, saved);
      setDetails((current) => current
        ? { ...current, listing: { ...current.listing, saved } }
        : current);
    } catch (requestError: unknown) {
      void playHaptic('error');
      Alert.alert(
        'Could not update saved properties',
        requestError instanceof Error ? requestError.message : 'Please try again.',
      );
    } finally {
      setSavingListing(false);
    }
  };

  const toggleLikedListing = async () => {
    if (!listing) return;
    if (!user) {
      Alert.alert('Sign in to like properties', 'A signed-in account is required.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: promptSignIn },
      ]);
      return;
    }
    if (updatingLike) return;
    setUpdatingLike(true);
    try {
      const liked = listing.liked !== true;
      await setListingLiked(listing.id, liked);
      setDetails((current) => current
        ? { ...current, listing: { ...current.listing, liked } }
        : current);
      if (liked) {
        Animated.sequence([
          Animated.spring(likeScale, { toValue: 1.28, damping: 7, stiffness: 260, useNativeDriver: true }),
          Animated.spring(likeScale, { toValue: 1, damping: 8, stiffness: 220, useNativeDriver: true }),
        ]).start();
      }
    } catch (requestError: unknown) {
      void playHaptic('error');
      Alert.alert('Could not update like', requestError instanceof Error ? requestError.message : 'Please try again.');
    } finally {
      setUpdatingLike(false);
    }
  };

  const shareListing = async () => {
    if (!listing) return;
    const webUrl = `https://makazigo.com/properties/${encodeURIComponent(String(listing.id))}`;
    await Share.share({
      title: listing.title,
      message: `${listing.title} — ${webUrl}`,
      url: webUrl,
    });
  };

  const reportListingAction = () => {
    if (!listing) return;
    if (!user) {
      Alert.alert('Sign in to report', 'A signed-in account is required.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: promptSignIn },
      ]);
      return;
    }
    void playHaptic('warning');
    Alert.alert(
      'Report this property?',
      'The Makazi Go safety team will assess the listing.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Report',
          style: 'destructive',
          onPress: () => {
            void reportListing(listing.id, 'Potentially inappropriate listing')
              .then(() => Alert.alert('Report sent', 'Thank you for helping keep Makazi Go safe.'))
              .catch((requestError: unknown) => Alert.alert(
                'Report not sent',
                requestError instanceof Error ? requestError.message : 'Please try again.',
              ));
          },
        },
      ],
    );
  };

  const submitReviewReply = async (reviewId: number) => {
    if (!listing) return;
    const reply = (replyDrafts[reviewId] || '').trim();
    if (!reply || replyingToReview !== null) return;
    setReplyingToReview(reviewId);
    try {
      await replyToListingReview(listing.id, reviewId, reply);
      setDetails((current) => current ? {
        ...current,
        reviews: current.reviews.map((review) => review.id === reviewId
          ? { ...review, hostReply: reply }
          : review),
      } : current);
      setReplyDrafts((current) => ({ ...current, [reviewId]: '' }));
    } catch (requestError: unknown) {
      Alert.alert(
        'Response not published',
        requestError instanceof Error ? requestError.message : 'Please try again.',
      );
    } finally {
      setReplyingToReview(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: 'Property details', headerShown: true, animation: 'slide_from_right' }} />
      <StatusBar style="dark" />
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color="#087f5b" size="large" />
          <Text style={styles.centeredText}>Loading property details…</Text>
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Property unavailable</Text>
          <Text style={styles.errorText}>{error}</Text>
          <View style={styles.errorActions}>
            {id ? (
              <AnimatedPressable
                accessibilityRole="button"
                onPress={() => setRetryKey((key) => key + 1)}
                style={styles.backButton}>
                <Text style={styles.backButtonText}>Try again</Text>
              </AnimatedPressable>
            ) : null}
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Go back</Text>
            </Pressable>
          </View>
        </View>
      ) : listing ? (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {selectedImage ? (
            <View style={[styles.heroImage, styles.heroImageClip]}>
              <GestureDetector gesture={galleryGesture}>
                <Reanimated.Image
                  accessibilityLabel={`${listing.title} property photo`}
                  resizeMode="cover"
                  sharedTransitionTag={`listing-image-${listing.id}`}
                  source={{ uri: selectedImage }}
                  style={[StyleSheet.absoluteFill, galleryImageStyle]}
                />
              </GestureDetector>
            </View>
          ) : (
            <View style={[styles.heroImage, styles.imagePlaceholder]}>
              <Text style={styles.placeholderText}>Makazi Go</Text>
            </View>
          )}
          {mediaItems.length > 1 ? (
            <ScrollView
              horizontal
              contentContainerStyle={styles.thumbnails}
              showsHorizontalScrollIndicator={false}>
              {mediaItems.map((item) => {
                const uri = resolveMediaUrl(item.mediaUrl, 320);
                if (!uri) return null;
                return (
                  <Pressable
                    accessibilityLabel={`Show property photo${item.caption ? `: ${item.caption}` : ''}`}
                    accessibilityRole="button"
                    key={item.id}
                    onPress={() => setSelectedMedia(item.mediaUrl)}
                    style={[
                      styles.thumbnailButton,
                      selectedMedia === item.mediaUrl && styles.thumbnailSelected,
                    ]}>
                    <Image source={{ uri }} style={styles.thumbnail} />
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <View style={styles.details}>
            <Text style={styles.location}>
              {[listing.city, listing.neighborhood, listing.region].filter(Boolean).join(' · ')
                || 'Location not listed'}
            </Text>
            <Text accessibilityRole="header" style={styles.title}>{listing.title}</Text>
            <View style={styles.metaRow}>
              {listing.rating !== null ? (
                <Text style={styles.rating}>
                  ★ {listing.rating.toFixed(1)}
                  {listing.reviewCount ? ` (${listing.reviewCount} reviews)` : ''}
                </Text>
              ) : (
                <Text style={styles.metaText}>New listing</Text>
              )}
              {listing.verifiedAgent ? <Text style={styles.verified}>Identity-checked agent</Text> : null}
            </View>
            <Text style={styles.price}>
              {price !== null && period
                ? `${listing.currency || 'TZS'} ${price.toLocaleString()} / ${period}`
                : 'Contact agent for pricing'}
            </Text>
            <AnimatedPressable
              accessibilityRole="button"
              accessibilityState={{ selected: listing.saved === true, disabled: savingListing }}
              disabled={savingListing}
              onPress={() => void toggleSavedListing()}
              style={[styles.savePropertyButton, savingListing && styles.disabledBookingButton]}>
              <Text style={styles.savePropertyText}>
                {savingListing ? 'Saving…' : listing.saved === true ? 'Remove from saved properties' : 'Save property'}
              </Text>
            </AnimatedPressable>
            <View style={styles.propertyActions}>
              <AnimatedPressable
                accessibilityRole="button"
                accessibilityState={{ selected: listing.liked === true, disabled: updatingLike }}
                disabled={updatingLike}
                onPress={() => void toggleLikedListing()}
                style={styles.propertyActionButton}>
                <Animated.Text style={[
                  styles.propertyActionText,
                  listing.liked === true && styles.likedActionText,
                  { transform: [{ scale: likeScale }] },
                ]}>
                  {updatingLike ? 'Saving…' : listing.liked === true ? '♥ Liked' : '♡ Like'}
                </Animated.Text>
              </AnimatedPressable>
              <AnimatedPressable accessibilityRole="button" onPress={() => void shareListing()} style={styles.propertyActionButton}>
                <Text style={styles.propertyActionText}>Share</Text>
              </AnimatedPressable>
              <AnimatedPressable accessibilityRole="button" onPress={reportListingAction} style={styles.propertyActionButton}>
                <Text style={styles.propertyActionText}>Report</Text>
              </AnimatedPressable>
            </View>

            <View style={styles.factsCard}>
              <Fact label="Property" value={listing.propertyType} />
              <Fact label="Journey" value={listing.transactionType} />
              {listing.plotSize !== null ? <Fact label="Plot size" value={`${listing.plotSize} ${listing.plotSizeUnit || ''}`} /> : null}
              {listing.landUse ? <Fact label="Land use" value={listing.landUse} /> : null}
              {listing.titleStatus ? <Fact label="Advertiser-reported title status" value={listing.titleStatus.replace(/_/g, ' ')} /> : null}
              {listing.floorArea !== null ? <Fact label="Floor area" value={`${listing.floorArea} m²`} /> : null}
              {listing.commercialUse ? <Fact label="Commercial use" value={listing.commercialUse.replace(/_/g, ' ')} /> : null}
              <Fact label="Bedrooms" value={listing.bedrooms} />
              <Fact label="Bathrooms" value={listing.bathrooms} />
              <Fact label="Guests" value={listing.maxGuests} />
              {listing.rentalMode ? <Fact label="Stay" value={listing.rentalMode.replace('_', ' ')} /> : null}
            </View>

            <Section title={isVenue ? 'Request this venue' : canRequestRental ? 'Request a stay, rental, or viewing' : 'Request a stay or viewing'}>
              <Text style={styles.bodyText}>
                Requests go to the responsible agent for review. A booking is not confirmed until the agent accepts it. Rental totals are quotes only; no payment is charged when you submit a request.
              </Text>
              {!isVenue ? (
                <View style={styles.bookingModeRow}>
                  {canRequestStay ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: activeBookingKind === 'stay' }}
                      onPress={() => changeBookingField(() => setBookingKind('stay'))}
                      style={[styles.bookingModeButton, activeBookingKind === 'stay' && styles.bookingModeSelected]}>
                      <Text style={[styles.bookingModeText, activeBookingKind === 'stay' && styles.bookingModeSelectedText]}>Request a stay</Text>
                    </Pressable>
                  ) : null}
                  {canRequestRental ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: activeBookingKind === 'rental' }}
                      onPress={() => changeBookingField(() => setBookingKind('rental'))}
                      style={[styles.bookingModeButton, activeBookingKind === 'rental' && styles.bookingModeSelected]}>
                      <Text style={[styles.bookingModeText, activeBookingKind === 'rental' && styles.bookingModeSelectedText]}>Long-term rental</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: activeBookingKind === 'viewing' }}
                    onPress={() => changeBookingField(() => setBookingKind('viewing'))}
                    style={[styles.bookingModeButton, activeBookingKind === 'viewing' && styles.bookingModeSelected]}>
                    <Text style={[styles.bookingModeText, activeBookingKind === 'viewing' && styles.bookingModeSelectedText]}>Request a viewing</Text>
                  </Pressable>
                </View>
              ) : null}
              {activeBookingKind === 'stay' ? (
                <>
                  <View style={styles.bookingFieldRow}>
                    <View style={styles.bookingField}>
                      <CalendarDateField
                        label="Check-in"
                        value={checkIn}
                        onChange={(value) => changeBookingField(() => {
                          setCheckIn(value);
                          if (checkOut && checkOut <= value) setCheckOut('');
                        })}
                      />
                    </View>
                    <View style={styles.bookingField}>
                      <CalendarDateField
                        label="Check-out"
                        value={checkOut}
                        minimumDate={checkIn ? nextCalendarDate(checkIn) : todayCalendarDate()}
                        onChange={(value) => changeBookingField(() => setCheckOut(value))}
                      />
                    </View>
                  </View>
                  <View style={styles.bookingField}>
                    <Text style={styles.bookingLabel}>Guests (maximum {listing.maxGuests ?? 'not specified'})</Text>
                    <TextInput
                      accessibilityLabel="Number of guests"
                      keyboardType="number-pad"
                      onChangeText={(value) => changeBookingField(() => setGuestCount(value))}
                      style={styles.bookingInput}
                      value={guestCount}
                    />
                  </View>
                  {!guestCountValid ? (
                    <Text style={styles.bookingHint} accessibilityRole="alert">
                      {guestCountLimit > 0
                        ? `Enter between 1 and ${guestCountLimit} guests.`
                        : 'Guest capacity is unavailable for this property. Contact the agent.'}
                    </Text>
                  ) : null}
                  {stayQuote ? (
                    <View style={styles.quoteCard}>
                      <Text style={styles.quoteText}>
                        {stayQuote.nights} {stayQuote.nights === 1 ? 'night' : 'nights'} × {listing.currency || 'TZS'} {Number(listing.nightlyPrice).toLocaleString()}
                      </Text>
                      {stayQuote.cleaningFee > 0 ? (
                        <Text style={styles.quoteText}>
                          Cleaning fee · {listing.currency || 'TZS'} {stayQuote.cleaningFee.toLocaleString()}
                        </Text>
                      ) : null}
                      <Text style={styles.quoteTotal}>
                        Estimated total · {listing.currency || 'TZS'} {stayQuote.total.toLocaleString()}
                      </Text>
                    </View>
                  ) : null}
                  {checkIn && checkOut && !stayQuote ? (
                    <Text style={styles.bookingHint} accessibilityRole="alert">
                      Enter future dates and meet the minimum stay of {listing.minStayNights || 1} night(s).
                    </Text>
                  ) : null}
                </>
              ) : activeBookingKind === 'rental' ? (
                <>
                  <CalendarDateField
                    label="Rental start date"
                    value={rentalStartDate}
                    minimumDate={todayCalendarDate()}
                    onChange={(value) => changeBookingField(() => setRentalStartDate(value))}
                  />
                  <Text style={styles.bookingLabel}>Rate period</Text>
                  <View style={styles.bookingModeRow}>
                    {(['monthly', 'yearly'] as const).map((periodOption) => {
                      const optionPrice = periodOption === 'monthly' ? listing.monthlyPrice : listing.yearlyPrice;
                      if (optionPrice === null || optionPrice <= 0) return null;
                      const selected = rentalPeriod === periodOption;
                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          key={periodOption}
                          onPress={() => changeBookingField(() => setRentalPeriod(periodOption))}
                          style={[styles.bookingModeButton, selected && styles.bookingModeSelected]}>
                          <Text style={[styles.bookingModeText, selected && styles.bookingModeSelectedText]}>
                            {periodOption === 'monthly' ? 'Monthly' : 'Yearly'} · {listing.currency || 'TZS'} {optionPrice.toLocaleString()}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.bookingField}>
                    <Text style={styles.bookingLabel}>
                      Number of {rentalPeriod === 'monthly' ? 'months' : 'years'} (maximum {rentalPeriod === 'monthly' ? 120 : 20})
                    </Text>
                    <TextInput
                      accessibilityLabel={`Number of ${rentalPeriod === 'monthly' ? 'months' : 'years'}`}
                      keyboardType="number-pad"
                      onChangeText={(value) => changeBookingField(() => setRentalPeriods(value))}
                      style={styles.bookingInput}
                      value={rentalPeriods}
                    />
                  </View>
                  {rentalQuote ? (
                    <View style={styles.quoteCard}>
                      <Text style={styles.quoteText}>
                        {rentalQuote.periods} {rentalPeriod === 'monthly' ? 'months' : 'years'} × {listing.currency || 'TZS'} {rentalQuote.rate.toLocaleString()}
                      </Text>
                      <Text style={styles.quoteText}>
                        {rentalStartDate} to {rentalQuote.endDate}
                      </Text>
                      <Text style={styles.quoteTotal}>
                        Estimated quote · {listing.currency || 'TZS'} {rentalQuote.total.toLocaleString()}
                      </Text>
                      <Text style={styles.quoteText}>No payment is taken until you and the agent agree to rental terms.</Text>
                    </View>
                  ) : null}
                  {rentalStartDate && !rentalQuote ? (
                    <Text style={styles.bookingHint} accessibilityRole="alert">
                      Enter a valid start date and a period count between 1 and {rentalPeriod === 'monthly' ? 120 : 20}.
                    </Text>
                  ) : null}
                </>
              ) : activeBookingKind === 'venue' ? (
                <>
                  <CalendarDateField
                    label="Event date"
                    value={venueDate}
                    onChange={(value) => changeBookingField(() => setVenueDate(value))}
                  />
                  <View style={styles.bookingFieldRow}>
                    <View style={styles.bookingField}>
                      <Text style={styles.bookingLabel}>Start time (24-hour)</Text>
                      <TextInput
                        accessibilityLabel="Venue event start time"
                        onChangeText={(value) => changeBookingField(() => setVenueStartTime(value))}
                        placeholder="HH:MM"
                        placeholderTextColor="#718176"
                        style={styles.bookingInput}
                        value={venueStartTime}
                      />
                    </View>
                    <View style={styles.bookingField}>
                      <Text style={styles.bookingLabel}>End time (24-hour)</Text>
                      <TextInput
                        accessibilityLabel="Venue event end time"
                        onChangeText={(value) => changeBookingField(() => setVenueEndTime(value))}
                        placeholder="HH:MM"
                        placeholderTextColor="#718176"
                        style={styles.bookingInput}
                        value={venueEndTime}
                      />
                    </View>
                  </View>
                  <View style={styles.bookingField}>
                    <Text style={styles.bookingLabel}>Attendees (maximum {guestCountLimit || 'not specified'})</Text>
                    <TextInput
                      accessibilityLabel="Number of attendees"
                      keyboardType="number-pad"
                      onChangeText={(value) => changeBookingField(() => setGuestCount(value))}
                      style={styles.bookingInput}
                      value={guestCount}
                    />
                  </View>
                  <TextInput
                    accessibilityLabel="Event type"
                    onChangeText={(value) => changeBookingField(() => setVenueEventType(value))}
                    placeholder="Event type (for example, wedding)"
                    placeholderTextColor="#718176"
                    style={styles.bookingInput}
                    value={venueEventType}
                  />
                  <TextInput
                    accessibilityLabel="Optional venue add-ons"
                    onChangeText={(value) => changeBookingField(() => setVenueAddons(value))}
                    placeholder="Optional add-ons, comma separated"
                    placeholderTextColor="#718176"
                    style={styles.bookingInput}
                    value={venueAddons}
                  />
                  {!guestCountValid ? (
                    <Text style={styles.bookingHint} accessibilityRole="alert">
                      {guestCountLimit > 0
                        ? `Enter between 1 and ${guestCountLimit} attendees.`
                        : 'Venue capacity is unavailable. Contact the agent.'}
                    </Text>
                  ) : null}
                </>
              ) : (
                <View style={styles.bookingFieldRow}>
                  <View style={styles.bookingField}>
                    <CalendarDateField
                      label="Viewing date"
                      value={appointmentDate}
                      onChange={(value) => changeBookingField(() => setAppointmentDate(value))}
                    />
                  </View>
                  <View style={styles.bookingField}>
                    <Text style={styles.bookingLabel}>Local time</Text>
                    <TextInput
                      accessibilityLabel="Viewing time"
                      onChangeText={(value) => changeBookingField(() => setAppointmentTime(value))}
                      placeholder="HH:MM"
                      placeholderTextColor="#718176"
                      style={styles.bookingInput}
                      value={appointmentTime}
                    />
                  </View>
                </View>
              )}
              {bookingError ? <Text style={styles.bookingError} accessibilityRole="alert">{bookingError}</Text> : null}
              {bookingReceipt ? (
                <View
                  accessible
                  accessibilityLiveRegion="polite"
                  style={styles.bookingSuccess}>
                  <Text style={styles.bookingSuccessTitle}>Request sent · {bookingReceipt.bookingCode}</Text>
                  <Text style={styles.bodyText}>
                    {bookingReceipt.bookingKind === 'stay'
                      ? `Estimated total ${listing.currency || 'TZS'} ${bookingReceipt.amount.toLocaleString()}. The agent will review your request.`
                      : bookingReceipt.bookingKind === 'rental'
                        ? `Estimated ${rentalPeriod} rental quote ${listing.currency || 'TZS'} ${bookingReceipt.amount.toLocaleString()} for ${rentalPeriodsNumber} period(s). The agent will review your request; no payment was charged.`
                      : bookingReceipt.bookingKind === 'venue'
                        ? `Estimated venue total ${listing.currency || 'TZS'} ${bookingReceipt.amount.toLocaleString()}. The agent will review your request.`
                        : 'The agent will review your viewing request.'}
                  </Text>
                </View>
              ) : (
                <AnimatedPressable
                  accessibilityRole="button"
                  disabled={bookingSubmitting
                    || (activeBookingKind === 'stay' && (!stayQuote || !guestCountValid))
                    || (activeBookingKind === 'rental' && !rentalQuote)
                    || (activeBookingKind === 'venue' && (
                      !guestCountValid || !venueDate || !venueStartTime || !venueEndTime || !venueEventType.trim()
                    ))}
                  onPress={() => void submitBookingRequest()}
                  style={[styles.submitBookingButton, (bookingSubmitting
                    || (activeBookingKind === 'stay' && (!stayQuote || !guestCountValid))
                    || (activeBookingKind === 'rental' && !rentalQuote)
                    || (activeBookingKind === 'venue' && (
                      !guestCountValid || !venueDate || !venueStartTime || !venueEndTime || !venueEventType.trim()
                    ))) && styles.disabledBookingButton]}>
                  <Text style={styles.submitBookingText}>
                    {bookingSubmitting
                      ? 'Sending request…'
                      : activeBookingKind === 'stay' ? 'Send stay request'
                        : activeBookingKind === 'rental' ? 'Send rental request'
                        : activeBookingKind === 'venue' ? 'Send venue request' : 'Send viewing request'}
                  </Text>
                </AnimatedPressable>
              )}
            </Section>

            <Section title="About this place">
              <Text style={styles.bodyText}>
                {listing.description || 'The agent has not added a description yet.'}
              </Text>
            </Section>

            <Section title="Approximate location">
              {listing.locationLatitude !== null && listing.locationLongitude !== null ? (
                <>
                  <Text style={styles.bodyText}>The map shows an approximate area to protect the exact address.</Text>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => {
                      const { locationLatitude, locationLongitude } = listing;
                      const url = `https://www.openstreetmap.org/?mlat=${locationLatitude}&mlon=${locationLongitude}#map=13/${locationLatitude}/${locationLongitude}`;
                      void Linking.openURL(url).then(() => setMapError(null)).catch(() => {
                        setMapError('The map could not be opened. Please try again later.');
                      });
                    }}
                    style={styles.mapLink}>
                    <Text style={styles.mapLinkText}>View approximate location on OpenStreetMap</Text>
                  </Pressable>
                  {mapError ? <Text style={styles.bodyText} accessibilityRole="alert">{mapError}</Text> : null}
                </>
              ) : (
                <Text style={styles.bodyText}>Approximate map coordinates are not available for this property.</Text>
              )}
            </Section>

            <Section title="Makazi Go property checks">
              <Text style={styles.agentName}>
                {(listing.propertyVerification?.status || 'unverified').replace(/_/g, ' ')}
              </Text>
              {[
                ['Identity', listing.propertyVerification?.identity],
                ['Location', listing.propertyVerification?.location],
                ['Owner/agent authorization', listing.propertyVerification?.ownerOrAgentAuthorization],
                ['Property documents', listing.propertyVerification?.documents],
              ].map(([label, status]) => (
                <Text key={label} style={styles.bodyText}>
                  {label}: {(status || 'not reviewed').replace(/_/g, ' ')}
                </Text>
              ))}
              <Text style={styles.bodyText}>
                These platform checks are not a legal title guarantee. Title details are advertiser-reported.
              </Text>
            </Section>

            {amenities.length ? (
              <Section title="Amenities">
                <View style={styles.amenityList}>
                  {amenities.map((amenity) => (
                    <View key={amenity} style={styles.amenityPill}>
                      <Text style={styles.amenityText}>{amenity}</Text>
                    </View>
                  ))}
                </View>
              </Section>
            ) : null}

            <Section title="Listed by">
              <Text style={styles.agentName}>{agentName || listing.agencyName || 'Makazi Go agent'}</Text>
              {listing.agencyName && agentName ? (
                <Text style={styles.bodyText}>{listing.agencyName}</Text>
              ) : null}
              {listing.responseHours !== null ? (
                <Text style={styles.bodyText}>
                  Average response time: {listing.responseHours.toFixed(1)} hours
                </Text>
              ) : null}
              {listing.agentId ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push({ pathname: '/agent-profile', params: { id: String(listing.agentId) } })}
                  style={styles.mapLink}>
                  <Text style={styles.mapLinkText}>View agent reputation and reviews</Text>
                </Pressable>
              ) : null}
            </Section>

            <Section title="Guest reviews">
              {details?.reviews.length ? details.reviews.map((review, index) => (
                <View key={`${review.createdAt || 'review'}-${index}`} style={styles.review}>
                  <View style={styles.reviewHeader}>
                    <Text style={styles.reviewer}>
                      {[review.firstName, review.lastName].filter(Boolean).join(' ') || 'Makazi Go guest'}
                    </Text>
                    <Text style={styles.rating}>★ {review.rating.toFixed(1)}</Text>
                  </View>
                  {review.verifiedInteraction ? <Text style={styles.verified}>Verified completed stay</Text> : null}
                  {review.comment ? <Text style={styles.bodyText}>{review.comment}</Text> : null}
                  {review.hostReply ? (
                    <View style={styles.reviewReply}>
                      <Text style={styles.reviewer}>Host response</Text>
                      <Text style={styles.bodyText}>{review.hostReply}</Text>
                    </View>
                  ) : null}
                  {listing.canRespondToReviews && !review.hostReply ? (
                    <View style={styles.replyForm}>
                      <TextInput
                        accessibilityLabel="Response to property review"
                        maxLength={2000}
                        multiline
                        onChangeText={(value) => setReplyDrafts((current) => ({ ...current, [review.id]: value }))}
                        placeholder="Write a respectful response"
                        placeholderTextColor="#68796f"
                        style={styles.replyInput}
                        value={replyDrafts[review.id] || ''}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={replyingToReview !== null}
                        onPress={() => void submitReviewReply(review.id)}
                        style={[styles.reportButton, replyingToReview !== null && styles.disabled]}>
                        <Text style={styles.reportText}>
                          {replyingToReview === review.id ? 'Publishing…' : 'Publish response'}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {user ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        Alert.alert('Report this review?', 'Our team will assess the review.', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Report',
                            style: 'destructive',
                            onPress: () => {
                              void reportReview(review.id).then(
                                () => Alert.alert('Report sent', 'Thank you for helping keep reviews trustworthy.'),
                                (requestError: unknown) => Alert.alert(
                                  'Report not sent',
                                  requestError instanceof Error ? requestError.message : 'Please try again later.',
                                ),
                              );
                            },
                          },
                        ]);
                      }}
                      style={styles.reportButton}>
                      <Text style={styles.reportText}>Report review</Text>
                    </Pressable>
                  ) : null}
                </View>
              )) : (
                <Text style={styles.bodyText}>No published reviews yet.</Text>
              )}
            </Section>

            {details?.similar.length ? (
              <Section title="Similar places">
                {details.similar.map((similar) => (
                  <Pressable
                    accessibilityRole="button"
                    key={similar.id}
                    onPress={() => router.push({ pathname: '/listing', params: { id: String(similar.id) } })}
                    style={styles.similarItem}>
                    <Text style={styles.similarTitle}>{similar.title}</Text>
                    <Text style={styles.bodyText}>
                      {[similar.city, similar.currency].filter(Boolean).join(' · ')}
                    </Text>
                  </Pressable>
                ))}
              </Section>
            ) : null}
          </View>
        </ScrollView>
      ) : null}
      <Modal
        animationType="fade"
        onRequestClose={() => setConfirmationDismissed(true)}
        transparent
        visible={Boolean(bookingReceipt && !confirmationDismissed)}>
        {bookingReceipt ? (
          <View style={styles.confirmationOverlay}>
            <Animated.View style={[styles.confirmationCard, { transform: [{ scale: confirmationScale }] }]}>
              <View accessibilityLabel="Request submitted" accessible style={styles.confirmationCheck}>
                <Text style={styles.confirmationCheckText}>✓</Text>
              </View>
              <Text accessibilityRole="header" style={styles.confirmationTitle}>Request submitted</Text>
              <Text style={styles.confirmationCode}>Confirmation · {bookingReceipt.bookingCode}</Text>
              <Text style={styles.bodyText}>
                {bookingReceipt.bookingKind === 'viewing'
                  ? 'Your viewing request was sent to the property host.'
                  : `Your ${bookingReceipt.bookingKind} request was sent to the property host. No payment has been charged.`}
              </Text>
              {bookingReceipt.amount > 0 ? (
                <Text style={styles.confirmationAmount}>
                  Estimated total · {listing?.currency || 'TZS'} {bookingReceipt.amount.toLocaleString()}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmationDismissed(true)}
                style={styles.confirmationButton}>
                <Text style={styles.confirmationButtonText}>Continue</Text>
              </Pressable>
            </Animated.View>
          </View>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}

function getStayQuote(
  checkIn: string,
  checkOut: string,
  nightlyPrice: number | null | undefined,
  cleaningFee: number | null | undefined,
  minimumNights: number | null | undefined,
): { nights: number; cleaningFee: number; total: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut)
    || nightlyPrice === null || nightlyPrice === undefined || !Number.isFinite(nightlyPrice) || nightlyPrice <= 0) {
    return null;
  }
  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())
    || start.toISOString().slice(0, 10) !== checkIn || end.toISOString().slice(0, 10) !== checkOut
    || checkIn < new Date().toISOString().slice(0, 10)) return null;
  const nights = (end.getTime() - start.getTime()) / 86_400_000;
  const fee = cleaningFee ?? 0;
  if (!Number.isInteger(nights) || nights < Math.max(1, minimumNights ?? 1)
    || !Number.isFinite(fee) || fee < 0) return null;
  return { nights, cleaningFee: fee, total: nightlyPrice * nights + fee };
}

function getRentalQuote(
  startDate: string,
  period: 'monthly' | 'yearly',
  periodCount: string,
  rate: number | null | undefined,
): { periods: number; rate: number; total: number; endDate: string } | null {
  const count = Number(periodCount);
  const maximumPeriods = period === 'monthly' ? 120 : 20;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)
    || !Number.isSafeInteger(count)
    || count < 1
    || count > maximumPeriods
    || rate === null
    || rate === undefined
    || !Number.isFinite(rate)
    || rate <= 0) return null;

  const start = new Date(`${startDate}T00:00:00Z`);
  if (!Number.isFinite(start.getTime())
    || start.toISOString().slice(0, 10) !== startDate
    || startDate < todayCalendarDate()) return null;
  const monthIndex = start.getUTCFullYear() * 12 + start.getUTCMonth()
    + count * (period === 'monthly' ? 1 : 12);
  const endYear = Math.floor(monthIndex / 12);
  const endMonth = monthIndex % 12;
  const endDay = Math.min(start.getUTCDate(), new Date(Date.UTC(endYear, endMonth + 1, 0)).getUTCDate());
  const endDate = new Date(Date.UTC(endYear, endMonth, endDay)).toISOString().slice(0, 10);
  const total = rate * count;
  return Number.isFinite(total) && total > 0
    ? { periods: count, rate, total, endDate }
    : null;
}

function createLocalAppointmentIso(dateValue: string, timeValue: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || !/^\d{2}:\d{2}$/.test(timeValue)) {
    throw new Error('Choose a valid viewing date and time.');
  }
  const [year, month, day] = dateValue.split('-').map(Number);
  const [hour, minute] = timeValue.split(':').map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day
    || date.getHours() !== hour || date.getMinutes() !== minute || date <= new Date()) {
    throw new Error('Viewing requests must be scheduled for a future local date and time.');
  }
  return date.toISOString();
}

function todayCalendarDate(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function nextCalendarDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string | number | null }) {
  if (value === null || value === '') return null;
  return (
    <View style={styles.fact}>
      <Text style={styles.factValue}>{String(value)}</Text>
      <Text style={styles.factLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f5f7f5',
  },
  content: {
    paddingTop: 64,
    paddingBottom: 120,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  centeredText: {
    marginTop: 12,
    color: '#53665b',
    fontSize: 14,
  },
  errorTitle: {
    color: '#173222',
    fontSize: 21,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorText: {
    marginTop: 9,
    color: '#53665b',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 18,
  },
  backButton: {
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#087f5b',
  },
  backButtonText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  secondaryButton: {
    paddingVertical: 11,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  secondaryButtonText: {
    color: '#173222',
    fontWeight: '700',
  },
  bookingModeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  bookingModeButton: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: '#cbd9ce',
    borderRadius: 10,
    backgroundColor: '#ffffff',
  },
  bookingModeSelected: {
    borderColor: '#087f5b',
    backgroundColor: '#e5f2eb',
  },
  bookingModeText: {
    color: '#345044',
    fontSize: 13,
    fontWeight: '700',
  },
  bookingModeSelectedText: {
    color: '#075d43',
  },
  bookingFieldRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  bookingField: {
    flex: 1,
    minWidth: 0,
    marginTop: 12,
  },
  bookingLabel: {
    marginBottom: 6,
    color: '#345044',
    fontSize: 12,
    fontWeight: '700',
  },
  bookingInput: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#cbd9ce',
    borderRadius: 9,
    color: '#173222',
    backgroundColor: '#ffffff',
    fontSize: 15,
  },
  quoteCard: {
    gap: 5,
    marginTop: 12,
    padding: 13,
    borderRadius: 10,
    backgroundColor: '#eef5ef',
  },
  quoteText: {
    color: '#53665b',
    fontSize: 13,
  },
  quoteTotal: {
    marginTop: 3,
    color: '#173222',
    fontSize: 15,
    fontWeight: '800',
  },
  bookingHint: {
    marginTop: 10,
    color: '#8a4c13',
    fontSize: 13,
    lineHeight: 19,
  },
  bookingError: {
    marginTop: 10,
    color: '#9b2727',
    fontSize: 13,
    lineHeight: 19,
  },
  bookingSuccess: {
    gap: 5,
    marginTop: 14,
    padding: 13,
    borderRadius: 10,
    backgroundColor: '#e5f2eb',
  },
  bookingSuccessTitle: {
    color: '#075d43',
    fontSize: 15,
    fontWeight: '800',
  },
  confirmationOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    backgroundColor: 'rgba(5, 28, 20, 0.42)',
  },
  confirmationCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.78)',
    backgroundColor: 'rgba(250,255,252,0.91)',
    shadowColor: '#001c12',
    shadowOpacity: 0.2,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 14,
  },
  confirmationCheck: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 32,
    backgroundColor: '#d9f3e5',
  },
  confirmationCheckText: {
    color: '#087f5b',
    fontSize: 38,
    fontWeight: '800',
  },
  confirmationTitle: {
    marginTop: 16,
    color: '#173222',
    fontSize: 23,
    fontWeight: '800',
  },
  confirmationCode: {
    marginTop: 5,
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  confirmationAmount: {
    marginTop: 10,
    color: '#173222',
    fontSize: 14,
    fontWeight: '800',
  },
  confirmationButton: {
    minHeight: 46,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    borderRadius: 14,
    backgroundColor: '#087f5b',
  },
  confirmationButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  submitBookingButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#087f5b',
  },
  disabledBookingButton: {
    opacity: 0.5,
  },
  submitBookingText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  heroImage: {
    width: '100%',
    height: 300,
    backgroundColor: '#e8f3ec',
  },
  heroImageClip: {
    overflow: 'hidden',
  },
  imagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderText: {
    color: '#087f5b',
    fontSize: 20,
    fontWeight: '800',
  },
  thumbnails: {
    gap: 9,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  thumbnailButton: {
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 11,
  },
  thumbnailSelected: {
    borderColor: '#087f5b',
  },
  thumbnail: {
    width: 76,
    height: 60,
    backgroundColor: '#e8f3ec',
  },
  details: {
    paddingHorizontal: 20,
  },
  location: {
    marginTop: 20,
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  title: {
    marginTop: 7,
    color: '#173222',
    fontSize: 29,
    lineHeight: 35,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
  },
  rating: {
    color: '#6a5010',
    fontSize: 13,
    fontWeight: '700',
  },
  verified: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '700',
  },
  metaText: {
    color: '#52655a',
    fontSize: 13,
  },
  price: {
    marginTop: 18,
    color: '#173222',
    fontSize: 20,
    fontWeight: '800',
  },
  savePropertyButton: {
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginTop: 13,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: '#b8d7c2',
    borderRadius: 11,
    backgroundColor: '#f4faf6',
  },
  savePropertyText: {
    color: '#176b48',
    fontSize: 14,
    fontWeight: '700',
  },
  propertyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  propertyActionButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#b8d7c2',
    borderRadius: 12,
    backgroundColor: '#eef7f2',
  },
  propertyActionText: {
    color: '#176b48',
    fontSize: 13,
    fontWeight: '700',
  },
  likedActionText: { color: '#c52b55' },
  factsCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 20,
    padding: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#dce8df',
    backgroundColor: '#ffffff',
  },
  fact: {
    minWidth: '28%',
    paddingVertical: 5,
  },
  factValue: {
    color: '#173222',
    fontSize: 15,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  factLabel: {
    marginTop: 3,
    color: '#52655a',
    fontSize: 11,
  },
  section: {
    marginTop: 26,
  },
  sectionTitle: {
    marginBottom: 10,
    color: '#173222',
    fontSize: 19,
    fontWeight: '800',
  },
  bodyText: {
    color: '#53665b',
    fontSize: 14,
    lineHeight: 22,
  },
  mapLink: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#e5f2eb',
  },
  mapLinkText: {
    color: '#087f5b',
    fontSize: 14,
    fontWeight: '700',
  },
  amenityList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenityPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#e8f3ec',
  },
  amenityText: {
    color: '#087f5b',
    fontSize: 13,
    fontWeight: '600',
  },
  agentName: {
    color: '#173222',
    fontSize: 15,
    fontWeight: '700',
  },
  review: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dce8df',
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  reviewer: {
    color: '#173222',
    fontSize: 14,
    fontWeight: '700',
  },
  reviewReply: {
    marginTop: 8,
    padding: 10,
    borderRadius: 9,
    backgroundColor: '#eef5ef',
    gap: 4,
  },
  replyForm: { marginTop: 8, gap: 6 },
  replyInput: {
    minHeight: 72,
    padding: 10,
    borderWidth: 1,
    borderColor: '#dce8df',
    borderRadius: 9,
    color: '#173222',
    textAlignVertical: 'top',
  },
  disabled: { opacity: 0.6 },
  reportButton: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 5,
  },
  reportText: {
    color: '#785050',
    fontSize: 13,
    fontWeight: '700',
  },
  similarItem: {
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dce8df',
  },
  similarTitle: {
    color: '#173222',
    fontSize: 15,
    fontWeight: '700',
  },
});
