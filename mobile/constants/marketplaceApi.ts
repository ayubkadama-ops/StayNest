import Constants from 'expo-constants';
import { DeviceEventEmitter, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { emitProfessionalApprovalNotice, type ApprovalContact } from '@/constants/professionalApprovalEvents';

const DEFAULT_API_TIMEOUT_MS = 45_000;
const UPLOAD_REQUEST_TIMEOUT_MS = 120_000;
const ANALYTICS_CONSENT_KEY = 'makazi.analytics_consent.v1';
const SECURITY_DEVICE_ID_KEY = 'makazigo.security_device_id.v1';

function createSecurityDeviceId(): string {
  const bytes = new Uint8Array(24);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_value, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

export async function getSecurityDeviceId(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(SECURITY_DEVICE_ID_KEY);
    if (stored && /^[A-Za-z0-9._-]{16,128}$/.test(stored)) return stored;
    const deviceId = createSecurityDeviceId();
    await AsyncStorage.setItem(SECURITY_DEVICE_ID_KEY, deviceId);
    return deviceId;
  } catch {
    console.warn('Device recognition could not be persisted on this installation.');
    return createSecurityDeviceId();
  }
}

export async function reportClientError(
  kind: 'unhandled_error' | 'unhandled_rejection' | 'react_error',
): Promise<void> {
  try {
    const response = await fetchWithNetworkError(apiUrl('/api/telemetry/client-error'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform: Platform.OS === 'web' ? 'web' : 'mobile',
        kind,
      }),
    }, 5_000);
    if (!response.ok) console.warn('Makazi Go client error report was rejected.');
  } catch {
    console.warn('Makazi Go client error report could not be sent.');
  }
}

export async function getAnalyticsConsent(): Promise<boolean> {
  return (await AsyncStorage.getItem(ANALYTICS_CONSENT_KEY)) === 'granted';
}

export async function setAnalyticsConsent(enabled: boolean): Promise<boolean> {
  await AsyncStorage.setItem(ANALYTICS_CONSENT_KEY, enabled ? 'granted' : 'denied');
  return enabled;
}

export async function trackFunnelEvent(
  eventName: 'search' | 'listing_view' | 'booking_start' | 'booking_request',
  propertyCategory = 'all',
): Promise<boolean> {
  if (!(await getAnalyticsConsent())) return false;
  const response = await fetchWithNetworkError(apiUrl('/api/analytics/events'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventName, propertyCategory }),
  }, 5_000);
  if (!response.ok) return false;
  return true;
}

export type RentalMode = '' | 'short_term' | 'long_term';
export type ListingTransaction = '' | 'sale' | 'rent' | 'stay';
export type ListingSort = 'new' | 'price_low' | 'price_high' | 'popular' | 'relevance' | 'recommended' | 'spotlight';

export type DiscoveryFilters = {
  q: string;
  location: string;
  propertyType: string;
  transactionType: ListingTransaction;
  rentalMode: RentalMode;
  sort: ListingSort;
  region?: string;
  district?: string;
  ward?: string;
  neighborhood?: string;
  pricePeriod?: '' | 'sale' | 'nightly' | 'monthly' | 'yearly';
  currency?: string;
  minPrice?: string;
  maxPrice?: string;
  minBedrooms?: string;
  maxBedrooms?: string;
  minBathrooms?: string;
  minSize?: string;
  maxSize?: string;
  furnished?: '' | 'furnished' | 'partially_furnished' | 'unfurnished';
  verificationStatus?: '' | 'verified' | 'unverified';
  amenities?: string[];
  availableFrom?: string;
  availableTo?: string;
};

export type ListingSummary = {
  id: number;
  title: string;
  description: string | null;
  city: string | null;
  neighborhood: string | null;
  region: string | null;
  district: string | null;
  ward: string | null;
  locationLatitude: number | null;
  locationLongitude: number | null;
  propertySize: number | null;
  furnished: string | null;
  verifiedAgent: boolean | null;
  propertyVerificationStatus: string | null;
  currency: string | null;
  transactionType: string | null;
  salePrice: number | null;
  nightlyPrice: number | null;
  cleaningFee: number | null;
  minStayNights: number | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  rentalMode: string | null;
  propertyType: string | null;
  structureType: string | null;
  privacyType: string | null;
  plotSize: number | null;
  plotSizeUnit: string | null;
  landUse: string | null;
  titleStatus: string | null;
  floorArea: number | null;
  commercialUse: string | null;
  categoryDetails: Record<string, string | number> | null;
  venueType: string | null;
  seatedCapacity: number | null;
  standingCapacity: number | null;
  venueRoomCount: number | null;
  beds: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  maxGuests: number | null;
  amenities: string | null;
  rating: number | null;
  reviewCount: number | null;
  agentId: number | null;
  agentFirstName: string | null;
  agentLastName: string | null;
  agencyName: string | null;
  profileImageUrl: string | null;
  coverUrl: string | null;
  propertyGroupId: number | null;
  propertyGroupName: string | null;
  propertyGroupUnitCount: number | null;
  propertyGroupOwnerName: string | null;
  isFeatured: boolean;
  saved: boolean | null;
  liked: boolean | null;
  recommendationReason: string | null;
};

export type ListingMedia = {
  id: number;
  mediaType: string | null;
  mediaUrl: string;
  caption: string | null;
};

export type BlockedDateRange = {
  id: number;
  availableFrom: string;
  availableTo: string;
  note: string | null;
};

export type RecommendedProfessional = {
  id: number;
  role: 'agent' | 'property_owner';
  firstName: string;
  lastName: string;
  city: string | null;
  profileImageUrl: string | null;
  rating: number;
  reviewCount: number;
  listingCount: number;
  identityVerified: boolean;
  recommendationReason: string;
};

export type RecommendationPreferences = {
  enabled: boolean;
};

export type SavedListing = {
  id: number;
  title: string;
  city: string | null;
  neighborhood: string | null;
  currency: string | null;
  transactionType: string | null;
  salePrice: number | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  rating: number | null;
  reviewCount: number | null;
  liked: boolean;
  listingStatus: string;
  coverUrl: string | null;
};

export type SearchAlert = {
  id: number;
  name: string;
  filters: Record<string, unknown>;
  frequency: 'instant' | 'daily' | 'weekly';
  active: boolean;
  createdAt: string | null;
};

export type ListingReview = {
  id: number;
  rating: number;
  comment: string | null;
  createdAt: string | null;
  firstName: string | null;
  lastName: string | null;
  hostReply: string | null;
  verifiedInteraction: boolean;
};

export type ReviewableBooking = {
  bookingId: number;
  checkIn: string | null;
  checkOut: string | null;
  listingId: number;
  listingTitle: string;
  agentId: number;
  agentName: string;
  listingReviewId: number | null;
  listingReviewStatus: string | null;
  listingReviewRating: number | null;
  listingReviewComment: string | null;
  agentReviewId: number | null;
  agentReviewStatus: string | null;
  agentReviewRating: number | null;
  agentReviewComment: string | null;
};

export type PublicAgentReview = {
  id: number;
  rating: number;
  comment: string | null;
  agentReply: string | null;
  createdAt: string | null;
  listingTitle: string | null;
  firstName: string | null;
  lastName: string | null;
};

export type PublicAgentListing = {
  id: number;
  title: string;
  description: string | null;
  city: string | null;
  currency: string | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  status: string;
  isFeatured: boolean;
  coverUrl: string | null;
};

export type PublicAgentProfile = {
  id: number;
  firstName: string;
  lastName: string;
  isOwner: boolean;
  email: string | null;
  bio: string | null;
  profileImageUrl: string | null;
  agencyName: string | null;
  badgeLabel: string | null;
  agentRating: number | null;
  agentReviewCount: number;
  reviews: PublicAgentReview[];
  following: boolean;
  phone: string | null;
  city: string | null;
  followers: number;
  followingCount: number;
  specializations: string[];
  serviceAreas: string[];
  listings: PublicAgentListing[];
  organizations: { id: number; legalName: string; profileImageUrl: string | null; publicDescription: string | null }[];
};

export type AgentTeamSettings = {
  ownerName: string;
  permissions: { key: string; label: string }[];
  subagents: {
    id: number;
    userId: number;
    label: string;
    status: string;
    email: string;
    firstName: string;
    lastName: string;
    permissions: string[];
  }[];
};

export type AgentPostListing = {
  id: number;
  title: string;
  city: string | null;
};

export type AgentProfessionalDetails = {
  specializations: string[];
  serviceAreas: string[];
  identityVerified: boolean;
  businessStatus: string | null;
  businessType: string | null;
  businessName: string | null;
};

export type OwnerBusinessDocument = {
  id: number;
  documentType: 'registration_certificate' | 'tax_certificate' | 'business_license';
  filename: string;
  createdAt: string | null;
};

export type OwnerOrganization = {
  id: number;
  legalName: string;
  registrationNumber: string | null;
  licenseNumber: string | null;
  taxIdentifier: string | null;
  countryCode: string | null;
  status: AdminBusinessStatus;
  directPublishEnabled: boolean;
  publicProfileEnabled: boolean;
  publicDescription: string;
  profileImageUrl: string | null;
  documents: OwnerBusinessDocument[];
};

export type OwnerManagedOrganization = OwnerOrganization & {
  properties: {
    id: number;
    title: string;
    slug: string | null;
    status: string;
    bookingMode: string;
    transactionType: string;
    propertyType: string;
    city: string | null;
    agentUserId: number | null;
  }[];
  agents: {
    assignmentId: number;
    userId: number;
    label: string;
    status: string;
    email: string;
    firstName: string;
    lastName: string;
    profileImageUrl: string | null;
    city: string | null;
    source: 'owner_created' | 'independent';
    organizationRole: 'manager' | 'agent';
    canManageOrganization: boolean;
    canManageProperties: boolean;
    accessRequestStatus: 'pending' | 'approved' | 'declined' | null;
    requestedOrganizationRole: 'manager' | 'agent' | null;
    requestedCanManageProperties: boolean | null;
    accessRequestedAt: string | null;
  }[];
};

export type OwnerOrganizations = {
  organizations: OwnerManagedOrganization[];
  organizationLimit: number;
  subscription: { planName: string; planKey: string | null };
};

export type OwnerDashboard = {
  identity: { status: string; expiresAt: string | null; documentType: string | null };
  organization: OwnerOrganization | null;
  publicProfileEnabled: boolean;
  canPublishDirectly: boolean;
  summary: {
    totalListings: number;
    publishedListings: number;
    pendingListings: number;
    teamMembers: number;
    pendingBookings: number;
  };
  listings: {
    id: number;
    title: string;
    slug: string | null;
    status: string;
    city: string | null;
    updatedAt: string | null;
    propertyGroupId: number | null;
    propertyGroupName: string | null;
    propertyVerificationStatus: string;
    agentInvitationStatus: string | null;
    managingAgentId: number | null;
  }[];
};

export type OwnerPropertyGroup = {
  id: number;
  name: string;
  description: string | null;
  city: string | null;
  region: string | null;
  propertyType: string;
  businessId: number | null;
  businessName: string | null;
  unitCount: number;
  publishedUnitCount: number;
  coverUrl: string | null;
};

export type OwnerListingAccessRequest = {
  id: number;
  listingId: number;
  agentId: number;
  title: string;
  city: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  profileImageUrl: string | null;
  requestedAt: string | null;
};

export type PropertyGroupDetails = {
  group: {
    id: number;
    name: string;
    description: string | null;
    city: string | null;
    region: string | null;
    propertyType: string;
    ownerName: string;
    unitCount: number;
  };
  units: {
    id: number;
    title: string;
    description: string | null;
    city: string | null;
    neighborhood: string | null;
    currency: string | null;
    transactionType: string | null;
    salePrice: number | null;
    nightlyPrice: number | null;
    monthlyPrice: number | null;
    yearlyPrice: number | null;
    bedrooms: number | null;
    bathrooms: number | null;
    maxGuests: number | null;
    rating: number | null;
    reviewCount: number | null;
    coverUrl: string | null;
  }[];
};

export type AgentDirectoryItem = {
  id: number;
  firstName: string;
  lastName: string;
  city: string | null;
  agencyName: string | null;
  organizationNames: string | null;
  profileImageUrl: string | null;
  bio: string | null;
  online: boolean;
  badgeLabel: string | null;
  followers: number;
  listings: number;
  rating: number;
  reviewCount: number;
};

export type MarketplaceSearchResults = {
  listings: ListingSummary[];
  agents: AgentDirectoryItem[];
};

export type MarketplaceSearchType = 'estate' | 'location' | 'amenity' | 'agent';

export type LiveMarketplaceListing = {
  id: number;
  title: string;
  city: string | null;
  currency: string | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  rating: number | null;
  reviewCount: number | null;
  updatedAt: string | null;
  firstName: string;
  lastName: string;
  profileImageUrl: string | null;
  online: boolean;
  coverUrl: string | null;
};

export type PropertyVerification = {
  status: string;
  identity: string;
  location: string;
  ownerOrAgentAuthorization: string;
  documents: string;
  verifiedAt: string | null;
  expiresAt: string | null;
};

export type ListingDetails = {
  listing: ListingSummary & {
    responseHours: number | null;
    verifiedAgent: boolean | null;
    canRespondToReviews: boolean;
    propertyVerification: PropertyVerification | null;
    locationLatitude: number | null;
    locationLongitude: number | null;
  };
  media: ListingMedia[];
  reviews: ListingReview[];
  similar: ListingSummary[];
};

type StayBookingRequestInput =
  | {
    listingId: number;
    bookingKind: 'stay';
    checkIn: string;
    checkOut: string;
    guests: number;
    idempotencyKey: string;
  };

  export async function getMyEntitlements(): Promise<{
    userId: number;
    audiences: Partial<Record<'owners' | 'agents', AudienceEntitlements>>;
  }> {
    const payload = await getJson('/api/me/entitlements');
    if (!isRecord(payload) || !isRecord(payload.entitlements) || !isRecord(payload.entitlements.audiences)) {
      throw new Error('The server returned an invalid plan entitlements response.');
    }
    const audiences: Partial<Record<'owners' | 'agents', AudienceEntitlements>> = {};
    for (const audience of ['owners', 'agents'] as const) {
      const value = payload.entitlements.audiences[audience];
      if (value === undefined) continue;
      if (!isRecord(value) || !isRecord(value.plan) || !isRecord(value.limits)
        || !isRecord(value.featureFlags) || !isRecord(value.usage)) {
        throw new Error('The server returned incomplete plan entitlements.');
      }
      const plan = value.plan;
      const billingInterval = plan.billingInterval;
      if (typeof plan.planKey !== 'string' || typeof plan.name !== 'string'
        || typeof plan.priceAmount !== 'number' || typeof plan.currency !== 'string'
        || typeof plan.status !== 'string'
        || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')) {
        throw new Error('The server returned invalid plan details.');
      }
      const limits = Object.fromEntries(Object.entries(value.limits).map(([key, limit]) => {
        if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0) {
          throw new Error(`The server returned an invalid ${key} plan limit.`);
        }
        return [key, limit];
      }));
      const featureFlags = Object.fromEntries(Object.entries(value.featureFlags).map(([key, enabled]) => {
        if (typeof enabled !== 'boolean') throw new Error(`The server returned an invalid ${key} plan feature.`);
        return [key, enabled];
      }));
      const usage = Object.fromEntries(Object.entries(value.usage).map(([key, amount]) => {
        if (key === 'photosPerListing' && isRecord(amount)) {
          return [key, Object.fromEntries(Object.entries(amount).map(([listingId, count]) => {
            if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
              throw new Error('The server returned invalid photo usage.');
            }
            return [listingId, count];
          }))];
        }
        if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
          throw new Error(`The server returned invalid ${key} usage.`);
        }
        return [key, amount];
      }));
      audiences[audience] = {
        audience,
        plan: {
          planKey: plan.planKey,
          name: plan.name,
          priceAmount: plan.priceAmount,
          currency: plan.currency,
          billingInterval,
          status: plan.status,
          expiresAt: nullableString(plan.expiresAt, 'plan expiry date'),
          graceEndsAt: nullableString(plan.graceEndsAt, 'plan grace end date'),
        },
        limits,
        featureFlags,
        usage: {
          activeListings: Number(usage.activeListings || 0),
          organizations: Number(usage.organizations || 0),
          agents: Number(usage.agents || 0),
          staff: Number(usage.staff || 0),
          requestsThisMonth: Number(usage.requestsThisMonth || 0),
          featuredDaysThisMonth: Number(usage.featuredDaysThisMonth || 0),
          photosPerListing: isRecord(usage.photosPerListing)
            ? usage.photosPerListing as Record<string, number>
            : {},
          ...usage,
        },
      };
    }
    return {
      userId: requiredId(payload.entitlements.userId),
      audiences,
    };
  }
type OtherBookingRequestInput =
  | {
    listingId: number;
    bookingKind: 'viewing';
    appointmentAt: string;
    idempotencyKey: string;
  }
  | {
    listingId: number;
    bookingKind: 'venue';
    date: string;
    startTime: string;
    endTime: string;
    guests: number;
    eventType: string;
    addons: string[];
    idempotencyKey: string;
  }
  | {
    listingId: number;
    bookingKind: 'rental';
    startDate: string;
    rentalPeriod: 'monthly' | 'yearly';
    rentalPeriods: number;
    idempotencyKey: string;
  };

export type BookingRequestInput = StayBookingRequestInput | OtherBookingRequestInput;

export type BookingRequestReceipt = {
  bookingId: number;
  bookingCode: string;
  amount: number;
  bookingKind: 'stay' | 'viewing' | 'venue' | 'rental';
};

export type SelcomCheckout = {
  orderId: string;
  status: string;
  method: 'hosted' | 'wallet_push';
  checkoutUrl: string | null;
  message: string | null;
};

export type AccountBooking = {
  id: number;
  bookingCode: string;
  bookingKind: 'stay' | 'viewing' | 'venue' | 'rental';
  rentalPeriod: 'monthly' | 'yearly' | null;
  rentalPeriods: number | null;
  rentalRate: number | null;
  appointmentAt: string | null;
  checkIn: string | null;
  checkOut: string | null;
  startTime: string | null;
  endTime: string | null;
  eventType: string | null;
  totalAmount: number;
  currency: string;
  status: string;
  paymentStatus: string;
  onlinePaymentAvailable: boolean;
  pendingPaymentOrderId: string | null;
  pendingPaymentMethod: 'hosted' | 'wallet_push' | null;
  pendingPaymentCheckoutUrl: string | null;
  createdAt: string | null;
  listingId: number;
  title: string;
  listingSlug: string | null;
  listingReviewStatus: string | null;
  agentReviewStatus: string | null;
};

export type BookingDetail = {
  id: number;
  bookingCode: string;
  bookingKind: 'stay' | 'viewing' | 'venue' | 'rental';
  rentalPeriod: 'monthly' | 'yearly' | null;
  rentalPeriods: number | null;
  rentalRate: number | null;
  appointmentAt: string | null;
  checkIn: string | null;
  checkOut: string | null;
  startTime: string | null;
  endTime: string | null;
  eventType: string | null;
  guests: number;
  totalAmount: number;
  currency: string;
  status: string;
  paymentStatus: string;
  createdAt: string | null;
  listingId: number;
  title: string;
  city: string | null;
  addressLine1: string | null;
};

export type DiscoveryResult = {
  listings: ListingSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasPrevious: boolean;
    hasNext: boolean;
  };
};

export type SessionUser = {
  id: number | null;
  firstName: string;
  lastName: string;
  roles: string[];
  activeRole: string | null;
  isSubAgent: boolean;
  permissions: string[];
  isImpersonating: boolean;
  requirePasswordChange: boolean;
  mfaEnabled: boolean;
  avatarUrl: string | null;
  profileImageUrl: string | null;
  professionalApprovalStatus: 'pending' | 'approved' | 'rejected' | null;
  professionalApprovalContact: ApprovalContact | null;
};

export type NotificationPreferences = {
  saved_searches: boolean;
  price_drops: boolean;
  booking_updates: boolean;
  messages: boolean;
  followed_agents: boolean;
  marketing: boolean;
  listing_updates: boolean;
  organization_updates: boolean;
  subscription_updates: boolean;
};

export type MessageConversation = {
  id: number;
  otherUserId: number;
  otherDisplayName: string;
  otherProfileImageUrl: string | null;
  lastMessage: string;
  lastMessageAt: string | null;
  unread: number;
};

export type ConversationMessage = {
  id: number;
  body: string;
  senderId: number;
  createdAt: string;
  firstName: string;
  lastName: string;
  profileImageUrl: string | null;
};

export type SystemNotification = {
  id: number;
  type: string;
  title: string;
  body: string;
  data: unknown;
  readAt: string | null;
  createdAt: string;
};

export type TenantProfile = {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  city: string | null;
  bio: string | null;
  avatarUrl: string | null;
  wishlist: TenantWishlistItem[];
  following: {
    id: number;
    firstName: string;
    lastName: string;
    profileImageUrl: string | null;
    bio: string | null;
    followers: number;
    badgeLabel: string | null;
  }[];
};

export type TenantWishlistItem = {
  id: number;
  title: string;
  city: string | null;
  currency: string | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  coverUrl: string | null;
};

export type TenantProfileInput = Pick<TenantProfile, 'firstName' | 'lastName' | 'phone' | 'city' | 'bio'>;

export type AgentSummary = {
  assignedListings: number;
  pendingBookings: number;
  verificationStatus: number;
};

export type AgentMonetizationPlan = {
  planKey: string;
  name: string;
  audience: string;
  description: string;
  priceAmount: number;
  currency: string;
  billingInterval: 'monthly' | 'yearly' | 'one_time';
  features: unknown;
};

export type AudienceEntitlements = {
  audience: 'owners' | 'agents';
  plan: {
    planKey: string;
    name: string;
    priceAmount: number;
    currency: string;
    billingInterval: 'monthly' | 'yearly' | 'one_time';
    status: string;
    expiresAt: string | null;
    graceEndsAt: string | null;
  };
  limits: Record<string, number>;
  featureFlags: Record<string, boolean>;
  usage: {
    activeListings: number;
    organizations: number;
    agents: number;
    staff: number;
    requestsThisMonth: number;
    featuredDaysThisMonth: number;
    photosPerListing: Record<string, number>;
    [key: string]: number | Record<string, number>;
  };
};

export class MarketplaceApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly limit: string | null;
  readonly currentUsage: number | null;
  readonly limitValue: number | boolean | null;
  readonly suggestedUpgradePlan: {
    planKey: string;
    name: string;
    priceAmount: number;
    currency: string;
    billingInterval: string;
  } | null;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = 'MarketplaceApiError';
    this.status = status;
    this.code = isRecord(payload) && typeof payload.code === 'string' ? payload.code : null;
    this.limit = isRecord(payload) && typeof payload.limit === 'string' ? payload.limit : null;
    this.currentUsage = isRecord(payload) && typeof payload.currentUsage === 'number' ? payload.currentUsage : null;
    this.limitValue = isRecord(payload)
      && (typeof payload.limitValue === 'number' || typeof payload.limitValue === 'boolean')
      ? payload.limitValue
      : null;
    const upgrade = isRecord(payload) && isRecord(payload.suggestedUpgradePlan)
      ? payload.suggestedUpgradePlan
      : null;
    this.suggestedUpgradePlan = upgrade
      && typeof upgrade.planKey === 'string'
      && typeof upgrade.name === 'string'
      && typeof upgrade.priceAmount === 'number'
      && typeof upgrade.currency === 'string'
      && typeof upgrade.billingInterval === 'string'
      ? {
        planKey: upgrade.planKey,
        name: upgrade.name,
        priceAmount: upgrade.priceAmount,
        currency: upgrade.currency,
        billingInterval: upgrade.billingInterval,
      }
      : null;
  }
}

export async function getPublicSubscriptionPlans(): Promise<AgentMonetizationPlan[]> {
  const payload = await getJson('/api/subscription-plans');
  if (!isRecord(payload) || !Array.isArray(payload.plans)) {
    throw new Error('The server returned an invalid subscription plans response.');
  }
  return payload.plans.map((value): AgentMonetizationPlan => {
    if (!isRecord(value)) throw new Error('The server returned an invalid subscription plan.');
    const planKey = nullableString(value.planKey, 'plan key');
    const name = nullableString(value.name, 'plan name');
    const audience = nullableString(value.audience, 'plan audience');
    const description = nullableString(value.description, 'plan description');
    const priceAmount = nullableNumber(value.priceAmount, 'plan price');
    const currency = nullableString(value.currency, 'plan currency');
    const billingInterval = value.billingInterval;
    if (!planKey || !name || !audience || !description || priceAmount === null || !currency
      || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')) {
      throw new Error('The server returned incomplete subscription plan details.');
    }
    return {
      planKey,
      name,
      audience,
      description,
      priceAmount,
      currency,
      billingInterval,
      features: value.features ?? {},
    };
  });
}

export type AgentSubscription = {
  id: number;
  planKey: string;
  planName: string;
  amount: number;
  currency: string;
  billingInterval: 'monthly' | 'yearly' | 'one_time';
  status: string;
  startsAt: string | null;
  expiresAt: string | null;
  pendingPaymentOrderId: string | null;
  pendingPaymentMethod: 'hosted' | 'wallet_push' | null;
  pendingPaymentCheckoutUrl: string | null;
};

export type AgentListing = {
  id: number;
  title: string;
  status: string;
  inventoryStatus: string;
  businessId: number | null;
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  agentInvitationStatus: string | null;
  rentalMode: string | null;
  transactionType: string | null;
  currency: string | null;
  salePrice: number | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  rating: number | null;
  reviewCount: number | null;
  updatedAt: string | null;
  description?: string | null;
  addressLine1?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
  region?: string | null;
  district?: string | null;
  neighborhood?: string | null;
  propertySize?: number | null;
  furnished?: string | null;
  plotSize?: number | null;
  plotSizeUnit?: string | null;
  landUse?: string | null;
  titleStatus?: string | null;
  floorArea?: number | null;
  commercialUse?: string | null;
  propertyType?: string | null;
  structureType?: string | null;
  privacyType?: string | null;
  bookingMode?: string | null;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  maxGuests?: number | null;
  categoryDetails?: Record<string, string | number> | null;
};

export type AgentListingInput = {
  businessId: string;
  propertyGroupId?: string;
  title: string;
  description: string;
  propertyType: string;
  transactionType: 'sale' | 'rent' | 'stay' | 'both';
  rentalMode: 'short_term' | 'long_term' | 'both';
  city: string;
  addressLine1: string;
  latitude: string;
  longitude: string;
  region: string;
  district: string;
  neighborhood: string;
  salePrice: string;
  nightlyPrice: string;
  monthlyPrice: string;
  yearlyPrice: string;
  bedrooms: string;
  beds: string;
  bathrooms: string;
  maxGuests: string;
  propertySize: string;
  furnished: string;
  plotSize: string;
  plotSizeUnit: string;
  landUse: string;
  titleStatus: string;
  floorArea: string;
  commercialUse: string;
  structureType: string;
  privacyType: string;
  bookingMode: 'request';
  categoryDetails: Record<string, string | number>;
  amenities: string[];
  advertisingAuthorization: string;
  authorizationNotes: string;
  authorizationAttested: boolean;
  documentType: string;
};

export type AgentBooking = {
  id: number;
  bookingCode: string | null;
  bookingKind: string | null;
  appointmentAt: string | null;
  checkIn: string | null;
  checkOut: string | null;
  startTime: string | null;
  endTime: string | null;
  eventType: string | null;
  rentalPeriod: 'monthly' | 'yearly' | null;
  rentalPeriods: number | null;
  rentalRate: number | null;
  guests: number | null;
  totalAmount: number | null;
  currency: string | null;
  status: string;
  paymentStatus: string;
  pendingPaymentOrderId: string | null;
  onlinePaymentAvailable: boolean;
  canRecordOfflinePayment: boolean;
  canManage: boolean;
  listingId: number;
  title: string;
  city: string | null;
  firstName: string | null;
  lastName: string | null;
};

export type AgentBookingDecision = 'confirmed' | 'declined';

export type AdminListingStatus =
  | 'draft'
  | 'pending_review'
  | 'published'
  | 'unpublished'
  | 'rejected'
  | 'archived';

export type AdminListingDecision = 'published' | 'rejected' | 'unpublished';

export type AdminPostStatus =
  | 'draft'
  | 'pending_review'
  | 'published'
  | 'unpublished'
  | 'rejected'
  | 'archived';

export type AdminPostDecision = 'draft' | 'published';

export type AdminListing = {
  id: number;
  ownerId: number;
  title: string;
  city: string | null;
  coverUrl: string | null;
  status: AdminListingStatus;
  currency: string | null;
  nightlyPrice: number | null;
  monthlyPrice: number | null;
  ownerName: string;
};

export type AdminPost = {
  id: number | null;
  listingId: number;
  title: string;
  city: string | null;
  postType: string | null;
  caption: string | null;
  amenityTags: string[];
  createdAt: string | null;
  status: AdminPostStatus;
  agentName: string | null;
  likes: number;
  views: number;
};

export type AdminOverviewStats = {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  activeAgents: number;
  activeTenants: number;
  activeSubagents: number;
  activeListings: number;
  listingsNeedingReview: number;
  pendingVerifications: number;
  pendingBookings: number;
  unreadNotifications: number;
  todaysBookings: number;
  grossBookingVolume: number;
  todaysAuditEvents: number;
};

export type AdminOverview = {
  stats: AdminOverviewStats;
  unavailableMetrics: (keyof AdminOverviewStats)[];
};

export type AdminUserStatus = 'pending' | 'active' | 'suspended' | 'deleted';

export type AdminUser = {
  id: number;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  email: string | null;
  phone: string | null;
  status: AdminUserStatus;
  roles: string[];
  mfaEnabled: boolean;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string | null;
};

export type AdminUsersPage = {
  users: AdminUser[];
  hasMore: boolean;
};

export type AdminUserActivity = {
  action: string;
  entityType: string;
  entityId: number | null;
  createdAt: string | null;
};

