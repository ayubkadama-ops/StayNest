import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const styleSource = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
const mobileAgentSource = await readFile(
  new URL('../mobile/app/owner-organization-agents.tsx', import.meta.url),
  'utf8',
);
const mobileProfileSource = await readFile(new URL('../mobile/app/agent-profile.tsx', import.meta.url), 'utf8');
const mobileOrganizationSource = await readFile(new URL('../mobile/app/owner-organization.tsx', import.meta.url), 'utf8');
const serverSource = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

test('owner organization management has a full-screen selector, profile, and add action', () => {
  const organizationManager = appSource.slice(
    appSource.indexOf('async function openOwnerOrganizationManager'),
    appSource.indexOf('async function openOwnerOrganizationAgentsScreen'),
  );

  assert.match(organizationManager, /data-owner-select-organization/);
  assert.match(organizationManager, /owner-management-profile-head/);
  assert.match(organizationManager, /id="ownerAddOrganization"/);
  assert.match(organizationManager, /openOwnerPage\(/);
  assert.match(appSource, /ownerWorkspaceScreen\.append\(content\)/);
  assert.match(appSource, /ownerWorkspaceScreen\.id='ownerWorkspaceScreen'/);
  assert.match(styleSource, /height: 100dvh/);
});

test('submitted owner registrations are immutable and displayed as read-only', () => {
  const submissionRoute = serverSource.slice(
    serverSource.indexOf('const saveOwnerOrganization = async'),
    serverSource.indexOf("app.patch('/api/owner/organizations/:id'"),
  );

  assert.match(submissionRoute, /Submitted organization registration details and documents are view-only/);
  assert.match(submissionRoute, /INSERT INTO businesses/);
  assert.doesNotMatch(submissionRoute, /UPDATE businesses SET legal_name=/);
  assert.match(appSource, /Submitted registration · view only/);
  assert.match(mobileOrganizationSource, /Submitted registration · view only/);
  assert.doesNotMatch(mobileOrganizationSource, /Update registration documents/);
});

test('public owner profiles show owner identity without follow actions', () => {
  assert.match(mobileProfileSource, /profile\.isOwner \? 'Property owner' : 'Property professional'/);
  assert.match(mobileProfileSource, /!profile\.isOwner \? \(/);
  assert.match(appSource, /propertyOwnerProfile\?'<button class="primary" id="messageAgentAction">Message owner<\/button>'/);
  assert.match(appSource, /owner-profile-indicator/);
  assert.match(styleSource, /owner-story-avatar/);
});

test('organization agents have selectable profiles, role and permission editing, and invitations', () => {
  const agentsManager = appSource.slice(
    appSource.indexOf('async function openOwnerOrganizationAgentsScreen'),
    appSource.indexOf('async function openOwnerAgentAssignment'),
  );

  assert.match(agentsManager, /data-owner-agent-profile/);
  assert.match(agentsManager, /name="organizationRole"/);
  assert.match(agentsManager, /canManageOrganization:role==='manager'/);
  assert.match(agentsManager, /id="ownerOrganizationAgentInviteForm"/);
  assert.match(agentsManager, /owner-management-profile-head/);
  assert.match(mobileAgentSource, /Save role and access/);
  assert.match(mobileAgentSource, /May manage linked properties/);
});
