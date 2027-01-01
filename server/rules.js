import crypto from 'node:crypto';
import { BlockList, isIP } from 'node:net';

const STRUCTURE_CATEGORIES = Object.freeze({
  house: 'house',
  apartment: 'apartment',
  room: 'room',
  land_plot: 'land',
  guesthouse: 'hotel',
  serviced_apartment: 'apartment',
  hotel: 'hotel',
  commercial: 'commercial',
  venue: 'venue'
});

function parseIpNetwork(value) {
  const parts = String(value || '').trim().split('/');
  if (parts.length > 2) return null;
  const address = parts[0];
  const version = isIP(address);
  if (!version) return null;
  const family = version === 4 ? 'ipv4' : 'ipv6';
  const maximumPrefix = version === 4 ? 32 : 128;
  let prefix = null;
  if (parts.length === 2) {
    if (!/^\d+$/.test(parts[1])) return null;
    prefix = Number(parts[1]);
    if (prefix > maximumPrefix) return null;
  }
  const blockList = new BlockList();
  if (prefix === null) blockList.addAddress(address, family);
  else blockList.addSubnet(address, prefix, family);
  return { blockList, family };
}

export function isValidIpNetwork(value) {
  return parseIpNetwork(value) !== null;
}

export function ipMatchesNetwork(address, network) {
  const parsed = parseIpNetwork(network);
  if (!parsed) return false;
  let candidate = String(address || '').trim();
  if (parsed.family === 'ipv4' && /^::ffff:/i.test(candidate)) candidate = candidate.slice(7);
  if (isIP(candidate) !== (parsed.family === 'ipv4' ? 4 : 6)) return false;
  return parsed.blockList.check(candidate, parsed.family);
}

export function resolvePropertyType(propertyType, structureType) {
  return String(propertyType || STRUCTURE_CATEGORIES[structureType] || 'apartment').trim().toLowerCase();
}

