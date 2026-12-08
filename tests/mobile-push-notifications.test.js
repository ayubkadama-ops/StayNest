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

test('the app asks for push consent and uses the device default notification sound', async () => {
  const authSource = await readFile(new URL('../mobile/components/AuthProvider.tsx', import.meta.url), 'utf8');
  const pushSource = await readFile(new URL('../mobile/constants/pushNotifications.ts', import.meta.url), 'utf8');

  assert.match(authSource, /Alert\.alert\(/);
  assert.match(authSource, /push-opt-in-prompted/);
  assert.match(authSource, /enablePushNotifications\(\)/);
  assert.match(pushSource, /sound:\s*'default'/);
});

test('mobile protected requests retry once with a fresh token after a CSRF mismatch', async () => {
  const source = await readFile(new URL('../mobile/constants/marketplaceApi.ts', import.meta.url), 'utf8');

  assert.match(source, /response\.status === 403 && isRecord\(payload\) && payload\.error === 'Invalid CSRF token'/);
  assert.match(source, /headers\['X-CSRF-Token'\] = await getCsrfToken\(\)/);
});
