import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNotificationEmail,
  isMandatoryEvent,
  preferenceForEvent,
  verifyUnsubscribeToken
} from '../server/notifications.js';

test('security and payment notifications are always mandatory', () => {
  for (const type of ['security_new_device', 'password_changed', 'payment_completed', 'payment_pending_reminder', 'refund_issued']) {
    assert.equal(isMandatoryEvent(type), true, `${type} should be mandatory`);
  }
  assert.equal(isMandatoryEvent('announcement'), false);
});

test('non-critical events map to category preferences', () => {
  assert.equal(preferenceForEvent('new_message'), 'messages');
  assert.equal(preferenceForEvent('booking_declined'), 'booking_updates');
  assert.equal(preferenceForEvent('listing_published'), 'listing_updates');
  assert.equal(preferenceForEvent('organization_agent_suspended'), 'organization_updates');
  assert.equal(preferenceForEvent('subscription_expired'), 'subscription_updates');
  assert.equal(preferenceForEvent('announcement'), 'marketing');
});

test('custom email copy includes contextual call-to-action for booking events', () => {
  const email = buildNotificationEmail({
    userId: 7,
    type: 'booking_declined',
    title: 'Booking declined',
    body: 'The host declined.',
    data: { bookingId: 42 }
  });

  assert.equal(email.subject, 'Your booking request was declined');
  assert.match(email.text, /browse similar available homes/i);
  assert.match(email.actionUrl, /bookingId=42/);
  assert.equal(email.actionLabel, 'View booking');
});

test('message, listing, and subscription emails link to matching app routes', () => {
  const message = buildNotificationEmail({
    userId: 7,
    type: 'new_message',
    title: 'New message',
    body: 'You have a message.',
    data: { conversationId: 15 }
  });
  assert.match(message.actionUrl, /messages=1&conversationId=15/);

  const listing = buildNotificationEmail({
    userId: 7,
    type: 'listing_published',
    title: 'Listing approved',
    body: 'Your listing is live.',
    data: { listingId: 28 }
  });
  assert.match(listing.actionUrl, /listing=28/);

  const plan = buildNotificationEmail({
    userId: 7,
    type: 'subscription_activated',
    title: 'Plan active',
    body: 'Your plan is active.',
    data: { subscriptionId: 3 }
  });
  assert.match(plan.actionUrl, /managePlans=account/);
});

test('marketing email includes a signed unsubscribe link, security email does not', t => {
  const previous = process.env.APP_ENCRYPTION_KEY;
  process.env.APP_ENCRYPTION_KEY = 'test-notification-encryption-key';
  t.after(() => {
    if (previous === undefined) delete process.env.APP_ENCRYPTION_KEY;
    else process.env.APP_ENCRYPTION_KEY = previous;
  });

  const marketing = buildNotificationEmail({
    userId: 23, type: 'announcement', title: 'New updates', body: 'See what is new.'
  });
  assert.match(marketing.unsubscribeUrl, /\/api\/email\/unsubscribe\?token=/);
  const token = new URL(marketing.unsubscribeUrl).searchParams.get('token');
  assert.equal(verifyUnsubscribeToken(token), 23);
  assert.equal(verifyUnsubscribeToken(`${token}x`), null);

  const security = buildNotificationEmail({
    userId: 23, type: 'security_new_device', title: 'Security alert', body: 'New sign in.'
  });
  assert.equal(security.unsubscribeUrl, undefined);
});
