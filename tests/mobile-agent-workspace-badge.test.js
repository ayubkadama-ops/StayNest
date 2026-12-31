import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const navigationSource = await readFile(
  new URL('../mobile/components/PersistentNavigation.tsx', import.meta.url),
  'utf8',
);
const workspaceSource = await readFile(
  new URL('../mobile/app/(tabs)/agent.tsx', import.meta.url),
  'utf8',
);
const homeSource = await readFile(
  new URL('../mobile/app/(tabs)/index.tsx', import.meta.url),
  'utf8',
);
const agentsSource = await readFile(new URL('../mobile/app/agents.tsx', import.meta.url), 'utf8');
const profileSource = await readFile(
  new URL('../mobile/app/agent-profile.tsx', import.meta.url),
  'utf8',
);
const badgeSource = await readFile(
  new URL('../mobile/components/VerifiedBadge.tsx', import.meta.url),
  'utf8',
);

test('professional accounts have a direct persistent-navigation path to their agent workspace', () => {
  assert.match(navigationSource, /pathname === '\/agent' && hasProfessionalWorkspace/);
  assert.match(
    navigationSource,
    /router\.replace\(hasProfessionalWorkspace[\s\S]*user\?\.activeRole === 'property_owner'[\s\S]*'\/owner-workspace'[\s\S]*'\/agent'[\s\S]*'\/agents'/,
  );
  assert.match(navigationSource, /workspaceItem \? workspaceLabel/);
  assert.match(navigationSource, /user\?\.activeRole === 'agent'[\s\S]*'Agent workspace'/);
  assert.match(navigationSource, /user\?\.activeRole === 'property_owner'[\s\S]*'Owner workspace'/);
  assert.match(workspaceSource, /Browse agent directory/);
  assert.match(workspaceSource, /professionalAudiences\.includes\('agents'\) \? 'agents'/);
});

test('agent verification badges share the home listing verified badge design', () => {
  assert.match(homeSource, /<VerifiedBadge \/>/);
  assert.match(agentsSource, /<VerifiedBadge label=\{item\.badgeLabel\}/);
  assert.match(profileSource, /<VerifiedBadge label=\{profile\.badgeLabel\}/);
  assert.match(badgeSource, /checkmark\.seal\.fill/);
  assert.match(badgeSource, /backgroundColor: '#edf7f0'/);
});
