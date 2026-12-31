import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text, View } from '@/components/Themed';
import { useAuth } from '@/components/AuthProvider';
import LocationPinPicker from '@/components/LocationPinPicker';
import {
  createAgentListing,
  getAgentListings,
  updateAgentListing,
  uploadAgentListingMedia,
  type AgentListingInput,
} from '@/constants/marketplaceApi';
import { isListingCategory, listingCategories, type ListingCategory } from '@/constants/listingCategories';

type UploadAsset = { uri: string; name: string; mimeType: string };
type ListingForm = AgentListingInput;

const initialForm: ListingForm = {
  businessId: '',
  propertyGroupId: '',
  title: '',
  description: '',
  propertyType: 'house',
  structureType: 'house',
  privacyType: 'entire_place',
  bookingMode: 'request',
  transactionType: 'stay',
  rentalMode: 'short_term',
  city: '',
  addressLine1: '',
  latitude: '',
  longitude: '',
  region: '',
  district: '',
  neighborhood: '',
  salePrice: '',
  nightlyPrice: '',
  monthlyPrice: '',
  yearlyPrice: '',
  bedrooms: '1',
  beds: '1',
  bathrooms: '1',
  maxGuests: '1',
  propertySize: '',
  furnished: '',
  plotSize: '',
  plotSizeUnit: '',
  landUse: '',
  titleStatus: '',
  floorArea: '',
  commercialUse: '',
  categoryDetails: {},
  amenities: [],
  advertisingAuthorization: '',
  authorizationNotes: '',
  authorizationAttested: false,
  documentType: 'business_license',
};

const categoryChoices = listingCategories.map(({ value, label }) => [value, label] as const);
const allowedTransactionOptions: Record<ListingCategory, readonly (readonly [ListingForm['transactionType'], string])[]> = {
  land: [['sale', 'Buy']],
  commercial: [['sale', 'Buy']],
  house: [['sale', 'Buy'], ['stay', 'Short stay']],
  apartment: [['rent', 'Long stay'], ['stay', 'Short stay']],
  room: [['rent', 'Long stay'], ['stay', 'Short stay'], ['both', 'Short and long stay']],
  hotel: [['rent', 'Long stay'], ['stay', 'Short stay'], ['both', 'Short and long stay']],
  venue: [['stay', 'Date and time booking']],
};

function formForCategory(category: ListingCategory | null): ListingForm {
  const propertyType = category ?? 'house';
  const landOrCommercial = propertyType === 'land' || propertyType === 'commercial';
  const transactionType = landOrCommercial ? 'sale' : 'stay';

  return {
    ...initialForm,
    propertyType,
    structureType: propertyType === 'land' ? 'land_plot' : propertyType,
    transactionType,
    rentalMode: landOrCommercial ? 'long_term' : 'short_term',
    plotSizeUnit: propertyType === 'land' ? 'sqm' : '',
    bedrooms: propertyType === 'venue' ? '0' : initialForm.bedrooms,
    beds: propertyType === 'venue' ? '0' : initialForm.beds,
    maxGuests: propertyType === 'venue' ? '100' : initialForm.maxGuests,
    categoryDetails: {},
    amenities: [],
  };
}

function assetFile(asset: UploadAsset): Blob {
  return new File(asset.uri);
}

function getUploadAsset(asset: ImagePicker.ImagePickerAsset): UploadAsset {
  const uriParts = asset.uri.split('/');
  const extension = asset.mimeType?.split('/')[1] || 'jpg';
  return {
    uri: asset.uri,
    name: asset.fileName || uriParts[uriParts.length - 1] || `upload.${extension}`,
    mimeType: asset.mimeType || `image/${extension}`,
  };
}

function withTransaction(
  form: ListingForm,
  transactionType: ListingForm['transactionType'],
): ListingForm {
  return {
    ...form,
    transactionType,
    rentalMode: transactionType === 'sale' || transactionType === 'rent'
      ? 'long_term'
      : transactionType === 'both' ? 'both' : 'short_term',
    salePrice: transactionType === 'sale' ? form.salePrice : '',
    nightlyPrice: ['stay', 'both'].includes(transactionType) ? form.nightlyPrice : '',
    monthlyPrice: ['rent', 'both'].includes(transactionType) ? form.monthlyPrice : '',
    yearlyPrice: ['rent', 'both'].includes(transactionType) ? form.yearlyPrice : '',
  };
}