export type AdminOwnerOrganization = {
  id: number;
  legalName: string;
  status: string;
  registrationNumber: string | null;
  profileImageUrl: string | null;
  publicProfileEnabled: boolean;
  properties: { id: number; title: string; status: string; propertyType: string; city: string | null }[];
  agents: {
    userId: number;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    profileImageUrl: string | null;
    city: string | null;
    status: string;
    organizationRole: string;
    canManageOrganization: boolean;
    canManageProperties: boolean;
  }[];
  documents: { id: number; documentType: string; filename: string; createdAt: string | null }[];
};

export type AdminUserDetail = AdminUser & {
  username: string | null;
  displayName: string | null;
  bio: string | null;
  preferredLanguage: string | null;
  preferredCurrency: string | null;
  timezone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  countryCode: string | null;
  phoneVerifiedAt: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
  agentPhone: string | null;
  agentBio: string | null;
  agencyName: string | null;
  listingCount: number;
  bookingCount: number;
  identityVerificationStatus: string | null;
  identityDocumentType: string | null;
  identityDocumentLast4: string | null;
  ownerOrganizations: AdminOwnerOrganization[];
  activity: AdminUserActivity[];
};

export type AdminAgentVerification = {
  id: number;
  type: 'agent' | 'owner' | 'subagent';
  status: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  createdAt: string | null;
  managerName: string | null;
  accountLabel: string | null;
};

export type AdminBusinessStatus = 'pending' | 'verified' | 'rejected';

export type AdminBusiness = {
  id: number;
  type: 'owner' | 'agency' | 'developer';
  legalName: string;
  registrationNumber: string | null;
  status: AdminBusinessStatus;
  ownerUserId: number;
  ownerName: string;
  email: string;
  createdAt: string | null;
  directPublishEnabled: boolean;
  publicProfileEnabled: boolean;
  identityStatus: string | null;
  documents: OwnerBusinessDocument[];
};

export type AdminBookingStatus =
  | 'pending'
  | 'payment_pending'
  | 'confirmed'
  | 'completed'
  | 'cancelled'
  | 'declined'
  | 'lapsed';

export type AdminBooking = {
  id: number;
  bookingCode: string | null;
  bookingKind: string;
  checkIn: string | null;
  checkOut: string | null;
  guests: number | null;
  currency: string | null;
  totalAmount: number | null;
  status: AdminBookingStatus;
  paymentStatus: string;
  pendingPaymentOrderId: string | null;
  title: string;
  guestName: string;
  guestId: number;
  hostName: string;
  hostId: number | null;
  createdAt: string | null;
};

export type AdminIdentityVerification = {
  id: number;
  documentType: string;
  documentLast4: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'needs_resubmission' | 'expired';
  applicantName: string;
  email: string;
  createdAt: string | null;
};

export type AdminPropertyVerificationCheck =
  | 'identity_status'
  | 'location_status'
  | 'authority_status'
  | 'documents_status';

export type AdminPropertyVerificationHistory = {
  listing: {
    id: number;
    title: string;
    verificationStatus: string;
    identityStatus: string;
    locationStatus: string;
    authorityStatus: string;
    documentsStatus: string;
    verifiedAt: string | null;
    expiresAt: string | null;
  };
  events: {
    checkName: string;
    previousStatus: string;
    newStatus: string;
    reason: string | null;
    createdAt: string | null;
    actorName: string;
  }[];
};

export type AdminReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export type AdminReport = {
  id: number;
  reporterId: number;
  reportedUserId: number | null;
  entityType: string;
  entityId: number | null;
  reason: string;
  details: string | null;
  status: AdminReportStatus;
  createdAt: string | null;
  reporterName: string;
  reporterEmail: string | null;
  targetName: string | null;
  targetEmail: string | null;
};

export type AdminReview = {
  id: number;
  type: 'property' | 'agent';
  status: string;
  rating: number | null;
  comment: string | null;
  createdAt: string | null;
  reviewerName: string;
  targetName: string;
  targetDetail: string;
};

export type AdminAgentBadge = {
  id: number;
  name: string;
  email: string;
  badgeLabel: string | null;
  badgeExpiresAt: string | null;
};

export type AdminAuditLog = {
  id: number;
  actorId: number | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: number | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: string | null;
  createdAt: string | null;
};

export type AdminAuditPage = {
  logs: AdminAuditLog[];
  page: number;
  pages: number;
  total: number;
};

export type AdminSecurityAlertStatus = 'new' | 'acknowledged' | 'resolved';
export type AdminSecurityAlertSeverity = 'low' | 'medium' | 'high' | 'critical';
export type AdminSecurityAlertType =
  | 'server_error'
  | 'client_crash'
  | 'repeated_failed_login'
  | 'suspicious_rate'
  | 'unauthorized_access'
  | 'new_device_login'
  | 'password_changed'
  | 'service_down';

const adminSecurityAlertTypes = new Set<string>([
  'server_error',
  'client_crash',
  'repeated_failed_login',
  'suspicious_rate',
  'unauthorized_access',
  'new_device_login',
  'password_changed',
  'service_down',
]);
const adminSecurityAlertSeverities = new Set<string>(['low', 'medium', 'high', 'critical']);
const adminSecurityAlertStatuses = new Set<string>(['new', 'acknowledged', 'resolved']);

function isAdminSecurityAlertType(value: unknown): value is AdminSecurityAlertType {
  return typeof value === 'string' && adminSecurityAlertTypes.has(value);
}

function isAdminSecurityAlertSeverity(value: unknown): value is AdminSecurityAlertSeverity {
  return typeof value === 'string' && adminSecurityAlertSeverities.has(value);
}

function isAdminSecurityAlertStatus(value: unknown): value is AdminSecurityAlertStatus {
  return typeof value === 'string' && adminSecurityAlertStatuses.has(value);
}

export type AdminSecurityAlert = {
  id: number;
  type: AdminSecurityAlertType;
  severity: AdminSecurityAlertSeverity;
  source: string;
  route: string | null;
  requestId: string | null;
  summary: string;
  status: AdminSecurityAlertStatus;
  occurrenceCount: number;
  incidentCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
};

export type AdminSecurityAlertPage = {
  alerts: AdminSecurityAlert[];
  page: number;
  pages: number;
  total: number;
  testEnabled: boolean;
};

export type AdminFeatureFlag = {
  key: string;
  enabled: boolean;
  description: string | null;
};

export type AdminEmailTemplate = {
  key: string;
  subject: string;
  body: string;
};

export type AdminIpRule = {
  id: number;
  type: string;
  cidr: string;
  label: string | null;
  enabled: boolean;
  createdAt: string | null;
};

export type AdminAnnouncement = {
  id: number;
  title: string;
  body: string;
  audience: string;
  status: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  createdAt: string | null;
};

export type AdminSettingsSnapshot = {
  settings: Record<string, string>;
  features: AdminFeatureFlag[];
  templates: AdminEmailTemplate[];
  rules: AdminIpRule[];
};

export type AdminLoginSecurity = {
  locked: {
    id: number;
    email: string | null;
    phone: string | null;
    firstName: string;
    lastName: string;
    failedLoginCount: number;
    lockUntil: string | null;
    lastFailedAt: string | null;
  }[];
  history: {
    id: number;
    userId: number | null;
    successful: boolean;
    attemptedAt: string | null;
    firstName: string;
    lastName: string;
  }[];
};

export type AdminPasswordRecoveryRequest = {
  id: number;
  userId: number | null;
  status: string;
  requestedAt: string | null;
  handledAt: string | null;
  note: string | null;
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
};

export type AdminInsights = {
  summary: {
    newUsersToday: number;
    newUsers30Days: number;
    bookings30Days: number;
    publishedListings: number;
  };
  security: { eventType: string; count: number }[];
};

export type AdminGoogleAnalytics = {
  available: boolean;
  error: string | null;
  propertyId: string | null;
  generatedAt: string | null;
  activeUsers7: number | null;
  activeUsers30: number | null;
  pageViews7: number | null;
  topPages: { page: string; views: number }[];
  trafficSources: { source: string; sessions: number }[];
};

export type AdminFunnelAnalytics = {
  days: number;
  totals: {
    search: number;
    listing_view: number;
    booking_start: number;
    booking_request: number;
  };
};

export type AdminAccessFeature =
  | 'overview'
  | 'users'
  | 'access'
  | 'agents'
  | 'businesses'
  | 'listings'
  | 'posts'
  | 'badges'
  | 'bookings'
  | 'verifications'
  | 'reviews'
  | 'reports'
  | 'audit'
  | 'settings'
  | 'analytics'
  | 'monetization';

export type AdminAccessAccount = {
  id: number;
  name: string;
  username: string;
  email: string;
  status: string;
  mfaEnabled: boolean;
  hasAccessProfile: boolean;
  permissions: AdminAccessFeature[];
};

export type AdminMonetizationPlan = {
  id: number;
  key: string;
  name: string;
  audience: 'tenants' | 'agents' | 'agencies' | 'developers' | 'owners';
  description: string;
  priceAmount: string;
  currency: string;
  billingInterval: 'monthly' | 'yearly' | 'one_time';
  features: Record<string, unknown>;
  enabled: boolean;
  updatedAt: string | null;
};

export type AdminSubscription = {
  id: number;
  userId: number;
  email: string;
  firstName: string | null;
  lastName: string | null;
  audience: 'tenants' | 'agents' | 'agencies' | 'developers' | 'owners';
  planKey: string;
  planName: string;
  amount: number;
  currency: string;
  features: Record<string, unknown>;
  billingInterval: 'monthly' | 'yearly' | 'one_time';
  status: string;
  startsAt: string | null;
  expiresAt: string | null;
  paymentCount: number;
};

export type AdminSubscriptionPayment = {
  id: number;
  provider: string;
  method: string | null;
  orderId: string;
  reference: string | null;
  amount: number;
  currency: string;
  status: string;
  checkoutUrl: string | null;
  createdAt: string | null;
  paidAt: string | null;
};

export type LoginResult =
  | { mfaRequired: true }
  | { mfaRequired: false; user: SessionUser };

export type RegistrationRole = 'tenant' | 'property_owner' | 'agent';

export type RegistrationInput = {
  role: RegistrationRole;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  agencyName: string;
  bio: string;
  password: string;
  rememberMe: boolean;
};

export type RegistrationIdentityDocuments = {
  documentType: 'national_id' | 'passport';
  documentCountry: string;
  idNumber: string;
  fullName: string;
  dateOfBirth: string;
  document: Blob;
  documentFilename: string;
  backDocument: Blob;
  backDocumentFilename: string;
  selfie: Blob;
  selfieFilename: string;
};

export type RegistrationResult = {
  role: RegistrationRole;
  pendingApproval: boolean;
  emailVerificationSent: boolean;
  message: string | null;
  approvalContact: {
    email: string | null;
    whatsapp: string | null;
    displayPhone: string | null;
  } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAdminListingStatus(value: string): value is AdminListingStatus {
  return [
    'draft',
    'pending_review',
    'published',
    'unpublished',
    'rejected',
    'archived',
  ].includes(value);
}

function isAdminPostStatus(value: string): value is AdminPostStatus {
  return [
    'draft',
    'pending_review',
    'published',
    'unpublished',
    'rejected',
    'archived',
  ].includes(value);
}

function isAdminOverviewMetric(value: string): value is keyof AdminOverviewStats {
  return [
    'totalUsers',
    'activeUsers',
    'suspendedUsers',
    'activeAgents',
    'activeTenants',
    'activeSubagents',
    'activeListings',
    'listingsNeedingReview',
    'pendingVerifications',
    'pendingBookings',
    'unreadNotifications',
    'todaysBookings',
    'grossBookingVolume',
    'todaysAuditEvents',
  ].includes(value);
}

function isAdminUserStatus(value: string): value is AdminUserStatus {
  return ['pending', 'active', 'suspended', 'deleted'].includes(value);
}

function requiredCount(value: unknown, field: string): number {
  const parsed = nullableNumber(value, field);
  if (parsed === null || parsed < 0) {
    throw new Error(`The administrator overview contains an invalid ${field}.`);
  }
  return parsed;
}

function parseAdminPostTags(value: unknown): string[] {
  if (value === null || value === undefined || value === '') return [];
  let parsed: unknown = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw new Error('The server returned invalid post amenity tags.');
    }
  }
  if (!Array.isArray(parsed)) {
    throw new Error('The server returned invalid post amenity tags.');
  }

  return parsed.map((tag) => {
    if (!isRecord(tag)) throw new Error('The server returned invalid post amenity tags.');
    const english = nullableString(tag.en, 'English amenity tag') ?? '';
    const swahili = nullableString(tag.sw, 'Swahili amenity tag') ?? '';
    return [english, swahili].filter(Boolean).join(' / ');
  });
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new Error(`The listings response contains an invalid ${field}.`);
  }
  return value;
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`The listings response contains an invalid ${field}.`);
  }
  return parsed;
}

function nullableBoolean(value: unknown, field: string): boolean | null {
  if (value === null || value === undefined) return null;
  if (value === true || value === 1 || value === '1') return true;
  if (value === false || value === 0 || value === '0') return false;
  throw new Error(`The listings response contains an invalid ${field}.`);
}

function requiredId(value: unknown): number {
  const id = nullableNumber(value, 'listing id');
  if (id === null || !Number.isInteger(id) || id < 1) {
    throw new Error('The listings response contains an invalid listing id.');
  }
  return id;
}

function requiredString(value: unknown, field: string): string {
  const parsed = nullableString(value, field);
  if (!parsed) throw new Error(`The server returned an invalid ${field}.`);
  return parsed;
}

function parseListing(value: unknown): ListingSummary {
  if (!isRecord(value)) {
    throw new Error('The listings response contains an invalid listing.');
  }

  const title = nullableString(value.title, 'title');
  if (!title) throw new Error('The listings response contains a listing without a title.');

  return {
    id: requiredId(value.id),
    title,
    description: nullableString(value.description, 'description'),
    city: nullableString(value.city, 'city'),
    neighborhood: nullableString(value.neighborhood, 'neighborhood'),
    region: nullableString(value.region, 'region'),
    district: nullableString(value.district, 'district'),
    ward: nullableString(value.ward, 'ward'),
    locationLatitude: nullableNumber(value.locationLatitude, 'latitude'),
    locationLongitude: nullableNumber(value.locationLongitude, 'longitude'),
    propertySize: nullableNumber(value.propertySize, 'property size'),
    furnished: nullableString(value.furnished, 'furnishing'),
    verifiedAgent: nullableBoolean(value.verifiedAgent, 'agent verification'),
    propertyVerificationStatus: nullableString(value.propertyVerificationStatus, 'property verification status'),
    currency: nullableString(value.currency, 'currency'),
    transactionType: nullableString(value.transactionType, 'transaction type'),
    salePrice: nullableNumber(value.salePrice, 'sale price'),
    nightlyPrice: nullableNumber(value.nightlyPrice, 'nightly price'),
    cleaningFee: nullableNumber(value.cleaningFee, 'cleaning fee'),
    minStayNights: nullableNumber(value.minStayNights, 'minimum stay nights'),
    monthlyPrice: nullableNumber(value.monthlyPrice, 'monthly price'),
    yearlyPrice: nullableNumber(value.yearlyPrice, 'yearly price'),
    rentalMode: nullableString(value.rentalMode, 'rental mode'),
    propertyType: nullableString(value.propertyType, 'property type'),
    structureType: nullableString(value.structureType, 'structure type'),
    privacyType: nullableString(value.privacyType, 'privacy type'),
    plotSize: nullableNumber(value.plotSize, 'plot size'),
    plotSizeUnit: nullableString(value.plotSizeUnit, 'plot size unit'),
    landUse: nullableString(value.landUse, 'land use'),
    titleStatus: nullableString(value.titleStatus, 'title status'),
    floorArea: nullableNumber(value.floorArea, 'floor area'),
    commercialUse: nullableString(value.commercialUse, 'commercial use'),
    categoryDetails: parseCategoryDetails(value.categoryDetails),
    venueType: nullableString(value.venueType, 'venue type'),
    seatedCapacity: nullableNumber(value.seatedCapacity, 'seated capacity'),
    standingCapacity: nullableNumber(value.standingCapacity, 'standing capacity'),
    venueRoomCount: nullableNumber(value.venueRoomCount, 'venue room count'),
    beds: nullableNumber(value.beds, 'beds'),
    bedrooms: nullableNumber(value.bedrooms, 'bedrooms'),
    bathrooms: nullableNumber(value.bathrooms, 'bathrooms'),
    maxGuests: nullableNumber(value.maxGuests, 'maximum guests'),
    amenities: nullableString(value.amenities, 'amenities'),
    rating: nullableNumber(value.rating, 'rating'),
    reviewCount: nullableNumber(value.reviewCount, 'review count'),
    agentId: nullableNumber(value.agentId, 'agent id'),
    agentFirstName: nullableString(value.agentFirstName ?? value.firstName, 'agent first name'),
    agentLastName: nullableString(value.agentLastName ?? value.lastName, 'agent last name'),
    agencyName: nullableString(value.agencyName, 'agency name'),
    profileImageUrl: nullableString(value.profileImageUrl, 'agent photo'),
    coverUrl: nullableString(value.coverUrl, 'cover image'),
    propertyGroupId: value.propertyGroupId == null ? null : requiredId(value.propertyGroupId),
    propertyGroupName: nullableString(value.propertyGroupName, 'property group name'),
    propertyGroupUnitCount: nullableNumber(value.propertyGroupUnitCount, 'property group unit count'),
    propertyGroupOwnerName: nullableString(value.propertyGroupOwnerName, 'property group owner name'),
    isFeatured: nullableBoolean(value.isFeatured, 'sponsored placement') ?? false,
    saved: nullableBoolean(value.saved, 'saved state'),
    liked: nullableBoolean(value.liked, 'liked state'),
    recommendationReason: nullableString(value.recommendationReason, 'recommendation reason'),
  };
}

function parseCategoryDetails(value: unknown): Record<string, string | number> | null {
  if (value === undefined || value === null || value === '') return null;
  let details: unknown = value;
  if (typeof value === 'string') {
    try {
      details = JSON.parse(value);
    } catch {
      throw new Error('The listings response contains invalid category details.');
    }
  }
  if (!isRecord(details)) throw new Error('The listings response contains invalid category details.');
  const result: Record<string, string | number> = {};
  Object.entries(details).forEach(([key, detail]) => {
    if (typeof detail !== 'string' && (typeof detail !== 'number' || !Number.isFinite(detail))) {
      throw new Error('The listings response contains invalid category details.');
    }
    result[key] = detail;
  });
  return result;
}

function requiredAgentCount(value: unknown, field: string): number {
  const parsed = nullableNumber(value, field);
  if (parsed === null || parsed < 0) {
    throw new Error(`The agent summary contains an invalid ${field}.`);
  }
  return parsed;
}

function parseAgentListing(value: unknown): AgentListing {
  if (!isRecord(value)) {
    throw new Error('The server returned an invalid agent listing.');
  }
  const title = nullableString(value.title, 'listing title');
  const status = nullableString(value.status, 'listing status');
  if (!title || !status) {
    throw new Error('The server returned an agent listing without a title or status.');
  }

  return {
    id: requiredId(value.id),
    title,
    status,
    inventoryStatus: nullableString(value.inventory_status, 'inventory status') || status,
    businessId: nullableNumber(value.business_id, 'listing organization'),
    assignedAgentId: nullableNumber(value.assigned_agent_id, 'assigned agent'),
    assignedAgentName: nullableString(value.assigned_agent_name, 'assigned agent name'),
    agentInvitationStatus: nullableString(value.agent_invitation_status, 'agent invitation status'),
    rentalMode: nullableString(value.rental_mode, 'rental term'),
    transactionType: nullableString(value.transaction_type, 'transaction type'),
    currency: nullableString(value.currency, 'currency'),
    salePrice: nullableNumber(value.sale_price, 'sale price'),
    nightlyPrice: nullableNumber(value.nightly_price, 'nightly price'),
    monthlyPrice: nullableNumber(value.monthly_price, 'monthly price'),
    yearlyPrice: nullableNumber(value.yearly_price, 'yearly price'),
    rating: nullableNumber(value.average_rating, 'listing rating'),
    reviewCount: nullableNumber(value.review_count, 'review count'),
    updatedAt: nullableString(value.updated_at, 'listing update time'),
    description: nullableString(value.description, 'listing description'),
    addressLine1: nullableString(value.address_line1, 'listing address'),
    latitude: nullableNumber(value.latitude, 'listing latitude'),
    longitude: nullableNumber(value.longitude, 'listing longitude'),
    city: nullableString(value.city, 'listing city'),
    region: nullableString(value.region, 'listing region'),
    district: nullableString(value.district, 'listing district'),
    neighborhood: nullableString(value.neighborhood, 'listing neighborhood'),
    propertySize: nullableNumber(value.property_size, 'property size'),
    furnished: nullableString(value.furnished, 'furnishing'),
    plotSize: nullableNumber(value.plot_size, 'plot size'),
    plotSizeUnit: nullableString(value.plot_size_unit, 'plot size unit'),
    landUse: nullableString(value.land_use, 'land use'),
    titleStatus: nullableString(value.title_status, 'title status'),
    floorArea: nullableNumber(value.floor_area, 'floor area'),
    commercialUse: nullableString(value.commercial_use, 'commercial use'),
    propertyType: nullableString(value.property_type, 'listing property type'),
    structureType: nullableString(value.structure_type, 'listing structure type'),
    privacyType: nullableString(value.privacy_type, 'listing privacy type'),
    bookingMode: nullableString(value.booking_mode, 'listing booking mode'),
    categoryDetails: parseCategoryDetails(value.category_details ?? value.categoryDetails),
    bedrooms: nullableNumber(value.bedrooms, 'bedrooms'),
    beds: nullableNumber(value.beds, 'beds'),
    bathrooms: nullableNumber(value.bathrooms, 'bathrooms'),
    maxGuests: nullableNumber(value.max_guests, 'maximum guests'),
  };
}

function parseAgentBooking(value: unknown, onlinePaymentAvailable: boolean): AgentBooking {
  if (!isRecord(value)) {
    throw new Error('The server returned an invalid agent booking.');
  }
  const title = nullableString(value.title, 'booking property title');
  const status = nullableString(value.status, 'booking status');
  const paymentStatus = nullableString(value.payment_status, 'booking payment status');
  const rentalPeriod = nullableString(value.rentalPeriod, 'rental period');
  if (rentalPeriod !== null && rentalPeriod !== 'monthly' && rentalPeriod !== 'yearly') {
    throw new Error('The server returned an invalid rental period.');
  }
  if (!title || !status || !paymentStatus) {
    throw new Error('The server returned a booking without a property title or status.');
  }

  return {
    id: requiredId(value.id),
    bookingCode: nullableString(value.bookingCode, 'booking code'),
    bookingKind: nullableString(value.bookingKind, 'booking kind'),
    rentalPeriod,
    rentalPeriods: nullableNumber(value.rentalPeriods, 'rental period count'),
    rentalRate: nullableNumber(value.rentalRate, 'rental rate'),
    appointmentAt: nullableString(value.appointmentAt, 'appointment time'),
    checkIn: nullableString(value.checkIn, 'check-in date'),
    checkOut: nullableString(value.checkOut, 'check-out date'),
    startTime: nullableString(value.startTime, 'booking start time'),
    endTime: nullableString(value.endTime, 'booking end time'),
    eventType: nullableString(value.eventType, 'booking event type'),
    guests: nullableNumber(value.guests, 'guest count'),
    totalAmount: nullableNumber(value.totalAmount, 'booking total'),
    currency: nullableString(value.currency, 'booking currency'),
    status,
    paymentStatus,
    pendingPaymentOrderId: nullableString(value.pendingPaymentOrderId, 'pending booking payment order'),
    onlinePaymentAvailable,
    canRecordOfflinePayment: nullableBoolean(value.canRecordOfflinePayment, 'offline payment permission') ?? false,
    canManage: nullableBoolean(value.canManage, 'booking management access') ?? false,
    listingId: requiredId(value.listingId),
    title,
    city: nullableString(value.city, 'booking city'),
    firstName: nullableString(value.firstName, 'customer first name'),
    lastName: nullableString(value.lastName, 'customer last name'),
  };
}

function getApiOrigin(): string {
  const expoOrigin = Constants.expoConfig?.extra?.apiOrigin;
  const originValue = expoOrigin === undefined ? process.env.EXPO_PUBLIC_API_URL : expoOrigin;
  const configuredOrigin = typeof originValue === 'string' ? originValue.trim() : '';
  if (originValue !== undefined && typeof originValue !== 'string') {
    throw new Error('The app configuration contains an invalid API origin.');
  }

  if (!configuredOrigin) {
    throw new Error(
      'The app must use the shared public HTTPS API origin used by the web client.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(configuredOrigin);
  } catch {
    throw new Error(
      'EXPO_PUBLIC_API_URL must be the shared public HTTPS API origin used by the web client.',
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const octets = hostname.split('.').map(Number);
  const isPrivateIpv4 = octets.length === 4
    && octets.every(value => Number.isInteger(value) && value >= 0 && value <= 255)
    && (octets[0] === 0
      || octets[0] === 10
      || octets[0] === 127
      || (octets[0] === 169 && octets[1] === 254)
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
      || (octets[0] === 192 && octets[1] === 168));
  const isLocalHost = hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || ['::1', '0.0.0.0', '10.0.2.2'].includes(hostname)
    || hostname.startsWith('fc')
    || hostname.startsWith('fd')
    || hostname.startsWith('fe80:')
    || hostname.startsWith('fec0:')
    || isPrivateIpv4;
  if (
    parsed.protocol !== 'https:' ||
    isLocalHost ||
    parsed.hostname.includes(';') ||
    parsed.hostname.includes(',') ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      'EXPO_PUBLIC_API_URL must be a public HTTPS origin matching the web API, without a path, query, or fragment.',
    );
  }
  return parsed.origin;
}

function apiUrl(path: string): string {
  return new URL(path, `${getApiOrigin()}/`).toString();
}

async function responseJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(`The server returned an invalid response (HTTP ${response.status}).`);
  }
}

function responseError(payload: unknown, status: number): Error {
  emitProfessionalApprovalNotice(payload);
  const serverMessage = isRecord(payload) && typeof payload.error === 'string'
    ? payload.error
    : `The request failed (HTTP ${status}).`;
  const requestId = status >= 500 && isRecord(payload)
    && typeof payload.requestId === 'string'
    && /^[A-Za-z0-9._-]{8,100}$/.test(payload.requestId)
    ? payload.requestId
    : null;
  const message = requestId ? `${serverMessage} (reference: ${requestId})` : serverMessage;
  if (isRecord(payload) && payload.code === 'PLAN_LIMIT_REACHED') {
    DeviceEventEmitter.emit('makazigo:plan-limit', {
      message,
      limit: typeof payload.limit === 'string' ? payload.limit : null,
      currentUsage: typeof payload.currentUsage === 'number' ? payload.currentUsage : null,
      limitValue: typeof payload.limitValue === 'number' ? payload.limitValue : null,
    });
  }
  return new MarketplaceApiError(message, status, payload);
}

export function resolveMediaUrl(path: string | null, maxWidth?: number): string | null {
  if (!path) return null;
  const url = new URL(path, `${getApiOrigin()}/`);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The server returned an unsupported image URL.');
  }
  if (maxWidth !== undefined) {
    if (!Number.isInteger(maxWidth) || maxWidth < 96 || maxWidth > 2400) {
      throw new Error('The requested image size is invalid.');
    }
    const uploadPath = '/image/upload/';
    const uploadIndex = url.pathname.indexOf(uploadPath);
    if (url.hostname === 'res.cloudinary.com' && uploadIndex >= 0) {
      const transformationIndex = uploadIndex + uploadPath.length;
      url.pathname = `${url.pathname.slice(0, transformationIndex)}w_${maxWidth},c_limit,q_auto,f_auto/${url.pathname.slice(transformationIndex)}`;
    }
  }
  return url.toString();
}

