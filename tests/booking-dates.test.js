import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatBookingAppointment,
  formatBookingDate,
} from '../mobile/constants/bookingDates.ts';

test('booking date formatting preserves the calendar day and requested display format', () => {
  assert.equal(formatBookingDate('2026-09-15T00:00:00.000Z'), '15 Sep 2026');
  assert.equal(formatBookingDate('2026-09-15'), '15 Sep 2026');
});

test('booking appointment formatting keeps its time and invalid date inputs unchanged', () => {
  assert.equal(formatBookingAppointment('2026-09-15T14:30:00.000Z'), '15 Sep 2026 · 14:30');
  assert.equal(formatBookingDate('not-a-date'), 'not-a-date');
});