export function validateListingJourney({
  transactionType,
  propertyType,
  structureType,
  rentalMode,
  salePrice,
  nightlyPrice,
  monthlyPrice,
  yearlyPrice,
  plotSize,
  plotSizeUnit,
  landUse,
  titleStatus,
  floorArea,
  commercialUse
}) {
  const resolvedType = resolvePropertyType(propertyType, structureType);
  const allowedTypes = new Set(['apartment', 'house', 'room', 'commercial', 'land', 'hotel', 'short_stay', 'venue']);
  if (!allowedTypes.has(resolvedType)) return { error: 'Choose a valid property category' };
  const mappedStructureType = STRUCTURE_CATEGORIES[String(structureType || '').trim().toLowerCase()];
  if (propertyType && mappedStructureType && String(propertyType).trim().toLowerCase() !== mappedStructureType) {
    return { error: 'The property category does not match the selected structure type' };
  }

  const modes = new Set(['short_term', 'long_term', 'both']);
  const explicitTransaction = transactionType !== undefined && transactionType !== null && String(transactionType).trim() !== '';
  const mode = rentalMode || (explicitTransaction && ['sale', 'rent'].includes(String(transactionType).trim().toLowerCase()) ? 'long_term' : 'short_term');
  if (!modes.has(mode)) return { error: 'Choose a valid rental duration' };

  const requestedTransaction = explicitTransaction
    ? String(transactionType).trim().toLowerCase()
    : mode === 'long_term' ? 'rent' : mode === 'both' ? 'both' : 'stay';
  if (!['sale', 'rent', 'stay', 'both'].includes(requestedTransaction)) {
    return { error: 'Choose Buy, Rent, Stay, or both rental terms' };
  }
  if (requestedTransaction === 'sale' && mode !== 'long_term') {
    return { error: 'Sale listings cannot use a stay or combined rental term' };
  }
  if (requestedTransaction === 'rent' && mode !== 'long_term') {
    return { error: 'Rent listings must use a long-term rental term' };
  }
  if (requestedTransaction === 'stay' && mode !== 'short_term') {
    return { error: 'Stay listings must use a short-term rental term' };
  }
  if (requestedTransaction === 'both' && mode !== 'both') {
    return { error: 'Choose both rental terms for a combined listing' };
  }
  const allowedTransactions = {
    land: ['sale'],
    commercial: ['sale', 'rent'],
    house: ['sale', 'rent', 'stay', 'both'],
    apartment: ['rent', 'stay', 'both'],
    room: ['rent', 'stay', 'both'],
    hotel: ['stay'],
    short_stay: ['stay'],
    venue: ['stay']
  }[resolvedType];
  if (!allowedTransactions.includes(requestedTransaction)) {
    return { error: 'This property category does not support the selected listing type' };
  }

  const amount = value => value === undefined || value === null || value === '' ? null : Number(value);
  const prices = {
    salePrice: amount(salePrice),
    nightlyPrice: amount(nightlyPrice),
    monthlyPrice: amount(monthlyPrice),
    yearlyPrice: amount(yearlyPrice)
  };
  if (Object.values(prices).some(value => value !== null && (!Number.isFinite(value) || value <= 0))) {
    return { error: 'Enter valid prices greater than zero' };
  }
  if (requestedTransaction === 'sale') {
    if (prices.salePrice === null || prices.nightlyPrice !== null || prices.monthlyPrice !== null || prices.yearlyPrice !== null) {
      return { error: 'Buy listings require a sale price and cannot include rental prices' };
    }
  } else if (requestedTransaction === 'rent') {
    if (prices.salePrice !== null || prices.nightlyPrice !== null || (prices.monthlyPrice === null && prices.yearlyPrice === null)) {
      return { error: 'Rent listings require a monthly or yearly price only' };
    }
  } else if (requestedTransaction === 'stay') {
    if (prices.salePrice !== null || prices.nightlyPrice === null || prices.monthlyPrice !== null || prices.yearlyPrice !== null) {
      return { error: 'Stay listings require a nightly price only' };
    }
  } else if (
    prices.salePrice !== null
    || prices.nightlyPrice === null
    || (prices.monthlyPrice === null && prices.yearlyPrice === null)
  ) {
    return { error: 'Combined listings require a nightly price and a monthly or yearly price' };
  }

  const optionalNumber = (value, label) => {
    if (value === undefined || value === null || value === '') return { value: null };
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return { error: `${label} must be greater than zero` };
    return { value: number };
  };
  let land = { plotSize: null, plotSizeUnit: null, landUse: null, titleStatus: null };
  if (resolvedType === 'land') {
    const size = optionalNumber(plotSize, 'Plot size');
    if (size.error) return size;
    if (size.value === null || !['sqm', 'acres', 'hectares'].includes(plotSizeUnit) || !String(landUse || '').trim()) {
      return { error: 'Land listings require a plot size, unit, and land use' };
    }
    if (!['unknown', 'title_deed', 'offer', 'customary', 'other'].includes(titleStatus)) {
      return { error: 'Choose a valid land title status' };
    }
    land = {
      plotSize: size.value,
      plotSizeUnit,
      landUse: String(landUse || '').trim().slice(0, 120) || null,
      titleStatus
    };
  } else if ([plotSize, plotSizeUnit, landUse, titleStatus].some(value => value !== undefined && value !== null && value !== '')) {
    return { error: 'Land details can only be added to land listings' };
  }

  let commercial = { floorArea: null, commercialUse: null };
  if (resolvedType === 'commercial') {
    const area = optionalNumber(floorArea, 'Floor area');
    if (area.error) return area;
    if (area.value === null || !['office', 'retail', 'hospitality', 'warehouse', 'mixed_use', 'other'].includes(commercialUse)) {
      return { error: 'Commercial listings require a floor area and intended use' };
    }
    commercial = { floorArea: area.value, commercialUse };
  } else if ([floorArea, commercialUse].some(value => value !== undefined && value !== null && value !== '')) {
    return { error: 'Commercial details can only be added to commercial listings' };
  }

  return {
    transactionType: requestedTransaction,
    propertyType: resolvedType,
    rentalMode: requestedTransaction === 'sale' ? 'long_term' : mode,
    prices,
    ...land,
    ...commercial
  };
}

