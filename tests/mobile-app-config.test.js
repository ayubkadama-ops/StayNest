import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const appConfigFactory = require('../mobile/app.config.js');
const baseConfig = require('../mobile/app.json').expo;
const environmentKeys = [
  'APP_VARIANT',
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_EAS_PROJECT_ID',
  'IOS_BUNDLE_IDENTIFIER',
  'ANDROID_PACKAGE',
];

function withEnvironment(values, callback) {
  const previous = Object.fromEntries(
    environmentKeys.map((key) => [key, process.env[key]]),
  );
  for (const key of environmentKeys) {
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try {
    return callback();
  } finally {
    for (const key of environmentKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

function loadConfig(values = {}) {
  return withEnvironment(values, () => appConfigFactory({ config: baseConfig }));
}

test('development app config defaults to the shared web API and uses isolated identifiers', () => {
  const config = loadConfig();
  assert.equal(config.ios.bundleIdentifier, 'com.makazigo.mobile.development');
  assert.equal(config.android.package, 'com.makazigo.mobile.development');
  assert.equal(config.scheme, 'makazigo-development');
  assert.equal(config.extra.apiOrigin, 'https://staynest-fb9b.onrender.com');
});

test('development app config accepts a public HTTPS API origin', () => {
  const config = loadConfig({
    EXPO_PUBLIC_API_URL: 'https://preview.example.test/',
  });
  assert.equal(config.ios.bundleIdentifier, 'com.makazigo.mobile.development');
  assert.equal(config.android.package, 'com.makazigo.mobile.development');
  assert.equal(config.scheme, 'makazigo-development');
  assert.equal(config.extra.apiOrigin, 'https://preview.example.test');
});

test('preview Android config uses the matching Firebase services file', () => {
  const config = loadConfig({ APP_VARIANT: 'preview' });
  assert.equal(config.android.package, 'com.makazigo.mobile.preview');
  assert.equal(config.android.googleServicesFile, './google-services.json');
  assert.ok(config.android.intentFilters.some((filter) => (
    filter.action === 'VIEW'
    && filter.data.some((item) => item.scheme === 'makazigo-preview' && item.host === 'auth' && item.path === '/google')
  )));
});

test('production app config requires HTTPS and owner-supplied native identifiers', () => {
  const config = loadConfig({
    APP_VARIANT: 'production',
    EXPO_PUBLIC_API_URL: 'https://api.example.test',
    IOS_BUNDLE_IDENTIFIER: 'org.example.makazigo',
    ANDROID_PACKAGE: 'org.example.makazigo',
  });
  assert.equal(config.ios.bundleIdentifier, 'org.example.makazigo');
  assert.equal(config.android.package, 'org.example.makazigo');
  assert.equal(config.scheme, 'makazigo');
  assert.ok(config.android.intentFilters.some((filter) => (
    filter.action === 'VIEW'
    && filter.data.some((item) => item.scheme === 'makazigo' && item.host === 'auth' && item.path === '/google')
  )));
  assert.equal(config.extra.appVariant, 'production');
});

test('push config embeds a valid EAS project ID when provided', () => {
  const projectId = '123e4567-e89b-42d3-a456-426614174000';
  const config = loadConfig({ EXPO_PUBLIC_EAS_PROJECT_ID: projectId });
  assert.equal(config.extra.eas.projectId, projectId);
  assert.throws(() => loadConfig({ EXPO_PUBLIC_EAS_PROJECT_ID: 'not-a-project-id' }), /must be the UUID/);
});

test('release app config requires HTTPS and owner-supplied native identifiers', () => {
  assert.throws(() => loadConfig({
    APP_VARIANT: 'production',
  }), /require IOS_BUNDLE_IDENTIFIER/);
  assert.throws(() => loadConfig({
    APP_VARIANT: 'preview',
    EXPO_PUBLIC_API_URL: 'http://api.example.test',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'https://localhost:3000',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    APP_VARIANT: 'production',
    EXPO_PUBLIC_API_URL: 'https://api.example.test',
    IOS_BUNDLE_IDENTIFIER: 'org.example.makazigo',
    ANDROID_PACKAGE: 'invalid package',
  }), /ANDROID_PACKAGE is not a valid/);
});

test('API configuration rejects non-origin paths and embedded credentials', () => {
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'http://localhost:3000/api',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'https://192.168.1.25:3000',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'https://[fd00::1]:3000',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'https://user:password@example.test',
  }), /public HTTPS origin/);
  assert.throws(() => loadConfig({
    EXPO_PUBLIC_API_URL: 'https://api.example.test/api',
  }), /public HTTPS origin/);
});

test('identity photos request camera and photo-library access without microphone access', () => {
  const imagePickerPlugin = baseConfig.plugins.find(
    plugin => Array.isArray(plugin) && plugin[0] === 'expo-image-picker',
  );
  assert.ok(imagePickerPlugin);
  assert.match(imagePickerPlugin[1].photosPermission, /identity document and profile pictures/);
  assert.match(imagePickerPlugin[1].cameraPermission, /selfie holding your identity document/);
  assert.equal(imagePickerPlugin[1].microphonePermission, false);
});
