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
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    Object.assign(error, data);
    throw error;
  }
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
  const isCurrent = currentPlan?.planKey === plan.planKey;
  const features = featureLines(plan.features);
  const selection = planSelection(plan, user);
  return `<article class="professional-plan-card subscription-plan-card">
    <span class="subscription-audience">${escapeHtml(audienceLabels[plan.audience] || plan.audience)}</span>
    <h2>${escapeHtml(plan.name)}</h2>
    <p>${escapeHtml(plan.description)}</p>
    <strong class="professional-plan-price">${escapeHtml(plan.currency)} ${Number(plan.priceAmount).toLocaleString()}<small> ${escapeHtml(intervalLabel(plan.billingInterval))}</small></strong>
    ${features.length ? `<ul>${features.map(feature => `<li>${escapeHtml(feature)}</li>`).join('')}</ul>` : '<p class="subscription-plan-no-features">Plan benefits are being updated.</p>'}
    ${isCurrent ? `<span class="professional-plan-state">Current plan · ${escapeHtml(currentPlan.status || 'active')}</span>` : ''}
    ${selection ? `<a class="primary subscription-plan-action" href="${selection.href}">${isCurrent ? 'Manage this plan' : plan.priceAmount ? 'Upgrade or change plan' : selection.label}</a>` : `<span class="subscription-plan-audience-note">For ${escapeHtml(audienceLabels[plan.audience] || 'eligible')} accounts</span>`}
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
    let entitlement = null;
    if (user?.id) {
      try {
        const [response, catalogResponse] = await Promise.all([
          getJson('/api/me/entitlements'),
          getJson('/api/agent/monetization-plans').catch(() => null),
        ]);
        const entitlements = response.entitlements?.audiences || {};
        const availableAudiences = Object.entries(professionalRoleByAudience)
          .filter(([, role]) => user.roles?.includes(role))
          .map(([audience]) => audience);
        const requested = new URLSearchParams(location.search).get('audience');
        const audience = availableAudiences.includes(requested) ? requested : availableAudiences[0];
        entitlement = audience ? entitlements[audience] : null;
        const currentCatalog = catalogResponse?.audience === audience
          ? catalogResponse
          : null;
        currentPlan = currentCatalog?.currentSubscription || (entitlement ? {
          planKey: entitlement.plan.planKey,
          planName: entitlement.plan.name,
          status: entitlement.plan.status,
          audience,
          currency: entitlement.plan.currency,
          amount: entitlement.plan.priceAmount,
          expiresAt: entitlement.plan.expiresAt,
          graceEndsAt: entitlement.plan.graceEndsAt,
        } : null);
      } catch (error) {
        console.warn('Current plan and usage could not be loaded:', error.message);
      }
    }

    const professionalAudiences = Object.entries(professionalRoleByAudience)
      .filter(([, role]) => user?.roles?.includes(role))
      .map(([audience]) => audience);
    const visiblePlans = user
      ? plans.filter(plan => professionalAudiences.includes(plan.audience))
      : plans.filter(plan => ['owners', 'agents'].includes(plan.audience));
    if (entitlement) {
      const { usage, limits, plan } = entitlement;
      const meter = (label, usageKey, limitKey) => {
        const current = Number(usage?.[usageKey] || 0);
        const limit = limits?.[limitKey];
        const shownLimit = Number.isSafeInteger(limit) ? String(limit) : 'unlimited';
        return `<div class="subscription-usage-meter"><span>${escapeHtml(label)}</span><strong>${current} of ${escapeHtml(shownLimit)}</strong><progress value="${current}" max="${Number.isSafeInteger(limit) && limit > 0 ? limit : Math.max(current, 1)}"></progress></div>`;
      };
      currentPlanPanel.hidden = false;
      currentPlanPanel.innerHTML = `<p class="eyebrow">Plan and usage</p><h2>${escapeHtml(plan.name)}</h2><p>${escapeHtml(plan.status)}${plan.status === 'grace' && plan.graceEndsAt ? ` · grace ends ${escapeHtml(String(plan.graceEndsAt).slice(0, 10))}` : ''}</p>
        <div class="subscription-usage-grid">${meter('Active listings', 'activeListings', 'max_active_listings')}${meter('Organizations', 'organizations', 'max_organizations')}${meter('Agents', 'agents', 'max_agents_across_organizations')}${meter('Booking requests this month', 'requestsThisMonth', 'max_booking_requests_per_month')}</div>`;
    }

    if (currentPlan && !entitlement) {
      currentPlanPanel.hidden = false;
      currentPlanPanel.innerHTML = `<p class="eyebrow">Your current plan</p><h2>${escapeHtml(currentPlan.planName)}</h2><p>${escapeHtml(currentPlan.status)} · ${escapeHtml(currentPlan.currency)} ${Number(currentPlan.amount).toLocaleString()}${currentPlan.status === 'grace' && currentPlan.graceEndsAt ? ` · grace ends ${escapeHtml(String(currentPlan.graceEndsAt).slice(0, 10))}` : ''}</p><a class="outline-btn" href="${user?.roles?.includes('tenant') ? '/index.html?managePlans=tenant' : planManagerHref(user, currentPlan.audience)}">Manage or change plan</a>`;
    }

    grid.innerHTML = visiblePlans.length
      ? visiblePlans.map(plan => renderPlan(plan, user, currentPlan)).join('')
      : '<p class="professional-empty">There are no plans available right now.</p>';
    status.textContent = visiblePlans.length ? `${visiblePlans.length} subscription plans available` : 'No plans are currently available for your role.';
  } catch (error) {
    status.textContent = 'Subscription plans could not be loaded.';
    grid.innerHTML = `<div class="professional-inline-error" role="alert">${escapeHtml(error.message)} <button class="outline-btn" type="button" id="retrySubscriptionPlans">Try again</button></div>`;
    grid.querySelector('#retrySubscriptionPlans')?.addEventListener('click', () => void initialize());
  }
}

void initialize();
window.addEventListener('focus', () => void initialize());
