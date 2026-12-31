import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
const mobileApi = await readFile(
  new URL('../mobile/constants/marketplaceApi.ts', import.meta.url),
  'utf8',
);
const mobileAdmin = await readFile(
  new URL('../mobile/app/admin-operations.tsx', import.meta.url),
  'utf8',
);
const djangoViews = await readFile(
  new URL('../django_admin/console/views.py', import.meta.url),
  'utf8',
);
const dashboard = await readFile(
  new URL('../django_admin/templates/dashboard.html', import.meta.url),
  'utf8',
);
const organizationDetail = await readFile(
  new URL('../django_admin/templates/business_detail.html', import.meta.url),
  'utf8',
);

test('organization review controls cover every current status and keep owner visibility in sync', () => {
  const api = server.slice(
    server.indexOf("app.get('/api/admin/businesses'"),
    server.indexOf("app.post('/api/admin/businesses/:id/decision'"),
  );
  const decision = server.slice(
    server.indexOf("app.post('/api/admin/businesses/:id/decision'"),
    server.indexOf("app.post('/api/admin/businesses/:id/direct-publishing'"),
  );

  assert.match(api, /b\.business_type IN \('owner','agency','developer'\)/);
  assert.match(api, /public_profile_enabled publicProfileEnabled/);
  assert.match(decision, /public_profile_enabled=IF\(\?='rejected' AND business_type='owner', FALSE, public_profile_enabled\)/);
  assert.match(mobileApi, /publicProfileEnabled: value\.publicProfileEnabled === true \|\| value\.publicProfileEnabled === 1/);
  assert.match(mobileAdmin, /Public profile: \{business\.publicProfileEnabled \? 'visible' : 'private'\}/);
  assert.match(mobileAdmin, /business\.status !== 'verified'[\s\S]*?Verify/);
  assert.match(mobileAdmin, /business\.status !== 'rejected'[\s\S]*?Reject/);
  assert.match(djangoViews, /b\.business_type IN \('owner','agency','developer'\)/);
  assert.match(dashboard, /name="business_status"/);
  assert.match(dashboard, /\/admin\/organizations\/\{\{ row\.id \}\}\/">Review and manage/);
  assert.match(organizationDetail, /business\.status != 'verified'[\s\S]*?Verify organization/);
  assert.match(organizationDetail, /business\.status != 'rejected'[\s\S]*?Reject organization/);
});