export default function AgentListingScreen() {
  const params = useLocalSearchParams<{ id?: string | string[]; category?: string | string[]; businessId?: string | string[]; propertyGroupId?: string | string[] }>();
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id;
  const rawCategory = Array.isArray(params.category) ? params.category[0] : params.category;
  const rawBusinessId = Array.isArray(params.businessId) ? params.businessId[0] : params.businessId;
  const rawPropertyGroupId = Array.isArray(params.propertyGroupId) ? params.propertyGroupId[0] : params.propertyGroupId;
  const requestedCategory = isListingCategory(rawCategory) ? rawCategory : null;
  const listingId = rawId && /^[1-9]\d*$/.test(rawId) ? Number(rawId) : null;
  const requestedBusinessId = rawBusinessId && /^[1-9]\d*$/.test(rawBusinessId) ? rawBusinessId : '';
  const requestedPropertyGroupId = rawPropertyGroupId && /^[1-9]\d*$/.test(rawPropertyGroupId) ? rawPropertyGroupId : '';
  const router = useRouter();
  const { user, loading: authLoading, error: authError } = useAuth();
  const [form, setForm] = useState<ListingForm>(() => formForCategory(requestedCategory));
  const [document, setDocument] = useState<UploadAsset | null>(null);
  const [media, setMedia] = useState<UploadAsset[]>([]);
  const [mediaCaptions, setMediaCaptions] = useState<string[]>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [loading, setLoading] = useState(Boolean(rawId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = listingId !== null;
  const steps = ['Property type', 'Description and location', 'Price and details', 'Advertising authority', isEditing ? 'Add photos' : 'Documents and photos', 'Review'];
  const hasHostRole = user?.roles.some((role) => (
    ['agent', 'property_owner', 'agency', 'developer'].includes(role)
  )) === true;
  const canManageListings = Boolean(
    user && hasHostRole && (!user.isSubAgent || user.permissions.includes('listings.manage')),
  );
  const canCreateListings = Boolean(
    user && hasHostRole && (!user.isSubAgent || user.permissions.includes('listings.create')),
  );
  const canUseForm = isEditing ? canManageListings : canCreateListings;
  const allowedTransactions: readonly (readonly [ListingForm['transactionType'], string])[] = useMemo(
    () => isListingCategory(form.propertyType)
      ? allowedTransactionOptions[form.propertyType]
      : allowedTransactionOptions.house,
    [form.propertyType],
  );

  useEffect(() => {
    if (!listingId) setForm({
      ...formForCategory(requestedCategory),
      businessId: requestedBusinessId,
      propertyGroupId: requestedPropertyGroupId,
    });
  }, [listingId, requestedBusinessId, requestedCategory, requestedPropertyGroupId]);

  useEffect(() => {
    if (!rawId) return;
    if (!listingId) {
      setError('This property link is invalid.');
      setLoading(false);
      return;
    }
    let active = true;
    void getAgentListings()
      .then((listings) => {
        const listing = listings.find((item) => item.id === listingId);
        if (!listing) throw new Error('You do not have access to edit this property.');
        if (active) {
          const propertyType = isListingCategory(listing.propertyType) ? listing.propertyType : 'house';
          const requestedTransaction = ['sale', 'rent', 'stay', 'both'].includes(listing.transactionType || '')
            ? listing.transactionType as ListingForm['transactionType']
            : null;
          const availableTransactions = allowedTransactionOptions[propertyType].map(([value]) => value);
          const transaction = requestedTransaction && availableTransactions.includes(requestedTransaction)
            ? requestedTransaction
            : availableTransactions[0];
          const loadedForm: ListingForm = {
            ...initialForm,
            title: listing.title,
            description: listing.description || '',
            propertyType,
            structureType: listing.structureType || propertyType,
            privacyType: listing.privacyType || 'entire_place',
            bookingMode: listing.bookingMode === 'instant' ? 'instant' : 'request',
            categoryDetails: listing.categoryDetails || {},
            city: listing.city || '',
            addressLine1: listing.addressLine1 || '',
            latitude: listing.latitude?.toString() || '',
            longitude: listing.longitude?.toString() || '',
            region: listing.region || '',
            district: listing.district || '',
            neighborhood: listing.neighborhood || '',
            salePrice: listing.salePrice?.toString() || '',
            nightlyPrice: listing.nightlyPrice?.toString() || '',
            monthlyPrice: listing.monthlyPrice?.toString() || '',
            yearlyPrice: listing.yearlyPrice?.toString() || '',
            bedrooms: listing.bedrooms?.toString() || '0',
            beds: listing.beds?.toString() || '0',
            bathrooms: listing.bathrooms?.toString() || '1',
            maxGuests: listing.maxGuests?.toString() || '1',
            propertySize: listing.propertySize?.toString() || '',
            furnished: listing.furnished || '',
            plotSize: listing.plotSize?.toString() || '',
            plotSizeUnit: listing.plotSizeUnit || (listing.propertyType === 'land' ? 'sqm' : ''),
            landUse: listing.landUse || '',
            titleStatus: listing.titleStatus || '',
            floorArea: listing.floorArea?.toString() || '',
            commercialUse: listing.commercialUse || '',
          };
          setForm(withTransaction(loadedForm, transaction));
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Property details could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [listingId, rawId]);

  const setField = <K extends keyof ListingForm>(key: K, value: ListingForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };
  const setCategoryDetail = (key: string, value: string) => {
    setForm((current) => ({
      ...current,
      categoryDetails: { ...current.categoryDetails, [key]: value },
    }));
    setError(null);
  };
  const selectCategory = (nextType: ListingCategory) => {
    setForm((current) => {
      const nextTransactions = allowedTransactionOptions[nextType].map(([value]) => value);
      const nextTransaction = nextTransactions.includes(current.transactionType)
        ? current.transactionType
        : nextTransactions[0];
      const next = {
        ...current,
        propertyType: nextType,
        structureType: nextType === 'land' ? 'land_plot' : nextType,
        bookingMode: ['stay', 'both'].includes(nextTransaction) ? current.bookingMode : 'request',
        categoryDetails: {},
        plotSize: '',
        plotSizeUnit: nextType === 'land' ? 'sqm' : '',
        landUse: '',
        titleStatus: '',
        floorArea: '',
        commercialUse: '',
        propertySize: ['land', 'commercial', 'venue'].includes(nextType) ? '' : current.propertySize,
        furnished: ['land', 'commercial', 'venue'].includes(nextType) ? '' : current.furnished,
        bedrooms: nextType === 'venue' ? '0' : current.propertyType === 'venue' ? '1' : current.bedrooms,
        beds: nextType === 'venue' ? '0' : current.propertyType === 'venue' ? '1' : current.beds,
        maxGuests: nextType === 'venue'
          ? current.propertyType === 'venue' ? current.maxGuests : '100'
          : current.propertyType === 'venue' ? '1' : current.maxGuests,
      };
      return nextTransaction === current.transactionType
        ? next
        : withTransaction(next, nextTransaction);
    });
    setError(null);
  };

  const chooseDocument = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.9,
      });
      if (!result.canceled && result.assets[0]) setDocument(getUploadAsset(result.assets[0]));
    } catch (pickerError: unknown) {
      setError(pickerError instanceof Error ? pickerError.message : 'The document photo picker could not be opened.');
    }
  };

  const chooseMedia = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: isEditing ? ['images'] : ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 0.85,
      });
      if (!result.canceled) {
        const selected = result.assets.slice(0, 10).map(getUploadAsset);
        const previousCaptions = new Map(media.map((item, index) => [item.uri, mediaCaptions[index] || '']));
        setMedia(selected);
        setMediaCaptions(selected.map((item) => previousCaptions.get(item.uri) || ''));
      }
    } catch (pickerError: unknown) {
      setError(pickerError instanceof Error ? pickerError.message : 'The property media picker could not be opened.');
    }
  };

  const submit = async () => {
    setError(null);
    if (!form.title.trim() || !form.description.trim() || !form.city.trim() || !form.addressLine1.trim()) {
      setError('Title, description, city, and street address are required.');
      return;
    }
    if (!isEditing && (!document || media.length < 5)) {
      setError('A registration document photo and at least five property photos or videos are required.');
      return;
    }
    if (form.transactionType === 'sale' && Number(form.salePrice) <= 0) {
      setError('Enter a sale price greater than zero.');
      return;
    }
    if (form.transactionType === 'stay' && Number(form.nightlyPrice) <= 0) {
      setError('Enter a nightly price greater than zero.');
      return;
    }
    if (form.transactionType === 'rent'
      && !(['monthlyPrice', 'yearlyPrice'] as const).some((key) => Number(form[key]) > 0)) {
      setError('Enter a monthly or yearly rent price greater than zero.');
      return;
    }
    if (form.transactionType === 'both'
      && (Number(form.nightlyPrice) <= 0
        || !(['monthlyPrice', 'yearlyPrice'] as const).some((key) => Number(form[key]) > 0))) {
      setError('Combined listings need a nightly price and a monthly or yearly rent price.');
      return;
    }
    if (form.advertisingAuthorization && !form.authorizationAttested) {
      setError('Confirm that you own or are authorized to advertise this property.');
      return;
    }
    if (Boolean(form.latitude.trim()) !== Boolean(form.longitude.trim())) {
      setError('Enter both coordinates for the optional map pin, or remove both.');
      return;
    }
    if (form.latitude.trim() && form.longitude.trim()) {
      const latitude = Number(form.latitude);
      const longitude = Number(form.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        setError('Enter valid latitude and longitude coordinates.');
        return;
      }
    }
    if (form.propertyType === 'venue') {
      const details = form.categoryDetails;
      const capacity = Number(details.seatedCapacity || 0) + Number(details.standingCapacity || 0);
      const basePrice = Number(details.basePrice || 0);
      if (!String(details.venueType || '').trim() || capacity <= 0 || !Number.isFinite(capacity)) {
        setError('Enter the venue type and at least one seating or standing capacity.');
        return;
      }
      if (!Number.isFinite(basePrice) || basePrice <= 0 || !['hourly', 'daily'].includes(String(details.pricingModel || 'hourly'))) {
        setError('Enter a positive venue base price and choose an hourly or daily pricing model.');
        return;
      }
      if (!/^\d+$/.test(form.maxGuests) || Number(form.maxGuests) < 1 || Number(form.maxGuests) > 100) {
        setError('Set a maximum attendee count between 1 and 100.');
        return;
      }
      if (details.openingHours) {
        try {
          const hours: unknown = JSON.parse(String(details.openingHours));
          if (!hours || typeof hours !== 'object' || Array.isArray(hours)) throw new Error();
        } catch {
          setError('Opening hours must be valid JSON with weekday keys.');
          return;
        }
      }
      for (const key of ['seatedCapacity', 'standingCapacity', 'venueRoomCount', 'minimumHours', 'bufferHours']) {
        const value = details[key];
        if (value !== undefined && String(value).trim() !== '') {
          const number = Number(value);
          if (!Number.isFinite(number) || number < 0 || (key !== 'bufferHours' && number === 0)) {
            setError(`Enter a valid ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}.`);
            return;
          }
        }
      }
    }
    setSaving(true);
    try {
      if (isEditing && listingId) {
        const status = await updateAgentListing(listingId, form);
        if (media.length) await uploadAgentListingMedia(listingId, media.map((item) => ({
          file: assetFile(item),
          filename: item.name,
        })));
        Alert.alert('Property updated', `Your changes were saved. Current status: ${status.replace(/_/g, ' ')}.`);
      } else if (document) {
        const result = await createAgentListing(
          form,
          assetFile(document),
          document.name,
          media.map((item, index) => ({
            file: assetFile(item),
            filename: item.name,
            caption: mediaCaptions[index],
          })),
        );
        Alert.alert(
          result.directPublished ? 'Property published' : 'Submitted for review',
          result.directPublished
            ? 'Your property is live. Ownership-document verification remains pending.'
            : 'Your property and supporting media were submitted to the moderation queue.',
        );
      }
      router.replace('/(tabs)/agent');
    } catch (requestError: unknown) {
      setError(requestError instanceof Error ? requestError.message : 'The property could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const transactionChange = (transactionType: ListingForm['transactionType']) => {
    setForm((current) => withTransaction(current, transactionType));
  };

  const validateStep = (step: number): string => {
    if (step === 0) {
      if (!form.propertyType || !form.transactionType) return 'Choose a property type and offer.';
      if (!allowedTransactions.some(([value]) => value === form.transactionType)) {
        return 'Choose an offer available for this property type.';
      }
    }
    if (step === 1 && (!form.title.trim() || !form.description.trim()
      || !form.city.trim() || !form.addressLine1.trim())) {
      return 'Add a title, description, city, and street address.';
    }
    if (step === 2) {
      if (form.transactionType === 'sale' && Number(form.salePrice) <= 0) return 'Enter a sale price greater than zero.';
      if (form.transactionType === 'stay' && Number(form.nightlyPrice) <= 0) return 'Enter a nightly price greater than zero.';
      if (form.transactionType === 'rent'
        && !(['monthlyPrice', 'yearlyPrice'] as const).some((key) => Number(form[key]) > 0)) {
        return 'Enter a monthly or yearly rent price greater than zero.';
      }
      if (form.transactionType === 'both'
        && (Number(form.nightlyPrice) <= 0
          || !(['monthlyPrice', 'yearlyPrice'] as const).some((key) => Number(form[key]) > 0))) {
        return 'Combined listings need a nightly price and a monthly or yearly rent price.';
      }
      if (form.propertyType === 'land' && (!Number(form.plotSize) || !form.landUse.trim() || !form.titleStatus)) {
        return 'Add plot size, land use, and reported title information.';
      }
      if (form.propertyType === 'commercial' && (!Number(form.floorArea) || !form.commercialUse)) {
        return 'Add floor area and the intended commercial use.';
      }
      if (form.propertyType === 'venue') {
        const capacity = Math.max(Number(form.categoryDetails.seatedCapacity || 0), Number(form.categoryDetails.standingCapacity || 0));
        if (!String(form.categoryDetails.venueType || '').trim() || capacity < 1
          || Number(form.maxGuests) < capacity || Number(form.categoryDetails.basePrice) <= 0) {
          return 'Add a venue type, capacity, maximum attendees, and base venue price.';
        }
      }
    }
    if (step === 3 && (!form.advertisingAuthorization || !form.authorizationAttested)) {
      return 'Choose your advertising authority and confirm that you are authorized to list this property.';
    }
    if (step === 4 && !isEditing && (!document || media.length < 5)) {
      return 'Choose a registration document and at least five property photos or videos.';
    }
    return '';
  };

  const continueWizard = () => {
    const validation = validateStep(activeStep);
    if (validation) {
      setError(validation);
      return;
    }
    setError(null);
    if (activeStep === steps.length - 1) {
      void submit();
    } else {
      setActiveStep((current) => current + 1);
    }
  };

  if (authLoading || loading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.centered}><ActivityIndicator color="#087f5b" /><Text>Checking account access…</Text></View>
      </SafeAreaView>
    );
  }

  if (!user || !canUseForm) {
    const message = !user
      ? authError || 'Sign in with an active property professional account to create or manage listings.'
      : user.isSubAgent
        ? `Your main agent must grant ${isEditing ? 'listing management' : 'listing creation'} permission to continue.`
        : 'Use an active agent, property owner, agency, or developer account to host listings.';
    return (
      <SafeAreaView edges={['top']} style={styles.safeArea}>
        <Stack.Screen options={{ title: 'Host a listing', headerShown: true }} />
        <StatusBar style="dark" />
        <View style={styles.accessCard}>
          <Text style={styles.eyebrow}>HOST ACCESS</Text>
          <Text accessibilityRole="header" style={styles.title}>
            {!user ? 'Sign in to continue' : 'Host account required'}
          </Text>
          <Text style={styles.intro}>{message}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (!user) {
                router.replace({
                  pathname: '/(tabs)/account',
                  params: { returnListingCategory: requestedCategory ?? form.propertyType },
                });
              } else if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/');
              }
            }}
            style={styles.submitButton}>
            <Text style={styles.submitText}>{!user ? 'Sign in and continue' : 'Back to listings'}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <Stack.Screen options={{ title: isEditing ? 'Edit property' : 'Create property', headerShown: true }} />
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>AGENT WORKSPACE</Text>
        <Text accessibilityRole="header" style={styles.title}>
          {isEditing
            ? 'Update your property'
            : `List ${listingCategories.find((item) => item.value === form.propertyType)?.label ?? 'a property'}`}
        </Text>
        <Text style={styles.intro}>
          New listings need a registration document and at least five photos or videos. Submissions enter review before publication.
        </Text>
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: steps.length, now: activeStep + 1 }} style={styles.wizardProgress}>
          <View style={[styles.wizardProgressFill, { width: `${((activeStep + 1) / steps.length) * 100}%` }]} />
        </View>
        <Text style={styles.stepLabel}>Step {activeStep + 1} of {steps.length} · {steps[activeStep]}</Text>

        <Section title="1. Property type" hidden={activeStep !== 0}>
          {requestedPropertyGroupId ? (
            <Text style={styles.bodyText}>
              This unit will be added to the {listingCategories.find((item) => item.value === form.propertyType)?.label || form.propertyType} group. Its category and organization are fixed to match the group.
            </Text>
          ) : (
            <ChoiceRow values={categoryChoices} selected={form.propertyType} onSelect={selectCategory} />
          )}
          <Text style={styles.label}>Offer</Text>
          <ChoiceRow values={allowedTransactions} selected={form.transactionType} onSelect={transactionChange} />
          <Text style={styles.bodyText}>
            {form.propertyType === 'land' ? 'Land is listed for sale only.'
              : form.propertyType === 'commercial' ? 'Commercial properties are listed for sale only.'
                : form.propertyType === 'house' ? 'Homes can be listed for sale or offered for short stays.'
                  : form.propertyType === 'apartment' ? 'Apartments can be rented long term or offered for short stays.'
                    : form.propertyType === 'hotel' ? 'Hotels can offer short stays, long stays, or both.'
                      : form.propertyType === 'venue' ? 'Venues are booked for a selected date and time.'
                        : 'Choose an offer that matches how this property is used.'}
          </Text>
          {['stay', 'both'].includes(form.transactionType) ? (
            <>
              <Text style={styles.label}>Booking mode</Text>
              <ChoiceRow values={ [['request', 'Request approval'], ['instant', 'Instant booking']] } selected={form.bookingMode} onSelect={(value) => setField('bookingMode', value)} />
            </>
          ) : null}
          {!['land', 'commercial', 'venue'].includes(form.propertyType) ? (
            <>
              <Text style={styles.label}>Space offered</Text>
              <ChoiceRow
                values={[['entire_place', 'Entire place'], ['private_room', 'Private room'], ['shared_room', 'Shared room']]}
                selected={form.privacyType}
                onSelect={(value) => setField('privacyType', value)}
              />
            </>
          ) : null}
        </Section>

        <Section title="2. Description and location" hidden={activeStep !== 1}>
          <Field label="Property title" value={form.title} onChangeText={(value) => setField('title', value)} />
          <Field label="Description" value={form.description} onChangeText={(value) => setField('description', value)} multiline />
          <Field label="City" value={form.city} onChangeText={(value) => setField('city', value)} />
          <Field label="Street address" value={form.addressLine1} onChangeText={(value) => setField('addressLine1', value)} />
          <Field label="Region" value={form.region} onChangeText={(value) => setField('region', value)} />
          <Field label="District" value={form.district} onChangeText={(value) => setField('district', value)} />
          <Field label="Neighborhood" value={form.neighborhood} onChangeText={(value) => setField('neighborhood', value)} />
          <View style={styles.pinSection}>
            <Text style={styles.label}>Optional OpenStreetMap pin</Text>
            <LocationPinPicker
              latitude={form.latitude}
              longitude={form.longitude}
              onChange={(latitude, longitude) => {
                setForm((current) => ({ ...current, latitude, longitude }));
                setError(null);
              }}
            />
          </View>
        </Section>

        <Section title="3. Price and property details" hidden={activeStep !== 2}>
          {form.transactionType === 'sale' ? <Field label="Sale price (TZS)" value={form.salePrice} onChangeText={(value) => setField('salePrice', value)} numeric /> : null}
          {['stay', 'both'].includes(form.transactionType) ? (
            <Field
              label={form.propertyType === 'venue' ? 'Nightly reference price (TZS)' : 'Nightly price (TZS)'}
              value={form.nightlyPrice}
              onChangeText={(value) => setField('nightlyPrice', value)}
              numeric
            />
          ) : null}
          {['rent', 'both'].includes(form.transactionType) ? (
            <>
              <Field label="Monthly price (TZS)" value={form.monthlyPrice} onChangeText={(value) => setField('monthlyPrice', value)} numeric />
              <Field label="Yearly price (TZS)" value={form.yearlyPrice} onChangeText={(value) => setField('yearlyPrice', value)} numeric />
            </>
          ) : null}
          {form.propertyType === 'land' ? (
            <>
              <Field label="Plot size" value={form.plotSize} onChangeText={(value) => setField('plotSize', value)} numeric />
              <Text style={styles.label}>Plot unit</Text>
              <ChoiceRow values={[['sqm', 'm²'], ['acres', 'Acres'], ['hectares', 'Hectares']]} selected={form.plotSizeUnit} onSelect={(value) => setField('plotSizeUnit', value)} />
              <Field label="Land use or zoning" value={form.landUse} onChangeText={(value) => setField('landUse', value)} />
              <Text style={styles.label}>Advertiser-reported title status</Text>
              <ChoiceRow values={ [['unknown', 'Unknown'], ['title_deed', 'Title deed'], ['offer', 'Offer'], ['customary', 'Customary'], ['other', 'Other']] } selected={form.titleStatus} onSelect={(value) => setField('titleStatus', value)} />
            </>
          ) : null}
          {form.propertyType === 'commercial' ? (
            <>
              <Field label="Floor area (m²)" value={form.floorArea} onChangeText={(value) => setField('floorArea', value)} numeric />
              <Text style={styles.label}>Commercial use</Text>
              <ChoiceRow values={ [['office', 'Office'], ['retail', 'Retail'], ['hospitality', 'Hospitality'], ['warehouse', 'Warehouse'], ['mixed_use', 'Mixed use'], ['other', 'Other']] } selected={form.commercialUse} onSelect={(value) => setField('commercialUse', value)} />
            </>
          ) : null}
          {form.propertyType === 'venue' ? (
            <>
              <Field label="Venue type" value={String(form.categoryDetails.venueType || '')} onChangeText={(value) => setCategoryDetail('venueType', value)} />
              <Field label="Seated capacity" value={String(form.categoryDetails.seatedCapacity || '')} onChangeText={(value) => setCategoryDetail('seatedCapacity', value)} numeric />
              <Field label="Standing capacity" value={String(form.categoryDetails.standingCapacity || '')} onChangeText={(value) => setCategoryDetail('standingCapacity', value)} numeric />
              <Field label="Venue room count" value={String(form.categoryDetails.venueRoomCount || '')} onChangeText={(value) => setCategoryDetail('venueRoomCount', value)} numeric />
              <Field label="Maximum attendees" value={form.maxGuests} onChangeText={(value) => setField('maxGuests', value)} numeric />
              <Field label="Venue amenities (comma separated)" value={String(form.categoryDetails.venueAmenities || '')} onChangeText={(value) => setCategoryDetail('venueAmenities', value)} />
              <Field label="Allowed event types (comma separated)" value={String(form.categoryDetails.allowedEventTypes || '')} onChangeText={(value) => setCategoryDetail('allowedEventTypes', value)} />
              <Field label="Pricing model (hourly or daily)" value={String(form.categoryDetails.pricingModel || 'hourly')} onChangeText={(value) => setCategoryDetail('pricingModel', value)} />
              <Field label="Base venue price (TZS)" value={String(form.categoryDetails.basePrice || '')} onChangeText={(value) => setCategoryDetail('basePrice', value)} numeric />
              <Field label="Minimum booking hours" value={String(form.categoryDetails.minimumHours || '')} onChangeText={(value) => setCategoryDetail('minimumHours', value)} numeric />
              <Field label="Buffer hours between events" value={String(form.categoryDetails.bufferHours || '')} onChangeText={(value) => setCategoryDetail('bufferHours', value)} numeric />
              <Field label="Noise cutoff or restrictions" value={String(form.categoryDetails.noiseCutoff || '')} onChangeText={(value) => setCategoryDetail('noiseCutoff', value)} />
              <Text style={styles.label}>Alcohol allowed</Text>
              <ChoiceRow values={[['', 'Not specified'], ['yes', 'Allowed'], ['no', 'Not allowed']]} selected={String(form.categoryDetails.alcoholAllowed || '')} onSelect={(value) => setCategoryDetail('alcoholAllowed', value)} />
              <Text style={styles.label}>Outside catering allowed</Text>
              <ChoiceRow values={[['', 'Not specified'], ['yes', 'Allowed'], ['no', 'Not allowed']]} selected={String(form.categoryDetails.outsideCateringAllowed || '')} onSelect={(value) => setCategoryDetail('outsideCateringAllowed', value)} />
              <Field label="Opening hours (JSON by weekday, optional)" value={String(form.categoryDetails.openingHours || '')} onChangeText={(value) => setCategoryDetail('openingHours', value)} multiline />
            </>
          ) : null}
          {!['land', 'commercial', 'venue'].includes(form.propertyType) ? (
            <>
              <Field label="Property area (m²)" value={form.propertySize} onChangeText={(value) => setField('propertySize', value)} numeric />
              <Text style={styles.label}>Furnishing</Text>
              <ChoiceRow values={ [['', 'Not specified'], ['furnished', 'Furnished'], ['partially_furnished', 'Partly furnished'], ['unfurnished', 'Unfurnished']] } selected={form.furnished} onSelect={(value) => setField('furnished', value)} />
              <Field label="Bedrooms" value={form.bedrooms} onChangeText={(value) => setField('bedrooms', value)} numeric />
              <Field label="Beds" value={form.beds} onChangeText={(value) => setField('beds', value)} numeric />
              <Field label="Bathrooms" value={form.bathrooms} onChangeText={(value) => setField('bathrooms', value)} numeric />
              <Field label="Maximum guests" value={form.maxGuests} onChangeText={(value) => setField('maxGuests', value)} numeric />
            </>
          ) : null}
          <Field
            label="Amenities (comma separated)"
            value={form.amenities.join(', ')}
            onChangeText={(value) => setField('amenities', value.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 20))}
          />
        </Section>

        <Section title="4. Advertising authority" hidden={activeStep !== 3}>
          <Text style={styles.label}>Your authority to list</Text>
          <ChoiceRow values={ [['owner', 'Owner'], ['authorized_agent', 'Authorized agent'], ['agency', 'Agency'], ['other', 'Other']] } selected={form.advertisingAuthorization} onSelect={(value) => setField('advertisingAuthorization', value)} />
          <Field label="Authority notes" value={form.authorizationNotes} onChangeText={(value) => setField('authorizationNotes', value)} />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: form.authorizationAttested }}
            onPress={() => setField('authorizationAttested', !form.authorizationAttested)}
            style={styles.checkRow}>
            <Text style={styles.checkbox}>{form.authorizationAttested ? '☑' : '☐'}</Text>
            <Text style={styles.bodyText}>I confirm I own or am authorized to advertise this property.</Text>
          </Pressable>
        </Section>

        {!isEditing ? (
          <Section title="5. Documents and media" hidden={activeStep !== 4}>
            <Text style={styles.bodyText}>Choose a clear photo of the registration document; the verification team reviews it securely.</Text>
            <Pressable accessibilityRole="button" onPress={() => void chooseDocument()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>{document ? `Document selected: ${document.name}` : 'Choose registration document photo'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => void chooseMedia()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Choose property photos/videos ({media.length}/10)</Text>
            </Pressable>
            {media.length ? (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previewRow}>
                  {media.map((item, index) => (
                    item.mimeType.startsWith('video/')
                      ? <View key={`${item.uri}-${index}`} style={styles.videoPreview}><Text style={styles.videoText}>Video {index + 1}</Text></View>
                      : <Image key={`${item.uri}-${index}`} source={{ uri: item.uri }} style={styles.previewImage} />
                  ))}
                </ScrollView>
                {media.map((item, index) => (
                  <Field
                    key={`${item.uri}-caption`}
                    label={`Photo or video ${index + 1} description`}
                    value={mediaCaptions[index] || ''}
                    onChangeText={(value) => setMediaCaptions((current) => current.map((caption, captionIndex) => captionIndex === index ? value.slice(0, 255) : caption))}
                  />
                ))}
              </>
            ) : null}
          </Section>
        ) : (
          <Section title="5. Add photos" hidden={activeStep !== 4}>
            <Text style={styles.bodyText}>You can add up to ten photos. Existing gallery items remain unchanged.</Text>
            <Pressable accessibilityRole="button" onPress={() => void chooseMedia()} style={styles.secondaryButton}>
              <Text style={styles.secondaryText}>Choose additional photos ({media.length}/10)</Text>
            </Pressable>
          </Section>
        )}

        <Section title="Review your listing" hidden={activeStep !== 5}>
          <Text style={styles.bodyText}>{form.title || 'Untitled property'} · {form.propertyType} · {form.transactionType}</Text>
          <Text style={styles.bodyText}>{[form.addressLine1, form.city].filter(Boolean).join(', ') || 'Location not completed'}</Text>
          <Text style={styles.bodyText}>{form.description || 'Description not completed'}</Text>
          <Text style={styles.bodyText}>
            {form.transactionType === 'sale'
              ? `Sale price: TZS ${form.salePrice || 'not set'}`
              : form.transactionType === 'stay'
                ? `Nightly price: TZS ${form.nightlyPrice || 'not set'}`
                : `Rent: TZS ${form.monthlyPrice || form.yearlyPrice || 'not set'} ${form.monthlyPrice ? 'monthly' : 'yearly'}`}
          </Text>
          <Text style={styles.bodyText}>{media.length} photos/videos selected; {mediaCaptions.filter(Boolean).length} descriptions added.</Text>
        </Section>

        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <View style={styles.wizardActions}>
          <Pressable
            accessibilityRole="button"
            disabled={saving || activeStep === 0}
            onPress={() => { setError(null); setActiveStep((current) => Math.max(0, current - 1)); }}
            style={[styles.secondaryButton, (saving || activeStep === 0) && styles.disabled]}>
            <Text style={styles.secondaryText}>Back</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} onPress={continueWizard} style={[styles.submitButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>{activeStep === steps.length - 1 ? (isEditing ? 'Save changes' : 'Submit for review') : 'Continue'}</Text>}
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children, hidden = false }: { title: string; children: ReactNode; hidden?: boolean }) {
  return <View style={[styles.section, hidden && styles.hiddenSection]}><Text style={styles.sectionTitle}>{title}</Text>{children}</View>;
}

