const residentialCategories = new Set(['house', 'apartment', 'room', 'short_stay']);

export function allowedBookingKinds({ propertyType, transactionType, rentalMode }) {
  const category = String(propertyType || '').trim().toLowerCase();
  const transaction = String(transactionType || '').trim().toLowerCase();
  const rental = String(rentalMode || '').trim().toLowerCase();
  const supportsStay = ['stay', 'both'].includes(transaction)
    && ['short_term', 'both'].includes(rental);
  const supportsLongTermRental = ['rent', 'both'].includes(transaction)
    && ['long_term', 'both'].includes(rental);

  if (residentialCategories.has(category)) {
    return [
      ...(supportsStay ? ['stay'] : []),
      ...(supportsLongTermRental ? ['rental'] : []),
      'viewing',
    ];
  }
  if (category === 'hotel') return supportsStay ? ['stay'] : [];
  if (category === 'land') return ['viewing'];
  if (category === 'commercial') {
    return [...(supportsLongTermRental ? ['rental'] : []), 'viewing'];
  }
  if (category === 'venue') return ['venue', 'viewing'];
  return [];
}

export function isBookingKindAllowed(listing, bookingKind) {
  return allowedBookingKinds(listing).includes(bookingKind);
}