export function validateListingOccupancy({ bedrooms, beds, bathrooms, maxGuests }) {
  const numberOrDefault = (value, fallback) =>
    value === undefined || value === null || String(value).trim() === '' ? fallback : Number(value);
  const bedroomCount = numberOrDefault(bedrooms, 0);
  const bedCount = beds === undefined || beds === null || String(beds).trim() === '' ? null : Number(beds);
  const bathroomCount = numberOrDefault(bathrooms, 1);
  const guestCount = numberOrDefault(maxGuests, 1);
  if (!Number.isInteger(bedroomCount) || bedroomCount < 0 || bedroomCount > 99
    || (bedCount !== null && (!Number.isInteger(bedCount) || bedCount < 0 || bedCount > 99))
    || !Number.isFinite(bathroomCount) || bathroomCount < 0.5 || bathroomCount > 99
    || !Number.isInteger(guestCount) || guestCount < 1 || guestCount > 999) {
    return { error: 'Enter valid bedroom, bed, bathroom, and guest-capacity details' };
  }
  return { value: { bedrooms: bedroomCount, beds: bedCount, bathrooms: bathroomCount, maxGuests: guestCount } };
}

export function approximateListingCoordinates(latitude, longitude) {
  const lat = Number(latitude), lng = Number(longitude);
  if (latitude == null || longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)
    || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  const roundedLat = Number(lat.toFixed(2)), roundedLng = Number(lng.toFixed(2));
  return { latitude: roundedLat || 0, longitude: roundedLng || 0 };
}

export function validateOptionalListingCoordinates(latitude, longitude) {
  const hasLatitude = latitude !== undefined && latitude !== null && String(latitude).trim() !== '';
  const hasLongitude = longitude !== undefined && longitude !== null && String(longitude).trim() !== '';
  if (!hasLatitude && !hasLongitude) return { value: { latitude: null, longitude: null } };
  if (!hasLatitude || !hasLongitude) return { error: 'Add both latitude and longitude, or skip the map pin.' };
  const lat = Number(latitude), lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { error: 'Choose a valid map pin, or skip it and use the text location.' };
  }
  return { value: { latitude: lat, longitude: lng } };
}

export function loginLockoutForFailureCount(failedCount, previousRound = 0) {
  const count = Math.max(0, Number(failedCount) || 0);
  const round = count > 0 && count % 5 === 0
    ? Math.max(1, previousRound + 1)
    : previousRound;
  const minutes = round < 1 ? 0 : Math.min(24 * 60, 15 * (2 ** (round - 1)));
  return { round, minutes };
}

export const OWNER_BUSINESS_DOCUMENT_TYPES = Object.freeze([
  'registration_certificate',
  'tax_certificate',
  'business_license'
]);

export function canEnableOwnerDirectPublishing({
  businessType,
  businessStatus,
  identityStatus,
  identityExpiresAt,
  documentTypes = [],
  now = new Date()
}) {
  if (businessType !== 'owner' || businessStatus !== 'verified' || identityStatus !== 'approved') return false;
  if (identityExpiresAt) {
    const expiresDate = identityExpiresAt instanceof Date
      ? identityExpiresAt.toISOString().slice(0, 10)
      : String(identityExpiresAt).slice(0, 10);
    const expiresAt = Date.parse(`${expiresDate}T23:59:59.999Z`);
    if (!Number.isFinite(expiresAt) || expiresAt < now.getTime()) return false;
  }
  const submittedDocuments = new Set(documentTypes);
  return OWNER_BUSINESS_DOCUMENT_TYPES.every(type => submittedDocuments.has(type));
}

export function canOwnerPublishDirectly({
  role,
  businessType,
  businessStatus,
  directPublishEnabled,
  identityStatus,
  identityExpiresAt,
  documentTypes = [],
  now = new Date()
}) {
  return role === 'property_owner'
    && (directPublishEnabled === true || directPublishEnabled === 1)
    && canEnableOwnerDirectPublishing({
      businessType,
      businessStatus,
      identityStatus,
      identityExpiresAt,
      documentTypes,
      now
    });
}

