import assert from 'node:assert/strict';
import test from 'node:test';
import { hasListingRolePermission } from '../server/role-matrix.js';

test('team management belongs to owner and main professional roles, never sub-agents by fallback', () => {
  assert.equal(hasListingRolePermission({ roles: ['property_owner'] }, 'team.manage'), true);
  assert.equal(hasListingRolePermission({ roles: ['agent'] }, 'team.manage'), false);
  assert.equal(hasListingRolePermission({ roles: ['agent'], isSubAgent: true }, 'team.manage'), false);
  assert.equal(hasListingRolePermission({ roles: ['agent'], isSubAgent: true }, 'listings.manage'), false);
});
