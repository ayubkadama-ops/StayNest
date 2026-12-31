const approvalGatedPermissions = new Set([
  'bookings.view',
  'bookings.manage',
  'messages.send',
  'media.manage',
  'team.manage'
]);

export function requiresProfessionalApproval(permission, method) {
  return approvalGatedPermissions.has(permission)
    || (permission === 'listings.manage' && method !== 'GET');
}

export function requiresProfessionalApprovalForUser(permission, method, user) {
  const roles = Array.isArray(user?.roles) ? user.roles : [];
  if (roles.includes('administrator')) return false;
  if (
    roles.includes('property_owner')
    && user.professionalApprovalStatus === 'approved'
    && user.ownerIdentityApproved === true
  ) return false;
  return requiresProfessionalApproval(permission, method);
}

export function professionalApprovalFailure(status, contact) {
  if (status === 'approved') return null;
  const professionalApprovalStatus = status === 'rejected' ? 'rejected' : 'pending';
  return {
    approvalRequired: true,
    professionalApprovalStatus,
    error: professionalApprovalStatus === 'rejected'
      ? 'Administrator approval is required to use this professional feature. Contact support to discuss your review.'
      : 'Your professional profile is awaiting administrator approval. You can sign in and prepare your profile, but this feature is available after approval.',
    approvalContact: contact,
    supportLink: contact?.whatsapp ? `https://wa.me/${contact.whatsapp}` : null
  };
}
