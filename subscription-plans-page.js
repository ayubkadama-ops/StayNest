import { markSubscriptionPlansViewed } from './daily-subscription-prompt.js';

const page = document.querySelector('#subscriptionPlansPage');
const grid = document.querySelector('#subscriptionPlansGrid');
const status = document.querySelector('#subscriptionPlansStatus');
const currentPlanPanel = document.querySelector('#currentSubscriptionPlan');
const continueLink = document.querySelector('#continueBrowsing');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));
const audienceLabels = {
  tenants: 'Tenants',
  owners: 'Property owners',
  agents: 'Agents',
  agencies: 'Agencies',
  developers: 'Developers',
};
const professionalRoleByAudience = {
  owners: 'property_owner',
  agents: 'agent',
  agencies: 'agency',
  developers: 'developer',
};
const audienceByProfessionalRole = Object.fromEntries(
  Object.entries(professionalRoleByAudience).map(([audience, role]) => [role, audience]),
);
const planManagerHref = (user, audience = null) => {
  const professionalAudience = audience || user?.roles?.map(role => audienceByProfessionalRole[role]).find(Boolean);
  const params = new URLSearchParams({ managePlans: 'professional' });
  if (professionalAudience) params.set('audience', professionalAudience);
  return `/index.html?${params}`;
};
const intervalLabel = interval => interval === 'one_time' ? 'one time' : `per ${String(interval).replaceAll('_', ' ')}`;
const featureLines = features => Object.entries(features && typeof features === 'object' && !Array.isArray(features) ? features : {})
  .map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value === true ? 'included' : value === false ? 'not included' : String(value)}`);

async function getJson(url) {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error('Makazi Go returned an invalid response.');
  }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function returnPath() {
  const value = new URLSearchParams(location.search).get('returnTo');
  if (!value) return '/index.html';
  const candidate = new URL(value, location.origin);
  if (candidate.origin !== location.origin || candidate.pathname === '/subscription-plans.html') return '/index.html';
  return `${candidate.pathname}${candidate.search}${candidate.hash}`;
}

function planSelection(plan, user) {
  if (!user) return { label: 'Sign in to choose', href: '/index.html?auth=login' };
  if (plan.audience === 'tenants' && user.roles?.includes('tenant')) {
    return { label: 'View and change plan', href: '/index.html?managePlans=tenant' };
  }
  const role = professionalRoleByAudience[plan.audience];
  if (role && user.roles?.includes(role)) {
    return { label: 'View and change plan', href: planManagerHref(user, plan.audience) };
  }
  return null;
}

function renderPlan(plan, user, currentPlan) {
  const isCurrent = currentPlan?.planKey === plan.planKey && currentPlan?.status === 'active';
  const features = featureLines(plan.features);
  const selection = planSelection(plan, user);
  return `<article class="professional-plan-card subscription-plan-card">
    <span class="subscription-audience">${escapeHtml(audienceLabels[plan.audience] || plan.audience)}</span>
    <h2>${escapeHtml(plan.name)}</h2>
    <p>${escapeHtml(plan.description)}</p>
    <strong class="professional-plan-price">${escapeHtml(plan.currency)} ${Number(plan.priceAmount).toLocaleString()}<small> ${escapeHtml(intervalLabel(plan.billingInterval))}</small></strong>
    ${features.length ? `<ul>${features.map(feature => `<li>${escapeHtml(feature)}</li>`).join('')}</ul>` : '<p class="subscription-plan-no-features">Plan benefits are being updated.</p>'}
    ${isCurrent ? '<span class="professional-plan-state">Your current plan</span>' : ''}
    ${selection ? `<a class="primary subscription-plan-action" href="${selection.href}">${selection.label}</a>` : `<span class="subscription-plan-audience-note">For ${escapeHtml(audienceLabels[plan.audience] || 'eligible')} accounts</span>`}
  </article>`;
}

async function initialize() {
  if (!page || !grid) return;
  markSubscriptionPlansViewed();
  continueLink.href = returnPath();
  status.textContent = 'Loading available plans…';
  try {
    const [catalog, identity] = await Promise.all([
      getJson('/api/subscription-plans'),
      getJson('/api/auth/me').catch(error => {
        console.warn('Signed-in plan status could not be loaded:', error.message);
        return { user: null };
      }),
    ]);
    const plans = Array.isArray(catalog.plans) ? catalog.plans : [];
    const user = identity.user || null;
    let currentPlan = null;
    if (user?.roles?.includes('tenant')) {
      try {
        currentPlan = (await getJson('/api/account/monetization-plans')).currentSubscription || null;
      } catch (error) {
        console.warn('Tenant current plan could not be loaded:', error.message);
      }
    } else if (user?.roles?.some(role => Object.values(professionalRoleByAudience).includes(role))) {
      try {
        currentPlan = (await getJson('/api/agent/monetization-plans')).currentSubscription || null;
      } catch (error) {
        console.warn('Professional current plan could not be loaded:', error.message);
      }
    }

    if (currentPlan) {
      currentPlanPanel.hidden = false;
      currentPlanPanel.innerHTML = `<p class="eyebrow">Your current plan</p><h2>${escapeHtml(currentPlan.planName)}</h2><p>${escapeHtml(currentPlan.status)} · ${escapeHtml(currentPlan.currency)} ${Number(currentPlan.amount).toLocaleString()}</p><a class="outline-btn" href="${user?.roles?.includes('tenant') ? '/index.html?managePlans=tenant' : planManagerHref(user, currentPlan.audience)}">Manage or change plan</a>`;
    }

    grid.innerHTML = plans.length
      ? plans.map(plan => renderPlan(plan, user, currentPlan)).join('')
      : '<p class="professional-empty">There are no plans available right now.</p>';
    status.textContent = plans.length ? `${plans.length} subscription plans available` : 'No plans are currently available.';
  } catch (error) {
    status.textContent = 'Subscription plans could not be loaded.';
    grid.innerHTML = `<div class="professional-inline-error" role="alert">${escapeHtml(error.message)} <button class="outline-btn" type="button" id="retrySubscriptionPlans">Try again</button></div>`;
    grid.querySelector('#retrySubscriptionPlans')?.addEventListener('click', () => void initialize());
  }
}

void initialize();
