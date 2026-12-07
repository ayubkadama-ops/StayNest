const LAST_VIEWED_KEY = 'makazigo.subscriptionPlans.lastViewedDate';

function localDateKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function markSubscriptionPlansViewed() {
  try {
    localStorage.setItem(LAST_VIEWED_KEY, localDateKey());
  } catch (error) {
    console.error('Subscription plan reminder could not be saved:', error);
  }
}

export function redirectToDailySubscriptionPlans() {
  if (location.pathname === '/subscription-plans.html') return false;
  const today = localDateKey();
  try {
    if (localStorage.getItem(LAST_VIEWED_KEY) === today) return false;
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    localStorage.setItem(LAST_VIEWED_KEY, today);
    const plansUrl = new URL('/subscription-plans.html', location.origin);
    plansUrl.searchParams.set('daily', '1');
    plansUrl.searchParams.set('returnTo', returnTo);
    location.replace(plansUrl.toString());
    return true;
  } catch (error) {
    console.error('Daily subscription plan reminder could not be opened:', error);
    return false;
  }
}
