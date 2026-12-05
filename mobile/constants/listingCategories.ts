export const listingCategories = [
  { value: 'house', label: 'Homes' },
  { value: 'apartment', label: 'Apartments' },
  { value: 'room', label: 'Rooms' },
  { value: 'hotel', label: 'Hotels' },
  { value: 'land', label: 'Land' },
  { value: 'commercial', label: 'Commercial' },
  { value: 'venue', label: 'Venues' },
] as const;

export type ListingCategory = (typeof listingCategories)[number]['value'];

export function isListingCategory(value: unknown): value is ListingCategory {
  return typeof value === 'string'
    && listingCategories.some((category) => category.value === value);
}
