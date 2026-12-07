import assert from 'node:assert/strict';
import test from 'node:test';
import { redirectToDailySubscriptionPlans } from '../daily-subscription-prompt.js';

function installBrowserState(pathname = '/', search = '', hash = '') {
  const values = new Map();
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const location = {
    origin: 'https://makazigo.example',
    pathname,
    search,
    hash,
    replacedWith: null,
    replace(url) { this.replacedWith = url; },
  };
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
    },
  });
  return {
    location,
    restore() {
      if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
      else delete globalThis.location;
      if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
      else delete globalThis.localStorage;
    },
  };
}

test('daily plan reminder redirects once per local calendar day and preserves the return page', () => {
  const browser = installBrowserState('/listings.html', '?location=Mwanza', '#results');
  try {
    assert.equal(redirectToDailySubscriptionPlans(), true);
    const destination = new URL(browser.location.replacedWith);
    assert.equal(destination.pathname, '/subscription-plans.html');
    assert.equal(destination.searchParams.get('daily'), '1');
    assert.equal(destination.searchParams.get('returnTo'), '/listings.html?location=Mwanza#results');
    assert.equal(redirectToDailySubscriptionPlans(), false);
  } finally {
    browser.restore();
  }
});

test('daily plan reminder does not redirect while the plans page is already open', () => {
  const browser = installBrowserState('/subscription-plans.html');
  try {
    assert.equal(redirectToDailySubscriptionPlans(), false);
    assert.equal(browser.location.replacedWith, null);
  } finally {
    browser.restore();
  }
});