async function fetchWithNetworkError(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
): Promise<Response> {
  const controller = timeoutMs > 0 ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(input, controller ? { ...init, signal: controller.signal } : init);
  } catch (requestError: unknown) {
    if (requestError instanceof Error && requestError.name === 'AbortError') {
      throw new Error('The request timed out. Check your connection, refresh before retrying, and verify whether the change completed.');
    }
    if (requestError instanceof TypeError) {
      throw new Error('No internet connection or server unavailable. Check your connection and try again.');
    }
    throw requestError;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function getJson(path: string, timeoutMs = DEFAULT_API_TIMEOUT_MS): Promise<unknown> {
  const response = await fetchWithNetworkError(apiUrl(path), {
    headers: { Accept: 'application/json' },
    credentials: 'include',
  }, timeoutMs);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  return payload;
}

function parseSessionUser(value: unknown): SessionUser {
  if (!isRecord(value) || !Array.isArray(value.roles)) {
    throw new Error('The server returned an invalid session user.');
  }
  const id = nullableNumber(value.id, 'user id');
  if (id !== null && (!Number.isInteger(id) || id < 1)) {
    throw new Error('The server returned an invalid user id.');
  }

  const roles = value.roles.map((role) => {
    if (typeof role !== 'string') throw new Error('The server returned an invalid user role.');
    return role;
  });
  if (value.activeRole !== undefined && value.activeRole !== null && typeof value.activeRole !== 'string') {
    throw new Error('The server returned an invalid active role.');
  }
  const activeRole = typeof value.activeRole === 'string' ? value.activeRole : roles[0] ?? null;
  if (activeRole !== null && !roles.includes(activeRole)) {
    throw new Error('The server returned an active role the account does not have.');
  }
  const permissions = Array.isArray(value.permissions)
    ? value.permissions.map((permission) => {
      if (typeof permission !== 'string') {
        throw new Error('The server returned invalid account permissions.');
      }
      return permission;
    })
    : [];
  const approvalStatus = value.professionalApprovalStatus;
  if (approvalStatus !== undefined && approvalStatus !== null
    && approvalStatus !== 'pending' && approvalStatus !== 'approved' && approvalStatus !== 'rejected') {
    throw new Error('The server returned an invalid professional approval status.');
  }
  let approvalContact: ApprovalContact | null = null;
  if (value.professionalApprovalContact !== undefined && value.professionalApprovalContact !== null) {
    if (!isRecord(value.professionalApprovalContact)) {
      throw new Error('The server returned invalid administrator contact details.');
    }
    approvalContact = {
      email: nullableString(value.professionalApprovalContact.email, 'approval email'),
      whatsapp: nullableString(value.professionalApprovalContact.whatsapp, 'approval WhatsApp'),
      displayPhone: nullableString(value.professionalApprovalContact.displayPhone, 'approval phone'),
    };
  }

  return {
    id,
    firstName: nullableString(value.firstName, 'first name') ?? '',
    lastName: nullableString(value.lastName, 'last name') ?? '',
    roles,
    activeRole,
    isSubAgent: value.isSubAgent === true,
    isImpersonating: false,
    requirePasswordChange: value.requirePasswordChange === true,
    mfaEnabled: nullableBoolean(value.mfaEnabled, 'multi-factor authentication status') === true,
    permissions,
    avatarUrl: nullableString(value.avatarUrl, 'account avatar'),
    profileImageUrl: nullableString(value.profileImageUrl, 'account profile photo'),
    professionalApprovalStatus: approvalStatus === 'pending' || approvalStatus === 'approved' || approvalStatus === 'rejected'
      ? approvalStatus
      : null,
    professionalApprovalContact: approvalContact,
  };
}

async function getCsrfToken(timeoutMs = DEFAULT_API_TIMEOUT_MS): Promise<string> {
  const payload = await getJson('/api/auth/csrf', timeoutMs);
  if (!isRecord(payload) || typeof payload.token !== 'string' || payload.token.length === 0) {
    throw new Error('The server did not provide a secure request token.');
  }
  return payload.token;
}

async function csrfProtectedJson(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  additionalHeaders: Record<string, string> = {},
  timeoutMs = DEFAULT_API_TIMEOUT_MS,
): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...additionalHeaders,
    'X-CSRF-Token': await getCsrfToken(timeoutMs),
  };
  const send = () => fetchWithNetworkError(apiUrl(path), {
    method,
    headers,
    credentials: 'include',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, timeoutMs);

  let response = await send();
  let payload: unknown = response.status === 204 ? null : await responseJson(response);
  if (response.status === 403 && isRecord(payload) && payload.error === 'Invalid CSRF token') {
    headers['X-CSRF-Token'] = await getCsrfToken(timeoutMs);
    response = await send();
    payload = response.status === 204 ? null : await responseJson(response);
  }
  if (!response.ok) throw responseError(payload, response.status);
  return payload;
}

async function postJson(
  path: string,
  body: Record<string, unknown>,
  csrfProtected: boolean,
  additionalHeaders: Record<string, string> = {},
): Promise<unknown> {
  if (csrfProtected) return csrfProtectedJson(path, 'POST', body, additionalHeaders);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...additionalHeaders,
  };

  const response = await fetchWithNetworkError(apiUrl(path), {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(body),
  }, DEFAULT_API_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  return payload;
}

async function patchJson(path: string, body: Record<string, unknown>): Promise<unknown> {
  return csrfProtectedJson(path, 'PATCH', body);
}

async function deleteJson(path: string): Promise<void> {
  await csrfProtectedJson(path, 'DELETE');
}

export async function getCurrentUser(timeoutMs = DEFAULT_API_TIMEOUT_MS): Promise<SessionUser | null> {
  const payload = await getJson('/api/auth/me', timeoutMs);
  if (!isRecord(payload) || !('user' in payload)) {
    throw new Error('The server returned an invalid session response.');
  }
  if (payload.user === null) return null;
  const user = parseSessionUser(payload.user);
  return { ...user, isImpersonating: payload.impersonating === true };
}

export async function setActiveRole(role: 'agent' | 'property_owner'): Promise<SessionUser> {
  const payload = await csrfProtectedJson('/api/auth/active-role', 'POST', { role });
  if (!isRecord(payload) || !isRecord(payload.user)) {
    throw new Error('The server did not confirm the selected role.');
  }
  return parseSessionUser(payload.user);
}

export async function getTenantProfile(): Promise<TenantProfile> {
  const payload = await getJson('/api/tenant/profile');
  if (!isRecord(payload)
    || !isRecord(payload.profile)
    || !Array.isArray(payload.following)
    || !Array.isArray(payload.wishlist)) {
    throw new Error('The server returned an invalid tenant profile response.');
  }
  const profile = payload.profile;
  const email = nullableString(profile.email, 'profile email');
  if (!email) throw new Error('The server returned incomplete tenant profile details.');
  return {
    id: requiredId(profile.id),
    email,
    firstName: nullableString(profile.firstName, 'profile first name') ?? '',
    lastName: nullableString(profile.lastName, 'profile last name') ?? '',
    phone: nullableString(profile.phone, 'profile phone'),
    city: nullableString(profile.city, 'profile city'),
    bio: nullableString(profile.bio, 'profile bio'),
    avatarUrl: nullableString(profile.avatarUrl, 'profile photo'),
    wishlist: payload.wishlist.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid saved property.');
      return {
        id: requiredId(value.id),
        title: nullableString(value.title, 'saved property title') ?? 'Saved property',
        city: nullableString(value.city, 'saved property city'),
        currency: nullableString(value.currency, 'saved property currency'),
        nightlyPrice: nullableNumber(value.nightlyPrice, 'saved property nightly price'),
        monthlyPrice: nullableNumber(value.monthlyPrice, 'saved property monthly price'),
        coverUrl: nullableString(value.coverUrl, 'saved property cover image'),
      };
    }),
    following: payload.following.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid followed agent.');
      return {
        id: requiredId(value.id),
        firstName: nullableString(value.firstName, 'followed agent first name') ?? '',
        lastName: nullableString(value.lastName, 'followed agent last name') ?? '',
        profileImageUrl: nullableString(value.profileImageUrl, 'followed agent photo'),
        bio: nullableString(value.bio, 'followed agent bio'),
        followers: nullableNumber(value.followers, 'agent follower count') ?? 0,
        badgeLabel: nullableString(value.badgeLabel, 'agent badge'),
      };
    }),
  };
}

export async function updateTenantProfile(input: TenantProfileInput): Promise<Omit<TenantProfile, 'id' | 'email' | 'avatarUrl' | 'wishlist' | 'following'>> {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  const phone = input.phone?.trim() ?? '';
  const city = input.city?.trim() ?? '';
  const bio = input.bio?.trim() ?? '';
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80) {
    throw new Error('First name and last name are required and must be 80 characters or fewer.');
  }
  if (phone && !/^\+?[0-9][0-9\s().-]{6,24}$/.test(phone)) {
    throw new Error('Enter a valid phone number.');
  }
  if (city.length > 100 || bio.length > 5000) {
    throw new Error('City must be 100 characters or fewer and your bio must be 5,000 characters or fewer.');
  }
  const payload = await patchJson('/api/tenant/profile', { firstName, lastName, phone, city, bio });
  if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.profile)) {
    throw new Error('The server did not confirm the profile update.');
  }
  const profile = payload.profile;
  return {
    firstName: nullableString(profile.firstName, 'profile first name') ?? '',
    lastName: nullableString(profile.lastName, 'profile last name') ?? '',
    phone: nullableString(profile.phone, 'profile phone'),
    city: nullableString(profile.city, 'profile city'),
    bio: nullableString(profile.bio, 'profile bio'),
  };
}

export async function uploadTenantProfilePhoto(file: Blob, filename: string): Promise<string> {
  const formData = new FormData();
  formData.append('profilePic', file, filename);
  const response = await fetchWithNetworkError(apiUrl('/api/tenant/profile/photo'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-CSRF-Token': await getCsrfToken(),
    },
    credentials: 'include',
    body: formData,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || typeof payload.avatarUrl !== 'string' || !payload.avatarUrl.trim()) {
    throw new Error('The server returned an invalid profile photo response.');
  }
  return payload.avatarUrl;
}

export async function uploadAdminProfilePhoto(file: Blob, filename: string): Promise<string> {
  const formData = new FormData();
  formData.append('profilePic', file, filename);
  const response = await fetchWithNetworkError(apiUrl('/api/admin/profile/photo'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-CSRF-Token': await getCsrfToken(),
    },
    credentials: 'include',
    body: formData,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || typeof payload.avatarUrl !== 'string' || !payload.avatarUrl.trim()) {
    throw new Error('The server returned an invalid administrator profile photo response.');
  }
  return payload.avatarUrl;
}

export async function getMessageConversations(page = 1): Promise<{ conversations: MessageConversation[]; page: number; limit: number }> {
  if (!Number.isInteger(page) || page < 1) throw new Error('Choose a valid inbox page.');
  const payload = await getJson(`/api/messages?page=${page}&limit=50`);
  if (!isRecord(payload) || !Array.isArray(payload.conversations)) {
    throw new Error('The server returned an invalid inbox response.');
  }
  const responsePage = nullableNumber(payload.page, 'inbox page');
  const limit = nullableNumber(payload.limit, 'inbox page size');
  if (responsePage !== page || limit === null || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('The server returned invalid inbox pagination.');
  }
  return {
    conversations: payload.conversations.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid conversation.');
      const otherDisplayName = nullableString(value.otherDisplayName, 'conversation member name');
      const otherFirstName = nullableString(value.otherFirstName, 'conversation member first name');
      const otherLastName = nullableString(value.otherLastName, 'conversation member last name');
      return {
        id: requiredId(value.conversationId),
        otherUserId: requiredId(value.otherUserId),
        otherDisplayName: otherDisplayName?.trim()
          || [otherFirstName, otherLastName].filter(Boolean).join(' ')
          || 'Makazi Go member',
        otherProfileImageUrl: nullableString(value.otherProfileImageUrl, 'conversation member profile photo'),
        lastMessage: nullableString(value.lastMessage, 'last message') ?? '',
        lastMessageAt: nullableString(value.lastMessageAt, 'last message date'),
        unread: requiredCount(value.unread, 'unread messages'),
      };
    }),
    page: responsePage ?? page,
    limit: limit ?? 100,
  };
}

export async function getConversationMessages(
  conversationId: number,
  page = 1,
): Promise<{ messages: ConversationMessage[]; page: number; limit: number }> {
  if (!Number.isInteger(conversationId) || conversationId < 1) throw new Error('Choose a valid conversation.');
  if (!Number.isInteger(page) || page < 1) throw new Error('Choose a valid conversation page.');
  const payload = await getJson(`/api/messages/${conversationId}?page=${page}&limit=100`);
  if (!isRecord(payload) || !Array.isArray(payload.messages)) {
    throw new Error('The server returned an invalid conversation history.');
  }
  const responsePage = nullableNumber(payload.page, 'conversation page');
  const limit = nullableNumber(payload.limit, 'conversation page size');
  if (responsePage !== page || limit !== 100) {
    throw new Error('The server returned invalid conversation pagination.');
  }
  return {
    messages: payload.messages.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid conversation message.');
      const body = nullableString(value.body, 'message body');
      const createdAt = nullableString(value.createdAt, 'message date');
      if (!body || !createdAt) throw new Error('The server returned an incomplete conversation message.');
      return {
        id: requiredId(value.id),
        body,
        senderId: requiredId(value.senderId),
        createdAt,
        firstName: nullableString(value.firstName, 'message sender first name') ?? '',
        lastName: nullableString(value.lastName, 'message sender last name') ?? '',
        profileImageUrl: nullableString(value.profileImageUrl, 'message sender profile photo'),
      };
    }),
    page: responsePage ?? page,
    limit: limit ?? 50,
  };
}

export async function getUnreadMessageCount(): Promise<number> {
  const payload = await getJson('/api/messages/unread-count');
  if (!isRecord(payload)) throw new Error('The server returned an invalid unread message count.');
  return requiredCount(payload.unread, 'unread messages');
}

export async function getUnreadNotificationCount(): Promise<number> {
  const payload = await getJson('/api/notifications/unread-count');
  if (!isRecord(payload)) throw new Error('The server returned an invalid unread notification count.');
  return requiredCount(payload.unread, 'unread notifications');
}

export async function sendMessage(recipientId: number, body: string): Promise<{ conversationId: number; messageId: number }> {
  const message = body.trim();
  if (!Number.isInteger(recipientId) || recipientId < 1) throw new Error('Choose a valid message recipient.');
  if (!message || message.length > 2000) throw new Error('Message must be between 1 and 2,000 characters.');
  const payload = await postJson('/api/messages', { recipientId, body: message }, true);
  if (!isRecord(payload)) throw new Error('The server returned an invalid message receipt.');
  return {
    conversationId: requiredId(payload.conversationId),
    messageId: requiredId(payload.messageId),
  };
}

export async function getUserBlockStatus(userId: number): Promise<boolean> {
  if (!Number.isInteger(userId) || userId < 1) throw new Error('Choose a valid user.');
  const payload = await getJson(`/api/users/${userId}/block`);
  if (!isRecord(payload) || typeof payload.blocked !== 'boolean') {
    throw new Error('The server returned an invalid user block status.');
  }
  return payload.blocked;
}

export async function setUserBlocked(userId: number, blocked: boolean): Promise<void> {
  if (!Number.isInteger(userId) || userId < 1) throw new Error('Choose a valid user.');
  if (blocked) {
    const payload = await postJson(`/api/users/${userId}/block`, {}, true);
    if (!isRecord(payload) || payload.blocked !== true) {
      throw new Error('The server did not confirm the user was blocked.');
    }
    return;
  }
  const response = await fetchWithNetworkError(apiUrl(`/api/users/${userId}/block`), {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      'X-CSRF-Token': await getCsrfToken(),
    },
    credentials: 'include',
  });
  if (response.status === 204) return;
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  throw new Error('The server returned an unexpected response while unblocking the user.');
}

export async function reportUser(userId: number, reason: string, details?: string): Promise<void> {
  if (!Number.isInteger(userId) || userId < 1) throw new Error('Choose a valid user to report.');
  const normalizedReason = reason.trim();
  const normalizedDetails = details?.trim() ?? '';
  if (!normalizedReason || normalizedReason.length > 120 || normalizedDetails.length > 1000) {
    throw new Error('Enter a report reason of 1–120 characters and details of no more than 1,000 characters.');
  }
  await postJson('/api/reports', {
    entityType: 'user',
    entityId: userId,
    reason: normalizedReason,
    details: normalizedDetails || undefined,
  }, true);
}

export async function getSystemNotifications(page = 1): Promise<{
  notifications: SystemNotification[];
  unread: number;
  page: number;
  limit: number;
}> {
  if (!Number.isInteger(page) || page < 1) throw new Error('Choose a valid notifications page.');
  const payload = await getJson(`/api/notifications?page=${page}&limit=50`);
  if (!isRecord(payload) || !Array.isArray(payload.notifications)) {
    throw new Error('The server returned an invalid notifications response.');
  }
  const responsePage = nullableNumber(payload.page, 'notifications page');
  const limit = nullableNumber(payload.limit, 'notifications page size');
  if (responsePage !== page || limit === null || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('The server returned invalid notifications pagination.');
  }
  return {
    notifications: payload.notifications.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid notification.');
      const type = nullableString(value.type, 'notification type');
      const title = nullableString(value.title, 'notification title');
      const body = nullableString(value.body, 'notification body');
      const createdAt = nullableString(value.createdAt, 'notification date');
      if (!type || !title || !createdAt) throw new Error('The server returned an incomplete notification.');
      return {
        id: requiredId(value.id),
        type,
        title,
        body: body ?? '',
        data: value.data,
        readAt: nullableString(value.readAt, 'notification read date'),
        createdAt,
      };
    }),
    unread: requiredCount(payload.unread, 'unread notifications'),
    page: responsePage ?? page,
    limit: limit ?? 50,
  };
}

export async function getSystemNotificationUnreadCount(): Promise<number> {
  const payload = await getJson('/api/notifications/unread-count');
  if (!isRecord(payload)) {
    throw new Error('The server returned an invalid unread notifications response.');
  }
  return requiredCount(payload.unread, 'unread notifications');
}

export async function markSystemNotificationsRead(): Promise<void> {
  const payload = await postJson('/api/notifications/read', {}, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the notifications were marked as read.');
  }
}

export async function registerNotificationDevice(
  token: string,
  platform: 'ios' | 'android',
): Promise<void> {
  if (!/^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,230}\]$/.test(token)) {
    throw new Error('The device returned an invalid push token.');
  }
  const payload = await postJson('/api/notifications/device', { token, platform }, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm push notifications were enabled.');
  }
}

export async function getNotificationDeviceStatus(): Promise<{ enabled: boolean }> {
  const payload = await getJson('/api/notifications/device');
  if (!isRecord(payload) || typeof payload.enabled !== 'boolean') {
    throw new Error('The server returned an invalid push notification status.');
  }
  return { enabled: payload.enabled };
}

export async function unregisterNotificationDevice(token: string): Promise<void> {
  if (!/^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]{8,230}\]$/.test(token)) {
    throw new Error('The device returned an invalid push token.');
  }
  const payload = await csrfProtectedJson('/api/notifications/device', 'DELETE', { token });
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm push notifications were disabled.');
  }
}

function parseNotificationPreferences(value: unknown): NotificationPreferences {
  if (!isRecord(value)) {
    throw new Error('The server returned invalid notification preferences.');
  }
  const enabled = (key: keyof NotificationPreferences): boolean => {
    const preference = nullableBoolean(value[key], `notification preference ${key}`);
    if (preference === null) {
      throw new Error('The server returned incomplete notification preferences.');
    }
    return preference;
  };
  return {
    saved_searches: enabled('saved_searches'),
    price_drops: enabled('price_drops'),
    booking_updates: enabled('booking_updates'),
    messages: enabled('messages'),
    followed_agents: enabled('followed_agents'),
    marketing: enabled('marketing'),
    listing_updates: enabled('listing_updates'),
    organization_updates: enabled('organization_updates'),
    subscription_updates: enabled('subscription_updates'),
  };
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const payload = await getJson('/api/account/notification-preferences');
  if (!isRecord(payload)) throw new Error('The server returned an invalid preferences response.');
  return parseNotificationPreferences(payload.preferences);
}

export async function updateNotificationPreferences(
  preferences: NotificationPreferences,
): Promise<NotificationPreferences> {
  const payload = await patchJson('/api/account/notification-preferences', preferences);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the notification preference update.');
  }
  return parseNotificationPreferences(payload.preferences);
}

export async function changeAccountPassword(
  currentPassword: string,
  password: string,
  requireCurrentPassword = true,
): Promise<void> {
  const characterTypes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/]
    .filter((pattern) => pattern.test(password)).length;
  if ((requireCurrentPassword && !currentPassword)
    || password.length < 12
    || password.length > 200
    || characterTypes < 3) {
    throw new Error(requireCurrentPassword
      ? 'Enter your current password and a new password with at least 12 characters using three character types.'
      : 'Use a new password with at least 12 characters and three character types.');
  }
  const payload = await postJson('/api/account/change-password', { currentPassword, password }, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the password change.');
  }
}

export async function beginTwoFactorSetup(): Promise<{ secret: string; otpauth: string }> {
  const payload = await postJson('/api/auth/mfa/setup', {}, true);
  if (!isRecord(payload) || typeof payload.secret !== 'string' || typeof payload.otpauth !== 'string') {
    throw new Error('The server returned an invalid authenticator setup response.');
  }
  return { secret: payload.secret, otpauth: payload.otpauth };
}

export async function enableTwoFactor(code: string): Promise<void> {
  if (!/^\d{6,8}$/.test(code.trim())) throw new Error('Enter the current 6–8 digit authenticator code.');
  const payload = await postJson('/api/auth/mfa/enable', { code: code.trim() }, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm two-factor authentication.');
  }
}

export async function disableTwoFactor(password: string, code: string): Promise<void> {
  if (!password) throw new Error('Enter your password to disable two-factor authentication.');
  if (!/^\d{6,8}$/.test(code.trim())) throw new Error('Enter the current 6–8 digit authenticator code.');
  const payload = await postJson('/api/auth/mfa/disable', {
    currentPassword: password,
    code: code.trim(),
  }, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the two-factor change.');
  }
}

export async function requestAccountDeletion(password: string, reason: string): Promise<void> {
  if (!password) throw new Error('Enter your password to request account deletion.');
  const response = await fetchWithNetworkError(apiUrl('/api/account'), {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': await getCsrfToken(),
    },
    credentials: 'include',
    body: JSON.stringify({ password, reason: reason.trim().slice(0, 500) }),
  });
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the account deletion request.');
  }
}

export async function setListingSaved(listingId: number, saved: boolean): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) {
    throw new Error('Choose a valid property.');
  }
  if (saved) {
    const payload = await postJson(`/api/listings/${listingId}/save`, {}, true);
    if (!isRecord(payload) || payload.saved !== true) {
      throw new Error('The server did not confirm that the property was saved.');
    }
    return;
  }
  await deleteJson(`/api/listings/${listingId}/save`);
}

export async function removeListingFromWishlist(listingId: number): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) {
    throw new Error('Choose a valid property.');
  }
  await deleteJson(`/api/listings/${listingId}/wishlist`);
}

export async function setListingLiked(listingId: number, liked: boolean): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) {
    throw new Error('Choose a valid property.');
  }
  if (liked) {
    await postJson(`/api/listings/${listingId}/like`, {}, true);
  } else {
    await deleteJson(`/api/listings/${listingId}/like`);
  }
}

export async function reportListing(listingId: number, reason: string, details = ''): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) {
    throw new Error('Choose a valid property.');
  }
  await postJson('/api/reports', {
    entityType: 'listing',
    entityId: listingId,
    reason: reason.trim().slice(0, 120),
    details: details.trim().slice(0, 500),
  }, true);
}

export async function getAgentDirectory(page = 1, query = '', sort = 'popular'): Promise<{
  agents: AgentDirectoryItem[];
  page: number;
  limit: number;
  hasMore: boolean;
}> {
  if (!Number.isInteger(page) || page < 1) throw new Error('Choose a valid results page.');
  const normalizedQuery = query.trim().slice(0, 100);
  const params = new URLSearchParams({ page: String(page), sort });
  if (normalizedQuery) params.set('q', normalizedQuery);
  const payload = await getJson(`/api/agents?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.agents)) {
    throw new Error('The server returned an invalid agent directory response.');
  }
  const responsePage = nullableNumber(payload.page, 'agent results page');
  const limit = nullableNumber(payload.limit, 'agent results page size');
  if (
    responsePage !== page || limit === null || !Number.isInteger(limit)
    || limit < 1 || limit > 100
  ) {
    throw new Error('The server returned invalid agent directory pagination.');
  }
  const agents = payload.agents.map((value): AgentDirectoryItem => {
    if (!isRecord(value)) throw new Error('The server returned an invalid agent.');
    return {
      id: requiredId(value.id),
      firstName: nullableString(value.firstName, 'agent first name') ?? 'Makazi',
      lastName: nullableString(value.lastName, 'agent last name') ?? 'Go',
      city: nullableString(value.city, 'agent city'),
      agencyName: nullableString(value.agencyName, 'agent agency'),
      organizationNames: nullableString(value.organizationNames, 'agent organizations'),
      profileImageUrl: nullableString(value.profileImageUrl, 'agent photo'),
      bio: nullableString(value.bio, 'agent biography'),
      online: value.online === true || value.online === 1,
      badgeLabel: nullableString(value.badgeLabel, 'agent badge'),
      followers: nullableNumber(value.followers, 'agent followers') ?? 0,
      listings: nullableNumber(value.listings, 'agent listings') ?? 0,
      rating: nullableNumber(value.rating, 'agent rating') ?? 0,
      reviewCount: nullableNumber(value.reviewCount, 'agent review count') ?? 0,
    };
  });
  return {
    page: responsePage,
    limit,
    hasMore: agents.length === limit,
    agents,
  };
}

export type OwnerDirectoryItem = {
  id: number;
  firstName: string;
  lastName: string;
  city: string | null;
  profileImageUrl: string | null;
  bio: string | null;
  organizationNames: string | null;
  organizationCount: number;
  propertyCount: number;
};

export async function getOwnerDirectory(
  page = 1,
  query = '',
  sort = 'popular',
): Promise<{ owners: OwnerDirectoryItem[]; page: number; limit: number; hasMore: boolean }> {
  if (!Number.isInteger(page) || page < 1) throw new Error('Choose a valid results page.');
  const normalizedQuery = query.trim().slice(0, 100);
  const params = new URLSearchParams({ page: String(page), sort });
  if (normalizedQuery) params.set('q', normalizedQuery);
  const payload = await getJson(`/api/owners?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.owners)) {
    throw new Error('The server returned an invalid owner directory response.');
  }
  const responsePage = nullableNumber(payload.page, 'owner results page');
  const limit = nullableNumber(payload.limit, 'owner results page size');
  if (responsePage !== page || limit === null || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('The server returned invalid owner directory pagination.');
  }
  const owners = payload.owners.map((value): OwnerDirectoryItem => {
    if (!isRecord(value)) throw new Error('The server returned an invalid owner profile.');
    return {
      id: requiredId(value.id),
      firstName: nullableString(value.firstName, 'owner first name') ?? 'Makazi',
      lastName: nullableString(value.lastName, 'owner last name') ?? 'Go',
      city: nullableString(value.city, 'owner city'),
      profileImageUrl: nullableString(value.profileImageUrl, 'owner photo'),
      bio: nullableString(value.bio, 'owner biography'),
      organizationNames: nullableString(value.organizationNames, 'public owner organizations'),
      organizationCount: nullableNumber(value.organizationCount, 'public organization count') ?? 0,
      propertyCount: nullableNumber(value.propertyCount, 'public property count') ?? 0,
    };
  });
  return { owners, page: responsePage, limit, hasMore: owners.length === limit };
}

export async function searchMarketplace(query: string, type: MarketplaceSearchType): Promise<MarketplaceSearchResults> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return { listings: [], agents: [] };
  const payload = await getJson(`/api/search?type=${type}&q=${encodeURIComponent(cleanQuery)}`);
  if (!isRecord(payload) || payload.type !== type) {
    throw new Error('The server returned an invalid marketplace search response.');
  }
  if (type === 'agent') {
    if (!Array.isArray(payload.agents)) throw new Error('The server returned invalid agent search results.');
    return {
      listings: [],
      agents: payload.agents.map((value): AgentDirectoryItem => {
        if (!isRecord(value)) throw new Error('The server returned an invalid agent search result.');
        return {
          id: requiredId(value.id),
          firstName: nullableString(value.firstName, 'agent first name') ?? 'Makazi',
          lastName: nullableString(value.lastName, 'agent last name') ?? 'Go',
          city: nullableString(value.city, 'agent city'),
          agencyName: nullableString(value.agencyName, 'agent agency'),
          organizationNames: nullableString(value.organizationNames, 'agent organizations'),
          profileImageUrl: nullableString(value.profileImageUrl, 'agent photo'),
          bio: nullableString(value.bio, 'agent biography'),
          online: false,
          badgeLabel: nullableString(value.badgeLabel, 'agent badge'),
          followers: nullableNumber(value.followers, 'agent followers') ?? 0,
          listings: 0,
          rating: 0,
          reviewCount: 0,
        };
      }),
    };
  }
  if (!Array.isArray(payload.listings)) throw new Error('The server returned invalid property search results.');
  return { listings: payload.listings.map(parseListing), agents: [] };
}

export async function getLiveMarketplaceListings(): Promise<LiveMarketplaceListing[]> {
  const payload = await getJson('/api/marketplace/live');
  if (!isRecord(payload) || !Array.isArray(payload.listings)) {
    throw new Error('The server returned an invalid marketplace activity response.');
  }
  return payload.listings.map((value): LiveMarketplaceListing => {
    if (!isRecord(value)) throw new Error('The server returned an invalid trending property.');
    const title = nullableString(value.title, 'trending property title');
    if (!title) throw new Error('The server returned a trending property without a title.');
    return {
      id: requiredId(value.id),
      title,
      city: nullableString(value.city, 'trending property city'),
      currency: nullableString(value.currency, 'trending property currency'),
      nightlyPrice: nullableNumber(value.nightlyPrice, 'trending property nightly price'),
      monthlyPrice: nullableNumber(value.monthlyPrice, 'trending property monthly price'),
      rating: nullableNumber(value.rating, 'trending property rating'),
      reviewCount: nullableNumber(value.reviewCount, 'trending property review count'),
      updatedAt: nullableString(value.updatedAt, 'trending property update time'),
      firstName: nullableString(value.firstName, 'trending agent first name') ?? '',
      lastName: nullableString(value.lastName, 'trending agent last name') ?? '',
      profileImageUrl: nullableString(value.profileImageUrl, 'trending agent photo'),
      online: value.online === true || value.online === 1,
      coverUrl: nullableString(value.coverUrl, 'trending property cover image'),
    };
  });
}

export async function setAgentFollowed(agentId: number, followed: boolean): Promise<void> {
  if (!Number.isSafeInteger(agentId) || agentId < 1) {
    throw new Error('Choose a valid agent profile.');
  }
  if (followed) {
    await postJson(`/api/agents/${agentId}/follow`, {}, true);
  } else {
    await deleteJson(`/api/agents/${agentId}/follow`);
  }
}

export async function updateAgentProfile(input: {
  firstName: string;
  lastName: string;
  phone: string;
  city: string;
  bio: string;
}): Promise<void> {
  const payload = await patchJson('/api/agent/profile', input);
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the profile update.');
}

export async function updateAgentProfessionalDetails(input: {
  specializations: string[];
  serviceAreas: string[];
}): Promise<void> {
  const payload = await patchJson('/api/agent/professional-profile', input);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the professional profile update.');
  }
}

