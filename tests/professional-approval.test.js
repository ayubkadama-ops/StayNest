import assert from 'node:assert/strict';
import test from 'node:test';

import {
  googleMobileRedirectUri,
  isValidGoogleMobileRedirectUri
} from '../server/google-oauth.js';
import {
  professionalApprovalFailure,
  requiresProfessionalApproval,
  requiresProfessionalApprovalForUser
} from '../server/professional-approval.js';

test('professional approval gates sensitive actions but allows profile setup and moderated listing drafts', () => {
  for (const permission of ['bookings.view', 'bookings.manage', 'messages.send', 'media.manage', 'team.manage']) {
    assert.equal(requiresProfessionalApproval(permission, 'GET'), true);
    assert.equal(requiresProfessionalApproval(permission, 'POST'), true);
  }
  assert.equal(requiresProfessionalApproval('listings.manage', 'POST'), true);
  assert.equal(requiresProfessionalApproval('listings.manage', 'GET'), false);
  assert.equal(requiresProfessionalApproval('listings.create', 'POST'), false);
  assert.equal(requiresProfessionalApproval('profile.manage', 'PATCH'), false);
  assert.equal(requiresProfessionalApproval('identity.manage', 'POST'), false);
});

test('approval failures include actionable support details only until approved', () => {
  const contact = { email: 'support@example.test', whatsapp: '255700000000', displayPhone: '0700 000 000' };
  assert.equal(professionalApprovalFailure('approved', contact), null);
  const pending = professionalApprovalFailure('pending', contact);
  assert.equal(pending.approvalRequired, true);
  assert.equal(pending.professionalApprovalStatus, 'pending');
  assert.equal(pending.approvalContact, contact);
  assert.equal(pending.supportLink, 'https://wa.me/255700000000');
  assert.equal(professionalApprovalFailure('rejected', contact).professionalApprovalStatus, 'rejected');
});

test('identity-verified owners and administrators are not blocked by professional moderation gates', () => {
  assert.equal(requiresProfessionalApprovalForUser('bookings.manage', 'POST', {
    roles: ['property_owner'],
    professionalApprovalStatus: 'approved',
    ownerIdentityApproved: true
  }), false);
  assert.equal(requiresProfessionalApprovalForUser('bookings.manage', 'POST', {
    roles: ['property_owner'],
    professionalApprovalStatus: 'approved',
    ownerIdentityApproved: false
  }), true);
  assert.equal(requiresProfessionalApprovalForUser('bookings.manage', 'POST', {
    roles: ['property_owner'],
    professionalApprovalStatus: 'pending',
    ownerIdentityApproved: true
  }), true);
  assert.equal(requiresProfessionalApprovalForUser('bookings.manage', 'POST', {
    roles: ['administrator']
  }), false);
  assert.equal(requiresProfessionalApprovalForUser('listings.manage', 'POST', {
    roles: ['agent'],
    professionalApprovalStatus: 'pending'
  }), true);
});

test('Google mobile redirects allow app schemes and trusted Expo Go addresses only', () => {
  assert.equal(isValidGoogleMobileRedirectUri('makazigo://auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('makazigo-preview://auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://192.168.1.20:8081/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://0.0.0.0:8082/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://[::1]:8081/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://u.expo.dev/project-id/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://exp.host/@makazigo/app/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('exp://mobile-preview.exp.direct/--/auth/google'), true);
  assert.equal(isValidGoogleMobileRedirectUri('https://attacker.example/callback'), false);
  assert.equal(isValidGoogleMobileRedirectUri('exp://attacker.example/--/auth/google'), false);
  assert.equal(isValidGoogleMobileRedirectUri('exp://exp.direct.attacker.example/--/auth/google'), false);
  assert.equal(isValidGoogleMobileRedirectUri('makazigo://attacker/google'), false);
  assert.equal(
    googleMobileRedirectUri('makazigo://auth/google', { code: 'one-time-code' }),
    'makazigo://auth/google?code=one-time-code'
  );
});
