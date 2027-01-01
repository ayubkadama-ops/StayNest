export type BookingKind = 'stay' | 'rental' | 'viewing' | 'venue';

const residentialCategories = new Set(['house', 'apartment', 'room', 'short_stay']);

export function getAllowedBookingKinds(listing: {
  propertyType?: string | null;
  transactionType?: string | null;
  rentalMode?: string | null;
}): BookingKind[] {
  const category = String(listing.propertyType || '').trim().toLowerCase();
  const transaction = String(listing.transactionType || '').trim().toLowerCase();
  const rental = String(listing.rentalMode || '').trim().toLowerCase();
  const supportsStay = ['stay', 'both'].includes(transaction)
    && ['short_term', 'both'].includes(rental);
  const supportsLongTermRental = ['rent', 'both'].includes(transaction)
    && ['long_term', 'both'].includes(rental);

  if (residentialCategories.has(category)) {
    return [
      ...(supportsStay ? ['stay' as const] : []),
      ...(supportsLongTermRental ? ['rental' as const] : []),
      'viewing',
    ];
  }
  if (category === 'hotel') return supportsStay ? ['stay'] : [];
  if (category === 'land') return ['viewing'];
  if (category === 'commercial') return [...(supportsLongTermRental ? ['rental' as const] : []), 'viewing'];
  if (category === 'venue') return ['venue', 'viewing'];
  return [];
}
