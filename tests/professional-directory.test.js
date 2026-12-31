import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createProfessionalDirectoryPlan } from '../server/professional-directory.js';

test('professional directory search is bounded and sorting is selected from a safe whitelist', () => {
  const plan = createProfessionalDirectoryPlan({
    q: `  ${'organization '.repeat(12)}  `,
    sort: 'organizations'
  });

  assert.equal(plan.query.length, 100);
  assert.equal(plan.like, `%${plan.query}%`);
  assert.equal(plan.orderBy, 'organizationCount DESC, rankScore DESC, u.id DESC');
  assert.match(createProfessionalDirectoryPlan({ sort: 'name' }).orderBy, /p\.first_name ASC/);
  assert.match(createProfessionalDirectoryPlan({ sort: 'newest' }).orderBy, /u\.created_at DESC/);
  assert.match(createProfessionalDirectoryPlan({ sort: 'unknown; DROP TABLE users' }).error, /sort order/);
});

test('public owner discovery searches only owners who enabled their public profile and public organizations', async () => {
  const source = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const routeStart = source.indexOf("app.get('/api/owners'");
  const routeEnd = source.indexOf("app.get('/api/discover'", routeStart);
  const route = source.slice(routeStart, routeEnd);

  assert.ok(routeStart >= 0);
  assert.match(route, /r\.name='property_owner' AND p\.owner_profile_enabled=TRUE/);
  assert.match(route, /searchableBusiness\.status='verified' AND searchableBusiness\.public_profile_enabled=TRUE/);
  assert.match(route, /searchableBusiness\.legal_name LIKE \?/);
});

test('web and mobile directories expose public owners and search their public organizations', async () => {
  const [webSource, mobileAgents, mobileOwners, mobileApi] = await Promise.all([
    readFile(new URL('../app.js', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/app/agents.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/app/owners.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8'),
  ]);

  assert.match(webSource, /Browse public owners/);
  assert.match(webSource, /api\/owners/);
  assert.match(mobileAgents, /Browse public owners/);
  assert.match(mobileOwners, /public organization/);
  assert.match(mobileOwners, /getOwnerDirectory/);
  for (const sort of ['popular', 'name', 'newest', 'organizations']) {
    assert.match(mobileOwners, new RegExp(`value: '${sort}'`));
  }
  assert.match(mobileApi, /new URLSearchParams\(\{ page: String\(page\), sort \}\)/);
});
