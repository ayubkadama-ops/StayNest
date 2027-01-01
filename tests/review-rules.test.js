import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isReviewAuthorEligible,
  canReplyToAgentReview,
  canEditReview,
  isReviewBookingEligible,
  validateReviewReply,
  validateReviewSubmission
} from '../server/review-rules.js';

test('listing owners and assigned agents cannot author listing reviews', () => {
  assert.equal(isReviewAuthorEligible({ authorUserId: 7, ownerUserId: 7, agentUserId: 9 }), false);
  assert.equal(isReviewAuthorEligible({ authorUserId: 9, ownerUserId: 7, agentUserId: 9 }), false);
  assert.equal(isReviewAuthorEligible({ authorUserId: 11, ownerUserId: 7, agentUserId: 9 }), true);
  assert.equal(isReviewAuthorEligible({ authorUserId: 11, ownerUserId: 7, agentUserId: null }), true);
});

test('only the reviewed agent can publish an agent-review response', () => {
  assert.equal(canReplyToAgentReview({ requesterUserId: 7, agentUserId: 7 }), true);
  assert.equal(canReplyToAgentReview({ requesterUserId: 8, agentUserId: 7 }), false);
  assert.equal(canReplyToAgentReview({ requesterUserId: null, agentUserId: 7 }), false);
});

test('only the review author can edit an existing review', () => {
  assert.equal(canEditReview({ requesterUserId: 7, authorUserId: 7 }), true);
  assert.equal(canEditReview({ requesterUserId: 8, authorUserId: 7 }), false);
  assert.equal(canEditReview({ requesterUserId: null, authorUserId: 7 }), false);
});

test('only the booking client can review a completed stay for the matching target', () => {
  const booking = {
    requesterUserId: 11,
    guestUserId: 11,
    bookingStatus: 'completed',
    bookingListingId: 22,
    listingId: 22,
    bookingAgentId: 7,
    assignedAgentId: 7,
    agentId: 7,
    ownerUserId: 9,
  };
  assert.equal(isReviewBookingEligible(booking), true);
  assert.equal(isReviewBookingEligible({ ...booking, bookingStatus: 'confirmed' }), false);
  assert.equal(isReviewBookingEligible({ ...booking, guestUserId: 12 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, listingId: 23 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, agentId: 8 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, assignedAgentId: 11 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, requesterUserId: 9 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, requesterUserId: 7 }), false);
  assert.equal(isReviewBookingEligible({ ...booking, requesterUserId: 0 }), false);
});

test('review responses must contain non-whitespace text within the published limit', () => {
  assert.deepEqual(validateReviewReply('  Thank you for your feedback.  '), { reply: 'Thank you for your feedback.' });
  assert.match(validateReviewReply('  ').error, /enter a response/i);
  assert.match(validateReviewReply('x'.repeat(2001)).error, /2000 characters/i);
  assert.match(validateReviewReply(null).error, /enter a response/i);
});

test('review comments are optional while ratings and comment limits are enforced', () => {
  assert.deepEqual(
    validateReviewSubmission('4', '  A thoughtful and reliable host.  '),
    { rating: 4, comment: 'A thoughtful and reliable host.' }
  );
  assert.deepEqual(validateReviewSubmission(5, ''), { rating: 5, comment: null });
  assert.deepEqual(validateReviewSubmission(3, null), { rating: 3, comment: null });
  assert.match(validateReviewSubmission(6, 'A detailed review').error, /1 to 5/);
  assert.match(validateReviewSubmission(5, 'Too short', { requiredComment: true }).error, /10 characters/i);
  assert.match(validateReviewSubmission(5, 'x'.repeat(5001)).error, /5000 characters/i);
  assert.match(validateReviewSubmission(4, 123).error, /text/i);
});