export async function getAgentProfessionalDetails(): Promise<AgentProfessionalDetails> {
  const payload = await getJson('/api/agent/professional-profile');
  if (!isRecord(payload) || !isRecord(payload.profile)) {
    throw new Error('The server returned an invalid professional profile.');
  }
  const profile = payload.profile;
  return {
    specializations: Array.isArray(profile.specializations)
      ? profile.specializations.filter((value): value is string => typeof value === 'string')
      : [],
    serviceAreas: Array.isArray(profile.serviceAreas)
      ? profile.serviceAreas.filter((value): value is string => typeof value === 'string')
      : [],
    identityVerified: profile.identityVerified === true,
    businessStatus: nullableString(profile.businessStatus, 'business verification status'),
    businessType: nullableString(profile.businessType, 'business type'),
    businessName: nullableString(profile.businessName, 'business name'),
  };
}

export async function uploadAgentProfilePhoto(file: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append('profilePic', file, filename);
  const response = await fetchWithNetworkError(apiUrl('/api/agent/profile/photo'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || typeof payload.profileImageUrl !== 'string') {
    throw new Error('The server returned an invalid profile photo response.');
  }
  return payload.profileImageUrl;
}

export async function getAgentTeamSettings(): Promise<AgentTeamSettings> {
  const payload = await getJson('/api/agent/settings');
  if (!isRecord(payload) || !Array.isArray(payload.permissions) || !Array.isArray(payload.subagents)) {
    throw new Error('The server returned invalid team settings.');
  }
  return {
    ownerName: isRecord(payload.owner)
      ? [payload.owner.firstName, payload.owner.lastName].filter((part) => typeof part === 'string').join(' ')
      : '',
    permissions: payload.permissions.map((item) => {
      if (!isRecord(item) || typeof item.key !== 'string' || typeof item.label !== 'string') {
        throw new Error('The server returned an invalid team permission.');
      }
      return { key: item.key, label: item.label };
    }),
    subagents: payload.subagents.map((item) => {
      if (!isRecord(item) || !Array.isArray(item.permissions)) throw new Error('The server returned an invalid team member.');
      return {
        id: requiredId(item.id),
        userId: requiredId(item.userId),
        label: nullableString(item.label, 'sub-agent label') ?? '',
        status: nullableString(item.status, 'sub-agent status') ?? 'pending',
        email: nullableString(item.email, 'sub-agent email') ?? '',
        firstName: nullableString(item.firstName, 'sub-agent first name') ?? '',
        lastName: nullableString(item.lastName, 'sub-agent last name') ?? '',
        permissions: item.permissions.map((permission) => {
          if (typeof permission !== 'string') throw new Error('The server returned an invalid team permission.');
          return permission;
        }),
      };
    }),
  };
}

export async function getOwnerDashboard(): Promise<OwnerDashboard> {
  const payload = await getJson('/api/owner/dashboard');
  if (!isRecord(payload) || !isRecord(payload.identity) || !isRecord(payload.summary) || !Array.isArray(payload.listings)) {
    throw new Error('The server returned an invalid owner dashboard.');
  }
  const organization = isRecord(payload.organization) ? parseOwnerOrganization(payload.organization) : null;
  const identity = payload.identity;
  const summary = payload.summary;
  return {
    identity: {
      status: nullableString(identity.status, 'identity status') || 'not_submitted',
      expiresAt: nullableString(identity.expiresAt, 'identity expiry'),
      documentType: nullableString(identity.documentType, 'identity document type'),
    },
    organization,
    publicProfileEnabled: nullableBoolean(payload.publicProfileEnabled, 'public profile visibility') ?? false,
    canPublishDirectly: payload.canPublishDirectly === true,
    summary: {
      totalListings: Number(summary.totalListings) || 0,
      publishedListings: Number(summary.publishedListings) || 0,
      pendingListings: Number(summary.pendingListings) || 0,
      teamMembers: Number(summary.teamMembers) || 0,
      pendingBookings: Number(summary.pendingBookings) || 0,
    },
    listings: payload.listings.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid owner listing.');
      return {
        id: requiredId(value.id),
        title: nullableString(value.title, 'owner listing title') || 'Untitled property',
        slug: nullableString(value.slug, 'owner listing slug'),
        status: nullableString(value.status, 'owner listing status') || 'unknown',
        city: nullableString(value.city, 'owner listing city'),
        updatedAt: nullableString(value.updatedAt, 'owner listing update time'),
        propertyGroupId: value.propertyGroupId == null ? null : requiredId(value.propertyGroupId),
        propertyGroupName: nullableString(value.propertyGroupName, 'owner property group name'),
        propertyVerificationStatus: nullableString(value.propertyVerificationStatus, 'property verification status') || 'unverified',
        agentInvitationStatus: nullableString(value.agentInvitationStatus, 'agent invitation status'),
        managingAgentId: value.managingAgentId == null ? null : requiredId(value.managingAgentId),
      };
    }),
  };
}

export async function getOwnerPropertyGroups(): Promise<OwnerPropertyGroup[]> {
  const payload = await getJson('/api/owner/property-groups');
  if (!isRecord(payload) || !Array.isArray(payload.groups)) {
    throw new Error('The server returned an invalid owner property-group list.');
  }
  return payload.groups.map((value): OwnerPropertyGroup => {
    if (!isRecord(value)) throw new Error('The server returned an invalid owner property group.');
    return {
      id: requiredId(value.id),
      name: nullableString(value.name, 'property group name') || '',
      description: nullableString(value.description, 'property group description'),
      city: nullableString(value.city, 'property group city'),
      region: nullableString(value.region, 'property group region'),
      propertyType: nullableString(value.propertyType, 'property group category') || 'house',
      businessId: value.businessId == null ? null : requiredId(value.businessId),
      businessName: nullableString(value.businessName, 'property group organization'),
      unitCount: Number(value.unitCount) || 0,
      publishedUnitCount: Number(value.publishedUnitCount) || 0,
      coverUrl: nullableString(value.coverUrl, 'property group cover'),
    };
  });
}

export async function createOwnerPropertyGroup(input: {
  name: string;
  propertyType: string;
  description: string;
  city: string;
  region: string;
  businessId?: number;
}): Promise<OwnerPropertyGroup> {
  const payload = await postJson('/api/owner/property-groups', input, true);
  if (!isRecord(payload) || !isRecord(payload.group)) {
    throw new Error('The server did not confirm property-group creation.');
  }
  const [group] = [payload.group].map((value): OwnerPropertyGroup => {
    if (!isRecord(value)) throw new Error('The server returned an invalid property group.');
    return {
      id: requiredId(value.id),
      name: nullableString(value.name, 'property group name') || '',
      description: nullableString(value.description, 'property group description'),
      city: nullableString(value.city, 'property group city'),
      region: nullableString(value.region, 'property group region'),
      propertyType: nullableString(value.propertyType, 'property group category') || 'house',
      businessId: value.businessId == null ? null : requiredId(value.businessId),
      businessName: nullableString(value.businessName, 'property group organization'),
      unitCount: Number(value.unitCount) || 0,
      publishedUnitCount: Number(value.publishedUnitCount) || 0,
      coverUrl: nullableString(value.coverUrl, 'property group cover'),
    };
  });
  return group;
}

export async function getPropertyGroupDetails(id: number): Promise<PropertyGroupDetails> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid property group.');
  const payload = await getJson(`/api/property-groups/${id}/details`);
  if (!isRecord(payload) || !isRecord(payload.group) || !Array.isArray(payload.units)) {
    throw new Error('The server returned invalid property group details.');
  }
  const group = payload.group;
  return {
    group: {
      id: requiredId(group.id),
      name: nullableString(group.name, 'property group name') || '',
      description: nullableString(group.description, 'property group description'),
      city: nullableString(group.city, 'property group city'),
      region: nullableString(group.region, 'property group region'),
      propertyType: nullableString(group.propertyType, 'property group category') || 'property',
      ownerName: nullableString(group.ownerName, 'property group owner') || 'Property owner',
      unitCount: Number(group.unitCount) || 0,
    },
    units: payload.units.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid property unit.');
      return {
        id: requiredId(value.id),
        title: nullableString(value.title, 'unit title') || 'Property unit',
        description: nullableString(value.description, 'unit description'),
        city: nullableString(value.city, 'unit city'),
        neighborhood: nullableString(value.neighborhood, 'unit neighborhood'),
        currency: nullableString(value.currency, 'unit currency'),
        transactionType: nullableString(value.transactionType, 'unit transaction type'),
        salePrice: nullableNumber(value.salePrice, 'unit sale price'),
        nightlyPrice: nullableNumber(value.nightlyPrice, 'unit nightly price'),
        monthlyPrice: nullableNumber(value.monthlyPrice, 'unit monthly price'),
        yearlyPrice: nullableNumber(value.yearlyPrice, 'unit yearly price'),
        bedrooms: nullableNumber(value.bedrooms, 'unit bedrooms'),
        bathrooms: nullableNumber(value.bathrooms, 'unit bathrooms'),
        maxGuests: nullableNumber(value.maxGuests, 'unit maximum guests'),
        rating: nullableNumber(value.rating, 'unit rating'),
        reviewCount: nullableNumber(value.reviewCount, 'unit review count'),
        coverUrl: nullableString(value.coverUrl, 'unit cover'),
      };
    }),
  };
}

function parseOwnerOrganization(value: Record<string, unknown>): OwnerOrganization {
  const status = nullableString(value.status, 'organization status');
  if (status !== 'pending' && status !== 'verified' && status !== 'rejected') {
    throw new Error('The server returned an unsupported owner organization status.');
  }
  const documents = Array.isArray(value.documents) ? value.documents.map((item): OwnerBusinessDocument => {
    if (!isRecord(item)) throw new Error('The server returned an invalid organization document.');
    const type = nullableString(item.documentType, 'organization document type');
    if (type !== 'registration_certificate' && type !== 'tax_certificate' && type !== 'business_license') {
      throw new Error('The server returned an unsupported organization document type.');
    }
    return {
      id: requiredId(item.id),
      documentType: type,
      filename: nullableString(item.filename, 'organization document filename') || '',
      createdAt: nullableString(item.createdAt, 'organization document date'),
    };
  }) : [];
  return {
    id: requiredId(value.id),
    legalName: nullableString(value.legalName, 'organization name') || '',
    registrationNumber: nullableString(value.registrationNumber, 'registration number'),
    licenseNumber: nullableString(value.licenseNumber, 'business license number'),
    taxIdentifier: nullableString(value.taxIdentifier, 'tax identifier'),
    countryCode: nullableString(value.countryCode, 'country code'),
    status,
    directPublishEnabled: value.directPublishEnabled === true,
    publicProfileEnabled: value.publicProfileEnabled === true,
    publicDescription: nullableString(value.publicDescription, 'organization public description') || '',
    profileImageUrl: nullableString(value.profileImageUrl, 'organization profile image'),
    documents,
  };
}

export async function getOwnerOrganizations(): Promise<OwnerOrganizations> {
  const payload = await getJson('/api/owner/organizations');
  if (!isRecord(payload) || !Array.isArray(payload.organizations) || !isRecord(payload.subscription)) {
    throw new Error('The server returned an invalid organization list.');
  }
  const organizations = payload.organizations.map((value): OwnerManagedOrganization => {
    if (!isRecord(value) || !Array.isArray(value.properties) || !Array.isArray(value.agents)) {
      throw new Error('The server returned an invalid organization record.');
    }
    const organization = parseOwnerOrganization(value);
    return {
      ...organization,
      properties: value.properties.map((item) => {
        if (!isRecord(item)) throw new Error('The server returned an invalid organization property.');
        return {
          id: requiredId(item.id),
          title: nullableString(item.title, 'property title') || 'Untitled property',
          slug: nullableString(item.slug, 'property slug'),
          status: nullableString(item.status, 'property status') || 'unknown',
          bookingMode: nullableString(item.bookingMode, 'property booking mode') || 'request',
          transactionType: nullableString(item.transactionType, 'property transaction type') || 'stay',
          propertyType: nullableString(item.propertyType, 'property category') || 'property',
          city: nullableString(item.city, 'property city'),
          agentUserId: item.agentUserId === null || item.agentUserId === undefined
            ? null
            : requiredId(item.agentUserId),
        };
      }),
      agents: value.agents.map((item): OwnerManagedOrganization['agents'][number] => {
        if (!isRecord(item)) throw new Error('The server returned an invalid organization agent.');
        const source = item.source === 'owner_created' || item.source === 'independent' ? item.source : null;
        if (!source) throw new Error('The server returned an unsupported organization agent source.');
        return {
          assignmentId: requiredId(item.assignmentId),
          userId: requiredId(item.userId),
          label: nullableString(item.label, 'agent label') || '',
          status: nullableString(item.status, 'agent status') || 'pending',
          email: nullableString(item.email, 'agent email') || '',
          firstName: nullableString(item.firstName, 'agent first name') || '',
          lastName: nullableString(item.lastName, 'agent last name') || '',
          profileImageUrl: nullableString(item.profileImageUrl, 'agent profile image'),
          city: nullableString(item.city, 'agent city'),
          source,
          organizationRole: item.organizationRole === 'manager' ? 'manager' : 'agent',
          canManageOrganization: item.canManageOrganization === true,
          canManageProperties: item.canManageProperties === true,
          accessRequestStatus: item.accessRequestStatus === 'pending'
            || item.accessRequestStatus === 'approved'
            || item.accessRequestStatus === 'declined'
            ? item.accessRequestStatus
            : null,
          requestedOrganizationRole: item.requestedOrganizationRole === 'manager'
            || item.requestedOrganizationRole === 'agent'
            ? item.requestedOrganizationRole
            : null,
          requestedCanManageProperties: item.requestedCanManageProperties === true
            ? true
            : item.requestedCanManageProperties === false
              ? false
              : null,
          accessRequestedAt: nullableString(item.accessRequestedAt, 'organization access request date'),
        };
      }),
    };
  });
  return {
    organizations,
    organizationLimit: requiredAgentCount(payload.organizationLimit, 'organization plan limit'),
    subscription: {
      planName: nullableString(payload.subscription.planName, 'owner plan name') || 'Freemium Owner',
      planKey: nullableString(payload.subscription.planKey, 'owner plan key'),
    },
  };
}

export async function submitOwnerOrganization(input: {
  businessId?: number;
  legalName: string;
  registrationNumber: string;
  licenseNumber: string;
  taxIdentifier: string;
  countryCode: string;
  documents: Record<OwnerBusinessDocument['documentType'], { file: Blob; filename: string }>;
}): Promise<OwnerOrganization> {
  const form = new FormData();
  if (input.businessId) form.append('businessId', String(input.businessId));
  form.append('legalName', input.legalName.trim());
  form.append('registrationNumber', input.registrationNumber.trim());
  form.append('licenseNumber', input.licenseNumber.trim());
  form.append('taxIdentifier', input.taxIdentifier.trim());
  form.append('countryCode', input.countryCode.trim().toUpperCase());
  for (const [type, document] of Object.entries(input.documents)) {
    form.append(type, document.file, document.filename);
  }
  const response = await fetchWithNetworkError(apiUrl('/api/owner/organizations'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || !isRecord(payload.organization)) {
    throw new Error('The server did not confirm the owner organization submission.');
  }
  return parseOwnerOrganization(payload.organization);
}

export async function setOwnerOrganizationPublicity(
  businessId: number,
  publicProfileEnabled: boolean,
  publicDescription: string,
): Promise<void> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  const payload = await patchJson(`/api/owner/organizations/${businessId}`, {
    publicProfileEnabled,
    publicDescription,
  });
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the organization visibility update.');
}

export async function uploadOwnerOrganizationProfileImage(
  businessId: number,
  file: Blob,
  filename: string,
): Promise<string> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  const form = new FormData();
  form.append('profilePic', file, filename);
  const response = await fetchWithNetworkError(apiUrl(`/api/owner/organizations/${businessId}/profile-image`), {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the organization profile image update.');
  }
  const profileImageUrl = nullableString(payload.profileImageUrl, 'organization profile image');
  if (!profileImageUrl) throw new Error('The server returned no organization profile image URL.');
  return profileImageUrl;
}

export async function linkOwnerPropertyToOrganization(
  businessId: number,
  listingId: number,
  linked: boolean,
): Promise<void> {
  if (!Number.isSafeInteger(businessId) || businessId < 1 || !Number.isSafeInteger(listingId) || listingId < 1) {
    throw new Error('Choose a valid organization and property.');
  }
  const payload = await patchJson(`/api/owner/organizations/${businessId}/properties/${listingId}`, { linked });
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the property assignment.');
}

export async function assignOrganizationListingAgent(
  businessId: number,
  listingId: number,
  agentId: number | null,
): Promise<void> {
  const payload = await patchJson(
    `/api/owner/organizations/${businessId}/properties/${listingId}/agent`,
    { agentId },
  );
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the listing agent assignment.');
  }
}

export async function inviteAgentToOrganization(
  businessId: number,
  input: {
    agentId?: number;
    contact?: string;
    organizationRole: 'manager' | 'agent';
    canManageProperties?: boolean;
  },
): Promise<void> {
  if (!Number.isSafeInteger(businessId) || businessId < 1
    || (!Number.isSafeInteger(input.agentId) && !input.contact?.trim())) {
    throw new Error('Choose a valid organization and agent contact.');
  }
  const payload = await postJson(`/api/owner/organizations/${businessId}/agents`, {
    ...input,
  }, true);
  if (!isRecord(payload) || payload.status !== 'pending') throw new Error('The server did not confirm the organization invitation.');
}

export async function updateOrganizationAgent(
  businessId: number,
  invitationId: number,
  input: {
    status?: 'revoked' | 'suspended' | 'accepted';
    organizationRole?: 'manager' | 'agent';
    canManageOrganization?: boolean;
    canManageProperties?: boolean;
    accessRequestDecision?: 'approved' | 'declined';
  },
): Promise<void> {
  const payload = await patchJson(`/api/owner/organizations/${businessId}/agents/${invitationId}`, input);
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the organization agent update.');
}

export type PublicOrganization = {
  id: number;
  legalName: string;
  publicDescription: string;
  profileImageUrl: string | null;
  countryCode: string | null;
  owner: { id: number; firstName: string; lastName: string };
  properties: {
    id: number;
    title: string;
    slug: string | null;
    city: string | null;
    bookingMode: string;
    transactionType: string;
    nightlyPrice: number | null;
    monthlyPrice: number | null;
    yearlyPrice: number | null;
    salePrice: number | null;
    currency: string;
    propertyType: string;
  }[];
  agents: {
    id: number;
    firstName: string;
    lastName: string;
    avatarUrl: string | null;
    city: string | null;
    source: string;
  }[];
};

export async function getPublicOrganization(businessId: number): Promise<PublicOrganization> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  const payload = await getJson(`/api/organizations/${businessId}`);
  if (!isRecord(payload) || !isRecord(payload.organization)) {
    throw new Error('The server returned an invalid public organization profile.');
  }
  const organization = payload.organization;
  const owner = organization.owner;
  const properties = organization.properties;
  const agents = organization.agents;
  if (!isRecord(owner) || !Array.isArray(properties) || !Array.isArray(agents)) {
    throw new Error('The server returned an invalid public organization profile.');
  }
  return {
    id: requiredId(organization.id),
    legalName: nullableString(organization.legalName, 'organization name') || '',
    publicDescription: nullableString(organization.publicDescription, 'organization description') || '',
    profileImageUrl: nullableString(organization.profileImageUrl, 'organization profile image'),
    countryCode: nullableString(organization.countryCode, 'organization country code'),
    owner: {
      id: requiredId(owner.id),
      firstName: nullableString(owner.firstName, 'owner first name') || '',
      lastName: nullableString(owner.lastName, 'owner last name') || '',
    },
    properties: properties.map((item) => {
      if (!isRecord(item)) throw new Error('The server returned an invalid public organization property.');
      return {
        id: requiredId(item.id),
        title: nullableString(item.title, 'property title') || '',
        slug: nullableString(item.slug, 'property slug'),
        city: nullableString(item.city, 'property city'),
        bookingMode: nullableString(item.bookingMode, 'property booking mode') || 'request',
        transactionType: nullableString(item.transactionType, 'property transaction type') || 'stay',
        nightlyPrice: nullableNumber(item.nightlyPrice, 'nightly price'),
        monthlyPrice: nullableNumber(item.monthlyPrice, 'monthly price'),
        yearlyPrice: nullableNumber(item.yearlyPrice, 'yearly price'),
        salePrice: nullableNumber(item.salePrice, 'sale price'),
        currency: nullableString(item.currency, 'property currency') || 'TZS',
        propertyType: nullableString(item.propertyType, 'property category') || 'property',
      };
    }),
    agents: agents.map((item) => {
      if (!isRecord(item)) throw new Error('The server returned an invalid public organization agent.');
      return {
        id: requiredId(item.id),
        firstName: nullableString(item.firstName, 'agent first name') || '',
        lastName: nullableString(item.lastName, 'agent last name') || '',
        avatarUrl: nullableString(item.avatarUrl, 'agent avatar'),
        city: nullableString(item.city, 'agent city'),
        source: nullableString(item.source, 'agent source') || 'agent',
      };
    }),
  };
}

export type OrganizationInvitation = {
  id: number;
  organizationId: number;
  status: string;
  organizationRole: 'manager' | 'agent';
  canManageOrganization: boolean;
  canManageProperties: boolean;
  invitedAt: string;
  respondedAt: string | null;
  organizationName: string;
  organizationStatus: string;
  profileImageUrl: string | null;
  ownerName: string;
  inviterName: string;
  accessRequestStatus: 'pending' | 'approved' | 'declined' | null;
  requestedOrganizationRole: 'manager' | 'agent' | null;
  requestedCanManageProperties: boolean | null;
  accessRequestedAt: string | null;
};

export async function getOrganizationInvitations(): Promise<OrganizationInvitation[]> {
  const payload = await getJson('/api/agent/organization-invitations');
  if (!isRecord(payload) || !Array.isArray(payload.invitations)) throw new Error('The server returned an invalid organization invitation list.');
  return payload.invitations.map((item): OrganizationInvitation => {
    if (!isRecord(item)) throw new Error('The server returned an invalid organization invitation.');
    return {
      id: requiredId(item.id),
      organizationId: requiredId(item.organizationId),
      status: nullableString(item.status, 'organization invitation status') || 'pending',
      organizationRole: item.organizationRole === 'manager' ? 'manager' : 'agent',
      canManageOrganization: item.canManageOrganization === true,
      canManageProperties: item.canManageProperties === true,
      invitedAt: nullableString(item.invitedAt, 'invitation date') || '',
      respondedAt: nullableString(item.respondedAt, 'invitation response date'),
      organizationName: nullableString(item.organizationName, 'organization name') || '',
      organizationStatus: nullableString(item.organizationStatus, 'organization status') || 'unknown',
      profileImageUrl: nullableString(item.profileImageUrl, 'organization profile image'),
      ownerName: nullableString(item.ownerName, 'organization owner name') || 'Organization owner',
      inviterName: nullableString(item.inviterName, 'organization inviter name') || 'Organization manager',
      accessRequestStatus: item.accessRequestStatus === 'pending'
        || item.accessRequestStatus === 'approved'
        || item.accessRequestStatus === 'declined'
        ? item.accessRequestStatus
        : null,
      requestedOrganizationRole: item.requestedOrganizationRole === 'manager'
        || item.requestedOrganizationRole === 'agent'
        ? item.requestedOrganizationRole
        : null,
      requestedCanManageProperties: item.requestedCanManageProperties === true
        ? true
        : item.requestedCanManageProperties === false
          ? false
          : null,
      accessRequestedAt: nullableString(item.accessRequestedAt, 'access request date'),
    };
  });
}

export async function decideOrganizationInvitation(id: number, status: 'accepted' | 'declined'): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid organization invitation.');
  const payload = await postJson(`/api/agent/organization-invitations/${id}/decision`, { status }, true);
  if (!isRecord(payload) || payload.status !== status) throw new Error('The server did not confirm your organization invitation response.');
}

export type AgentOrganizationDetails = {
  organization: {
    id: number;
    legalName: string;
    publicDescription: string;
    profileImageUrl: string | null;
    countryCode: string | null;
    status: string;
    ownerId: number;
    ownerName: string;
  };
  access: {
    invitationId: number;
    organizationRole: 'manager' | 'agent';
    canManageOrganization: boolean;
    canManageProperties: boolean;
    accessRequestStatus: 'pending' | 'approved' | 'declined' | null;
    requestedOrganizationRole: 'manager' | 'agent' | null;
    requestedCanManageProperties: boolean | null;
    accessRequestedAt: string | null;
  };
  properties: {
    id: number;
    title: string;
    city: string | null;
    status: string;
    transactionType: string | null;
    bookingMode: string | null;
    assignedAgentId: number | null;
    propertyType: string;
    canManage: boolean;
  }[];
  members: {
    id: number;
    userId: number;
    status: string;
    organizationRole: 'manager' | 'agent';
    canManageOrganization: boolean;
    canManageProperties: boolean;
    accessRequestStatus: 'pending' | 'approved' | 'declined' | null;
    requestedOrganizationRole: 'manager' | 'agent' | null;
    requestedCanManageProperties: boolean | null;
    accessRequestedAt: string | null;
    profileImageUrl: string | null;
    name: string;
  }[];
};

export async function getAgentOrganization(businessId: number): Promise<AgentOrganizationDetails> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  const payload = await getJson(`/api/agent/organizations/${businessId}`);
  if (!isRecord(payload) || !isRecord(payload.organization) || !isRecord(payload.access)
    || !Array.isArray(payload.properties) || !Array.isArray(payload.members)) {
    throw new Error('The server returned an invalid organization workspace.');
  }
  const organization = payload.organization;
  const access = payload.access;
  return {
    organization: {
      id: requiredId(organization.id),
      legalName: nullableString(organization.legalName, 'organization name') || 'Organization',
      publicDescription: nullableString(organization.publicDescription, 'organization description') || '',
      profileImageUrl: nullableString(organization.profileImageUrl, 'organization profile image'),
      countryCode: nullableString(organization.countryCode, 'organization country'),
      status: nullableString(organization.status, 'organization status') || 'unknown',
      ownerId: requiredId(organization.ownerId),
      ownerName: nullableString(organization.ownerName, 'organization owner name') || 'Organization owner',
    },
    access: {
      invitationId: requiredId(access.invitationId),
      organizationRole: access.organizationRole === 'manager' ? 'manager' : 'agent',
      canManageOrganization: access.canManageOrganization === true,
      canManageProperties: access.canManageProperties === true,
      accessRequestStatus: access.accessRequestStatus === 'pending'
        || access.accessRequestStatus === 'approved'
        || access.accessRequestStatus === 'declined'
        ? access.accessRequestStatus
        : null,
      requestedOrganizationRole: access.requestedOrganizationRole === 'manager'
        || access.requestedOrganizationRole === 'agent'
        ? access.requestedOrganizationRole
        : null,
      requestedCanManageProperties: access.requestedCanManageProperties === true
        ? true
        : access.requestedCanManageProperties === false
          ? false
          : null,
      accessRequestedAt: nullableString(access.accessRequestedAt, 'access request date'),
    },
    properties: payload.properties.map((item): AgentOrganizationDetails['properties'][number] => {
      if (!isRecord(item)) throw new Error('The server returned an invalid organization property.');
      return {
        id: requiredId(item.id),
        title: nullableString(item.title, 'property title') || 'Untitled property',
        city: nullableString(item.city, 'property city'),
        status: nullableString(item.status, 'property status') || 'unknown',
        transactionType: nullableString(item.transactionType, 'property transaction type'),
        bookingMode: nullableString(item.bookingMode, 'property booking mode'),
        assignedAgentId: item.assignedAgentId === null || item.assignedAgentId === undefined
          ? null
          : requiredId(item.assignedAgentId),
        propertyType: nullableString(item.propertyType, 'property category') || 'Property',
        canManage: item.canManage === true,
      };
    }),
    members: payload.members.map((item): AgentOrganizationDetails['members'][number] => {
      if (!isRecord(item)) throw new Error('The server returned an invalid organization member.');
      return {
        id: requiredId(item.id),
        userId: requiredId(item.userId),
        status: nullableString(item.status, 'organization member status') || 'unknown',
        organizationRole: item.organizationRole === 'manager' ? 'manager' : 'agent',
        canManageOrganization: item.canManageOrganization === true,
        canManageProperties: item.canManageProperties === true,
        accessRequestStatus: item.accessRequestStatus === 'pending'
          || item.accessRequestStatus === 'approved'
          || item.accessRequestStatus === 'declined'
          ? item.accessRequestStatus
          : null,
        requestedOrganizationRole: item.requestedOrganizationRole === 'manager'
          || item.requestedOrganizationRole === 'agent'
          ? item.requestedOrganizationRole
          : null,
        requestedCanManageProperties: item.requestedCanManageProperties === true
          ? true
          : item.requestedCanManageProperties === false
            ? false
            : null,
        accessRequestedAt: nullableString(item.accessRequestedAt, 'access request date'),
        profileImageUrl: nullableString(item.profileImageUrl, 'member profile image'),
        name: nullableString(item.name, 'member name') || 'Agent',
      };
    }),
  };
}

export async function requestAgentOrganizationAccess(
  businessId: number,
  input: { organizationRole: 'manager' | 'agent'; canManageProperties: boolean },
): Promise<void> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  const payload = await postJson(`/api/agent/organizations/${businessId}/access-requests`, input, true);
  if (!isRecord(payload) || payload.accessRequestStatus !== 'pending') {
    throw new Error('The server did not confirm your organization access request.');
  }
}

export async function inviteAgentToOwnerListing(listingId: number, agentId: number): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1 || !Number.isSafeInteger(agentId) || agentId < 1) {
    throw new Error('Choose a valid property and agent.');
  }
  const payload = await postJson(`/api/owner/listings/${listingId}/invite-agent`, { agentId }, true);
  if (!isRecord(payload) || payload.status !== 'pending') {
    throw new Error('The server did not confirm the agent invitation.');
  }
}

export async function decideOwnerListingInvitation(
  invitationId: number,
  status: 'accepted' | 'declined',
): Promise<void> {
  if (!Number.isSafeInteger(invitationId) || invitationId < 1) {
    throw new Error('Choose a valid property invitation.');
  }
  const payload = await postJson(`/api/agent/invitations/${invitationId}/decision`, { status }, true);
  if (!isRecord(payload) || payload.ok !== true || payload.status !== status) {
    throw new Error('The server did not confirm your property invitation response.');
  }
}

