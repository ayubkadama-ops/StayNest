import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const serverSource = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

test('property-owner avatar opens an owner profile page with a workspace action', () => {
  const ownerNavigation = source.slice(
    source.indexOf('const existingOpenOwnProfile=openOwnProfile;'),
    source.indexOf("const existingStartHosting=startHosting;"),
  );
  const profileRenderer = source.slice(
    source.indexOf('openAgentProfile=async function(id,owner=false)'),
    source.indexOf('function openAgentListingWizard'),
  );

  assert.match(ownerNavigation, /return openAgentProfile\(signedIn\.mainAgentId\|\|signedIn\.id,true\)/);
  assert.match(profileRenderer, /view=\$\{propertyOwner\?'owner':'agent'\}/);
  assert.match(profileRenderer, /Property owner profile/);
  assert.match(profileRenderer, /ownerWorkspaceAction/);
  assert.match(profileRenderer, /This owner profile is not public/);
});

test('web navigation opens the public owner directory and owner profiles survive refresh', () => {
  assert.match(source, /ownersLink\.textContent='Browse owners'/);
  assert.match(source, /ownersLink\.addEventListener\('click'.*openPublicOwnerDirectory\(\)/);
  assert.match(source, /requestedOwners=requestedParams\.get\('owners'\)==='1'/);
  assert.match(source, /else if \(requestedOwners\)/);
  assert.match(source, /history\.replaceState\(\{\},'','\/index\.html\?owners=1'\)/);
  assert.match(source, /requestedOwnerId=requestedParams\.get\('owner'\)/);
  assert.match(source, /else if \(requestedOwnerId\)/);
  assert.match(source, /view=owner&owner=\$\{encodeURIComponent\(id\)\}/);
});

test('owner workspace opens a full-page loading screen before fetching data', () => {
  const workspace = source.slice(
    source.indexOf('async function openOwnerWorkspace(){'),
    source.indexOf('async function openOwnerOrganizationManager'),
  );
  const loadingScreen = workspace.indexOf('openOwnerPage(');
  const firstRequest = workspace.indexOf("apiJson('/api/owner/dashboard')");

  assert.notEqual(loadingScreen, -1);
  assert.ok(loadingScreen < firstRequest);
  assert.match(source, /ownerWorkspaceScreen\.append\(content\)/);
  assert.match(source, /document\.body\.classList\.add\('owner-workspace-page-open'\)/);
});

test('private owners can open their own profile while public visitors remain blocked', () => {
  const profileRoute = serverSource.slice(
    serverSource.indexOf("app.get('/api/agents/:id/profile'"),
    serverSource.indexOf("app.get('/api/agents/:id/followers'"),
  );

  assert.match(profileRoute, /viewingOwnProfile/);
  assert.match(profileRoute, /!profile\.ownerProfileEnabled && !viewingOwnProfile/);
});

test('owner settings use owner profile endpoints and expose a profile editor', () => {
  const settings = source.slice(
    source.indexOf('async function openSettings(){'),
    source.indexOf('async function openAgentSettings'),
  );

  assert.match(settings, /isOwner\?'\s*\/api\/owner\/profile/);
  assert.match(settings, /openOwnerProfileEditor\(result\.profile\)/);
  assert.match(serverSource, /app\.get\('\/api\/owner\/profile'/);
  assert.match(serverSource, /app\.post\('\/api\/owner\/profile\/photo'/);
});
