import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('native foreground push notifications are shown in the system notification UI', async () => {
  const source = await readFile(new URL('../mobile/app/_layout.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('Notifications.setNotificationHandler({');
  const end = source.indexOf('\n  });', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);

  assert.match(handler, /shouldShowBanner:\s*true/);
  assert.match(handler, /shouldShowList:\s*true/);
  assert.match(handler, /shouldPlaySound:\s*true/);
  assert.match(handler, /shouldSetBadge:\s*true/);
});