function ChoiceRow<T extends string>({
  values,
  selected,
  onSelect,
}: {
  values: readonly (readonly [T, string])[];
  selected: string;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={styles.choiceRow}>
      {values.map(([value, label]) => (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: selected === value }}
          key={value}
          onPress={() => onSelect(value)}
          style={[styles.choice, selected === value && styles.choiceSelected]}>
          <Text style={[styles.choiceText, selected === value && styles.choiceTextSelected]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  multiline = false,
  numeric = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  numeric?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={label}
        placeholderTextColor="#718176"
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#eef5f1' },
  content: { padding: 16, paddingTop: 64, paddingBottom: 120, gap: 12 },
  hiddenSection: { display: 'none' },
  wizardProgress: { height: 6, overflow: 'hidden', borderRadius: 4, backgroundColor: '#dce8df' },
  wizardProgressFill: { height: '100%', backgroundColor: '#087f5b' },
  stepLabel: { color: '#53665b', fontSize: 12, fontWeight: '700' },
  accessCard: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  eyebrow: { color: '#087f5b', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#102b24', fontSize: 28, lineHeight: 34, fontWeight: '800' },
  intro: { color: '#61736c', fontSize: 14, lineHeight: 21 },
  section: { padding: 16, gap: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.82)', borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.9)' },
  sectionTitle: { color: '#102b24', fontSize: 17, fontWeight: '800' },
  field: { gap: 5 },
  pinSection: { gap: 8 },
  label: { color: '#40584e', fontSize: 12, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, color: '#102b24', backgroundColor: '#fff' },
  multiline: { minHeight: 110, paddingTop: 10, textAlignVertical: 'top' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  choice: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 11, borderWidth: 1, borderColor: '#dce6e0', borderRadius: 12, backgroundColor: '#fff' },
  choiceSelected: { borderColor: '#087f5b', backgroundColor: '#e8f3ec' },
  choiceText: { color: '#52655a', fontSize: 12, fontWeight: '600' },
  choiceTextSelected: { color: '#087f5b', fontWeight: '800' },
  bodyText: { color: '#53665b', fontSize: 13, lineHeight: 19 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  checkbox: { color: '#087f5b', fontSize: 20 },
  secondaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: '#b7cec2', borderRadius: 12, backgroundColor: '#f5faf7' },
  secondaryText: { color: '#087f5b', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  previewRow: { gap: 8 },
  previewImage: { width: 76, height: 76, borderRadius: 12 },
  videoPreview: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#dce8df' },
  videoText: { color: '#173222', fontSize: 11, fontWeight: '700' },
  error: { padding: 12, borderRadius: 12, color: '#7b261c', backgroundColor: '#fff1ed' },
  submitButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#087f5b' },
  wizardActions: { flexDirection: 'row', gap: 10 },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  disabled: { opacity: 0.6 },
});
