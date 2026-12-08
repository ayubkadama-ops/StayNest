const bookingCustomerRoles = new Set([
  'tenant',
  'agent',
  'property_owner',
  'agency',
  'developer',
]);

export function canPlaceBooking(user) {
  return Array.isArray(user?.roles)
    && user.roles.some(role => bookingCustomerRoles.has(role));
}