export async function revokeAgentFromOwnerListing(listingId: number): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) throw new Error('Choose a valid property.');
  const payload = await postJson(`/api/owner/listings/${listingId}/revoke-agent`, {}, true);
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the agent access removal.');
}

export async function getOwnerListingAccessRequests(): Promise<OwnerListingAccessRequest[]> {
  const payload = await getJson('/api/owner/access-requests');
  if (!isRecord(payload) || !Array.isArray(payload.requests)) {
    throw new Error('The server returned an invalid property access-request list.');
  }
  return payload.requests.map((value): OwnerListingAccessRequest => {
    if (!isRecord(value)) throw new Error('The server returned an invalid property access request.');
    return {
      id: requiredId(value.id),
      listingId: requiredId(value.listingId),
      agentId: requiredId(value.agentId),
      title: nullableString(value.title, 'requested property title') || 'Untitled property',
      city: nullableString(value.city, 'requested property city'),
      firstName: nullableString(value.firstName, 'requesting agent first name'),
      lastName: nullableString(value.lastName, 'requesting agent last name'),
      email: nullableString(value.email, 'requesting agent email'),
      profileImageUrl: nullableString(value.profileImageUrl, 'requesting agent photo'),
      requestedAt: nullableString(value.requestedAt, 'access request date'),
    };
  });
}

export async function decideOwnerListingAccessRequest(
  requestId: number,
  status: 'accepted' | 'declined',
  permissions: string[] = [],
): Promise<void> {
  if (!Number.isSafeInteger(requestId) || requestId < 1) throw new Error('Choose a valid property access request.');
  const payload = await postJson(`/api/owner/access-requests/${requestId}/decision`, { status, permissions }, true);
  if (!isRecord(payload) || payload.ok !== true || payload.status !== status) {
    throw new Error('The server did not confirm the property access decision.');
  }
}

export async function setOwnerPublicProfileEnabled(enabled: boolean): Promise<void> {
  const payload = await patchJson('/api/owner/profile', { publicProfileEnabled: enabled });
  if (!isRecord(payload) || payload.ok !== true || payload.publicProfileEnabled !== enabled) {
    throw new Error('The server did not confirm the owner profile visibility update.');
  }
}

export async function requestAgentListingAccess(listingId: number): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) throw new Error('Choose a valid property.');
  const payload = await postJson(`/api/agent/listings/${listingId}/request-management`, {}, true);
  if (!isRecord(payload) || payload.ok !== true || payload.status !== 'pending') {
    throw new Error('The server did not confirm your access request.');
  }
}

export async function createAgentSubagent(input: {
  businessId?: number;
  email: string;
  phone: string;
  location: string;
  firstName: string;
  lastName: string;
  label: string;
  password: string;
  permissions: string[];
  profilePic?: { file: Blob; filename: string } | null;
}): Promise<void> {
  const form = new FormData();
  for (const [key, value] of Object.entries(input)) {
    if (key === 'profilePic' || value === undefined || value === null) continue;
    form.append(key, Array.isArray(value) ? JSON.stringify(value) : String(value));
  }
  if (input.profilePic) form.append('profilePic', input.profilePic.file, input.profilePic.filename);
  const response = await fetchWithNetworkError(apiUrl('/api/agent/subagents'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || !Number.isSafeInteger(Number(payload.id)) || payload.pendingApproval !== true) {
    throw new Error('The server did not confirm sub-agent registration.');
  }
}

export async function updateAgentSubagent(
  subaccountId: number,
  permissions: string[],
  status?: 'active' | 'suspended' | 'revoked',
): Promise<void> {
  if (!Number.isSafeInteger(subaccountId) || subaccountId < 1 || !permissions.length) {
    throw new Error('Keep at least one sub-agent permission enabled.');
  }
  const payload = await patchJson(`/api/agent/subagents/${subaccountId}`, { permissions, ...(status ? { status } : {}) });
  if (!isRecord(payload) || payload.ok !== true) throw new Error('The server did not confirm the team update.');
}

export async function getAgentPostListings(): Promise<AgentPostListing[]> {
  const payload = await getJson('/api/agent/posts/listings');
  if (!isRecord(payload) || !Array.isArray(payload.listings)) throw new Error('The server returned an invalid post listing list.');
  return payload.listings.map((item): AgentPostListing => {
    if (!isRecord(item)) throw new Error('The server returned an invalid post listing.');
    return {
      id: requiredId(item.id),
      title: nullableString(item.title, 'post listing title') ?? '',
      city: nullableString(item.city, 'post listing city'),
    };
  });
}

export async function createAgentPost(input: {
  listingId: number;
  postType: 'new_listing' | 'price_drop' | 'fresh_photos' | 'now_available';
  caption: string;
  amenityTags: { en: string; sw: string }[];
}): Promise<void> {
  const payload = await postJson('/api/agent/posts', input, true);
  if (!isRecord(payload) || payload.status !== 'pending_review') {
    throw new Error('The server did not confirm post submission for review.');
  }
}

export async function getRecommendedProfessionals(location = ''): Promise<RecommendedProfessional[]> {
  const params = new URLSearchParams();
  if (location.trim()) params.set('location', location.trim().slice(0, 100));
  const suffix = params.size ? `?${params.toString()}` : '';
  let payload: unknown;
  try {
    payload = await getJson(`/api/recommendations/professionals${suffix}`);
  } catch (error) {
    if (
      !(error instanceof MarketplaceApiError)
      || error.status !== 404
      || !error.message.includes('Makazi Go API route not found')
    ) {
      throw error;
    }

    const [agentDirectory, ownerDirectory] = await Promise.all([
      getAgentDirectory(1, '', 'popular'),
      getOwnerDirectory(1, '', 'popular'),
    ]);
    const agents = agentDirectory.agents.map((agent): RecommendedProfessional => ({
      id: agent.id,
      role: 'agent',
      firstName: agent.firstName,
      lastName: agent.lastName,
      city: agent.city,
      profileImageUrl: agent.profileImageUrl,
      rating: agent.rating,
      reviewCount: agent.reviewCount,
      listingCount: agent.listings,
      identityVerified: false,
      recommendationReason: 'Popular agent',
    }));
    const owners = ownerDirectory.owners.map((owner): RecommendedProfessional => ({
      id: owner.id,
      role: 'property_owner',
      firstName: owner.firstName,
      lastName: owner.lastName,
      city: owner.city,
      profileImageUrl: owner.profileImageUrl,
      rating: 0,
      reviewCount: 0,
      listingCount: owner.propertyCount,
      identityVerified: false,
      recommendationReason: 'Active property owner',
    }));
    const professionals: RecommendedProfessional[] = [];
    for (let index = 0; index < Math.max(agents.length, owners.length); index += 1) {
      if (agents[index]) professionals.push(agents[index]);
      if (owners[index]) professionals.push(owners[index]);
      if (professionals.length >= 12) break;
    }
    return professionals;
  }
  if (!isRecord(payload) || !Array.isArray(payload.professionals)) {
    throw new Error('The server returned invalid professional recommendations.');
  }
  return payload.professionals.map((value): RecommendedProfessional => {
    if (!isRecord(value)) {
      throw new Error('The server returned an invalid recommended professional.');
    }
    const role = nullableString(value.role, 'professional role');
    if (role !== 'agent' && role !== 'property_owner') {
      throw new Error('The server returned an unsupported professional role.');
    }
    const reason = nullableString(value.recommendationReason, 'recommendation reason');
    if (!reason) {
      throw new Error('The server returned a recommended professional without a reason.');
    }
    return {
      id: requiredId(value.id),
      role,
      firstName: nullableString(value.firstName, 'professional first name') || '',
      lastName: nullableString(value.lastName, 'professional last name') || '',
      city: nullableString(value.city, 'professional city'),
      profileImageUrl: nullableString(value.profileImageUrl, 'professional photo'),
      rating: nullableNumber(value.rating, 'professional rating') || 0,
      reviewCount: nullableNumber(value.reviewCount, 'professional review count') || 0,
      listingCount: nullableNumber(value.listingCount, 'professional listing count') || 0,
      identityVerified: value.identityVerified === true || value.identityVerified === 1,
      recommendationReason: reason,
    };
  });
}

export async function getRecommendationPreferences(): Promise<RecommendationPreferences> {
  const payload = await getJson('/api/me/recommendation-preferences');
  if (!isRecord(payload) || typeof payload.enabled !== 'boolean') {
    throw new Error('The server returned invalid recommendation preferences.');
  }
  return { enabled: payload.enabled };
}

export async function setRecommendationPersonalization(enabled: boolean): Promise<boolean> {
  const payload = await csrfProtectedJson('/api/me/recommendation-preferences', 'PATCH', { enabled });
  if (!isRecord(payload) || payload.enabled !== enabled) {
    throw new Error('The server did not confirm the recommendation preference.');
  }
  return enabled;
}

export async function clearRecommendationHistory(): Promise<void> {
  const payload = await csrfProtectedJson('/api/me/recommendation-history', 'DELETE');
  if (!isRecord(payload) || payload.cleared !== true) {
    throw new Error('The server did not confirm that recommendation history was cleared.');
  }
}

export async function setListingNotInterested(listingId: number): Promise<void> {
  const payload = await csrfProtectedJson('/api/recommendations/feedback', 'POST', {
    listingId,
    feedback: 'not_interested',
  });
  if (!isRecord(payload) || requiredId(payload.listingId) !== listingId
    || payload.feedback !== 'not_interested') {
    throw new Error('The server did not confirm recommendation feedback.');
  }
}

export async function getSavedListings(): Promise<SavedListing[]> {
  const payload = await getJson('/api/account/saved-listings');
  if (!isRecord(payload) || !Array.isArray(payload.listings)) {
    throw new Error('The server returned an invalid saved-properties response.');
  }
  return payload.listings.map((value): SavedListing => {
    if (!isRecord(value)) throw new Error('The server returned an invalid saved property.');
    const title = nullableString(value.title, 'saved property title');
    const listingStatus = nullableString(value.listingStatus, 'saved property status');
    if (!title || !listingStatus) {
      throw new Error('The server returned incomplete saved-property details.');
    }
    return {
      id: requiredId(value.id),
      title,
      city: nullableString(value.city, 'saved property city'),
      neighborhood: nullableString(value.neighborhood, 'saved property neighborhood'),
      currency: nullableString(value.currency, 'saved property currency'),
      transactionType: nullableString(value.transactionType, 'saved property transaction type'),
      salePrice: nullableNumber(value.salePrice, 'saved property sale price'),
      nightlyPrice: nullableNumber(value.nightlyPrice, 'saved property nightly price'),
      monthlyPrice: nullableNumber(value.monthlyPrice, 'saved property monthly price'),
      yearlyPrice: nullableNumber(value.yearlyPrice, 'saved property yearly price'),
      rating: nullableNumber(value.rating, 'saved property rating'),
      reviewCount: nullableNumber(value.reviewCount, 'saved property review count'),
      liked: value.liked === true || value.liked === 1,
      listingStatus,
      coverUrl: nullableString(value.coverUrl, 'saved property cover image'),
    };
  });
}

export async function getAgentSummary(): Promise<AgentSummary> {
  const payload = await getJson('/api/agent/summary');
  if (!isRecord(payload)) {
    throw new Error('The server returned an invalid agent summary.');
  }
  return {
    assignedListings: requiredAgentCount(payload.assignedListings, 'assigned listings'),
    pendingBookings: requiredAgentCount(payload.pendingBookings, 'pending bookings'),
    verificationStatus: requiredAgentCount(payload.verificationStatus, 'pending verifications'),
  };
}

export async function getAgentMonetizationPlans(audience?: string): Promise<{
  plans: AgentMonetizationPlan[];
  checkoutAvailable: boolean;
}> {
  const query = audience ? `?audience=${encodeURIComponent(audience)}` : '';
  const payload = await getJson(`/api/agent/monetization-plans${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.plans) || typeof payload.checkoutAvailable !== 'boolean') {
    throw new Error('The server returned an invalid professional plans response.');
  }
  const plans = payload.plans.map((value): AgentMonetizationPlan => {
    if (!isRecord(value)) throw new Error('The server returned an invalid professional plan.');
    const planKey = nullableString(value.planKey, 'plan key');
    const name = nullableString(value.name, 'plan name');
    const audience = nullableString(value.audience, 'plan audience');
    const description = nullableString(value.description, 'plan description');
    const priceAmount = nullableNumber(value.priceAmount, 'plan price');
    const currency = nullableString(value.currency, 'plan currency');
    const billingInterval = value.billingInterval;
    if (!planKey || !name || !audience || !description || priceAmount === null || !currency
      || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')) {
      throw new Error('The server returned incomplete professional plan details.');
    }
    return {
      planKey,
      name,
      audience,
      description,
      priceAmount,
      currency,
      billingInterval,
      features: value.features ?? null,
    };
  });
  return { plans, checkoutAvailable: payload.checkoutAvailable };
}

export async function getAgentSubscriptions(audience?: string): Promise<AgentSubscription[]> {
  const query = audience ? `?audience=${encodeURIComponent(audience)}` : '';
  const payload = await getJson(`/api/agent/subscriptions${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.subscriptions)) {
    throw new Error('The server returned an invalid professional subscriptions response.');
  }
  return payload.subscriptions.map((value): AgentSubscription => {
    if (!isRecord(value)) throw new Error('The server returned an invalid professional subscription.');
    const billingInterval = value.billingInterval;
    const pendingPaymentMethod = nullableString(value.pendingPaymentMethod, 'pending payment method');
    const planKey = nullableString(value.planKey, 'subscription plan key');
    const planName = nullableString(value.planName, 'subscription plan name');
    const currency = nullableString(value.currency, 'subscription currency');
    const status = nullableString(value.status, 'subscription status');
    const amount = nullableNumber(value.amount, 'subscription amount');
    if (!planKey || !planName || !currency || !status || amount === null
      || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')
      || (pendingPaymentMethod !== null && pendingPaymentMethod !== 'hosted' && pendingPaymentMethod !== 'wallet_push')) {
      throw new Error('The server returned incomplete professional subscription details.');
    }
    return {
      id: requiredId(value.id),
      planKey,
      planName,
      amount,
      currency,
      billingInterval,
      status,
      startsAt: nullableString(value.startsAt, 'subscription start date'),
      expiresAt: nullableString(value.expiresAt, 'subscription expiry date'),
      pendingPaymentOrderId: nullableString(value.pendingPaymentOrderId, 'pending payment order id'),
      pendingPaymentMethod,
      pendingPaymentCheckoutUrl: nullableString(value.pendingPaymentCheckoutUrl, 'pending payment checkout URL'),
    };
  });
}

export async function createAgentSubscriptionCheckout(
  planKey: string,
  method: 'hosted' | 'wallet_push',
): Promise<SelcomCheckout> {
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(planKey)) throw new Error('Choose a valid professional plan.');
  return parseSelcomCheckout(await postJson(
    `/api/agent/monetization-plans/${encodeURIComponent(planKey)}/checkout`,
    { method },
    true,
  ));
}

export async function getTenantMonetizationPlans(): Promise<{
  plans: AgentMonetizationPlan[];
  checkoutAvailable: boolean;
}> {
  const payload = await getJson('/api/account/monetization-plans');
  if (!isRecord(payload) || !Array.isArray(payload.plans) || typeof payload.checkoutAvailable !== 'boolean') {
    throw new Error('The server returned an invalid tenant plans response.');
  }
  const plans = payload.plans.map((value): AgentMonetizationPlan => {
    if (!isRecord(value)) throw new Error('The server returned an invalid tenant plan.');
    const planKey = nullableString(value.planKey, 'plan key');
    const name = nullableString(value.name, 'plan name');
    const description = nullableString(value.description, 'plan description');
    const priceAmount = nullableNumber(value.priceAmount, 'plan price');
    const currency = nullableString(value.currency, 'plan currency');
    const billingInterval = value.billingInterval;
    if (!planKey || !name || !description || priceAmount === null || !currency
      || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')) {
      throw new Error('The server returned incomplete tenant plan details.');
    }
    return {
      planKey,
      name,
      audience: 'tenants',
      description,
      priceAmount,
      currency,
      billingInterval,
      features: value.features ?? {},
    };
  });
  return { plans, checkoutAvailable: payload.checkoutAvailable };
}

export async function getTenantSubscriptions(): Promise<AgentSubscription[]> {
  const payload = await getJson('/api/account/subscriptions');
  if (!isRecord(payload) || !Array.isArray(payload.subscriptions)) {
    throw new Error('The server returned an invalid tenant subscriptions response.');
  }
  return payload.subscriptions.map((value): AgentSubscription => {
    if (!isRecord(value)) throw new Error('The server returned an invalid tenant subscription.');
    const billingInterval = value.billingInterval;
    const pendingPaymentMethod = nullableString(value.pendingPaymentMethod, 'pending payment method');
    const amount = nullableNumber(value.amount, 'subscription amount');
    if (amount === null || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')
      || (pendingPaymentMethod !== null && pendingPaymentMethod !== 'hosted' && pendingPaymentMethod !== 'wallet_push')) {
      throw new Error('The server returned incomplete tenant subscription details.');
    }
    return {
      id: requiredId(value.id),
      planKey: nullableString(value.planKey, 'subscription plan key') || '',
      planName: nullableString(value.planName, 'subscription plan name') || '',
      amount,
      currency: nullableString(value.currency, 'subscription currency') || 'TZS',
      billingInterval,
      status: nullableString(value.status, 'subscription status') || 'unknown',
      startsAt: nullableString(value.startsAt, 'subscription start date'),
      expiresAt: nullableString(value.expiresAt, 'subscription expiry date'),
      pendingPaymentOrderId: nullableString(value.pendingPaymentOrderId, 'pending payment order ID'),
      pendingPaymentMethod,
      pendingPaymentCheckoutUrl: nullableString(value.pendingPaymentCheckoutUrl, 'pending payment checkout URL'),
    };
  });
}

export async function createTenantSubscriptionCheckout(
  planKey: string,
  method: 'hosted' | 'wallet_push',
): Promise<SelcomCheckout> {
  if (!/^[A-Za-z0-9._-]{1,60}$/.test(planKey)) throw new Error('Choose a valid tenant plan.');
  return parseSelcomCheckout(await postJson(
    `/api/account/monetization-plans/${encodeURIComponent(planKey)}/checkout`,
    { method },
    true,
  ));
}

export async function getAgentListings(audience?: 'agents' | 'owners'): Promise<AgentListing[]> {
  const path = audience ? `/api/host/listings?audience=${encodeURIComponent(audience)}` : '/api/host/listings';
  const payload = await getJson(path);
  if (!isRecord(payload) || !Array.isArray(payload.listings)) {
    throw new Error('The server returned an invalid agent listings response.');
  }
  return payload.listings.map(parseAgentListing);
}

export async function createAgentListing(
  input: AgentListingInput,
  document: Blob,
  documentFilename: string,
  media: { file: Blob; filename: string; caption?: string }[],
): Promise<{ id: number; status: string; directPublished: boolean }> {
  if (media.length < 5 || media.length > 10) {
    throw new Error('Choose between five and ten property photos or videos.');
  }
  const readiness = await getJson('/api/ready');
  if (!isRecord(readiness) || readiness.ok !== true) {
    throw new Error('The listing service is not ready yet. Please wait a moment and try again.');
  }
  const form = new FormData();
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value)) form.append(key, value.join(','));
    else if (typeof value === 'boolean') form.append(key, value ? 'true' : 'false');
    else if (key === 'categoryDetails') form.append(key, JSON.stringify(value));
    else form.append(key, String(value));
  }
  form.append('document', document, documentFilename);
  media.forEach(({ file, filename, caption }, index) => {
    form.append('media', file, filename);
    form.append(`caption${index}`, String(caption || '').trim().slice(0, 255));
  });
  const response = await fetchWithNetworkError(apiUrl('/api/agent/listings'), {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'X-CSRF-Token': await getCsrfToken(),
    },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || (payload.status !== 'pending_review' && payload.status !== 'published')) {
    throw new Error('The server did not confirm listing submission.');
  }
  return {
    id: requiredId(payload.id),
    status: payload.status,
    directPublished: payload.directPublished === true,
  };
}

export async function updateAgentListing(id: number, input: AgentListingInput): Promise<string> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid property.');
  const payload = await patchJson(`/api/agent/listings/${id}`, {
    title: input.title,
    description: input.description,
    propertyType: input.propertyType,
    transactionType: input.transactionType,
    rentalMode: input.rentalMode,
    city: input.city,
    addressLine1: input.addressLine1,
    latitude: input.latitude.trim() || null,
    longitude: input.longitude.trim() || null,
    region: input.region,
    district: input.district,
    neighborhood: input.neighborhood,
    salePrice: input.salePrice || null,
    nightlyPrice: input.nightlyPrice || null,
    monthlyPrice: input.monthlyPrice || null,
    yearlyPrice: input.yearlyPrice || null,
    bedrooms: input.bedrooms || '0',
    beds: input.beds || '0',
    bathrooms: input.bathrooms || '1',
    maxGuests: input.maxGuests || '1',
    propertySize: input.propertySize || null,
    furnished: input.furnished || null,
    plotSize: input.plotSize || null,
    plotSizeUnit: input.plotSizeUnit || null,
    landUse: input.landUse || null,
    titleStatus: input.titleStatus || null,
    floorArea: input.floorArea || null,
    commercialUse: input.commercialUse || null,
    structureType: input.structureType || null,
    privacyType: input.privacyType || null,
    bookingMode: input.bookingMode,
    categoryDetails: input.categoryDetails,
    amenities: input.amenities.join(','),
  });
  if (!isRecord(payload) || payload.ok !== true || typeof payload.status !== 'string') {
    throw new Error('The server did not confirm the property update.');
  }
  return payload.status;
}

export async function archiveAgentListing(id: number): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid property.');
  const response = await fetchWithNetworkError(apiUrl(`/api/agent/listings/${id}`), {
    method: 'DELETE',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
  });
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || payload.ok !== true || payload.status !== 'archived') {
    throw new Error('The server did not confirm the listing was archived.');
  }
}

export async function updateAgentListingAvailability(id: number, available: boolean): Promise<string> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid property.');
  const payload = await patchJson(`/api/agent/listings/${id}/availability`, { available });
  if (!isRecord(payload) || payload.ok !== true || typeof payload.status !== 'string') {
    throw new Error('The server did not confirm the availability change.');
  }
  return payload.status;
}

export async function getBlockedDateRanges(listingId: number): Promise<BlockedDateRange[]> {
  if (!Number.isSafeInteger(listingId) || listingId < 1) throw new Error('Choose a valid property.');
  const payload = await getJson(`/api/agent/listings/${listingId}/blocked-dates`);
  if (!isRecord(payload) || !Array.isArray(payload.blockedDates)) {
    throw new Error('The server returned invalid blocked date ranges.');
  }
  return payload.blockedDates.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid blocked date range.');
    return {
      id: requiredId(value.id),
      availableFrom: requiredString(value.availableFrom, 'blocked date start'),
      availableTo: requiredString(value.availableTo, 'blocked date end'),
      note: nullableString(value.note, 'blocked date note'),
    };
  });
}

export async function addBlockedDateRange(input: {
  listingId: number;
  availableFrom: string;
  availableTo: string;
  note?: string;
}): Promise<BlockedDateRange> {
  if (!Number.isSafeInteger(input.listingId) || input.listingId < 1) throw new Error('Choose a valid property.');
  const payload = await csrfProtectedJson(
    `/api/agent/listings/${input.listingId}/blocked-dates`,
    'POST',
    { availableFrom: input.availableFrom, availableTo: input.availableTo, note: input.note || '' },
  );
  if (!isRecord(payload) || !isRecord(payload.blockedDate)) {
    throw new Error('The server did not confirm the blocked date range.');
  }
  const value = payload.blockedDate;
  return {
    id: requiredId(value.id),
    availableFrom: requiredString(value.availableFrom, 'blocked date start'),
    availableTo: requiredString(value.availableTo, 'blocked date end'),
    note: nullableString(value.note, 'blocked date note'),
  };
}

export async function removeBlockedDateRange(listingId: number, availabilityId: number): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1
    || !Number.isSafeInteger(availabilityId) || availabilityId < 1) {
    throw new Error('Choose a valid property and date range.');
  }
  const payload = await csrfProtectedJson(
    `/api/agent/listings/${listingId}/blocked-dates/${availabilityId}`,
    'DELETE',
  );
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm removing the blocked date range.');
  }
}

export async function uploadAgentListingMedia(
  listingId: number,
  files: { file: Blob; filename: string }[],
): Promise<void> {
  if (!Number.isSafeInteger(listingId) || listingId < 1 || files.length < 1 || files.length > 10) {
    throw new Error('Choose one to ten property photos.');
  }
  const form = new FormData();
  files.forEach(({ file, filename }) => form.append('images', file, filename));
  const response = await fetchWithNetworkError(apiUrl(`/api/listings/${listingId}/media`), {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
    credentials: 'include',
    body: form,
  }, UPLOAD_REQUEST_TIMEOUT_MS);
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  if (!isRecord(payload) || !Array.isArray(payload.files) || payload.files.length !== files.length) {
    throw new Error('The server did not confirm all property photos were uploaded.');
  }
}

export async function getAgentBookings(bookingId?: number): Promise<AgentBooking[]> {
  if (bookingId !== undefined && (!Number.isSafeInteger(bookingId) || bookingId < 1)) {
    throw new Error('Choose a valid booking request.');
  }
  const path = bookingId === undefined
    ? '/api/agent/bookings'
    : `/api/agent/bookings?bookingId=${encodeURIComponent(bookingId)}`;
  const payload = await getJson(path);
  if (!isRecord(payload) || !Array.isArray(payload.bookings)) {
    throw new Error('The server returned an invalid agent bookings response.');
  }
  const onlinePaymentAvailable = payload.onlinePaymentAvailable;
  if (typeof onlinePaymentAvailable !== 'boolean') {
    throw new Error('The server returned an invalid online payment availability status.');
  }
  return payload.bookings.map((value) => parseAgentBooking(value, onlinePaymentAvailable));
}

export async function decideAgentBooking(
  id: number,
  status: AgentBookingDecision,
): Promise<{ bookingStatus: string; onlinePaymentAvailable: boolean }> {
  if (!Number.isInteger(id) || id < 1) {
    throw new Error('Choose a valid booking request.');
  }
  const payload = await postJson(`/api/agent/bookings/${id}/decision`, { status }, true);
  if (!isRecord(payload) || payload.ok !== true || payload.status !== status
    || typeof payload.bookingStatus !== 'string'
    || typeof payload.onlinePaymentAvailable !== 'boolean') {
    throw new Error('The server did not confirm the booking decision.');
  }
  return {
    bookingStatus: payload.bookingStatus,
    onlinePaymentAvailable: payload.onlinePaymentAvailable,
  };
}

export async function recordOfflineBookingPayment(id: number, isAdmin = false): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid booking.');
  const route = isAdmin ? `/api/admin/bookings/${id}/offline-payment` : `/api/bookings/${id}/offline-payment`;
  const payload = await postJson(route, {}, true);
  if (!isRecord(payload) || payload.ok !== true || payload.paymentStatus !== 'paid') {
    throw new Error('The server did not confirm the offline payment record.');
  }
}

export async function signIn(
  identifier: string,
  password: string,
  rememberMe: boolean,
  mfaCode?: string,
): Promise<LoginResult> {
  const deviceId = await getSecurityDeviceId();
  const payload = await postJson('/api/auth/login', {
    email: identifier.trim(),
    password,
    rememberMe,
    deviceId,
    ...(mfaCode ? { mfaCode: mfaCode.trim() } : {}),
  }, false);

  if (!isRecord(payload)) throw new Error('The server returned an invalid sign-in response.');
  if (payload.mfaRequired === true) return { mfaRequired: true };
  if (payload.ok !== true) throw new Error('The server could not complete sign-in.');

  const user = await getCurrentUser(45_000);
  if (!user) throw new Error('Sign-in succeeded, but the session could not be restored.');
  return { mfaRequired: false, user };
}

export type GoogleSignupProfile = {
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
};

export type GoogleAuthResult =
  | { mfaRequired: true }
  | { signupRequired: true; profile: GoogleSignupProfile }
  | { mfaRequired: false; user: SessionUser };

export async function getGoogleAuthUrl(mobileRedirectUri: string): Promise<string> {
  if (!mobileRedirectUri) throw new Error('The Google sign-in return address is missing.');
  const url = new URL(apiUrl('/api/auth/google'));
  url.searchParams.set('mobileRedirectUri', mobileRedirectUri);
  return url.toString();
}

export async function exchangeGoogleAuth(code: string, mfaCode?: string): Promise<GoogleAuthResult> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
    throw new Error('The Google sign-in session is invalid or expired. Please try again.');
  }
  const deviceId = await getSecurityDeviceId();
  const payload = await csrfProtectedJson('/api/auth/google/mobile/exchange', 'POST', {
    code,
    deviceId,
    ...(mfaCode ? { mfaCode: mfaCode.trim() } : {}),
  }, {}, 45_000);
  if (!isRecord(payload)) throw new Error('The server returned an invalid Google sign-in response.');
  if (payload.mfaRequired === true) return { mfaRequired: true };
  if (payload.signupRequired === true) {
    if (!isRecord(payload.profile)) throw new Error('The server returned invalid Google profile details.');
    return {
      signupRequired: true,
      profile: {
        firstName: nullableString(payload.profile.firstName, 'Google first name') ?? '',
        lastName: nullableString(payload.profile.lastName, 'Google last name') ?? '',
        email: nullableString(payload.profile.email, 'Google email') ?? '',
        avatarUrl: nullableString(payload.profile.avatarUrl, 'Google profile photo'),
      },
    };
  }
  if (payload.ok !== true) throw new Error('The server could not complete Google sign-in.');
  const user = await getCurrentUser();
  if (!user) throw new Error('Google sign-in succeeded, but the session could not be restored.');
  return { mfaRequired: false, user };
}

