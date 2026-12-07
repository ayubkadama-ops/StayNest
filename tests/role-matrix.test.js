import assert from 'node:assert/strict';
import test from 'node:test';
import { canAssignRole, hasListingRolePermission, isSupportedRole, SUPPORTED_ROLES } from '../server/role-matrix.js';

test('all supported roles are recognized and property owner is assignable by standard admins', () => {
  for (const role of SUPPORTED_ROLES) assert.equal(isSupportedRole(role), true);
  assert.equal(isSupportedRole('unknown_role'), false);
  assert.equal(canAssignRole('property_owner'), true);
  assert.equal(canAssignRole('agency'), false);
  assert.equal(canAssignRole('agency', { isFounder: true }), true);
  assert.equal(canAssignRole('administrator', { isFounder: true }), true);
});

test('team management belongs to owner and main professional roles, never sub-agents by fallback', () => {
  assert.equal(hasListingRolePermission({ roles: ['property_owner'] }, 'team.manage'), true);
  assert.equal(hasListingRolePermission({ roles: ['agent'] }, 'team.manage'), false);
  assert.equal(hasListingRolePermission({ roles: ['agent'], isSubAgent: true }, 'team.manage'), false);
  assert.equal(hasListingRolePermission({ roles: ['agent'], isSubAgent: true }, 'listings.manage'), false);
});
