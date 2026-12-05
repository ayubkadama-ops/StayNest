export function createMarketplaceListingSearch(type, like, price) {
  if (type === 'location') {
    return {
      where: `l.status="published" AND l.deleted_at IS NULL
        AND (l.city LIKE ? OR l.neighborhood LIKE ? OR l.address_line1 LIKE ? OR l.region LIKE ?
             OR l.district LIKE ? OR l.ward LIKE ?)`,
      params: [like, like, like, like, like, like],
    };
  }
  if (type === 'amenity') {
    return {
      where: `l.status="published" AND l.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM listing_amenity_map lam JOIN listing_amenities la ON la.id=lam.amenity_id
                    WHERE lam.listing_id=l.id AND la.name LIKE ?)`,
      params: [like],
    };
  }
  if (type === 'price') {
    return {
      where: 'l.status="published" AND l.deleted_at IS NULL AND (l.nightly_price <= ? OR l.monthly_price <= ? OR l.yearly_price <= ?)',
      params: [price, price, price],
    };
  }
  return {
    where: `l.status="published" AND l.deleted_at IS NULL AND (
      l.title LIKE ? OR l.description LIKE ? OR l.city LIKE ? OR l.neighborhood LIKE ? OR pt.name LIKE ?
      OR EXISTS (SELECT 1 FROM listing_amenity_map lam JOIN listing_amenities la ON la.id=lam.amenity_id
                 WHERE lam.listing_id=l.id AND la.name LIKE ?))`,
    params: [like, like, like, like, like, like],
  };
}
