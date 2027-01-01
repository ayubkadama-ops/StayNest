const SIMILAR_LISTING = `(
  preference.property_type_id=l.property_type_id
  AND (preference.transaction_type=l.transaction_type
    OR preference.transaction_type='both' OR l.transaction_type='both')
)`;

function savedSimilarity(userId) {
  return `EXISTS (
    SELECT 1 FROM listings preference
    WHERE preference.id<>l.id
      AND (
        EXISTS (SELECT 1 FROM saved_listings saved
          WHERE saved.user_id=${userId} AND saved.listing_id=preference.id)
        OR EXISTS (SELECT 1 FROM listing_likes liked
          WHERE liked.user_id=${userId} AND liked.listing_id=preference.id)
      )
      AND ${SIMILAR_LISTING}
  )`;
}

function viewedSimilarity(userId) {
  return `EXISTS (
    SELECT 1 FROM listing_views viewed
    JOIN listings preference ON preference.id=viewed.listing_id
    WHERE viewed.viewer_user_id=${userId}
      AND viewed.viewed_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY)
      AND preference.id<>l.id AND ${SIMILAR_LISTING}
  )`;
}

function searchDemandSql() {
  return `(SELECT COALESCE(SUM(search.search_count),0)
    FROM recommendation_search_events search
    WHERE search.last_searched_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 DAY)
      AND (search.search_area IS NULL OR
        LOWER(search.search_area)=LOWER(l.city) OR
        LOWER(search.search_area)=LOWER(l.district) OR
        LOWER(search.search_area)=LOWER(l.neighborhood))
      AND (search.property_type IS NULL OR search.property_type=pt.name)
      AND (search.transaction_type IS NULL OR search.transaction_type=l.transaction_type
        OR search.transaction_type='both' OR l.transaction_type='both')
      AND NOT EXISTS (
        SELECT 1 FROM recommendation_preferences disabled
        WHERE disabled.user_id=search.user_id AND disabled.is_enabled=FALSE
      ))`;
}

const METRIC_JOINS = `
  LEFT JOIN (
    SELECT listing_id,COUNT(*) views30d
    FROM listing_views
    WHERE viewed_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)
    GROUP BY listing_id
  ) recommendation_views ON recommendation_views.listing_id=l.id
  LEFT JOIN (
    SELECT listing_id,COUNT(*) likes30d
    FROM listing_likes
    WHERE created_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)
    GROUP BY listing_id
  ) recommendation_likes ON recommendation_likes.listing_id=l.id
  LEFT JOIN (
    SELECT listing_id,
      SUM(CASE WHEN status IN ('pending','payment_pending','confirmed','completed')
        AND created_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY) THEN 1 ELSE 0 END) bookingRequests90d,
      SUM(CASE WHEN status IN ('confirmed','completed')
        AND confirmed_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY) THEN 1 ELSE 0 END) confirmedBookings90d,
      SUM(CASE WHEN status='completed'
        AND updated_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY) THEN 1 ELSE 0 END) completedBookings180d
    FROM bookings
    WHERE (status IN ('pending','payment_pending','confirmed','completed')
        AND created_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 90 DAY))
      OR (status='completed' AND updated_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 180 DAY))
    GROUP BY listing_id
  ) recommendation_bookings ON recommendation_bookings.listing_id=l.id`;

const MOMENTUM_SCORE = `(
  LOG10(1+COALESCE(recommendation_views.views30d,0))*0.35
  + LOG10(1+COALESCE(recommendation_likes.likes30d,0))*0.8
  + LOG10(1+COALESCE(recommendation_bookings.bookingRequests90d,0))*1.8
  + LOG10(1+COALESCE(recommendation_bookings.confirmedBookings90d,0))*2.8
  + LOG10(1+COALESCE(recommendation_bookings.completedBookings180d,0))*3.6
  + LOG10(1+${searchDemandSql()})*0.6
)`;

const QUALITY_SCORE = `(
  ((COALESCE(l.average_rating,0)*COALESCE(l.review_count,0)+20)
    / (COALESCE(l.review_count,0)+5)) / 5 * 2.2
  + CASE WHEN lv.verification_status='verified'
      AND (lv.expires_at IS NULL OR lv.expires_at>=CURRENT_DATE()) THEN 0.7 ELSE 0 END
)`;

const LISTING_PRICE = `CASE
  WHEN l.transaction_type='sale' THEN l.sale_price
  WHEN l.transaction_type='rent' THEN COALESCE(l.monthly_price,l.yearly_price/12)
  WHEN l.transaction_type='stay' THEN l.nightly_price
  ELSE NULL
END`;

