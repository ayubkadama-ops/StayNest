import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');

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
});
