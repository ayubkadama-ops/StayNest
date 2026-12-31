import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const topActions = await readFile(
  new URL('../mobile/components/TopBarActions.tsx', import.meta.url),
  'utf8',
);
const tabsLayout = await readFile(
  new URL('../mobile/app/(tabs)/_layout.tsx', import.meta.url),
  'utf8',
);

test('settings and agent workspace routes remain reachable from custom navigation', () => {
  const settingsScreen = tabsLayout.match(/<Tabs\.Screen\s+name="settings"[\s\S]*?\/>/)?.[0];
  const agentScreen = tabsLayout.match(/<Tabs\.Screen\s+name="agent"[\s\S]*?\/>/)?.[0];

  assert.ok(settingsScreen);
  assert.ok(agentScreen);
  assert.doesNotMatch(settingsScreen, /href:\s*null/);
  assert.doesNotMatch(agentScreen, /href:\s*null/);
  assert.match(topActions, /router\.navigate\('\/settings'/);
});