function priceAffinityJoin(userId) {
  return `LEFT JOIN (
    SELECT preference.property_type_id,preference.transaction_type,preference.currency,
      AVG(CASE
        WHEN preference.transaction_type='sale' THEN preference.sale_price
        WHEN preference.transaction_type='rent' THEN COALESCE(preference.monthly_price,preference.yearly_price/12)
        WHEN preference.transaction_type='stay' THEN preference.nightly_price
        ELSE NULL
      END) averagePrice
    FROM listings preference
    WHERE (
        EXISTS (SELECT 1 FROM saved_listings saved
          WHERE saved.user_id=${userId} AND saved.listing_id=preference.id)
        OR EXISTS (SELECT 1 FROM listing_likes liked
          WHERE liked.user_id=${userId} AND liked.listing_id=preference.id)
      )
      AND preference.status='published' AND preference.deleted_at IS NULL
      AND (preference.sale_price IS NOT NULL OR preference.monthly_price IS NOT NULL
        OR preference.yearly_price IS NOT NULL OR preference.nightly_price IS NOT NULL)
    GROUP BY preference.property_type_id,preference.transaction_type,preference.currency
  ) recommendation_price_affinity
    ON recommendation_price_affinity.property_type_id=l.property_type_id
    AND recommendation_price_affinity.transaction_type=l.transaction_type
    AND recommendation_price_affinity.currency=l.currency`;
}

const PRICE_FIT_SCORE = `CASE
  WHEN recommendation_price_affinity.averagePrice>0 AND (${LISTING_PRICE})>0
    THEN GREATEST(0,1-ABS((${LISTING_PRICE})-recommendation_price_affinity.averagePrice)
      /recommendation_price_affinity.averagePrice)*1.3
  ELSE 0
END`;

export function buildListingRanking(sort, {
  userId = 0,
  location = '',
  availabilityRequested = false
} = {}) {
  if (sort !== 'recommended' && sort !== 'spotlight') return null;
  const safeUserId = Number.isSafeInteger(Number(userId)) && Number(userId) > 0
    ? Number(userId)
    : 0;

  const joinsSql = METRIC_JOINS;
  const locationMatch = `(?<>'' AND (
    LOWER(l.city)=LOWER(?) OR LOWER(l.district)=LOWER(?)
    OR LOWER(l.neighborhood)=LOWER(?) OR LOWER(l.region)=LOWER(?)
  ))`;
  if (sort === 'spotlight') {
    return {
      joinsSql,
      selectSql: `${MOMENTUM_SCORE}+${QUALITY_SCORE}
        + GREATEST(0,1-DATEDIFF(UTC_DATE(),DATE(COALESCE(l.published_at,l.created_at)))/90) spotlightScore,
        'Spotlight: trending views, likes, bookings, and reviews' recommendationReason`,
      diversitySql: `ROW_NUMBER() OVER (
        PARTITION BY COALESCE(l.agent_user_id,l.owner_user_id)
        ORDER BY recommendation_bookings.completedBookings180d DESC,
          recommendation_bookings.confirmedBookings90d DESC,
          recommendation_likes.likes30d DESC,recommendation_views.views30d DESC,l.id DESC
      ) recommendationOwnerRank`,
      selectParams: [],
      orderBy: 'recommendationOwnerRank ASC, spotlightScore DESC, l.published_at DESC, l.id DESC',
      scoreAlias: 'spotlightScore',
      diversify: true
    };
  }

  const personalizedJoins = safeUserId
    ? `${joinsSql}\n${priceAffinityJoin(safeUserId)}`
    : joinsSql;
  const saved = savedSimilarity(safeUserId);
  const viewed = viewedSimilarity(safeUserId);
  const searchInterest = `EXISTS (
    SELECT 1 FROM recommendation_search_events personal_search
    WHERE personal_search.user_id=${safeUserId}
      AND personal_search.last_searched_at>=DATE_SUB(UTC_TIMESTAMP(), INTERVAL 60 DAY)
      AND (personal_search.search_area IS NULL OR
        LOWER(personal_search.search_area)=LOWER(l.city) OR
        LOWER(personal_search.search_area)=LOWER(l.district) OR
        LOWER(personal_search.search_area)=LOWER(l.neighborhood))
      AND (personal_search.property_type IS NULL OR personal_search.property_type=pt.name)
      AND (personal_search.transaction_type IS NULL OR
        personal_search.transaction_type=l.transaction_type OR
        personal_search.transaction_type='both' OR l.transaction_type='both')
  )`;
  const locationScore = `CASE WHEN ${locationMatch} THEN 4 ELSE 0 END`;
  const interactionScore = `(
    CASE WHEN ${saved} THEN 3 ELSE 0 END
    + CASE WHEN ${viewed} THEN 1.5 ELSE 0 END
    + CASE WHEN ${searchInterest} THEN 3 ELSE 0 END
  )`;
  const priceFit = safeUserId ? PRICE_FIT_SCORE : '0';
  const reasonSql = `CASE
    WHEN ${availabilityRequested ? 'TRUE' : 'FALSE'} THEN 'Available for your selected dates'
    WHEN ${priceFit}>0.65 THEN 'Close to prices of homes you liked or saved'
    WHEN ${locationMatch} THEN 'Near your area'
    WHEN ${saved} THEN 'Similar to homes you liked or saved'
    WHEN ${viewed} THEN 'Based on homes you viewed'
    WHEN ${searchInterest} THEN 'Matches your recent searches'
    ELSE 'Popular with home seekers'
  END recommendationReason`;

  return {
    joinsSql: personalizedJoins,
    selectSql: `${locationScore}+${interactionScore}+${priceFit}+${MOMENTUM_SCORE}+${QUALITY_SCORE}
      + GREATEST(0,1-DATEDIFF(UTC_DATE(),DATE(COALESCE(l.published_at,l.created_at)))/120) recommendationScore,
      ${reasonSql}`,
    diversitySql: `ROW_NUMBER() OVER (
      PARTITION BY COALESCE(l.agent_user_id,l.owner_user_id)
      ORDER BY recommendation_bookings.completedBookings180d DESC,
        recommendation_bookings.confirmedBookings90d DESC,
        recommendation_likes.likes30d DESC,l.average_rating DESC,l.id DESC
    ) recommendationOwnerRank`,
    selectParams: [
      location, location, location, location, location,
      location, location, location, location, location
    ],
    orderBy: 'recommendationOwnerRank ASC, recommendationScore DESC, l.published_at DESC, l.id DESC',
    scoreAlias: 'recommendationScore',
    diversify: true
  };
}

