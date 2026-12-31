import assert from 'node:assert/strict';
import test from 'node:test';

import { canSelectActiveRole, resolveActiveRole } from '../server/active-role.js';

test('active role selection is limited to already assigned owner and agent roles', () => {
  const roles = ['property_owner', 'agent', 'tenant'];

  assert.equal(canSelectActiveRole('agent', roles), true);
  assert.equal(canSelectActiveRole('property_owner', roles), true);
  assert.equal(canSelectActiveRole('tenant', roles), false);
  assert.equal(canSelectActiveRole('administrator', roles), false);
  assert.equal(canSelectActiveRole('agent', ['property_owner']), false);
  assert.equal(canSelectActiveRole('property_owner', ['property_owner']), false);
  assert.equal(canSelectActiveRole('agent', ['agent']), false);
});

test('session active role is preserved only while it remains assigned', () => {
  const roles = ['property_owner', 'agent'];

  assert.equal(resolveActiveRole('agent', roles), 'agent');
  assert.equal(resolveActiveRole('property_owner', roles), 'property_owner');
  assert.equal(resolveActiveRole('tenant', roles), 'property_owner');
  assert.equal(resolveActiveRole(null, []), null);
});
