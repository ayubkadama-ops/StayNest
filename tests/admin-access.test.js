import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ADMIN_ACCESS_FEATURES, canAccessAdminFeature } from '../server/admin-access.js';
import { securityHeaders } from '../server/security-headers.js';

test('founder retains full access independently of delegated grants', () => {
  assert.equal(canAccessAdminFeature({
    isFounder: true,
    hasProfile: true,
    grantedFeatures: [],
  }, 'settings'), true);
});

test('legacy administrators without a profile retain existing access', () => {
  assert.equal(canAccessAdminFeature({
    isFounder: false,
    hasProfile: false,
    grantedFeatures: [],
  }, 'users'), true);
});

test('restricted administrators receive only explicitly granted features', () => {
  const permissions = {
    isFounder: false,
    hasProfile: true,
    grantedFeatures: ['listings'],
  };

  assert.equal(canAccessAdminFeature(permissions, 'listings'), true);
  assert.equal(canAccessAdminFeature(permissions, 'users'), false);
  assert.equal(canAccessAdminFeature(permissions, 'unknown'), false);
});

test('administrator profile photo updates require admin access and persist to the active admin profile', async () => {
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const start = api.indexOf("app.post('/api/admin/profile/photo'");
  const end = api.indexOf("app.get('/api/admin/settings'", start);
  assert.ok(start >= 0 && end > start);
  const route = api.slice(start, end);

  assert.match(route, /requireAuth,\s*requireAdminProfileAccess,\s*upload\.single\('profilePic'\)/);
  assert.match(route, /storeUserProfileImage\(req\.file,\s*userId \|\| 'founder-admin'\)/);
  assert.match(route, /persistProfileImageUrl\(connection,\s*userId,\s*stored\.url\)/);
  assert.match(route, /UPDATE admin_founder_profile SET avatar_url=\? WHERE id=1/);
});

test('administrator account details avoid SQL-mode-sensitive role grouping', async () => {
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const start = api.indexOf("app.get('/api/admin/users/:id'");
  const end = api.indexOf("app.delete('/api/admin/users/:id'", start);
  assert.ok(start >= 0 && end > start);
  const route = api.slice(start, end);

  assert.match(route, /WHERE ur\.user_id=u\.id\), ''\) roles/);
  assert.doesNotMatch(route, /GROUP BY/);
});

test('administrator account history uses separate audit queries for TiDB compatibility', async () => {
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const start = api.indexOf("app.get('/api/admin/users/:id'");
  const end = api.indexOf("app.delete('/api/admin/users/:id'", start);
  assert.ok(start >= 0 && end > start);
  const route = api.slice(start, end);

  assert.match(route, /Promise\.all\(\[\s*pool\.query\([\s\S]*?WHERE entity_type='user' AND entity_id=\?[\s\S]*?pool\.query\([\s\S]*?WHERE actor_user_id=\?/);
  assert.match(route, /uniqueActivity\.set\(item\.activityId, item\)/);
  assert.doesNotMatch(route, /WHERE \(entity_type='user' AND entity_id=\?\) OR actor_user_id=\?/);
});

test('delegated administrators can receive every feature exposed by the admin console', () => {
  for (const feature of ['businesses', 'reviews', 'monetization']) {
    assert.equal(ADMIN_ACCESS_FEATURES.includes(feature), true);
    assert.equal(canAccessAdminFeature({
      isFounder: false,
      hasProfile: true,
      grantedFeatures: [feature],
    }, feature), true);
  }
});

test('public homepage does not expose an administrator navigation shortcut', async () => {
  const homepage = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const application = await readFile(new URL('../app.js', import.meta.url), 'utf8');

  assert.doesNotMatch(homepage, /href=["']\/admin\//i);
  assert.doesNotMatch(application, /brand\.addEventListener\(['"]dblclick['"]/i);
  assert.doesNotMatch(homepage, /<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i);
});

test('homepage and all-listings search expose venue property filters', async () => {
  const [application, listingsPage, listingsTemplate] = await Promise.all([
    readFile(new URL('../app.js', import.meta.url), 'utf8'),
    readFile(new URL('../listings-page.js', import.meta.url), 'utf8'),
    readFile(new URL('../listings.html', import.meta.url), 'utf8'),
  ]);

  assert.match(application, /value:'venue',label:'Venues'/);
  assert.match(application, /<option value="venue">Venues<\/option>/);
  assert.match(application, /'commercial','venue'\]\.includes\(searchBy\)/);
  assert.match(listingsTemplate, /<option value="venue">Venues<\/option>/);
  assert.match(listingsPage, /venue:\s*\['Venues'/);
});

test('signup queues email verification and sign-in has no verification gate', async () => {
  const [api, application] = await Promise.all([
    readFile(new URL('../server/index.js', import.meta.url), 'utf8'),
    readFile(new URL('../app.js', import.meta.url), 'utf8'),
  ]);

  assert.match(api, /INSERT INTO users \(email,phone,password_hash,status,email_verified_at\)\s+VALUES \(\?,\?,\?,'active',NULL\)/);
  assert.match(api, /sendEmailVerification\(result\.insertId, email, req\.ip\)/);
  assert.match(api, /app\.post\('\/api\/auth\/email-verification\/confirm'/);
  assert.doesNotMatch(api, /emailVerificationRequired|requiresEmailVerification|require_email_verification/);
  assert.match(api, /app\.post\('\/api\/auth\/register', signupLimiter, identityDocumentUpload/);
  assert.match(api, /app\.post\('\/api\/auth\/google\/complete', requireCsrf, identityDocumentUpload/);
  assert.match(application, /Identity verification \(required for owners and agents\)/);
  assert.match(application, /name="document" type="file"/);
});

test('content security policy disallows inline scripts and script attributes', () => {
  const directives = securityHeaders.contentSecurityPolicy.directives;

  assert.equal(directives.scriptSrc.includes("'unsafe-inline'"), false);
  assert.deepEqual(directives.scriptSrcAttr, ["'none'"]);
});
