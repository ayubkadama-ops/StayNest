export function isReviewAuthorEligible({ authorUserId, ownerUserId, agentUserId, agentUserIds = [] }) {
  const author = Number(authorUserId);
  const agents = [agentUserId, ...agentUserIds].filter((id) => id != null).map(Number);
  return author !== Number(ownerUserId) && !agents.includes(author);
}

export function isReviewBookingEligible({
  requesterUserId,
  guestUserId,
  bookingStatus,
  bookingListingId,
  listingId,
  bookingAgentId,
  assignedAgentId,
  agentId,
  ownerUserId,
}) {
  const requester = Number(requesterUserId);
  if (!Number.isSafeInteger(requester) || requester < 1 || requester !== Number(guestUserId)) return false;
  if (bookingStatus !== 'completed') return false;
  if (listingId != null && Number(bookingListingId) !== Number(listingId)) return false;
  if (agentId != null && Number(bookingAgentId) !== Number(agentId)) return false;
  return isReviewAuthorEligible({
    authorUserId: requester,
    ownerUserId,
    agentUserIds: [bookingAgentId, assignedAgentId],
  });
}

export function canReplyToAgentReview({ requesterUserId, agentUserId }) {
  const requester = Number(requesterUserId);
  const agent = Number(agentUserId);
  return Number.isInteger(requester) && requester > 0 && requester === agent;
}

export function canEditReview({ requesterUserId, authorUserId }) {
  const requester = Number(requesterUserId);
  const author = Number(authorUserId);
  return Number.isSafeInteger(requester) && requester > 0 && requester === author;
}

export function validateReviewSubmission(rating, comment, { requiredComment = false } = {}) {
  const numericRating = Number(rating);
  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    return { error: 'Rating must be from 1 to 5' };
  }
  if (comment != null && typeof comment !== 'string') return { error: 'Review comments must be text' };
  const normalizedComment = typeof comment === 'string' ? comment.trim() : '';
  if (requiredComment && normalizedComment.length < 10) {
    return { error: 'Write at least 10 characters so your review is useful' };
  }
  if (normalizedComment.length > 5000) return { error: 'Reviews must be 5000 characters or fewer' };
  return { rating: numericRating, comment: normalizedComment || null };
}

export function validateReviewReply(value) {
  if (typeof value !== 'string') return { error: 'Enter a response to this review' };
  const reply = value.trim();
  if (!reply) return { error: 'Enter a response to this review' };
  if (reply.length > 2000) return { error: 'Review responses must be 2000 characters or fewer' };
  return { reply };
}