async function submitRegistration(
  path: string,
  input: RegistrationInput,
  identityDocuments?: RegistrationIdentityDocuments,
  googleAuthCode?: string,
): Promise<RegistrationResult> {
  const identityRequired = input.role === 'agent' || input.role === 'property_owner';
  if (identityRequired && !identityDocuments) {
    throw new Error('Add your identity document and selfie before creating this account.');
  }
  if (identityDocuments && (!identityDocuments.document || !identityDocuments.backDocument || !identityDocuments.selfie)) {
    throw new Error('Add the front and back of your identity document and a selfie before creating this account.');
  }

  const accountDetails = {
    ...input,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    city: input.city.trim(),
    agencyName: input.agencyName.trim(),
    bio: input.bio.trim(),
  };
  const registrationPayload = {
    ...accountDetails,
    ...(googleAuthCode ? { code: googleAuthCode } : {}),
  };
  let payload: unknown;
  if (identityDocuments) {
    const form = new FormData();
    Object.entries(registrationPayload).forEach(([key, value]) => {
      form.append(key, typeof value === 'boolean' ? String(value) : value);
    });
    form.append('documentType', identityDocuments.documentType);
    form.append('documentCountry', identityDocuments.documentCountry.trim().toUpperCase());
    form.append('idNumber', identityDocuments.idNumber.trim());
    form.append('fullName', identityDocuments.fullName.trim());
    form.append('dateOfBirth', identityDocuments.dateOfBirth.trim());
    form.append('consent', 'true');
    form.append('document', identityDocuments.document, identityDocuments.documentFilename);
    form.append('backDocument', identityDocuments.backDocument, identityDocuments.backDocumentFilename);
    form.append('selfie', identityDocuments.selfie, identityDocuments.selfieFilename);

    const response = await fetchWithNetworkError(apiUrl(path), {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-CSRF-Token': await getCsrfToken() },
      credentials: 'include',
      body: form,
    }, UPLOAD_REQUEST_TIMEOUT_MS);
    payload = await responseJson(response);
    if (!response.ok) throw responseError(payload, response.status);
  } else {
    payload = await postJson(path, registrationPayload, true);
  }

  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.role !== input.role
  ) {
    throw new Error('The server returned an invalid account-creation response.');
  }

  const pendingApproval = payload.pendingApproval === true;
  const professionalRole = input.role === 'agent' || input.role === 'property_owner';
  if (pendingApproval !== professionalRole || payload.requiresLogin !== true) {
    throw new Error('The server returned an unexpected account-creation status.');
  }

  let approvalContact: RegistrationResult['approvalContact'] = null;
  if (payload.approvalContact !== undefined) {
    if (!isRecord(payload.approvalContact)) {
      throw new Error('The server returned invalid agent approval contact details.');
    }
    approvalContact = {
      email: nullableString(payload.approvalContact.email, 'approval email'),
      whatsapp: nullableString(payload.approvalContact.whatsapp, 'approval WhatsApp'),
      displayPhone: nullableString(payload.approvalContact.displayPhone, 'approval phone'),
    };
  }

  return {
    role: input.role,
    pendingApproval,
    emailVerificationSent: payload.emailVerificationSent === true,
    message: nullableString(payload.message, 'registration message'),
    approvalContact,
  };
}

export async function registerAccount(
  input: RegistrationInput,
  identityDocuments?: RegistrationIdentityDocuments,
): Promise<RegistrationResult> {
  return submitRegistration('/api/auth/register', input, identityDocuments);
}

export async function registerGoogleAccount(
  code: string,
  input: RegistrationInput,
  identityDocuments?: RegistrationIdentityDocuments,
): Promise<RegistrationResult> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) {
    throw new Error('The Google signup session is invalid or expired. Start Google signup again.');
  }
  return submitRegistration('/api/auth/google/mobile/register', input, identityDocuments, code);
}

export async function requestPasswordReset(email: string): Promise<string> {
  const payload = await postJson('/api/auth/password-reset/request', {
    email: email.trim(),
  }, false);
  if (!isRecord(payload) || payload.ok !== true || typeof payload.message !== 'string') {
    throw new Error('The server returned an invalid password-recovery response.');
  }
  return payload.message;
}

export async function signInAdminGate(
  username: string,
  password: string,
): Promise<SessionUser> {
  const payload = await postJson('/api/admin/gate', {
    username: username.trim(),
    password,
  }, false);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server could not complete administrator sign-in.');
  }

  const user = await getCurrentUser();
  if (!user) {
    throw new Error('Administrator sign-in succeeded, but the server session could not be restored. Check cross-site cookie support and retry.');
  }
  if (!user.roles.includes('administrator')) {
    throw new Error('The server did not grant administrator access.');
  }
  return user;
}

export async function signOut(): Promise<void> {
  const response = await fetchWithNetworkError(apiUrl('/api/auth/logout'), {
    method: 'POST',
    headers: { Accept: 'application/json' },
    credentials: 'include',
  });
  if (response.status === 204) return;
  const payload = await responseJson(response);
  if (!response.ok) throw responseError(payload, response.status);
  throw new Error('The server returned an unexpected sign-out response.');
}

export async function getAdminListings(
  status: AdminListingStatus = 'pending_review',
  query = '',
  sort: 'recent' | 'oldest' | 'title' | 'status' = 'recent',
): Promise<AdminListing[]> {
  const params = new URLSearchParams({
    status,
    sort,
    limit: '100',
  });
  if (query.trim()) params.set('q', query.trim().slice(0, 100));
  const payload = await getJson(`/api/admin/listings?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.listings)) {
    throw new Error('The server returned an invalid administrator listings response.');
  }

  return payload.listings.map((value): AdminListing => {
    if (!isRecord(value)) throw new Error('The server returned an invalid listing record.');
    const listingStatus = nullableString(value.status, 'listing status');
    if (!listingStatus || !isAdminListingStatus(listingStatus)) {
      throw new Error('The server returned an unsupported listing status.');
    }

    return {
      id: requiredId(value.id),
      ownerId: requiredId(value.owner_id),
      title: nullableString(value.title, 'title') || 'Untitled listing',
      city: nullableString(value.city, 'city'),
      coverUrl: nullableString(value.cover_url, 'listing cover image'),
      status: listingStatus,
      currency: nullableString(value.currency, 'currency'),
      nightlyPrice: nullableNumber(value.nightly_price, 'nightly price'),
      monthlyPrice: nullableNumber(value.monthly_price, 'monthly price'),
      ownerName: nullableString(value.owner_name, 'owner name') || 'Unknown account',
    };
  });
}

export async function moderateListing(
  id: number,
  status: AdminListingDecision,
): Promise<void> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid listing.');
  await postJson(`/api/admin/listings/${id}/moderation`, { status }, true);
}

export async function getAdminPosts(
  status: AdminPostStatus = 'pending_review',
): Promise<AdminPost[]> {
  const payload = await getJson(
    `/api/admin/posts?status=${encodeURIComponent(status)}&limit=100`,
  );
  if (!isRecord(payload) || !Array.isArray(payload.posts)) {
    throw new Error('The server returned an invalid administrator posts response.');
  }

  return payload.posts.map((value): AdminPost => {
    if (!isRecord(value)) throw new Error('The server returned an invalid post record.');
    const postStatus = nullableString(value.status, 'post status');
    if (!postStatus || !isAdminPostStatus(postStatus)) {
      throw new Error('The server returned an unsupported post status.');
    }
    const likes = nullableNumber(value.likes, 'post likes');
    const views = nullableNumber(value.views, 'post views');
    if (likes === null || views === null) {
      throw new Error('The server returned a post without engagement counts.');
    }

    return {
      id: value.post_id === null || value.post_id === undefined
        ? null
        : requiredId(value.post_id),
      listingId: requiredId(value.listing_id),
      title: nullableString(value.title, 'listing title') || 'Untitled listing',
      city: nullableString(value.city, 'city'),
      postType: nullableString(value.post_type, 'post type'),
      caption: nullableString(value.caption, 'post caption'),
      amenityTags: parseAdminPostTags(value.amenity_tags),
      createdAt: nullableString(value.created_at, 'post creation time'),
      status: postStatus,
      agentName: nullableString(value.agent_name, 'agent name'),
      likes,
      views,
    };
  });
}

export async function moderatePost(
  id: number,
  status: AdminPostDecision,
): Promise<void> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid post.');
  await postJson(`/api/admin/posts/${id}/moderation`, { status }, true);
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const payload = await getJson('/api/admin/overview');
  if (!isRecord(payload)) {
    throw new Error('The server returned an invalid administrator overview response.');
  }
  const unavailableMetricsPayload = payload.unavailableMetrics;
  if (unavailableMetricsPayload !== undefined && !Array.isArray(unavailableMetricsPayload)) {
    throw new Error('The server returned an invalid administrator overview response.');
  }
  const unavailableMetrics = (unavailableMetricsPayload ?? []).map((metric) => {
    if (typeof metric !== 'string' || !isAdminOverviewMetric(metric)) {
      throw new Error('The server returned an invalid unavailable overview metric.');
    }
    return metric;
  });

  return {
    stats: {
      totalUsers: requiredCount(payload.totalUsers, 'total users'),
      activeUsers: requiredCount(payload.activeUsers, 'active users'),
      suspendedUsers: requiredCount(payload.suspendedUsers, 'suspended users'),
      activeAgents: requiredCount(payload.activeAgents, 'active agents'),
      activeTenants: requiredCount(payload.activeTenants, 'active tenants'),
      activeSubagents: requiredCount(payload.activeSubagents, 'active sub-agents'),
      activeListings: requiredCount(payload.activeListings, 'active listings'),
      listingsNeedingReview: requiredCount(payload.listingsNeedingReview, 'listings needing review'),
      pendingVerifications: requiredCount(payload.pendingVerifications, 'pending verifications'),
      pendingBookings: requiredCount(payload.pendingBookings, 'pending bookings'),
      unreadNotifications: requiredCount(payload.unreadNotifications, 'unread notifications'),
      todaysBookings: requiredCount(payload.todaysBookings, "today's bookings"),
      grossBookingVolume: requiredCount(payload.grossBookingVolume, 'gross booking volume'),
      todaysAuditEvents: requiredCount(payload.todaysAuditEvents, "today's audit events"),
    },
    unavailableMetrics,
  };
}

export async function getAdminUsers(
  status: AdminUserStatus | 'all',
  query: string,
  offset = 0,
): Promise<AdminUsersPage> {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Choose a valid user-list position.');
  const params = new URLSearchParams({ limit: '100', offset: String(offset) });
  if (status !== 'all') params.set('status', status);
  const normalizedQuery = query.trim().slice(0, 100);
  if (normalizedQuery) params.set('q', normalizedQuery);
  const payload = await getJson(`/api/admin/users?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.users)) {
    throw new Error('The server returned an invalid administrator users response.');
  }

  const users = payload.users.map((value): AdminUser => {
    if (!isRecord(value)) throw new Error('The server returned an invalid account record.');
    const userStatus = nullableString(value.status, 'account status');
    if (!userStatus || !isAdminUserStatus(userStatus)) {
      throw new Error('The server returned an unsupported account status.');
    }
    if (typeof value.roles !== 'string') {
      throw new Error('The server returned invalid account roles.');
    }
    const mfaEnabled = nullableBoolean(value.mfa_enabled, 'MFA status');
    if (mfaEnabled === null) throw new Error('The server returned invalid MFA status.');

    return {
      id: requiredId(value.id),
      firstName: nullableString(value.first_name, 'first name') ?? '',
      lastName: nullableString(value.last_name, 'last name') ?? '',
      avatarUrl: nullableString(value.avatar_url, 'account profile photo'),
      email: nullableString(value.email, 'email address'),
      phone: nullableString(value.phone, 'phone number'),
      status: userStatus,
      roles: value.roles.split(',').map((role) => role.trim()).filter(Boolean),
      mfaEnabled,
      emailVerifiedAt: nullableString(value.email_verified_at, 'email verification time'),
      lastLoginAt: nullableString(value.last_login_at, 'last login time'),
      createdAt: nullableString(value.created_at, 'account creation time'),
    };
  });
  return { users, hasMore: users.length === 100 };
}

export async function getAdminAgentVerifications(): Promise<AdminAgentVerification[]> {
  const payload = await getJson('/api/admin/agent-verifications');
  if (!isRecord(payload) || !Array.isArray(payload.verifications)) {
    throw new Error('The server returned an invalid agent verification response.');
  }
  return payload.verifications.map((value): AdminAgentVerification => {
    if (!isRecord(value)
      || (value.verification_type !== 'agent'
        && value.verification_type !== 'owner'
        && value.verification_type !== 'subagent')) {
      throw new Error('The server returned an invalid agent verification record.');
    }
    const status = nullableString(value.verification_status, 'agent verification status');
    if (!status) throw new Error('The server returned an invalid agent verification status.');
    return {
      id: requiredId(value.id),
      type: value.verification_type,
      status,
      firstName: nullableString(value.first_name, 'first name') ?? '',
      lastName: nullableString(value.last_name, 'last name') ?? '',
      email: nullableString(value.email, 'email address'),
      phone: nullableString(value.phone, 'phone number'),
      city: nullableString(value.city, 'city'),
      createdAt: nullableString(value.created_at, 'creation time'),
      managerName: nullableString(value.main_agent_name, 'manager name'),
      accountLabel: nullableString(value.account_label, 'account label'),
    };
  });
}

export async function decideAdminAgentVerification(
  userId: number,
  status: 'approved' | 'rejected',
): Promise<void> {
  await postJson(`/api/admin/agent-verifications/${userId}/decision`, { status }, true);
}

export async function getAdminBusinesses(status?: AdminBusinessStatus): Promise<AdminBusiness[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  const payload = await getJson(`/api/admin/businesses${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.businesses)) {
    throw new Error('The server returned an invalid organization response.');
  }
  return payload.businesses.map((value): AdminBusiness => {
    if (!isRecord(value)
      || (value.business_type !== 'owner' && value.business_type !== 'agency' && value.business_type !== 'developer')) {
      throw new Error('The server returned an invalid organization record.');
    }
    const statusValue = nullableString(value.status, 'organization status');
    if (statusValue !== 'pending' && statusValue !== 'verified' && statusValue !== 'rejected') {
      throw new Error('The server returned an unsupported organization status.');
    }
    return {
      id: requiredId(value.id),
      type: value.business_type,
      legalName: nullableString(value.legal_name, 'organization name') || 'Unnamed organization',
      registrationNumber: nullableString(value.registration_number, 'registration number'),
      status: statusValue,
      ownerUserId: requiredId(value.owner_user_id),
      ownerName: nullableString(value.owner_name, 'organization owner') || 'Unknown owner',
      email: nullableString(value.email, 'organization email') || '',
      createdAt: nullableString(value.created_at, 'organization creation time'),
      directPublishEnabled: value.directPublishEnabled === true || value.directPublishEnabled === 1,
      publicProfileEnabled: value.publicProfileEnabled === true || value.publicProfileEnabled === 1,
      identityStatus: nullableString(value.identityStatus, 'owner identity status'),
      documents: Array.isArray(value.documents) ? value.documents.map((item): OwnerBusinessDocument => {
        if (!isRecord(item)) throw new Error('The server returned an invalid organization document.');
        const documentType = nullableString(item.documentType, 'organization document type');
        if (documentType !== 'registration_certificate' && documentType !== 'tax_certificate' && documentType !== 'business_license') {
          throw new Error('The server returned an unsupported organization document type.');
        }
        return {
          id: requiredId(item.id),
          documentType,
          filename: nullableString(item.filename, 'organization document filename') || '',
          createdAt: nullableString(item.createdAt, 'organization document date'),
        };
      }) : [],
    };
  });
}

export async function decideAdminBusiness(
  businessId: number,
  status: Extract<AdminBusinessStatus, 'verified' | 'rejected'>,
  reason = '',
): Promise<void> {
  if (!Number.isInteger(businessId) || businessId < 1) throw new Error('Choose a valid organization.');
  if (status === 'rejected' && !reason.trim()) throw new Error('Enter a reason when rejecting an organization.');
  await postJson(`/api/admin/businesses/${businessId}/decision`, {
    status,
    ...(reason.trim() ? { reason: reason.trim().slice(0, 500) } : {}),
  }, true);
}

export async function setAdminOwnerDirectPublishing(businessId: number, enabled: boolean): Promise<void> {
  if (!Number.isSafeInteger(businessId) || businessId < 1) throw new Error('Choose a valid owner organization.');
  const payload = await patchJson(`/api/admin/businesses/${businessId}/direct-publishing`, { enabled });
  if (!isRecord(payload) || payload.ok !== true || payload.enabled !== enabled) {
    throw new Error('The server did not confirm the direct-publishing update.');
  }
}

export async function getAdminBusinessDocumentUrl(documentId: number): Promise<string> {
  if (!Number.isSafeInteger(documentId) || documentId < 1) throw new Error('Choose a valid organization document.');
  const payload = await postJson(`/api/admin/business-documents/${documentId}/download-token`, {}, true);
  if (!isRecord(payload) || typeof payload.url !== 'string') {
    throw new Error('The server did not provide a secure document link.');
  }
  return apiUrl(payload.url);
}

export async function updateAdminUserStatus(
  userId: number,
  status: AdminUserStatus,
): Promise<void> {
  await postJson(`/api/admin/users/${userId}/status`, { status }, true);
}

export async function getAdminUserDetail(userId: number): Promise<AdminUserDetail> {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error('Choose a valid user account.');
  const payload = await getJson(`/api/admin/users/${userId}`);
  if (!isRecord(payload) || !isRecord(payload.user) || !Array.isArray(payload.activity)) {
    throw new Error('The server returned an invalid user detail response.');
  }
  const value = payload.user;
  const status = nullableString(value.status, 'account status');
  if (!status || !isAdminUserStatus(status) || !Array.isArray(value.roles)) {
    throw new Error('The server returned an invalid user detail record.');
  }
  const activity = payload.activity.map((item): AdminUserActivity => {
    if (!isRecord(item)) throw new Error('The server returned an invalid account activity record.');
    const action = nullableString(item.action, 'account activity');
    const entityType = nullableString(item.entityType, 'activity entity');
    if (!action || !entityType) throw new Error('The server returned an incomplete account activity record.');
    return {
      action,
      entityType,
      entityId: nullableNumber(item.entityId, 'activity entity ID'),
      createdAt: nullableString(item.createdAt, 'activity time'),
    };
  });
  if (!Array.isArray(value.ownerOrganizations)) {
    throw new Error('The server returned an invalid owner organizations list.');
  }
  const ownerOrganizations = value.ownerOrganizations.map((item): AdminOwnerOrganization => {
    if (!isRecord(item) || !Array.isArray(item.properties) || !Array.isArray(item.agents) || !Array.isArray(item.documents)) {
      throw new Error('The server returned an invalid owner organization.');
    }
    return {
      id: requiredId(item.id),
      legalName: nullableString(item.legalName, 'organization name') || 'Unnamed organization',
      status: nullableString(item.status, 'organization status') || 'unknown',
      registrationNumber: nullableString(item.registrationNumber, 'registration number'),
      profileImageUrl: nullableString(item.profileImageUrl, 'organization profile photo'),
      publicProfileEnabled: nullableBoolean(item.publicProfileEnabled, 'public profile visibility') ?? false,
      properties: item.properties.map((property) => {
        if (!isRecord(property)) throw new Error('The server returned an invalid organization property.');
        return {
          id: requiredId(property.id),
          title: nullableString(property.title, 'property title') || 'Untitled property',
          status: nullableString(property.status, 'property status') || 'unknown',
          propertyType: nullableString(property.propertyType, 'property type') || 'unknown',
          city: nullableString(property.city, 'property city'),
        };
      }),
      agents: item.agents.map((agent) => {
        if (!isRecord(agent)) throw new Error('The server returned an invalid organization agent.');
        return {
          userId: requiredId(agent.userId),
          firstName: nullableString(agent.firstName, 'agent first name'),
          lastName: nullableString(agent.lastName, 'agent last name'),
          email: nullableString(agent.email, 'agent email'),
          profileImageUrl: nullableString(agent.profileImageUrl, 'agent profile photo'),
          city: nullableString(agent.city, 'agent city'),
          status: nullableString(agent.status, 'agent status') || 'unknown',
          organizationRole: nullableString(agent.organizationRole, 'agent organization role') || 'agent',
          canManageOrganization: nullableBoolean(agent.canManageOrganization, 'organization management permission') ?? false,
          canManageProperties: nullableBoolean(agent.canManageProperties, 'property management permission') ?? false,
        };
      }),
      documents: item.documents.map((document) => {
        if (!isRecord(document)) throw new Error('The server returned an invalid organization document.');
        return {
          id: requiredId(document.id),
          documentType: nullableString(document.documentType, 'organization document type') || 'unknown',
          filename: nullableString(document.filename, 'organization document filename') || '',
          createdAt: nullableString(document.createdAt, 'organization document date'),
        };
      }),
    };
  });
  return {
    id: requiredId(value.id),
    username: nullableString(value.username, 'username'),
    firstName: nullableString(value.firstName, 'first name') ?? '',
    lastName: nullableString(value.lastName, 'last name') ?? '',
    displayName: nullableString(value.displayName, 'display name'),
    email: nullableString(value.email, 'email address'),
    phone: nullableString(value.phone, 'phone number'),
    status,
    roles: value.roles.map((role) => {
      if (typeof role !== 'string') throw new Error('The server returned an invalid user role.');
      return role;
    }),
    mfaEnabled: nullableBoolean(value.mfaEnabled, 'MFA status') ?? false,
    emailVerifiedAt: nullableString(value.emailVerifiedAt, 'email verification time'),
    phoneVerifiedAt: nullableString(value.phoneVerifiedAt, 'phone verification time'),
    lastLoginAt: nullableString(value.lastLoginAt, 'last sign-in time'),
    createdAt: nullableString(value.createdAt, 'account creation time'),
    updatedAt: nullableString(value.updatedAt, 'account update time'),
    deletedAt: nullableString(value.deletedAt, 'account deletion time'),
    avatarUrl: nullableString(value.avatarUrl, 'profile photo'),
    bio: nullableString(value.bio, 'profile biography'),
    preferredLanguage: nullableString(value.preferredLanguage, 'preferred language'),
    preferredCurrency: nullableString(value.preferredCurrency, 'preferred currency'),
    timezone: nullableString(value.timezone, 'timezone'),
    addressLine1: nullableString(value.addressLine1, 'address'),
    addressLine2: nullableString(value.addressLine2, 'address line'),
    city: nullableString(value.city, 'city'),
    countryCode: nullableString(value.countryCode, 'country code'),
    agentPhone: nullableString(value.agentPhone, 'agent phone'),
    agentBio: nullableString(value.agentBio, 'agent biography'),
    agencyName: nullableString(value.agencyName, 'agency name'),
    listingCount: nullableNumber(value.listingCount, 'listing count') ?? 0,
    bookingCount: nullableNumber(value.bookingCount, 'booking count') ?? 0,
    identityVerificationStatus: nullableString(value.identityVerificationStatus, 'identity verification status'),
    identityDocumentType: nullableString(value.identityDocumentType, 'identity document type'),
    identityDocumentLast4: nullableString(value.identityDocumentLast4, 'identity document suffix'),
    ownerOrganizations,
    activity,
  };
}

export async function permanentlyDeleteAdminUser(userId: number): Promise<void> {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error('Choose a valid user account.');
  await deleteJson(`/api/admin/users/${userId}`);
}

export async function resetAdminUserMfa(userId: number): Promise<void> {
  await postJson(`/api/admin/users/${userId}/mfa/reset`, {}, true);
}

export async function verifyAdminUserEmail(userId: number): Promise<void> {
  await postJson(`/api/admin/users/${userId}/email/verify`, {}, true);
}

export async function assignAdminUserRole(userId: number, role: string): Promise<void> {
  await postJson(`/api/admin/users/${userId}/role`, { role }, true);
}

export async function removeAdminUserRole(userId: number, role: string): Promise<void> {
  await deleteJson(`/api/admin/users/${userId}/role/${encodeURIComponent(role)}`);
}

export async function getAdminBookings(status?: AdminBookingStatus): Promise<AdminBooking[]> {
  const query = status ? `?status=${encodeURIComponent(status)}&limit=100` : '?limit=100';
  const payload = await getJson(`/api/admin/bookings${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.bookings)) {
    throw new Error('The server returned an invalid administrator bookings response.');
  }
  return payload.bookings.map((value): AdminBooking => {
    if (!isRecord(value)) throw new Error('The server returned an invalid booking record.');
    const statusValue = nullableString(value.status, 'booking status');
    const paymentStatus = nullableString(value.payment_status, 'booking payment status');
    const bookingKind = nullableString(value.booking_kind, 'booking kind');
    if (!statusValue || !['pending', 'payment_pending', 'confirmed', 'completed', 'cancelled', 'declined'].includes(statusValue)) {
      throw new Error('The server returned an unsupported booking status.');
    }
    if (!paymentStatus || !bookingKind) throw new Error('The server returned incomplete booking details.');
    return {
      id: requiredId(value.id),
      bookingCode: nullableString(value.booking_code, 'booking code'),
      bookingKind,
      checkIn: nullableString(value.check_in, 'check-in date'),
      checkOut: nullableString(value.check_out, 'check-out date'),
      guests: nullableNumber(value.guests, 'guest count'),
      currency: nullableString(value.currency, 'booking currency'),
      totalAmount: nullableNumber(value.total_amount, 'booking total'),
      status: statusValue as AdminBookingStatus,
      paymentStatus,
      pendingPaymentOrderId: nullableString(value.pending_payment_order_id, 'pending booking payment order'),
      title: nullableString(value.title, 'listing title') || 'Untitled listing',
      guestName: nullableString(value.guest_name, 'guest name') || 'Unknown guest',
      guestId: requiredId(value.guest_id),
      hostName: nullableString(value.host_name, 'host name') || 'Unknown host',
      hostId: nullableNumber(value.host_id, 'host ID'),
      createdAt: nullableString(value.created_at, 'booking creation time'),
    };
  });
}

export async function updateAdminBookingStatus(
  bookingId: number,
  status: Extract<AdminBookingStatus, 'confirmed' | 'declined' | 'cancelled' | 'completed'>,
): Promise<void> {
  if (!Number.isInteger(bookingId) || bookingId < 1) throw new Error('Choose a valid booking.');
  await postJson(`/api/admin/bookings/${bookingId}/status`, { status }, true);
}

