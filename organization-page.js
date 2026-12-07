const state = document.querySelector('#organizationState');
const content = document.querySelector('#organizationContent');
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

function priceFor(property) {
  const choices = [
    [property.salePrice, 'sale'],
    [property.nightlyPrice, 'night'],
    [property.monthlyPrice, 'month'],
    [property.yearlyPrice, 'year'],
  ];
  const [amount, interval] = choices.find(([value]) => value !== null && value !== undefined) || [];
  return amount === undefined
    ? 'Contact the property manager for pricing'
    : `${escapeHtml(property.currency || 'TZS')} ${Number(amount).toLocaleString()} / ${interval}`;
}

function render(organization) {
  const ownerName = [organization.owner?.firstName, organization.owner?.lastName].filter(Boolean).join(' ');
  const propertyCards = organization.properties.length
    ? organization.properties.map((property) => `
      <a class="card" href="/listing-detail.html?listing=${encodeURIComponent(property.id)}">
        <h3>${escapeHtml(property.title)}</h3>
        <div class="muted">${escapeHtml(property.propertyType.replaceAll('_', ' '))} · ${escapeHtml(property.city || 'Location unavailable')}</div>
        <p class="price">${priceFor(property)}</p>
        <div class="muted">${escapeHtml(property.transactionType.replaceAll('_', ' '))} · ${property.bookingMode === 'instant' ? 'Instant booking' : 'Request booking'}</div>
      </a>`).join('')
    : '<p class="state">No published properties are linked to this organization yet.</p>';
  const agentCards = organization.agents.length
    ? organization.agents.map((agent) => `
      <a class="card" href="/?agent=${encodeURIComponent(agent.id)}">
        <h3>${escapeHtml([agent.firstName, agent.lastName].filter(Boolean).join(' ') || 'Makazi Go agent')}</h3>
        <div class="muted">${escapeHtml(agent.city || 'Property management team')}</div>
      </a>`).join('')
    : '<p class="state">No agents are currently listed for this organization.</p>';

  content.innerHTML = `
    <section class="hero">
      <p class="eyebrow">Verified public organization profile</p>
      <h1>${escapeHtml(organization.legalName)}</h1>
      <p class="muted">${ownerName ? `Owned by ${escapeHtml(ownerName)}` : 'Verified property organization'}${organization.countryCode ? ` · ${escapeHtml(organization.countryCode)}` : ''}</p>
      ${organization.publicDescription ? `<p>${escapeHtml(organization.publicDescription)}</p>` : ''}
    </section>
    <section><h2>Properties</h2><div class="grid">${propertyCards}</div></section>
    <section><h2>Organization agents</h2><div class="grid">${agentCards}</div></section>`;
  content.hidden = false;
  state.hidden = true;
  document.title = `${organization.legalName} | Makazi Go`;
}

async function loadOrganization() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id || !/^[1-9]\d*$/.test(id)) {
    state.textContent = 'This organization link is invalid.';
    return;
  }
  try {
    const response = await fetch(`/api/organizations/${encodeURIComponent(id)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Organization profile could not be loaded.');
    if (!payload.organization || !Array.isArray(payload.organization.properties) || !Array.isArray(payload.organization.agents)) {
      throw new Error('The server returned an invalid organization profile.');
    }
    render(payload.organization);
  } catch (error) {
    state.setAttribute('role', 'alert');
    state.textContent = error instanceof Error ? error.message : 'Organization profile could not be loaded.';
  }
}

void loadOrganization();
