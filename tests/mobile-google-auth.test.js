import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const googleAuthButton = await readFile(
  new URL('../mobile/components/GoogleAuthButton.tsx', import.meta.url),
  'utf8',
);

test('Google auth returns the browser code to the initiating sign-in or signup screen', () => {
  assert.match(googleAuthButton, /WebBrowser\.openAuthSessionAsync/);
  assert.match(googleAuthButton, /await onCode\(code\)/);
  assert.match(googleAuthButton, /Google sign-in did not return to Makazi Go/);
  assert.doesNotMatch(googleAuthButton, /Linking\.openURL\(result\.url\)/);
});