export async function getAdminIdentityVerifications(
  status?: AdminIdentityVerification['status'],
): Promise<AdminIdentityVerification[]> {
  const query = status ? `?status=${encodeURIComponent(status)}&limit=100` : '?limit=100';
  const payload = await getJson(`/api/admin/verifications${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.verifications)) {
    throw new Error('The server returned an invalid identity verification response.');
  }
  return payload.verifications.map((value): AdminIdentityVerification => {
    if (!isRecord(value)) throw new Error('The server returned an invalid identity verification record.');
    const statusValue = nullableString(value.status, 'verification status');
    if (!statusValue || !['pending', 'approved', 'rejected', 'needs_resubmission', 'expired'].includes(statusValue)) {
      throw new Error('The server returned an unsupported verification status.');
    }
    return {
      id: requiredId(value.id),
      documentType: nullableString(value.document_type, 'document type') || 'Identity document',
      documentLast4: nullableString(value.document_last4, 'document number suffix'),
      status: statusValue as AdminIdentityVerification['status'],
      applicantName: nullableString(value.applicant_name, 'applicant name') || 'Unknown applicant',
      email: nullableString(value.email, 'applicant email') || '',
      createdAt: nullableString(value.created_at, 'verification creation time'),
    };
  });
}

export async function decideAdminIdentityVerification(
  verificationId: number,
  status: 'approved' | 'rejected' | 'needs_resubmission',
  reason?: string,
): Promise<void> {
  if (!Number.isInteger(verificationId) || verificationId < 1) {
    throw new Error('Choose a valid identity verification.');
  }
  await postJson(`/api/admin/verifications/${verificationId}/decision`, {
    status,
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
  }, true);
}

export async function getAdminIdentityDocumentUrl(
  verificationId: number,
  kind: 'front' | 'back' | 'selfie',
): Promise<string> {
  if (!Number.isInteger(verificationId) || verificationId < 1) {
    throw new Error('Choose a valid identity verification.');
  }
  const payload = await postJson(
    `/api/admin/verifications/${verificationId}/document-token`,
    { kind },
    true,
  );
  if (!isRecord(payload) || typeof payload.url !== 'string'
    || !payload.url.startsWith(`/api/admin/verifications/${verificationId}/document?`)) {
    throw new Error('The server returned an invalid secure document link.');
  }
  return apiUrl(payload.url);
}

export async function getAdminListingVerificationHistory(
  listingId: number,
): Promise<AdminPropertyVerificationHistory> {
  if (!Number.isInteger(listingId) || listingId < 1) throw new Error('Enter a valid listing ID.');
  const payload = await getJson(`/api/admin/listings/${listingId}/verification-history`);
  if (!isRecord(payload) || !isRecord(payload.listing) || !Array.isArray(payload.events)) {
    throw new Error('The server returned an invalid listing verification history response.');
  }
  const listing = payload.listing;
  const events = payload.events.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid property verification event.');
    return {
      checkName: nullableString(value.checkName, 'verification check') || 'unknown',
      previousStatus: nullableString(value.previousStatus, 'previous verification status') || 'not reviewed',
      newStatus: nullableString(value.newStatus, 'verification status') || 'not reviewed',
      reason: nullableString(value.reason, 'verification reason'),
      createdAt: nullableString(value.createdAt, 'verification event time'),
      actorName: nullableString(value.actorName, 'verification actor') || 'System',
    };
  });
  return {
    listing: {
      id: requiredId(listing.id),
      title: nullableString(listing.title, 'listing title') || 'Untitled listing',
      verificationStatus: nullableString(listing.verificationStatus, 'property verification status') || 'unverified',
      identityStatus: nullableString(listing.identityStatus, 'identity check status') || 'not_reviewed',
      locationStatus: nullableString(listing.locationStatus, 'location check status') || 'not_reviewed',
      authorityStatus: nullableString(listing.authorityStatus, 'authority check status') || 'not_reviewed',
      documentsStatus: nullableString(listing.documentsStatus, 'documents check status') || 'not_reviewed',
      verifiedAt: nullableString(listing.verifiedAt, 'verified date'),
      expiresAt: nullableString(listing.expiresAt, 'verification expiry'),
    },
    events,
  };
}

export async function decideAdminPropertyVerification(
  listingId: number,
  check: AdminPropertyVerificationCheck,
  status: 'checked' | 'rejected',
  reason?: string,
): Promise<void> {
  if (!Number.isInteger(listingId) || listingId < 1) throw new Error('Enter a valid listing ID.');
  await postJson(`/api/admin/listings/${listingId}/verification`, {
    check,
    status,
    ...(reason ? { reason: reason.trim().slice(0, 500) } : {}),
  }, true);
}

export async function getAdminReports(status?: AdminReportStatus): Promise<AdminReport[]> {
  const query = status ? `?status=${encodeURIComponent(status)}&limit=100` : '?limit=100';
  const payload = await getJson(`/api/admin/reports${query}`);
  if (!isRecord(payload) || !Array.isArray(payload.reports)) {
    throw new Error('The server returned an invalid administrator reports response.');
  }
  return payload.reports.map((value): AdminReport => {
    if (!isRecord(value)) throw new Error('The server returned an invalid report record.');
    const statusValue = nullableString(value.status, 'report status');
    if (!statusValue || !['open', 'reviewing', 'resolved', 'dismissed'].includes(statusValue)) {
      throw new Error('The server returned an unsupported report status.');
    }
    return {
      id: requiredId(value.id),
      reporterId: requiredId(value.reporter_user_id),
      reportedUserId: nullableNumber(value.reported_user_id, 'reported account ID'),
      entityType: nullableString(value.entity_type, 'report type') || 'unknown',
      entityId: nullableNumber(value.entity_id, 'reported item ID'),
      reason: nullableString(value.reason, 'report reason') || 'No reason provided',
      details: nullableString(value.details, 'report details'),
      status: statusValue as AdminReportStatus,
      createdAt: nullableString(value.created_at, 'report creation time'),
      reporterName: nullableString(value.reporter_name, 'reporter name') || 'Unknown reporter',
      reporterEmail: nullableString(value.reporter_email, 'reporter email'),
      targetName: nullableString(value.target_name, 'reported account name'),
      targetEmail: nullableString(value.target_email, 'reported account email'),
    };
  });
}

export async function updateAdminReportStatus(
  reportId: number,
  status: AdminReportStatus,
): Promise<void> {
  if (!Number.isInteger(reportId) || reportId < 1) throw new Error('Choose a valid report.');
  await postJson(`/api/admin/reports/${reportId}/status`, { status }, true);
}

export async function getAdminReviews(): Promise<AdminReview[]> {
  const payload = await getJson('/api/admin/reviews');
  if (!isRecord(payload) || !Array.isArray(payload.reviews)) {
    throw new Error('The server returned an invalid administrator reviews response.');
  }
  return payload.reviews.map((value): AdminReview => {
    if (!isRecord(value) || (value.review_type !== 'property' && value.review_type !== 'agent')) {
      throw new Error('The server returned an invalid review record.');
    }
    return {
      id: requiredId(value.review_id),
      type: value.review_type,
      status: nullableString(value.status, 'review status') || 'unknown',
      rating: nullableNumber(value.rating, 'review rating'),
      comment: nullableString(value.comment, 'review comment'),
      createdAt: nullableString(value.created_at, 'review date'),
      reviewerName: nullableString(value.reviewer_name, 'reviewer name') || 'Unknown reviewer',
      targetName: nullableString(value.target_name, 'review target') || 'Unknown target',
      targetDetail: nullableString(value.target_detail, 'review target details') || '',
    };
  });
}

export async function moderateAdminReview(
  review: Pick<AdminReview, 'id' | 'type'>,
  status: 'published' | 'hidden',
  reason = '',
): Promise<void> {
  if (!Number.isInteger(review.id) || review.id < 1) throw new Error('Choose a valid review.');
  if (status === 'hidden' && !reason.trim()) throw new Error('Add a reason before hiding a review.');
  await postJson(`/api/admin/reviews/${review.id}/status`, {
    reviewType: review.type,
    status,
    ...(reason.trim() ? { reason: reason.trim().slice(0, 1000) } : {}),
  }, true);
}

export async function getAdminAgentBadges(): Promise<AdminAgentBadge[]> {
  const payload = await getJson('/api/admin/agents');
  if (!isRecord(payload) || !Array.isArray(payload.agents)) {
    throw new Error('The server returned an invalid administrator agents response.');
  }
  return payload.agents.map((value): AdminAgentBadge => {
    if (!isRecord(value)) throw new Error('The server returned an invalid agent record.');
    return {
      id: requiredId(value.id),
      name: nullableString(value.name, 'agent name') || 'Unnamed agent',
      email: nullableString(value.email, 'agent email') || '',
      badgeLabel: nullableString(value.badgeLabel, 'badge label'),
      badgeExpiresAt: nullableString(value.badgeExpiresAt, 'badge expiry'),
    };
  });
}

export async function assignAdminAgentBadge(
  agentId: number,
  label: string,
  duration: '7' | '30' | '90' | '365' | 'forever',
): Promise<void> {
  if (!Number.isInteger(agentId) || agentId < 1) throw new Error('Choose a valid agent.');
  await postJson(`/api/admin/agents/${agentId}/badge`, { label: label.trim(), duration }, true);
}

export async function removeAdminAgentBadge(agentId: number): Promise<void> {
  if (!Number.isInteger(agentId) || agentId < 1) throw new Error('Choose a valid agent.');
  await deleteJson(`/api/admin/agents/${agentId}/badge`);
}

export async function getAdminAuditLogs(input: {
  page?: number;
  query?: string;
  action?: string;
  entityType?: string;
} = {}): Promise<AdminAuditPage> {
  const params = new URLSearchParams({ page: String(input.page ?? 1), limit: '50' });
  if (input.query?.trim()) params.set('q', input.query.trim().slice(0, 100));
  if (input.action?.trim()) params.set('action', input.action.trim().slice(0, 80));
  if (input.entityType?.trim()) params.set('entityType', input.entityType.trim().slice(0, 60));
  const payload = await getJson(`/api/admin/audit-logs?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.logs)) {
    throw new Error('The server returned an invalid audit log response.');
  }
  const logs = payload.logs.map((value): AdminAuditLog => {
    if (!isRecord(value)) throw new Error('The server returned an invalid audit record.');
    return {
      id: requiredId(value.id),
      actorId: nullableNumber(value.actor_user_id, 'audit actor ID'),
      actorName: nullableString(value.actor_name, 'audit actor name') || 'System',
      action: nullableString(value.action, 'audit action') || 'Unknown action',
      entityType: nullableString(value.entity_type, 'audit entity type') || 'unknown',
      entityId: nullableNumber(value.entity_id, 'audit entity ID'),
      ipAddress: nullableString(value.ip_address, 'audit IP address'),
      userAgent: nullableString(value.user_agent, 'audit user agent'),
      metadata: nullableString(value.metadata, 'audit metadata'),
      createdAt: nullableString(value.created_at, 'audit date'),
    };
  });
  const page = requiredCount(payload.page, 'audit page');
  const pages = requiredCount(payload.pages, 'audit pages');
  requiredCount(payload.total, 'audit total');
  return { logs, page, pages, total: Number(payload.total) };
}

export async function getAdminSecurityAlerts(input: {
  page?: number;
  status?: AdminSecurityAlertStatus | 'all';
  severity?: AdminSecurityAlertSeverity;
  source?: string;
} = {}): Promise<AdminSecurityAlertPage> {
  const params = new URLSearchParams({ page: String(input.page ?? 1), limit: '50' });
  if (input.status && input.status !== 'all') params.set('status', input.status);
  if (input.severity) params.set('severity', input.severity);
  if (input.source) params.set('source', input.source);
  const payload = await getJson(`/api/admin/security-alerts?${params.toString()}`);
  if (!isRecord(payload) || !Array.isArray(payload.alerts) || typeof payload.testEnabled !== 'boolean') {
    throw new Error('The server returned an invalid security alert response.');
  }
  const alerts = payload.alerts.map((value): AdminSecurityAlert => {
    if (!isRecord(value)
      || !isAdminSecurityAlertType(value.type)
      || !isAdminSecurityAlertSeverity(value.severity)
      || !isAdminSecurityAlertStatus(value.status)) {
      throw new Error('The server returned an invalid security alert record.');
    }
    return {
      id: requiredId(value.id),
      type: value.type,
      severity: value.severity,
      source: requiredString(value.source, 'security alert source'),
      route: nullableString(value.route, 'security alert route'),
      requestId: nullableString(value.requestId, 'security alert request ID'),
      summary: requiredString(value.summary, 'security alert summary'),
      status: value.status,
      occurrenceCount: requiredCount(value.occurrenceCount, 'alert occurrence count'),
      incidentCount: requiredCount(value.incidentCount, 'alert incident count'),
      firstSeenAt: requiredString(value.firstSeenAt, 'alert first-seen date'),
      lastSeenAt: requiredString(value.lastSeenAt, 'alert latest date'),
      acknowledgedAt: nullableString(value.acknowledgedAt, 'alert acknowledged date'),
      resolvedAt: nullableString(value.resolvedAt, 'alert resolved date'),
    };
  });
  return {
    alerts,
    page: requiredCount(payload.page, 'security alert page'),
    pages: requiredCount(payload.pages, 'security alert pages'),
    total: requiredCount(payload.total, 'security alert total'),
    testEnabled: payload.testEnabled,
  };
}

export async function updateAdminSecurityAlertStatus(
  alertId: number,
  status: Exclude<AdminSecurityAlertStatus, 'new'>,
): Promise<void> {
  if (!Number.isInteger(alertId) || alertId < 1) throw new Error('Choose a valid security alert.');
  const payload = await patchJson(`/api/admin/security-alerts/${alertId}/status`, { status });
  if (!isRecord(payload) || payload.ok !== true || payload.status !== status) {
    throw new Error('The server did not confirm the security alert status.');
  }
}

export async function triggerAdminSecurityAlertTest(type: AdminSecurityAlertType): Promise<void> {
  const payload = await postJson('/api/admin/security-alerts/test', { type }, true);
  if (!isRecord(payload) || payload.ok !== true || payload.type !== type) {
    throw new Error('The server did not confirm the synthetic security alert.');
  }
}

export async function getAdminSettings(): Promise<AdminSettingsSnapshot> {
  const payload = await getJson('/api/admin/settings');
  if (!isRecord(payload)
    || !Array.isArray(payload.settings)
    || !Array.isArray(payload.features)
    || !Array.isArray(payload.templates)
    || !Array.isArray(payload.rules)) {
    throw new Error('The server returned an invalid administrator settings response.');
  }
  const settings: Record<string, string> = {};
  payload.settings.forEach((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid setting.');
    const key = nullableString(value.setting_key, 'setting key');
    const settingValue = nullableString(value.setting_value, 'setting value');
    if (key && settingValue !== null) settings[key] = settingValue;
  });
  const features = payload.features.map((value): AdminFeatureFlag => {
    if (!isRecord(value)) throw new Error('The server returned an invalid feature flag.');
    const enabled = nullableBoolean(value.enabled, 'feature flag status');
    if (enabled === null) throw new Error('The server returned an invalid feature flag status.');
    return {
      key: nullableString(value.feature_key, 'feature key') || '',
      enabled,
      description: nullableString(value.description, 'feature description'),
    };
  });
  const templates = payload.templates.map((value): AdminEmailTemplate => {
    if (!isRecord(value)) throw new Error('The server returned an invalid email template.');
    return {
      key: nullableString(value.template_key, 'template key') || '',
      subject: nullableString(value.subject, 'template subject') || '',
      body: nullableString(value.body, 'template body') || '',
    };
  });
  const rules = payload.rules.map((value): AdminIpRule => {
    if (!isRecord(value)) throw new Error('The server returned an invalid IP rule.');
    const enabled = nullableBoolean(value.enabled, 'IP rule status');
    if (enabled === null) throw new Error('The server returned an invalid IP rule status.');
    return {
      id: requiredId(value.id),
      type: nullableString(value.rule_type, 'IP rule type') || '',
      cidr: nullableString(value.cidr, 'IP rule network') || '',
      label: nullableString(value.label, 'IP rule label'),
      enabled,
      createdAt: nullableString(value.created_at, 'IP rule date'),
    };
  });
  return { settings, features, templates, rules };
}

export async function updateAdminSettings(settings: Record<string, string | boolean>): Promise<void> {
  await patchJson('/api/admin/settings', { settings });
}

export async function updateAdminFeature(key: string, enabled: boolean): Promise<void> {
  await patchJson(`/api/admin/features/${encodeURIComponent(key)}`, { enabled });
}

export async function updateAdminEmailTemplate(
  key: string,
  subject: string,
  body: string,
): Promise<void> {
  await patchJson(`/api/admin/email-templates/${encodeURIComponent(key)}`, {
    subject: subject.trim().slice(0, 255),
    body: body.trim().slice(0, 20_000),
  });
}

export async function createAdminIpRule(input: {
  type: 'allow' | 'deny';
  cidr: string;
  label: string;
}): Promise<void> {
  await postJson('/api/admin/ip-rules', {
    ruleType: input.type,
    cidr: input.cidr.trim(),
    label: input.label.trim(),
  }, true);
}

export async function deleteAdminIpRule(id: number): Promise<void> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid IP rule.');
  await deleteJson(`/api/admin/ip-rules/${id}`);
}

export async function getAdminAnnouncements(): Promise<AdminAnnouncement[]> {
  const payload = await getJson('/api/admin/announcements');
  if (!isRecord(payload) || !Array.isArray(payload.announcements)) {
    throw new Error('The server returned an invalid announcements response.');
  }
  return payload.announcements.map((value): AdminAnnouncement => {
    if (!isRecord(value)) throw new Error('The server returned an invalid announcement.');
    return {
      id: requiredId(value.id),
      title: nullableString(value.title, 'announcement title') || '',
      body: nullableString(value.body, 'announcement body') || '',
      audience: nullableString(value.audience, 'announcement audience') || 'all',
      status: nullableString(value.status, 'announcement status') || 'scheduled',
      scheduledFor: nullableString(value.scheduled_for, 'announcement schedule'),
      publishedAt: nullableString(value.published_at, 'announcement publication date'),
      createdAt: nullableString(value.created_at, 'announcement creation date'),
    };
  });
}

export async function createAdminAnnouncement(input: {
  title: string;
  body: string;
  audience: 'all' | 'tenants' | 'agents' | 'administrators';
  publishNow: boolean;
  scheduledFor?: string;
}): Promise<void> {
  await postJson('/api/admin/announcements', input, true);
}

export async function getAdminInsights(): Promise<AdminInsights> {
  const payload = await getJson('/api/admin/insights');
  if (!isRecord(payload) || !isRecord(payload.summary) || !Array.isArray(payload.security)) {
    throw new Error('The server returned an invalid administrator insights response.');
  }
  const summary = payload.summary;
  const security = payload.security.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid security metric.');
    return {
      eventType: nullableString(value.event_type, 'security event') || 'unknown',
      count: requiredCount(value.count, 'security event count'),
    };
  });
  return {
    summary: {
      newUsersToday: requiredCount(summary.newUsersToday, 'new users today'),
      newUsers30Days: requiredCount(summary.newUsers30Days, 'new users in 30 days'),
      bookings30Days: requiredCount(summary.bookings30Days, 'bookings in 30 days'),
      publishedListings: requiredCount(summary.publishedListings, 'published listings'),
    },
    security,
  };
}

export async function getAdminGoogleAnalytics(): Promise<AdminGoogleAnalytics> {
  const payload = await getJson('/api/admin/analytics');
  if (!isRecord(payload) || typeof payload.available !== 'boolean') {
    throw new Error('The server returned an invalid analytics response.');
  }

  const topPagesPayload = payload.topPages ?? [];
  const trafficSourcesPayload = payload.trafficSources ?? [];
  if (!Array.isArray(topPagesPayload) || !Array.isArray(trafficSourcesPayload)) {
    throw new Error('The server returned invalid analytics breakdowns.');
  }
  const topPages = topPagesPayload.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid top page metric.');
    return {
      page: nullableString(value.page, 'analytics page') || '(not set)',
      views: requiredCount(value.views, 'page views'),
    };
  });
  const trafficSources = trafficSourcesPayload.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid traffic source metric.');
    return {
      source: nullableString(value.source, 'traffic source') || '(not set)',
      sessions: requiredCount(value.sessions, 'traffic sessions'),
    };
  });
  return {
    available: payload.available,
    error: nullableString(payload.error, 'analytics error'),
    propertyId: nullableString(payload.propertyId, 'analytics property'),
    generatedAt: nullableString(payload.generatedAt, 'analytics generation time'),
    activeUsers7: payload.activeUsers7 === undefined ? null : requiredCount(payload.activeUsers7, 'active users in 7 days'),
    activeUsers30: payload.activeUsers30 === undefined ? null : requiredCount(payload.activeUsers30, 'active users in 30 days'),
    pageViews7: payload.pageViews7 === undefined ? null : requiredCount(payload.pageViews7, 'page views in 7 days'),
    topPages,
    trafficSources,
  };
}

export async function getAdminFunnelAnalytics(): Promise<AdminFunnelAnalytics> {
  const payload = await getJson('/api/admin/analytics/funnel');
  if (!isRecord(payload) || !isRecord(payload.totals)) {
    throw new Error('The server returned invalid funnel analytics.');
  }
  return {
    days: requiredCount(payload.days, 'analytics period'),
    totals: {
      search: requiredCount(payload.totals.search, 'searches'),
      listing_view: requiredCount(payload.totals.listing_view, 'listing views'),
      booking_start: requiredCount(payload.totals.booking_start, 'booking starts'),
      booking_request: requiredCount(payload.totals.booking_request, 'booking requests'),
    },
  };
}

export async function createAdminAccount(input: {
  username: string;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  confirmationPassword: string;
}): Promise<number> {
  const payload = await postJson('/api/admin/admins', input, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server returned an invalid administrator account response.');
  }
  return requiredId(payload.id);
}

export async function getAdminAccessAccounts(): Promise<{
  features: AdminAccessFeature[];
  admins: AdminAccessAccount[];
}> {
  const payload = await getJson('/api/admin/admin-access');
  if (!isRecord(payload) || !Array.isArray(payload.features) || !Array.isArray(payload.admins)) {
    throw new Error('The server returned an invalid administrator access response.');
  }
  const validFeatures: AdminAccessFeature[] = [
    'overview', 'users', 'access', 'agents', 'businesses', 'listings', 'posts', 'badges',
    'bookings', 'verifications', 'reviews', 'reports', 'audit', 'settings', 'analytics', 'monetization',
  ];
  const features = payload.features.map((feature) => {
    if (typeof feature !== 'string' || !validFeatures.includes(feature as AdminAccessFeature)) {
      throw new Error('The server returned an unsupported administrator feature.');
    }
    return feature as AdminAccessFeature;
  });
  const admins = payload.admins.map((value): AdminAccessAccount => {
    if (!isRecord(value) || !Array.isArray(value.permissions)) {
      throw new Error('The server returned an invalid administrator account.');
    }
    const permissions = value.permissions.map((feature) => {
      if (typeof feature !== 'string' || !features.includes(feature as AdminAccessFeature)) {
        throw new Error('The server returned an unsupported administrator permission.');
      }
      return feature as AdminAccessFeature;
    });
    const mfaEnabled = nullableBoolean(value.mfa_enabled, 'administrator MFA status');
    const hasAccessProfile = nullableBoolean(value.has_access_profile, 'administrator access profile status');
    if (mfaEnabled === null || hasAccessProfile === null) {
      throw new Error('The server returned invalid administrator access details.');
    }
    return {
      id: requiredId(value.id),
      name: nullableString(value.name, 'administrator name') || 'Administrator',
      username: nullableString(value.username, 'administrator username') || '',
      email: nullableString(value.email, 'administrator email') || '',
      status: nullableString(value.status, 'administrator status') || 'unknown',
      mfaEnabled,
      hasAccessProfile,
      permissions,
    };
  });
  return { features, admins };
}

export async function updateAdminAccessPermissions(
  adminId: number,
  permissions: AdminAccessFeature[],
): Promise<void> {
  if (!Number.isInteger(adminId) || adminId < 1) throw new Error('Choose a valid administrator.');
  await patchJson(`/api/admin/admin-access/${adminId}`, { permissions });
}

export async function getAdminMonetizationPlans(): Promise<AdminMonetizationPlan[]> {
  const payload = await getJson('/api/admin/monetization-plans');
  if (!isRecord(payload) || !Array.isArray(payload.plans)) {
    throw new Error('The server returned an invalid monetization plan response.');
  }
  return payload.plans.map((value): AdminMonetizationPlan => {
    if (!isRecord(value)) throw new Error('The server returned an invalid monetization plan.');
    const audience = nullableString(value.audience, 'plan audience');
    const billingInterval = nullableString(value.billing_interval, 'plan billing interval');
    if (audience !== 'tenants' && audience !== 'agents' && audience !== 'agencies' && audience !== 'developers' && audience !== 'owners') {
      throw new Error('The server returned an unsupported monetization plan audience.');
    }
    if (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time') {
      throw new Error('The server returned an unsupported monetization plan configuration.');
    }
    let features: unknown = value.features_json;
    if (typeof features === 'string') {
      try {
        features = JSON.parse(features);
      } catch {
        throw new Error('The server returned invalid plan feature data.');
      }
    }
    if (!isRecord(features)) throw new Error('The server returned invalid plan feature data.');
    const enabled = nullableBoolean(value.is_enabled, 'plan enabled status');
    if (enabled === null) throw new Error('The server returned invalid plan enabled status.');
    return {
      id: requiredId(value.id),
      key: nullableString(value.plan_key, 'plan key') || '',
      name: nullableString(value.name, 'plan name') || '',
      audience,
      description: nullableString(value.description, 'plan description') || '',
      priceAmount: nullableString(value.price_amount, 'plan price') || '0',
      currency: nullableString(value.currency, 'plan currency') || 'TZS',
      billingInterval,
      features,
      enabled,
      updatedAt: nullableString(value.updated_at, 'plan update time'),
    };
  });
}

export async function getAdminSubscriptions(): Promise<AdminSubscription[]> {
  const payload = await getJson('/api/admin/subscriptions');
  if (!isRecord(payload) || !Array.isArray(payload.subscriptions)) {
    throw new Error('The server returned an invalid subscription list.');
  }
  return payload.subscriptions.map((value): AdminSubscription => {
    if (!isRecord(value)) throw new Error('The server returned an invalid subscription.');
    const audience = nullableString(value.audience, 'subscription audience');
    const billingInterval = value.billingInterval;
    const amount = nullableNumber(value.amount, 'subscription amount');
    const paymentCount = nullableNumber(value.paymentCount, 'subscription payment count');
    let features: unknown = value.features;
    if (typeof features === 'string') {
      try { features = JSON.parse(features); } catch { throw new Error('The server returned invalid subscription feature history.'); }
    }
    if (!audience || !['tenants', 'agents', 'agencies', 'developers', 'owners'].includes(audience)
      || (billingInterval !== 'monthly' && billingInterval !== 'yearly' && billingInterval !== 'one_time')
      || amount === null || paymentCount === null || !isRecord(features)) {
      throw new Error('The server returned incomplete subscription details.');
    }
    return {
      id: requiredId(value.id),
      userId: requiredId(value.userId),
      email: nullableString(value.email, 'subscriber email') || '',
      firstName: nullableString(value.firstName, 'subscriber first name'),
      lastName: nullableString(value.lastName, 'subscriber last name'),
      audience: audience as AdminSubscription['audience'],
      planKey: nullableString(value.planKey, 'subscription plan key') || '',
      planName: nullableString(value.planName, 'subscription plan name') || '',
      amount,
      currency: nullableString(value.currency, 'subscription currency') || 'TZS',
      features,
      billingInterval,
      status: nullableString(value.status, 'subscription status') || 'unknown',
      startsAt: nullableString(value.startsAt, 'subscription start date'),
      expiresAt: nullableString(value.expiresAt, 'subscription expiry date'),
      paymentCount,
    };
  });
}

export async function getAdminSubscriptionPayments(id: number): Promise<AdminSubscriptionPayment[]> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid subscription.');
  const payload = await getJson(`/api/admin/subscriptions/${id}`);
  if (!isRecord(payload) || !Array.isArray(payload.payments)) {
    throw new Error('The server returned an invalid subscription history.');
  }
  return payload.payments.map((value): AdminSubscriptionPayment => {
    if (!isRecord(value)) throw new Error('The server returned an invalid subscription payment.');
    const amount = nullableNumber(value.amount, 'payment amount');
    if (amount === null) throw new Error('The server returned incomplete payment history.');
    return {
      id: requiredId(value.id),
      provider: nullableString(value.provider, 'payment provider') || '',
      method: nullableString(value.method, 'payment method'),
      orderId: nullableString(value.orderId, 'payment order ID') || '',
      reference: nullableString(value.reference, 'payment reference'),
      amount,
      currency: nullableString(value.currency, 'payment currency') || 'TZS',
      status: nullableString(value.status, 'payment status') || 'unknown',
      checkoutUrl: nullableString(value.checkoutUrl, 'payment checkout URL'),
      createdAt: nullableString(value.createdAt, 'payment creation time'),
      paidAt: nullableString(value.paidAt, 'payment paid time'),
    };
  });
}

export async function updateAdminSubscriptionStatus(
  id: number,
  status: 'active' | 'cancelled' | 'expired',
): Promise<void> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid subscription.');
  await postJson(`/api/admin/subscriptions/${id}/status`, { status }, true);
}

export async function saveAdminMonetizationPlan(input: {
  id?: number;
  key: string;
  name: string;
  audience: AdminMonetizationPlan['audience'];
  description: string;
  priceAmount: string;
  currency: string;
  billingInterval: AdminMonetizationPlan['billingInterval'];
  features: Record<string, unknown>;
  enabled: boolean;
}): Promise<void> {
  await postJson('/api/admin/monetization-plans', {
    ...(input.id ? { id: input.id } : {}),
    planKey: input.key.trim(),
    name: input.name.trim(),
    audience: input.audience,
    description: input.description.trim(),
    priceAmount: input.priceAmount.trim(),
    currency: input.currency.trim().toUpperCase(),
    billingInterval: input.billingInterval,
    features: input.features,
    isEnabled: input.enabled,
  }, true);
}

export async function startAdminImpersonation(userId: number): Promise<void> {
  if (!Number.isInteger(userId) || userId < 1) throw new Error('Choose a valid account.');
  await postJson(`/api/admin/users/${userId}/impersonate`, {}, true);
}

export async function stopAdminImpersonation(): Promise<void> {
  await postJson('/api/admin/impersonation/stop', {}, true);
}

export async function getAdminLoginSecurity(): Promise<AdminLoginSecurity> {
  const payload = await getJson('/api/admin/login-security');
  if (!isRecord(payload) || !Array.isArray(payload.locked) || !Array.isArray(payload.history)) {
    throw new Error('The server returned an invalid login security response.');
  }
  const locked = payload.locked.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid locked account.');
    return {
      id: requiredId(value.id),
      email: nullableString(value.email, 'locked account email'),
      phone: nullableString(value.phone, 'locked account phone'),
      firstName: nullableString(value.firstName, 'first name') || '',
      lastName: nullableString(value.lastName, 'last name') || '',
      failedLoginCount: requiredCount(value.failed_login_count, 'failed login count'),
      lockUntil: nullableString(value.login_locked_until, 'lockout expiry'),
      lastFailedAt: nullableString(value.last_failed_login_at, 'last failed login'),
    };
  });
  const history = payload.history.map((value) => {
    if (!isRecord(value)) throw new Error('The server returned an invalid login attempt.');
    const successful = nullableBoolean(value.successful, 'login result');
    if (successful === null) throw new Error('The server returned an invalid login result.');
    return {
      id: requiredId(value.id),
      userId: nullableNumber(value.user_id, 'login account ID'),
      successful,
      attemptedAt: nullableString(value.attempted_at, 'login attempt time'),
      firstName: nullableString(value.firstName, 'first name') || '',
      lastName: nullableString(value.lastName, 'last name') || '',
    };
  });
  return { locked, history };
}

export async function unlockAdminUser(userId: number): Promise<void> {
  if (!Number.isInteger(userId) || userId < 1) throw new Error('Choose a valid account.');
  await postJson(`/api/admin/users/${userId}/unlock`, {}, true);
}

export async function getAdminPasswordRecoveryRequests(): Promise<AdminPasswordRecoveryRequest[]> {
  const payload = await getJson('/api/admin/password-recovery-requests');
  if (!isRecord(payload) || !Array.isArray(payload.requests)) {
    throw new Error('The server returned an invalid password recovery response.');
  }
  return payload.requests.map((value): AdminPasswordRecoveryRequest => {
    if (!isRecord(value)) throw new Error('The server returned an invalid password recovery request.');
    return {
      id: requiredId(value.id),
      userId: nullableNumber(value.user_id, 'recovery account ID'),
      status: nullableString(value.status, 'recovery status') || 'unknown',
      requestedAt: nullableString(value.requested_at, 'recovery request time'),
      handledAt: nullableString(value.handled_at, 'recovery handling time'),
      note: nullableString(value.note, 'recovery note'),
      email: nullableString(value.email, 'recovery email'),
      phone: nullableString(value.phone, 'recovery phone'),
      firstName: nullableString(value.firstName, 'first name') || '',
      lastName: nullableString(value.lastName, 'last name') || '',
    };
  });
}

export async function decideAdminPasswordRecovery(
  id: number,
  status: 'rejected' | 'expired',
): Promise<void> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid recovery request.');
  await postJson(`/api/admin/password-recovery-requests/${id}/decision`, { status }, true);
}

