import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../django_admin/marketplace/static/marketplace/listing-wizard.js', import.meta.url),
  'utf8',
);
const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');

test('web listing wizard limits offer choices to property categories', () => {
  assert.match(source, /land_plot:\s*\['sale'\]/);
  assert.match(source, /commercial:\s*\['sale',\s*'rent'\]/);
  assert.match(source, /house:\s*\['sale',\s*'rent',\s*'stay',\s*'both'\]/);
  assert.match(source, /apartment:\s*\['rent',\s*'stay',\s*'both'\]/);
  assert.match(source, /hotel:\s*\['stay'\]/);
  assert.match(source, /field\('rentalMode'\)\.value = field\('transactionType'\)\.value === 'stay'[\s\S]*\? 'short_term'[\s\S]*\? 'both' : 'long_term'/);
  assert.match(source, /venue:\s*\['stay'\]/);
  assert.match(source, /Venues are booked for a date and time/);
});

test('web listing wizard collects only prices relevant to the selected offer', () => {
  assert.match(source, /nightlyPrice'\)\.hidden = transactionType !== 'stay' && transactionType !== 'both'/);
  assert.match(source, /transactionType === 'both'[\s\S]*nightlyPrice[\s\S]*monthlyPrice/);
  assert.match(source, /field\('transactionType'\)\.value !== 'sale'[\s\S]*Rental term/);
});

test('owner listing and booking flows support both short and long stays', () => {
  const wizard = appSource.slice(
    appSource.indexOf('const updateJourneyFlow=()=>'),
    appSource.indexOf('const updateCategoryFlow=()=>'),
  );
  const booking = appSource.slice(
    appSource.indexOf('function openRentalBookingRequest(listing)'),
    appSource.indexOf('const legacyOpenListing = openListing'),
  );
  const stayBooking = appSource.slice(
    appSource.indexOf('function openBookingRequest(listing)'),
    appSource.indexOf('function openVenueBookingRequest(listing)'),
  );

  assert.match(wizard, /room:\['rent','stay','both'\],hotel:\['stay'\]/);
  assert.match(wizard, /rentalMode\.closest\('label'\)\.hidden=true/);
  assert.match(wizard, /nightlyPrice\.closest\('label'\)\.hidden=!\['stay','both'\]/);
  assert.match(wizard, /monthlyPrice\.closest\('label'\)\.hidden=!\['rent','both'\]/);
  assert.match(booking, /bookingKind:'rental'/);
  assert.match(booking, /startDate/);
  assert.match(booking, /rentalPeriod/);
  assert.match(booking, /Long-term rental/);
  assert.match(booking, /Long-term rental/);
  assert.match(stayBooking, /checkIn" type="date" min=/);
  assert.match(stayBooking, /form\.elements\.checkOut\.min=/);
  assert.match(stayBooking, /form\.elements\.guests\.required=!viewing/);
});
