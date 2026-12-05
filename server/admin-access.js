export const ADMIN_ACCESS_FEATURES = Object.freeze([
  'overview',
  'users',
  'access',
  'agents',
  'businesses',
  'listings',
  'posts',
  'badges',
  'bookings',
  'verifications',
  'reviews',
  'reports',
  'audit',
  'settings',
  'analytics',
  'monetization',
]);

export function canAccessAdminFeature({ isFounder, hasProfile, grantedFeatures }, feature) {
  if (isFounder || !hasProfile) return true;
  return ADMIN_ACCESS_FEATURES.includes(feature) && grantedFeatures.includes(feature);
}
