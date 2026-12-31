import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
const web = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const mobileInvitations = await readFile(
  new URL('../mobile/app/agent-organization-invitations.tsx', import.meta.url),
  'utf8',
);
const mobileNotifications = await readFile(
  new URL('../mobile/components/NotificationsScreen.tsx', import.meta.url),
  'utf8',
);
const mobileRoleAvatar = await readFile(
  new URL('../mobile/components/RoleAvatar.tsx', import.meta.url),
  'utf8',
);
const roleAppearance = await readFile(
  new URL('../mobile/constants/accountRoleAppearance.ts', import.meta.url),
  'utf8',
);
const webStyles = await readFile(new URL('../styles.css', import.meta.url), 'utf8');
const mobileOrganization = await readFile(
  new URL('../mobile/app/agent-organization.tsx', import.meta.url),
  'utf8',
);
const ownerAgents = await readFile(
  new URL('../mobile/app/owner-organization-agents.tsx', import.meta.url),
  'utf8',
);

test('agent organization invitations expose status history and accepted organization access', () => {
  const invitationRoute = server.slice(
    server.indexOf("app.get('/api/agent/organization-invitations'"),
    server.indexOf("app.get('/api/agent/organizations/:id'"),
  );
  assert.match(invitationRoute, /WHERE invitation\.agent_user_id=\?/);
  assert.doesNotMatch(invitationRoute, /status IN \('pending','accepted'\)/);
  assert.match(invitationRoute, /accessRequestStatus/);
  assert.match(invitationRoute, /ownerProfile/);
  assert.match(server, /app\.get\('\/api\/agent\/organizations\/:id'/);
  assert.match(server, /invitation\.status='accepted'/);
  const organizationRoute = server.slice(
    server.indexOf("app.get('/api/agent/organizations/:id'"),
    server.indexOf("app.post('/api/agent/organizations/:id/access-requests'"),
  );
  assert.match(organizationRoute, /listing\.agent_user_id assignedAgentId/);
  assert.doesNotMatch(organizationRoute, /listing\.agent_id/);
  assert.match(mobileInvitations, /Invitation history/);
  assert.match(mobileInvitations, /Open organization workspace/);
  assert.match(mobileOrganization, /Your current access/);
  assert.match(web, /openAgentOrganizationInvitationsScreen/);
  assert.match(web, /openAgentOrganizationScreen/);
  assert.match(web, /data-owner-organization-agents/);
  assert.match(mobileNotifications, /Review organization access request/);
});

test('organization access requests require accepted membership and are resolved by a manager', () => {
  const requestRoute = server.slice(
    server.indexOf("app.post('/api/agent/organizations/:id/access-requests'"),
    server.indexOf("app.post('/api/agent/organization-invitations/:id/decision'"),
  );
  const managerRoute = server.slice(
    server.indexOf("app.patch('/api/owner/organizations/:id/agents/:invitationId'"),
    server.indexOf("app.get('/api/agent/organization-invitations'"),
  );
  assert.match(requestRoute, /invitation\.status='accepted'/);
  assert.match(requestRoute, /access_request_status='pending'/);
  assert.match(requestRoute, /An organization access request is already pending/);
  assert.match(managerRoute, /accessRequestDecision/);
  assert.match(managerRoute, /result\.currentStatus !== 'accepted'/);
  assert.match(managerRoute, /access_request_status=\?/);
  assert.match(ownerAgents, /Approve request/);
  assert.match(mobileOrganization, /Send access request/);
  assert.match(mobileOrganization, /accessRequestDecision: 'approved'/);
});

test('organization invitation management prevents duplicate active memberships', () => {
  const invitationRoute = server.slice(
    server.indexOf("app.post('/api/owner/organizations/:id/agents'"),
    server.indexOf("app.patch('/api/owner/organizations/:id/agents/:invitationId'"),
  );
  assert.match(invitationRoute, /An invitation is already waiting for this agent/);
  assert.match(invitationRoute, /already has access to the organization/);
  assert.match(invitationRoute, /status='pending', can_manage_organization/);
  assert.match(invitationRoute, /access_request_status=NULL/);
});

test('role avatars use distinct owner, agent, and client story rings on web and mobile', () => {
  assert.match(roleAppearance, /property_owner:.*#12a86b/);
  assert.match(roleAppearance, /agent:.*#d99b18/);
  assert.match(roleAppearance, /tenant:.*#3978d4/);
  assert.match(mobileRoleAvatar, /getAccountRoleAppearance/);
  assert.match(webStyles, /\.agent-page-avatar\.owner-story-avatar/);
  assert.match(webStyles, /\.tenant-story-avatar/);
  assert.match(webStyles, /prefers-reduced-motion: reduce/);
});