export function isPropertyVerificationPublishable(verification) {
  return verification?.verification_status === 'verified'
    && (verification.is_current === true || Number(verification.is_current) === 1);
}

export function validateVenueBooking({
  venue,
  date,
  startTime,
  endTime,
  guests,
  addons = [],
  confirmedBookings = [],
  blockedDates = []
}) {
  if (!venue || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { error: 'Choose a valid venue date' };
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(String(startTime || '')) || !timePattern.test(String(endTime || ''))) return { error: 'Choose valid start and end times' };
  const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3));
  const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3));
  if (endMinutes <= startMinutes) return { error: 'End time must be after start time' };
  const durationHours = (endMinutes - startMinutes) / 60;
  const rules = venue.venue_rules || {};
  const minimumHours = Number(rules.minimumHours || 0);
  if (minimumHours > 0 && durationHours < minimumHours) return { error: `Venue bookings require at least ${minimumHours} hours` };
  const capacity = Number(rules.seatedMode ? venue.seated_capacity : venue.standing_capacity || venue.seated_capacity);
  if (!Number.isSafeInteger(Number(guests)) || Number(guests) < 1 || Number(guests) > capacity) {
    return { error: `Guest count must be between 1 and ${capacity}` };
  }
  if (blockedDates.includes(date)) return { error: 'The venue is blocked on that date' };
  const availability = venue.venue_availability || {};
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const weekdayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][weekday];
  const opening = availability[weekdayKey];
  if (opening && (!opening.closed) && (startTime < opening.open || endTime > opening.close)) {
    return { error: `The venue is available ${opening.open} to ${opening.close} on this weekday` };
  }
  const bufferMinutes = Number(rules.bufferMinutes || 0);
  for (const booking of confirmedBookings) {
    if (booking.date !== date) continue;
    const bookingStart = Number(String(booking.startTime).slice(0, 2)) * 60 + Number(String(booking.startTime).slice(3));
    const bookingEnd = Number(String(booking.endTime).slice(0, 2)) * 60 + Number(String(booking.endTime).slice(3));
    if (startMinutes < bookingEnd + bufferMinutes && endMinutes + bufferMinutes > bookingStart) {
      return {
        error: 'The requested time overlaps an existing confirmed booking',
        nearestFreeSlots: []
      };
    }
  }
  const pricing = venue.venue_pricing || {};
  const basePrice = Number(pricing.basePrice || 0);
  let subtotal = 0;
  if (pricing.model === 'hourly') subtotal = basePrice * durationHours;
  else if (pricing.model === 'half_day') subtotal = basePrice * (durationHours > 4 ? 1 : 1);
  else if (pricing.model === 'full_day') subtotal = basePrice;
  else subtotal = basePrice;
  for (const addonName of addons) {
    const addon = (pricing.addons || []).find(item => item.name === addonName);
    if (addon) subtotal += Number(addon.price || 0);
  }
  return { value: { subtotal: Number(subtotal.toFixed(2)), durationHours, guests: Number(guests) } };
}

export function canRespondToListingBooking(userId, listing) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1 || !listing) return false;
  return [listing.ownerUserId, listing.agentUserId, listing.managingAgentId]
    .some(responsibleId => Number(responsibleId) === id);
}

export function withPublicListingCoordinates(listing) {
  const {
    approximate_latitude: approximateLatitude,
    approximate_longitude: approximateLongitude,
    latitude,
    longitude,
    ...publicListing
  } = listing;
  const coordinates = approximateListingCoordinates(
    approximateLatitude ?? latitude,
    approximateLongitude ?? longitude
  );
  return coordinates
    ? { ...publicListing, locationLatitude: coordinates.latitude, locationLongitude: coordinates.longitude }
    : publicListing;
}

export function datesOverlap(checkIn, checkOut, existingCheckIn, existingCheckOut) {
  return checkIn < existingCheckOut && checkOut > existingCheckIn;
}

