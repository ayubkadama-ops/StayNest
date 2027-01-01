const measurementId = 'G-QEKXBT9BFC';
const validEvents = new Set(['search', 'listing_view', 'booking_start', 'booking_request']);
const validCategories = new Set(['all', 'house', 'apartment', 'room', 'hotel', 'short_stay', 'land', 'commercial', 'venue']);

function consentChoice() {
  try {
    return localStorage.getItem('staynest_cookie_consent');
  } catch {
    return null;
  }
}

function enableGoogleAnalytics() {
  if (document.querySelector('script[data-makazi-analytics]')) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());
  window.gtag('config', measurementId);
  const script = document.createElement('script');
  script.async = true;
  script.dataset.makaziAnalytics = 'true';
  script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
  document.head.append(script);
}

function disableGoogleAnalytics() {
  document.querySelectorAll('script[data-makazi-analytics]').forEach(script => script.remove());
  document.cookie.split(';').forEach(value => {
    const name = value.split('=')[0].trim();
    if (name.startsWith('_ga')) document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
  });
  window.dataLayer = [];
  delete window.gtag;
}

window.setMakaziAnalyticsConsent = choice => {
  if (choice !== 'all' && choice !== 'essential') throw new Error('Choose a valid analytics consent option.');
  try {
    localStorage.setItem('staynest_cookie_consent', choice);
  } catch {
    disableGoogleAnalytics();
    return false;
  }
  if (choice === 'all') enableGoogleAnalytics();
  else disableGoogleAnalytics();
  return true;
};

window.trackMakaziEvent = async (eventName, propertyCategory = 'all') => {
  if (consentChoice() !== 'all' || !validEvents.has(eventName)) return false;
  const category = validCategories.has(propertyCategory) ? propertyCategory : 'all';
  if (typeof window.gtag === 'function') window.gtag('event', eventName, { property_category: category });
  try {
    const response = await fetch('/api/analytics/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName, propertyCategory: category }),
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
};

if (consentChoice() === 'all') enableGoogleAnalytics();
