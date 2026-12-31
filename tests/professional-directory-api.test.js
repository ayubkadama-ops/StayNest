import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createProfessionalDirectoryPlan } from '../server/professional-directory.js';

test('owner directory bounds search and accepts only known sort orders', () => {
  const plan = createProfessionalDirectoryPlan({
    q: `  ${'organization '.repeat(12)}  `,
    sort: 'organizations',
  });

  assert.equal(plan.query.length, 100);
  assert.equal(plan.like, `%${plan.query}%`);
  assert.equal(plan.orderBy, 'organizationCount DESC, rankScore DESC, u.id DESC');
  for (const sort of ['popular', 'name', 'newest', 'organizations']) {
    assert.equal(createProfessionalDirectoryPlan({ sort }).sort, sort);
  }
  assert.match(createProfessionalDirectoryPlan({ sort: 'unknown; DROP TABLE users' }).error, /sort order/);
});

test('owner API lists only public owner profiles and organizations', async () => {
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const routeStart = source.indexOf("app.get('/api/owners'");
  const routeEnd = source.indexOf("app.get('/api/discover'", routeStart);
  const route = source.slice(routeStart, routeEnd);

  assert.ok(routeStart >= 0);
  assert.match(route, /r\.name='property_owner' AND p\.owner_profile_enabled=TRUE/);
  assert.match(route, /searchableBusiness\.status='verified' AND searchableBusiness\.public_profile_enabled=TRUE/);
  assert.match(route, /searchableBusiness\.legal_name LIKE \?/);
});