export function calculateBooking({ nightlyPrice, cleaningFee = 0, checkIn, checkOut, minimumNights = 1 }) {
  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  const nights = Math.ceil((end - start) / 86400000);
  if (!Number.isFinite(nights) || nights < 1 || nights < minimumNights) {
    throw new Error('Invalid dates or minimum stay not met');
  }
  const subtotal = Number(nightlyPrice) * nights;
  return { nights, subtotal, total: subtotal + Number(cleaningFee) };
}

export function calculateRentalBooking({ startDate, period, periodCount, monthlyPrice, yearlyPrice }) {
  const start = new Date(`${startDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ''))
    || !Number.isFinite(start.getTime())
    || start.toISOString().slice(0, 10) !== startDate) {
    throw new Error('Choose a valid rental start date');
  }
  if (period !== 'monthly' && period !== 'yearly') {
    throw new Error('Choose a monthly or yearly rental rate');
  }
  const count = periodCount;
  const maximumPeriods = period === 'monthly' ? 120 : 20;
  if (!Number.isSafeInteger(count) || count < 1 || count > maximumPeriods) {
    throw new Error(`Choose between 1 and ${maximumPeriods} ${period} rental periods`);
  }
  const rate = Number(period === 'monthly' ? monthlyPrice : yearlyPrice);
  const total = rate * count;
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(total) || total <= 0) {
    throw new Error(`This listing does not have a valid ${period} rental price`);
  }

  const monthIndex = start.getUTCFullYear() * 12 + start.getUTCMonth()
    + (period === 'monthly' ? count : count * 12);
  const endYear = Math.floor(monthIndex / 12);
  const endMonth = monthIndex % 12;
  const endDay = Math.min(
    start.getUTCDate(),
    new Date(Date.UTC(endYear, endMonth + 1, 0)).getUTCDate(),
  );
  const checkOut = new Date(Date.UTC(endYear, endMonth, endDay)).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(`${checkOut}T00:00:00Z`) - start.getTime()) / 86400000);
  if (!Number.isSafeInteger(days) || days < 1) throw new Error('The rental period is invalid');

  return {
    checkOut,
    days,
    rentalPeriod: period,
    rentalPeriods: count,
    rentalRate: rate,
    nights: days,
    subtotal: total,
    total,
  };
}

export function validateBookingGuestCount(guests, maximumGuests = 100) {
  const guestCount = Number(guests);
  const capacity = Number(maximumGuests);
  if (!Number.isSafeInteger(guestCount) || guestCount < 1 || guestCount > 100) {
    return { guestCount: null, error: 'Invalid listing, dates, or guest count' };
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    return { guestCount: null, error: 'This listing has invalid guest capacity' };
  }
  if (guestCount > capacity) {
    return { guestCount: null, error: `This listing accommodates up to ${capacity} guests` };
  }
  return { guestCount, error: null };
}

export function calculateStayBooking({ listing, guests, checkIn, checkOut }) {
  const guestValidation = validateBookingGuestCount(guests, listing.max_guests);
  if (guestValidation.error) throw new Error(guestValidation.error);
  const quote = calculateBooking({
    nightlyPrice: listing.nightly_price || 0,
    cleaningFee: listing.cleaning_fee || 0,
    checkIn,
    checkOut,
    minimumNights: listing.min_stay_nights,
  });
  return { ...quote, guests: guestValidation.guestCount };
}

export function verifyWebhookSignature(payload, signature, secret) {
  if (!secret || typeof signature !== 'string') return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export function hasRole(roles, requiredRole) {
  return Array.isArray(roles) && roles.includes(requiredRole);
}

export function hasAgentPermission(user, permission) {
  return hasRole(user?.roles, 'agent') && (
    !user.isSubAgent || (Array.isArray(user.permissions) && user.permissions.includes(permission))
  );
}

export function isActiveSubAgent(subaccount) {
  return subaccount?.status === 'active' && subaccount.userStatus === 'active';
}

export function isListingAvailable(requestedDates, lockedDates) {
  const locked = new Set(lockedDates);
  return requestedDates.every(date => !locked.has(date));
}