export async function issueAdminTemporaryPassword(id: number): Promise<{
  temporaryPassword: string;
  expiresInHours: number;
  warning: string;
}> {
  if (!Number.isInteger(id) || id < 1) throw new Error('Choose a valid recovery request.');
  const payload = await postJson(`/api/admin/password-recovery-requests/${id}/issue`, {}, true);
  if (!isRecord(payload)
    || typeof payload.temporaryPassword !== 'string'
    || typeof payload.warning !== 'string') {
    throw new Error('The server returned an invalid temporary password response.');
  }
  return {
    temporaryPassword: payload.temporaryPassword,
    expiresInHours: requiredCount(payload.expiresInHours, 'temporary password lifetime'),
    warning: payload.warning,
  };
}

export async function updateAdminUserRole(userId: number, role: string): Promise<void> {
  await assignAdminUserRole(userId, role);
}

export async function discoverListings(filters: DiscoveryFilters, page = 1): Promise<DiscoveryResult> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, page })) {
    if (Array.isArray(value)) {
      value.forEach((item) => params.append(key, item));
    } else if (typeof value === 'string' && value.trim()) {
      params.set(key, value.trim());
    } else if (typeof value === 'number') {
      params.set(key, String(value));
    }
  }
  params.set('sort', filters.sort);

  let payload: unknown;
  try {
    payload = await getJson(`/api/listings/discover?${params.toString()}`);
  } catch (error) {
    if (
      !['recommended', 'spotlight'].includes(filters.sort)
      || !(error instanceof MarketplaceApiError)
      || error.status !== 400
      || error.message !== 'Choose a valid sort order'
    ) {
      throw error;
    }
    params.set('sort', 'popular');
    payload = await getJson(`/api/listings/discover?${params.toString()}`);
  }
  if (!isRecord(payload) || !Array.isArray(payload.listings) || !isRecord(payload.pagination)) {
    throw new Error('The server returned an invalid listings response.');
  }
  const { pagination } = payload;
  const pageValue = nullableNumber(pagination.page, 'results page');
  const limit = nullableNumber(pagination.limit, 'results page size');
  const total = nullableNumber(pagination.total, 'results count');
  const totalPages = nullableNumber(pagination.totalPages, 'results page count');
  const hasPrevious = nullableBoolean(pagination.hasPrevious, 'previous page state');
  const hasNext = nullableBoolean(pagination.hasNext, 'next page state');
  if (
    pageValue === null || limit === null || total === null || totalPages === null
    || hasPrevious === null || hasNext === null
    || !Number.isInteger(pageValue) || !Number.isInteger(limit)
    || !Number.isInteger(total) || !Number.isInteger(totalPages)
  ) {
    throw new Error('The server returned invalid listings pagination.');
  }
  return {
    listings: payload.listings.map(parseListing),
    pagination: { page: pageValue, limit, total, totalPages, hasPrevious, hasNext },
  };
}

export async function createSearchAlert(name: string, filters: DiscoveryFilters): Promise<number> {
  const alertName = name.trim();
  if (!alertName || alertName.length > 120) {
    throw new Error('Enter a search name up to 120 characters.');
  }

  const savedFilters: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) {
      if (value.length) savedFilters[key] = value;
    } else if (
      typeof value === 'string'
      && value.trim()
      && !(key === 'sort' && value === 'new')
      && !(key === 'currency' && !filters.minPrice && !filters.maxPrice)
    ) {
      savedFilters[key] = value.trim();
    }
  }
  if (!Object.keys(savedFilters).length) {
    throw new Error('Apply at least one filter before saving.');
  }

  const payload = await postJson('/api/search-alerts', {
    name: alertName,
    filters: savedFilters,
    frequency: 'daily',
  }, true);
  if (!isRecord(payload)) {
    throw new Error('The server returned an invalid saved-search response.');
  }
  const id = nullableNumber(payload.id, 'search alert id');
  if (id === null || !Number.isSafeInteger(id) || id < 1) {
    throw new Error('The server returned an invalid saved-search identifier.');
  }
  return id;
}

function parseSearchAlertFilters(value: unknown): Record<string, unknown> {
  let filters = value;
  if (typeof filters === 'string') {
    try {
      filters = JSON.parse(filters);
    } catch {
      throw new Error('The server returned invalid saved-search filters.');
    }
  }
  if (!isRecord(filters)) {
    throw new Error('The server returned invalid saved-search filters.');
  }
  return filters;
}

export async function getSearchAlerts(): Promise<SearchAlert[]> {
  const payload = await getJson('/api/account/search-alerts');
  if (!isRecord(payload) || !Array.isArray(payload.alerts)) {
    throw new Error('The server returned an invalid saved-search response.');
  }
  return payload.alerts.map((value): SearchAlert => {
    if (!isRecord(value)) throw new Error('The server returned an invalid saved search.');
    const name = nullableString(value.name, 'search alert name');
    const frequency = nullableString(value.frequency, 'search alert frequency');
    const active = nullableBoolean(value.active, 'search alert status');
    const id = nullableNumber(value.id, 'search alert id');
    if (
      !name
      || (frequency !== 'instant' && frequency !== 'daily' && frequency !== 'weekly')
      || active === null
      || id === null
      || !Number.isSafeInteger(id)
      || id < 1
    ) {
      throw new Error('The server returned incomplete saved-search details.');
    }
    return {
      id,
      name,
      filters: parseSearchAlertFilters(value.filters),
      frequency,
      active,
      createdAt: nullableString(value.createdAt, 'search alert creation time'),
    };
  });
}

export async function deleteSearchAlert(alertId: number): Promise<void> {
  if (!Number.isSafeInteger(alertId) || alertId < 1) {
    throw new Error('Choose a valid saved search.');
  }
  await deleteJson(`/api/search-alerts/${alertId}`);
}

export async function getListingDetails(id: string): Promise<ListingDetails> {
  if (!/^[1-9]\d*$/.test(id)) {
    throw new Error('Choose a valid property to view.');
  }

  const payload = await getJson(`/api/listings/${encodeURIComponent(id)}/details`);
  if (!isRecord(payload) || !Array.isArray(payload.media) || !Array.isArray(payload.reviews)) {
    throw new Error('The server returned an invalid property details response.');
  }

  const listing = parseListing(payload.listing);
  if (!Array.isArray(payload.similar)) {
    throw new Error('The server returned invalid similar property results.');
  }

  const media = payload.media.map((item): ListingMedia => {
    if (!isRecord(item)) throw new Error('The server returned invalid property media.');
    const mediaUrl = nullableString(item.mediaUrl, 'media URL');
    if (!mediaUrl) throw new Error('The server returned property media without a URL.');
    return {
      id: requiredId(item.id),
      mediaType: nullableString(item.mediaType, 'media type'),
      mediaUrl,
      caption: nullableString(item.caption, 'media caption'),
    };
  });

  const reviews = payload.reviews.map((item): ListingReview => {
    if (!isRecord(item)) throw new Error('The server returned an invalid review.');
    const rating = nullableNumber(item.rating, 'review rating');
    if (rating === null) throw new Error('The server returned a review without a rating.');
    return {
      id: requiredId(item.id),
      rating,
      comment: nullableString(item.comment, 'review comment'),
      createdAt: nullableString(item.createdAt, 'review date'),
      firstName: nullableString(item.firstName, 'reviewer first name'),
      lastName: nullableString(item.lastName, 'reviewer last name'),
      hostReply: nullableString(item.hostReply, 'agent response'),
      verifiedInteraction: nullableBoolean(item.verifiedInteraction, 'verified interaction') === true,
    };
  });

  return {
    listing: {
      ...listing,
      responseHours: nullableNumber(
        isRecord(payload.listing) ? payload.listing.responseHours : undefined,
        'agent response time',
      ),
      verifiedAgent: nullableBoolean(
        isRecord(payload.listing) ? payload.listing.verifiedAgent : undefined,
        'agent verification state',
      ),
      canRespondToReviews: nullableBoolean(
        isRecord(payload.listing) ? payload.listing.canRespondToReviews : undefined,
        'review response permission',
      ) === true,
      propertyVerification: isRecord(payload.listing) && isRecord(payload.listing.propertyVerification)
        ? {
          status: nullableString(payload.listing.propertyVerification.status, 'property verification status') ?? 'unverified',
          identity: nullableString(payload.listing.propertyVerification.identity, 'identity check status') ?? 'not_reviewed',
          location: nullableString(payload.listing.propertyVerification.location, 'location check status') ?? 'not_reviewed',
          ownerOrAgentAuthorization: nullableString(
            payload.listing.propertyVerification.ownerOrAgentAuthorization,
            'authorization check status',
          ) ?? 'not_reviewed',
          documents: nullableString(payload.listing.propertyVerification.documents, 'document review status') ?? 'not_reviewed',
          verifiedAt: nullableString(payload.listing.propertyVerification.verifiedAt, 'property verification date'),
          expiresAt: nullableString(payload.listing.propertyVerification.expiresAt, 'property verification expiry'),
        }
        : null,
      locationLatitude: nullableNumber(
        isRecord(payload.listing) ? payload.listing.locationLatitude : undefined,
        'latitude',
      ),
      locationLongitude: nullableNumber(
        isRecord(payload.listing) ? payload.listing.locationLongitude : undefined,
        'longitude',
      ),
    },
    media,
    reviews,
    similar: payload.similar.map(parseListing),
  };
}

export async function createBookingRequest(input: BookingRequestInput): Promise<BookingRequestReceipt> {
  if (!Number.isSafeInteger(input.listingId) || input.listingId < 1) {
    throw new Error('Choose a valid property.');
  }
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(input.idempotencyKey)) {
    throw new Error('The booking request could not be safely retried. Please try again.');
  }

  let body: Record<string, unknown>;
  if (input.bookingKind === 'stay') {
    const isCalendarDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(`${value}T00:00:00Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    if (!isCalendarDate(input.checkIn) || !isCalendarDate(input.checkOut) || input.checkOut <= input.checkIn) {
      throw new Error('Choose a valid check-in and check-out date.');
    }
    if (!Number.isSafeInteger(input.guests) || input.guests < 1 || input.guests > 100) {
      throw new Error('Choose a valid guest count.');
    }
    body = {
      listingId: input.listingId,
      bookingKind: input.bookingKind,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      guests: input.guests,
    };
  } else if (input.bookingKind === 'rental') {
    const date = new Date(`${input.startDate}T00:00:00Z`);
    const maximumPeriods = input.rentalPeriod === 'monthly' ? 120 : 20;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)
      || !Number.isFinite(date.getTime())
      || date.toISOString().slice(0, 10) !== input.startDate
      || input.startDate < new Date().toISOString().slice(0, 10)) {
      throw new Error('Choose a valid rental start date today or later.');
    }
    if (!Number.isSafeInteger(input.rentalPeriods)
      || input.rentalPeriods < 1
      || input.rentalPeriods > maximumPeriods) {
      throw new Error(`Choose between 1 and ${maximumPeriods} ${input.rentalPeriod} rental periods.`);
    }
    body = {
      listingId: input.listingId,
      bookingKind: input.bookingKind,
      startDate: input.startDate,
      rentalPeriod: input.rentalPeriod,
      rentalPeriods: input.rentalPeriods,
    };
  } else if (input.bookingKind === 'venue') {
    const date = new Date(`${input.date}T00:00:00Z`);
    const isCalendarDate = /^\d{4}-\d{2}-\d{2}$/.test(input.date)
      && Number.isFinite(date.getTime())
      && date.toISOString().slice(0, 10) === input.date;
    if (!isCalendarDate
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.startTime)
      || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.endTime)
      || input.endTime <= input.startTime) {
      throw new Error('Choose a valid venue date and a finish time after the start time.');
    }
    if (!Number.isSafeInteger(input.guests) || input.guests < 1 || input.guests > 100) {
      throw new Error('Choose a valid attendee count.');
    }
    const eventType = input.eventType.trim();
    if (!eventType || eventType.length > 80) throw new Error('Enter an event type of 1 to 80 characters.');
    if (input.addons.length > 20 || input.addons.some((addon) => typeof addon !== 'string' || addon.length > 80)) {
      throw new Error('Choose valid venue add-ons.');
    }
    body = {
      listingId: input.listingId,
      bookingKind: input.bookingKind,
      checkIn: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      guests: input.guests,
      eventType,
      addons: input.addons,
    };
  } else {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(input.appointmentAt)
      || !Number.isFinite(Date.parse(input.appointmentAt))) {
      throw new Error('Choose a valid viewing date and time.');
    }
    body = {
      listingId: input.listingId,
      bookingKind: input.bookingKind,
      appointmentAt: input.appointmentAt,
    };
  }

  const payload = await postJson(
    '/api/bookings',
    body,
    true,
    { 'Idempotency-Key': input.idempotencyKey },
  );
  if (!isRecord(payload)) throw new Error('The server returned an invalid booking confirmation.');
  const bookingId = nullableNumber(payload.bookingId, 'booking request id');
  const bookingCode = nullableString(payload.bookingCode, 'booking request code');
  const amount = nullableNumber(payload.amount, 'booking amount');
  if (bookingId === null || !Number.isSafeInteger(bookingId) || bookingId < 1
    || !bookingCode?.trim() || amount === null || amount < 0
    || payload.bookingKind !== input.bookingKind) {
    throw new Error('The server returned an incomplete booking confirmation.');
  }
  return { bookingId, bookingCode, amount, bookingKind: input.bookingKind };
}

function parseSelcomCheckout(value: unknown): SelcomCheckout {
  if (!isRecord(value)) throw new Error('The server returned an invalid Selcom payment response.');
  const orderId = nullableString(value.orderId, 'Selcom order id');
  const status = nullableString(value.status, 'Selcom payment status');
  const method = value.method;
  if (!orderId || !status || (method !== 'hosted' && method !== 'wallet_push')) {
    throw new Error('The server returned incomplete Selcom payment details.');
  }
  const checkoutUrl = nullableString(value.checkoutUrl, 'Selcom checkout URL');
  if (checkoutUrl && !/^https:\/\//i.test(checkoutUrl)) {
    throw new Error('The server returned an unsafe Selcom checkout URL.');
  }
  return {
    orderId,
    status,
    method,
    checkoutUrl,
    message: nullableString(value.message, 'Selcom payment message'),
  };
}

export async function createBookingPayment(
  bookingId: number,
  method: 'hosted' | 'wallet_push',
): Promise<SelcomCheckout> {
  if (!Number.isInteger(bookingId) || bookingId < 1) throw new Error('Choose a valid booking.');
  return parseSelcomCheckout(await postJson(
    `/api/bookings/${bookingId}/payments`,
    { method },
    true,
  ));
}

export async function getSelcomPaymentStatus(orderId: string): Promise<{
  status: string;
  bookingStatus: string | null;
  paymentStatus: string;
}> {
  if (!/^[A-Za-z0-9._:-]{1,190}$/.test(orderId)) throw new Error('Choose a valid payment order.');
  const payload = await getJson(`/api/payments/selcom/${encodeURIComponent(orderId)}`);
  if (!isRecord(payload)) throw new Error('The server returned an invalid Selcom payment status.');
  const status = nullableString(payload.status, 'Selcom payment status');
  const paymentStatus = nullableString(payload.paymentStatus, 'booking payment status');
  if (!status || !paymentStatus) throw new Error('The server returned incomplete Selcom payment status.');
  return {
    status,
    bookingStatus: nullableString(payload.bookingStatus, 'booking status'),
    paymentStatus,
  };
}

export async function getAccountBookings(): Promise<AccountBooking[]> {
  const payload = await getJson('/api/account/bookings');
  if (!isRecord(payload) || !Array.isArray(payload.bookings)) {
    throw new Error('The server returned an invalid booking history response.');
  }
  const onlinePaymentAvailable = payload.onlinePaymentAvailable;
  if (typeof onlinePaymentAvailable !== 'boolean') {
    throw new Error('The server returned an invalid online payment availability status.');
  }
  return payload.bookings.map((value): AccountBooking => {
    if (!isRecord(value)) throw new Error('The server returned an invalid booking.');
    const bookingKind = value.booking_kind;
    const title = nullableString(value.title, 'booking property title');
    const currency = nullableString(value.currency, 'booking currency');
    const status = nullableString(value.status, 'booking status');
    const paymentStatus = nullableString(value.payment_status, 'booking payment status');
    const bookingCode = nullableString(value.booking_code, 'booking code');
    const totalAmount = nullableNumber(value.total_amount, 'booking total');
    if (!title || !currency || !status || !paymentStatus || !bookingCode || totalAmount === null
      || (bookingKind !== 'stay' && bookingKind !== 'viewing' && bookingKind !== 'venue' && bookingKind !== 'rental')) {
      throw new Error('The server returned incomplete booking history details.');
    }
    const rentalPeriodValue = nullableString(value.rental_period, 'rental period');
    if (rentalPeriodValue !== null && rentalPeriodValue !== 'monthly' && rentalPeriodValue !== 'yearly') {
      throw new Error('The server returned an invalid rental period.');
    }
    const pendingPaymentMethodValue = nullableString(value.pending_payment_method, 'pending payment method');
    if (pendingPaymentMethodValue !== null
      && pendingPaymentMethodValue !== 'hosted'
      && pendingPaymentMethodValue !== 'wallet_push') {
      throw new Error('The server returned an invalid pending payment method.');
    }
    return {
      id: requiredId(value.id),
      bookingCode,
      bookingKind,
      rentalPeriod: rentalPeriodValue,
      rentalPeriods: nullableNumber(value.rental_periods, 'rental period count'),
      rentalRate: nullableNumber(value.rental_rate, 'rental rate'),
      appointmentAt: nullableString(value.appointment_at, 'appointment time'),
      checkIn: nullableString(value.check_in, 'check-in date'),
      checkOut: nullableString(value.check_out, 'check-out date'),
      startTime: nullableString(value.start_time, 'booking start time'),
      endTime: nullableString(value.end_time, 'booking end time'),
      eventType: nullableString(value.event_type, 'booking event type'),
      totalAmount,
      currency,
      status,
      paymentStatus,
      onlinePaymentAvailable,
      pendingPaymentOrderId: nullableString(value.pending_payment_order_id, 'pending payment order id'),
      pendingPaymentMethod: pendingPaymentMethodValue,
      pendingPaymentCheckoutUrl: nullableString(value.pending_payment_checkout_url, 'pending payment checkout URL'),
      createdAt: nullableString(value.created_at, 'booking creation date'),
      listingId: requiredId(value.listing_id),
      title,
      listingSlug: nullableString(value.slug, 'listing slug'),
      listingReviewStatus: nullableString(value.listing_review_status, 'listing review status'),
      agentReviewStatus: nullableString(value.agent_review_status, 'agent review status'),
    };
  });
}

export async function getBookingDetails(id: number): Promise<BookingDetail> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid booking.');
  const payload = await getJson(`/api/bookings/${id}`);
  if (!isRecord(payload) || !isRecord(payload.booking)) {
    throw new Error('The server returned an invalid booking detail response.');
  }
  const value = payload.booking;
  const bookingKind = value.bookingKind;
  const title = nullableString(value.title, 'booking property title');
  const bookingCode = nullableString(value.bookingCode, 'booking code');
  const currency = nullableString(value.currency, 'booking currency');
  const status = nullableString(value.status, 'booking status');
  const paymentStatus = nullableString(value.paymentStatus, 'booking payment status');
  const guests = nullableNumber(value.guests, 'booking guest count');
  const totalAmount = nullableNumber(value.totalAmount, 'booking total');
  if (!title || !bookingCode || !currency || !status || !paymentStatus || guests === null || totalAmount === null
    || (bookingKind !== 'stay' && bookingKind !== 'viewing' && bookingKind !== 'venue' && bookingKind !== 'rental')) {
    throw new Error('The server returned incomplete booking details.');
  }
  const rentalPeriodValue = nullableString(value.rentalPeriod, 'rental period');
  if (rentalPeriodValue !== null && rentalPeriodValue !== 'monthly' && rentalPeriodValue !== 'yearly') {
    throw new Error('The server returned an invalid rental period.');
  }
  return {
    id: requiredId(value.id),
    bookingCode,
    bookingKind,
    rentalPeriod: rentalPeriodValue,
    rentalPeriods: nullableNumber(value.rentalPeriods, 'rental period count'),
    rentalRate: nullableNumber(value.rentalRate, 'rental rate'),
    appointmentAt: nullableString(value.appointmentAt, 'appointment time'),
    checkIn: nullableString(value.checkIn, 'check-in date'),
    checkOut: nullableString(value.checkOut, 'check-out date'),
    startTime: nullableString(value.startTime, 'booking start time'),
    endTime: nullableString(value.endTime, 'booking end time'),
    eventType: nullableString(value.eventType, 'booking event type'),
    guests,
    totalAmount,
    currency,
    status,
    paymentStatus,
    createdAt: nullableString(value.createdAt, 'booking creation date'),
    listingId: requiredId(value.listingId),
    title,
    city: nullableString(value.city, 'property city'),
    addressLine1: nullableString(value.addressLine1, 'property address'),
  };
}

export async function cancelAccountBooking(id: number): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid booking.');
  const payload = await postJson(`/api/bookings/${id}/cancel`, { reason: 'Cancelled by guest' }, true);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new Error('The server did not confirm the booking cancellation.');
  }
}

export async function rescheduleAccountBooking(
  id: number,
  checkIn: string,
  checkOut: string,
): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Choose a valid booking.');
  const isCalendarDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if (!isCalendarDate(checkIn) || !isCalendarDate(checkOut) || checkOut <= checkIn) {
    throw new Error('Choose valid new check-in and check-out dates.');
  }
  const payload = await patchJson(`/api/bookings/${id}/reschedule`, { checkIn, checkOut });
  if (!isRecord(payload) || payload.ok !== true || payload.status !== 'pending') {
    throw new Error('The server did not confirm the rescheduled booking request.');
  }
}

export async function getReviewableBookings(): Promise<ReviewableBooking[]> {
  const payload = await getJson('/api/account/reviewable-bookings');
  if (!isRecord(payload) || !Array.isArray(payload.bookings)) {
    throw new Error('The server returned an invalid reviewable bookings response.');
  }
  return payload.bookings.map((value): ReviewableBooking => {
    if (!isRecord(value)) throw new Error('The server returned an invalid completed booking.');
    const listingTitle = nullableString(value.listingTitle, 'listing title');
    const agentName = nullableString(value.agentName, 'agent name');
    if (!listingTitle || !agentName) throw new Error('The server returned incomplete booking review details.');
    return {
      bookingId: requiredId(value.bookingId),
      checkIn: nullableString(value.checkIn, 'booking check-in'),
      checkOut: nullableString(value.checkOut, 'booking check-out'),
      listingId: requiredId(value.listingId),
      listingTitle,
      agentId: requiredId(value.agentId),
      agentName,
      listingReviewId: value.listingReviewId == null ? null : requiredId(value.listingReviewId),
      listingReviewStatus: nullableString(value.listingReviewStatus, 'property review status'),
      listingReviewRating: nullableNumber(value.listingReviewRating, 'property review rating'),
      listingReviewComment: nullableString(value.listingReviewComment, 'property review comment'),
      agentReviewId: value.agentReviewId == null ? null : requiredId(value.agentReviewId),
      agentReviewStatus: nullableString(value.agentReviewStatus, 'agent review status'),
      agentReviewRating: nullableNumber(value.agentReviewRating, 'agent review rating'),
      agentReviewComment: nullableString(value.agentReviewComment, 'agent review comment'),
    };
  });
}

export async function submitListingReview(
  listingId: number,
  bookingId: number,
  rating: number,
  comment: string,
): Promise<void> {
  await postJson(`/api/listings/${listingId}/reviews`, { bookingId, rating, comment }, true);
}

export async function updateListingReview(
  listingId: number,
  reviewId: number,
  rating: number,
  comment: string,
): Promise<void> {
  await patchJson(`/api/listings/${listingId}/reviews/${reviewId}`, { rating, comment });
}

export async function submitAgentReview(
  agentId: number,
  bookingId: number,
  rating: number,
  comment: string,
): Promise<void> {
  await postJson(`/api/agents/${agentId}/reviews`, { bookingId, rating, comment }, true);
}

export async function updateAgentReview(
  agentId: number,
  reviewId: number,
  rating: number,
  comment: string,
): Promise<void> {
  await patchJson(`/api/agents/${agentId}/reviews/${reviewId}`, { rating, comment });
}

export async function replyToListingReview(
  listingId: number,
  reviewId: number,
  reply: string,
): Promise<void> {
  await postJson(`/api/listings/${listingId}/reviews/${reviewId}/reply`, { reply }, true);
}

export async function replyToAgentReview(
  agentId: number,
  reviewId: number,
  reply: string,
): Promise<void> {
  await postJson(`/api/agents/${agentId}/reviews/${reviewId}/reply`, { reply }, true);
}

export async function reportReview(reviewId: number): Promise<void> {
  await reportReviewEntity(reviewId, 'review');
}

export async function reportAgentReview(reviewId: number): Promise<void> {
  await reportReviewEntity(reviewId, 'agent_review');
}

async function reportReviewEntity(reviewId: number, entityType: 'review' | 'agent_review'): Promise<void> {
  await postJson('/api/reports', {
    entityType,
    entityId: reviewId,
    reason: 'Potentially inappropriate review',
    details: 'Reported from the mobile review list.',
  }, true);
}

export async function getPublicAgentProfile(id: string): Promise<PublicAgentProfile> {
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Choose a valid agent profile.');
  const payload = await getJson(`/api/agents/${encodeURIComponent(id)}/profile`);
  if (!isRecord(payload) || !isRecord(payload.profile) || !Array.isArray(payload.reviews)) {
    throw new Error('The server returned an invalid agent profile response.');
  }
  const profile = payload.profile;
  const rating = nullableNumber(profile.agentRating, 'agent rating');
  const count = nullableNumber(profile.agentReviewCount, 'agent review count');
  if (count === null || !Number.isInteger(count) || count < 0) {
    throw new Error('The server returned an invalid agent review count.');
  }
  const rawListings = Array.isArray(payload.listings)
    ? payload.listings
    : Array.isArray(payload.posts) ? payload.posts : [];
  const rawOrganizations = Array.isArray(payload.organizations) ? payload.organizations : [];
  const parseStringArray = (value: unknown, field: string): string[] => {
    let entries = value;
    if (typeof entries === 'string') {
      try {
        entries = JSON.parse(entries) as unknown;
      } catch {
        throw new Error(`The server returned invalid ${field}.`);
      }
    }
    if (entries === null || entries === undefined) return [];
    if (!Array.isArray(entries) || entries.some((entry) => typeof entry !== 'string')) {
      throw new Error(`The server returned invalid ${field}.`);
    }
    return entries;
  };
  return {
    id: requiredId(profile.id),
    firstName: nullableString(profile.firstName, 'agent first name') ?? '',
    lastName: nullableString(profile.lastName, 'agent last name') ?? '',
    isOwner: nullableBoolean(profile.isOwner, 'owner role') ?? false,
    email: nullableString(profile.email, 'agent email'),
    bio: nullableString(profile.bio, 'agent biography'),
    profileImageUrl: nullableString(profile.profileImageUrl, 'agent photo'),
    agencyName: nullableString(profile.agencyName, 'agency name'),
    badgeLabel: nullableString(profile.badgeLabel, 'agent verification badge'),
    agentRating: rating,
    agentReviewCount: count,
    following: payload.following === true,
    phone: nullableString(profile.phone, 'agent phone'),
    city: nullableString(profile.city, 'agent city'),
    followers: nullableNumber(profile.followers, 'agent follower count') ?? 0,
    followingCount: nullableNumber(profile.following, 'agent following count') ?? 0,
    specializations: parseStringArray(profile.specializations, 'agent specializations'),
    serviceAreas: parseStringArray(profile.serviceAreas, 'agent service areas'),
    organizations: rawOrganizations.map((value) => {
      if (!isRecord(value)) throw new Error('The server returned an invalid public organization.');
      return {
        id: requiredId(value.id),
        legalName: nullableString(value.legalName, 'public organization name') || 'Organization',
        profileImageUrl: nullableString(value.profileImageUrl, 'public organization profile photo'),
        publicDescription: nullableString(value.publicDescription, 'public organization description'),
      };
    }),
    listings: rawListings.map((value): PublicAgentListing => {
      if (!isRecord(value)) throw new Error('The server returned an invalid agent listing.');
      const title = nullableString(value.title, 'agent listing title');
      const status = nullableString(value.status, 'agent listing status');
      if (!title || !status) throw new Error('The server returned incomplete agent listing details.');
      return {
        id: requiredId(value.id),
        title,
        description: nullableString(value.description, 'agent listing description'),
        city: nullableString(value.city, 'agent listing city'),
        currency: nullableString(value.currency, 'agent listing currency'),
        nightlyPrice: nullableNumber(value.nightlyPrice, 'nightly listing price'),
        monthlyPrice: nullableNumber(value.monthlyPrice, 'monthly listing price'),
        yearlyPrice: nullableNumber(value.yearlyPrice, 'yearly listing price'),
        status,
        isFeatured: nullableBoolean(value.isFeatured, 'listing featured status') ?? false,
        coverUrl: nullableString(value.coverUrl, 'agent listing photo'),
      };
    }),
    reviews: payload.reviews.map((value): PublicAgentReview => {
      if (!isRecord(value)) throw new Error('The server returned an invalid agent review.');
      const reviewRating = nullableNumber(value.rating, 'agent review rating');
      const comment = nullableString(value.comment, 'agent review comment');
      if (reviewRating === null) throw new Error('The server returned an incomplete agent review.');
      return {
        id: requiredId(value.id),
        rating: reviewRating,
        comment,
        agentReply: nullableString(value.agentReply, 'agent response'),
        createdAt: nullableString(value.createdAt, 'review date'),
        listingTitle: nullableString(value.listingTitle, 'reviewed stay'),
        firstName: nullableString(value.firstName, 'reviewer first name'),
        lastName: nullableString(value.lastName, 'reviewer last name'),
      };
    }),
  };
}