export function createSearchIntent(filters) {
  const area = filters.location || filters.neighborhood || filters.district || filters.ward || filters.region || '';
  const propertyType = filters.propertyType || '';
  const transactionType = filters.transactionType || '';
  if (!area && !propertyType && !transactionType) return null;
  return {
    area: String(area).trim().slice(0, 120) || null,
    propertyType: String(propertyType).trim().slice(0, 50) || null,
    transactionType: String(transactionType).trim().slice(0, 20) || null
  };
}

function normalizedLocation(value) {
  return typeof value === 'string' ? value.trim().toLocaleLowerCase() : '';
}

export function scoreProfessional(candidate, location = '') {
  const reviews = Math.max(0, Number(candidate.reviewCount) || 0);
  const rating = Math.min(5, Math.max(0, Number(candidate.rating) || 0));
  const adjustedRating = ((rating * reviews) + (4 * 5)) / (reviews + 5);
  const localMatch = Boolean(location)
    && normalizedLocation(candidate.city) === normalizedLocation(location);
  const listingCount = Math.max(0, Number(candidate.listingCount) || 0);
  const viewCount = Math.max(0, Number(candidate.viewCount) || 0);
  const inquiryCount = Math.max(0, Number(candidate.inquiryCount) || 0);
  const bookingCount = Math.max(0, Number(candidate.bookingCount) || 0);
  const completedBookingCount = Math.max(0, Number(candidate.completedBookingCount) || 0);
  const searchCount = Math.max(0, Number(candidate.searchCount) || 0);
  const score = adjustedRating * 1.3
    + Math.log10(1 + reviews) * 1.2
    + Math.log10(1 + listingCount) * 0.8
    + Math.log10(1 + viewCount) * 0.25
    + Math.log10(1 + inquiryCount) * 1.5
    + Math.log10(1 + bookingCount) * 2.4
    + Math.log10(1 + completedBookingCount) * 3.1
    + Math.log10(1 + searchCount) * 0.6
    + (candidate.identityVerified ? 1 : 0)
    + (localMatch ? 2 : 0);
  const recommendationReason = completedBookingCount > 0 ? 'Trusted through completed bookings'
    : localMatch ? 'Trusted professional in your area'
    : reviews >= 3 ? 'Strong verified review history'
      : inquiryCount > 0 ? 'Responding to property requests'
        : 'Active local professional';
  return { score: Number(score.toFixed(3)), recommendationReason };
}
