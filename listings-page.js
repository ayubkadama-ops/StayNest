import { installLiveFormValidation } from './form-validation.js';
import { installImageFallbacks } from './image-fallback.js';
import { addToComparison, markup as sharedDetailMarkup, wire as wireListingDetail } from './listing-detail-page.js';
import { listingCanonicalPath } from './public-listing-url.js';
import { bedroomSummary } from './listing-presentation.js';
import { publicListingsApiUrl, publicListingsRequestOptions } from './public-listings-api.js';
import { redirectToDailySubscriptionPlans } from './daily-subscription-prompt.js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

installLiveFormValidation();
installImageFallbacks();
const dailyPlansRedirecting = redirectToDailySubscriptionPlans();

const grid = document.querySelector('#allListingsGrid');
const detail = document.querySelector('#listingDetailPage');
const filters = document.querySelector('#listingFilters');
const resultNote = document.querySelector('#listingsResultNote');
const pagination = document.querySelector('#listingsPagination');
const map = document.querySelector('#listingDiscoveryMap');
const mapCanvas = document.querySelector('#listingDiscoveryCanvas');
const mapEmpty = document.querySelector('#listingDiscoveryMapEmpty');
const mapToggle = document.querySelector('#listingsMapToggle');
const pageStatus = document.querySelector('#listingsPageStatus');
const inlineDetail = document.querySelector('#listingInlineDetail');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const imageUrl = value => { const source = /^(https?:\/\/|\/)/i.test(String(value || '')) ? String(value) : '/assets/ezgif-frame-018.jpg'; return window.cloudinaryAssetUrl?.(source) || source; };
const categoryCopy = {
  house: ['Homes', 'Homes for every stage of life', 'Browse published houses from Makazi Go agents.'],
  apartment: ['Apartments', 'Apartments for city living', 'Browse published apartments from Makazi Go agents.'],
  land: ['Land', 'Land ready for your plans', 'Browse published land listings and contact the responsible agents.'],
  hotel: ['Hotels', 'Stays with a warm welcome', 'Browse hotels and guesthouses posted by Makazi Go agents.'],
  commercial: ['Commercial', 'Space for your business', 'Browse published commercial properties and contact their agents.'],
  venue: ['Venues', 'Spaces for celebrations and events', 'Browse published venues and contact the responsible agents.']
};
function updateCategoryHeading() {
  const category = filters.elements.propertyType.value;
  const [label, title, description] = categoryCopy[category] || ['Properties', 'Find a place that fits your life.', 'Browse verified homes, apartments, land, hotels, and commercial spaces across Tanzania.'];
  const heading = document.querySelector('.listings-page-heading');
  heading.querySelector('.eyebrow').textContent = `Makazi Go ${label.toLowerCase()}`;
  heading.querySelector('h1').textContent = title;
  heading.querySelector('p:not(.eyebrow)').textContent = description;
  document.title = `${label} | Makazi Go`;
}
const money = listing => {
  if (listing.salePrice) return `${listing.currency || 'TZS'} ${Number(listing.salePrice).toLocaleString()} · For sale`;
  const value = listing.nightlyPrice || listing.monthlyPrice || listing.yearlyPrice || 0;
  const period = listing.nightlyPrice ? 'night' : listing.monthlyPrice ? 'month' : 'year';
  return `${listing.currency || 'TZS'} ${Number(value).toLocaleString()} / ${period}`;
};
async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { throw new Error('Makazi Go returned an invalid response.'); }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function showToast(message) {
  const toast = document.querySelector('#listingToast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 3600);
}
function listingDetailUrl(listing) {
  const item = typeof listing === 'object' && listing !== null ? listing : { id: listing };
  const id = item.id;
  const returnUrl = new URL(location.href);
  returnUrl.searchParams.delete('listing');
  const returnTo = `${returnUrl.pathname}${returnUrl.search}`;
  const path = listingCanonicalPath(item);
  return `${path}?returnTo=${encodeURIComponent(returnTo)}`;
}
function propertyGroupUrl(groupId) {
  const url = new URL(location.href);
  url.searchParams.delete('listing');
  url.searchParams.set('group', String(groupId));
  return `${url.pathname}${url.search}`;
}
let discoveryMap;
let discoveryMarkers;
let currentListings = [];
function renderDiscoveryMap(listings) {
  if (map.hidden) return;
  const mappedListings = listings.filter(listing =>
    listing.locationLatitude !== null && listing.locationLatitude !== undefined
    && listing.locationLongitude !== null && listing.locationLongitude !== undefined
    && Number.isFinite(Number(listing.locationLatitude))
    && Number.isFinite(Number(listing.locationLongitude))
  );
  mapEmpty.hidden = mappedListings.length > 0;
  mapCanvas.hidden = mappedListings.length === 0;
  if (!mappedListings.length) return;
  if (!discoveryMap) {
    discoveryMap = L.map(mapCanvas, { scrollWheelZoom: false }).setView(
      [Number(mappedListings[0].locationLatitude), Number(mappedListings[0].locationLongitude)],
      12
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(discoveryMap);
    discoveryMarkers = L.featureGroup().addTo(discoveryMap);
  }
  discoveryMarkers.clearLayers();
  for (const listing of mappedListings) {
    const latitude = Number(listing.locationLatitude);
    const longitude = Number(listing.locationLongitude);
    const priceMarker = L.divIcon({
      className: 'listing-map-price-marker',
      html: escapeHtml(money(listing)),
      iconSize: null,
    });
    const marker = L.marker([latitude, longitude], { icon: priceMarker }).addTo(discoveryMarkers);
    const preview = document.createElement('a');
    preview.href = listing.propertyGroupId ? propertyGroupUrl(listing.propertyGroupId) : listingDetailUrl(listing);
    preview.className = 'listing-map-preview';
    const title = document.createElement('strong');
    title.textContent = listing.title;
    const locationText = document.createElement('span');
    locationText.textContent = [listing.neighborhood, listing.city, listing.region].filter(Boolean).join(', ');
    const price = document.createElement('span');
    price.textContent = money(listing);
    preview.append(title, locationText, price);
    marker.bindPopup(preview);
  }
  const bounds = discoveryMarkers.getBounds();
  discoveryMap.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
  requestAnimationFrame(() => discoveryMap.invalidateSize());
}
function cardMarkup(listing) {
  const cover = imageUrl(listing.coverUrl);
  const grouped = Boolean(listing.propertyGroupId);
  const enquiryOnly = !['stay', 'both'].includes(listing.transactionType);
  const facts = enquiryOnly ? 'Contact agent for area and terms' : `${bedroomSummary(listing)} · Up to ${listing.maxGuests || 0} guests`;
  const agentName = [listing.agentFirstName, listing.agentLastName].filter(Boolean).join(' ') || listing.agencyName || 'Makazi Go agent';
  const agent = listing.agentId ? `<a class="all-listing-agent" href="/index.html?view=agent&agent=${encodeURIComponent(listing.agentId)}" data-agent-link>${escapeHtml(agentName)}</a>` : `<span class="all-listing-agent">${escapeHtml(agentName)}</span>`;
  return `<article class="all-listing-card" data-listing-id="${escapeHtml(listing.id)}">
    <button class="all-listing-cover" type="button" aria-label="Open ${escapeHtml(listing.title)}"><img src="${escapeHtml(cover)}" data-image-fallback="/assets/ezgif-frame-018.jpg" alt="${escapeHtml(listing.title)}" loading="lazy"><span class="cover-label">${grouped ? `${Number(listing.propertyGroupUnitCount)||0} properties` : 'View property'}</span></button>
    ${grouped?'':`<button class="all-listing-save ${listing.saved ? 'saved' : ''}" type="button" data-save-listing="${escapeHtml(listing.id)}" aria-label="${listing.saved ? 'Remove' : 'Save'} ${escapeHtml(listing.title)}" aria-pressed="${Boolean(listing.saved)}">${listing.saved ? '♥' : '♡'}</button>`}
    <div class="all-listing-actions"><button type="button" data-share-listing="${escapeHtml(listing.id)}">Share</button>${grouped?'':`<button type="button" data-compare-listing="${escapeHtml(listing.id)}">Compare</button>`}</div>
    <div class="all-listing-copy"><div><h2>${escapeHtml(listing.title)}</h2><p>${escapeHtml([listing.neighborhood, listing.city].filter(Boolean).join(', '))}</p></div><strong>${escapeHtml(money(listing))}</strong><p class="all-listing-meta">${escapeHtml(listing.propertyType || 'Property')} · ${grouped?`${Number(listing.propertyGroupUnitCount)||0} separately bookable properties`:facts}</p>${listing.propertyVerificationStatus === 'verified' ? '<p class="all-listing-verification">Makazi Go property checks complete</p>' : ''}<p class="all-listing-rating">${Number(listing.rating) > 0 ? `★ ${Number(listing.rating).toFixed(1)} (${Number(listing.reviewCount) || 0} reviews)` : 'No guest reviews yet'}</p><p class="all-listing-agent-row">${grouped?`Owned by ${escapeHtml(listing.propertyGroupOwnerName||'Property owner')}`:`Posted by ${agent}`}</p></div>
  </article>`;
}
let searchTimer;
let searchController;
let searchRequestActive = false;
let detailController;
async function loadListings(event, { historyMode = 'replace', silent = false } = {}) {
  event?.preventDefault();
  clearTimeout(searchTimer);
  searchTimer = null;
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  searchRequestActive = true;
  if (event) filters.elements.page.value = '1';
  const values = new FormData(filters);
  const query = new URLSearchParams([...values.entries()].map(([name, value]) => [name, String(value).trim()]).filter(([, value]) => value));
  updateCategoryHeading();
  if (historyMode !== 'none') history[`${historyMode}State`]({ filters: query.toString() }, '', `${location.pathname}${query.size ? `?${query}` : ''}`);
  if (!silent) grid.innerHTML = '<p class="feed-empty">Finding Makazi Go properties...</p>';
  try {
    const result = await api(publicListingsApiUrl(`/api/listings/discover?${query}`), publicListingsRequestOptions({ signal: controller.signal }));
    if (controller.signal.aborted) return;
    const listings = Array.isArray(result.listings) ? result.listings : [];
    const changed = JSON.stringify(listings) !== JSON.stringify(currentListings);
    currentListings = listings;
    const page = result.pagination || { page: Number(filters.elements.page.value) || 1, total: listings.length, totalPages: 0, hasPrevious: false, hasNext: false };
    filters.elements.page.value = String(page.page);
    const currentUrl = new URL(location.href);
    if (currentUrl.searchParams.has('page') && Number(currentUrl.searchParams.get('page')) !== page.page) {
      currentUrl.searchParams.set('page', String(page.page));
      history.replaceState({ filters: currentUrl.searchParams.toString() }, '', `${currentUrl.pathname}${currentUrl.search}`);
    }
    resultNote.textContent = `${Number(page.total).toLocaleString()} propert${page.total === 1 ? 'y' : 'ies'} found`;
    pagination.hidden = page.totalPages < 2;
    pageStatus.textContent = `Page ${page.page} of ${page.totalPages}`;
    document.querySelector('#listingsPrevious').disabled = !page.hasPrevious;
    document.querySelector('#listingsNext').disabled = !page.hasNext;
    if (silent && !changed) return;
    grid.innerHTML = listings.length ? listings.map(cardMarkup).join('') : '<p class="feed-empty">No listings match these filters yet.</p>';
    renderDiscoveryMap(listings);
    grid.querySelectorAll('[data-listing-id]').forEach(card => card.addEventListener('click', event => {
      if (event.target.closest('[data-agent-link],[data-save-listing],[data-share-listing],[data-compare-listing]')) return;
      const listing = currentListings.find(item => String(item.id) === card.dataset.listingId);
      location.href = listing?.propertyGroupId
        ? propertyGroupUrl(listing.propertyGroupId)
        : listingDetailUrl(listing || card.dataset.listingId);
    }));
    grid.querySelectorAll('[data-agent-link]').forEach(link => link.addEventListener('click', event => event.stopPropagation()));
    grid.querySelectorAll('[data-save-listing]').forEach(button => button.addEventListener('click', async event => {
      event.stopPropagation();
      const saved = button.getAttribute('aria-pressed') === 'true';
      try {
        const csrf = await api('/api/auth/csrf');
        await api(`/api/listings/${encodeURIComponent(button.dataset.saveListing)}/save`, {
          method: saved ? 'DELETE' : 'POST',
          headers: { 'X-CSRF-Token': csrf.token },
        });
        button.classList.toggle('saved', !saved);
        button.setAttribute('aria-pressed', String(!saved));
        button.setAttribute('aria-label', `${saved ? 'Save' : 'Remove'} ${button.getAttribute('aria-label').replace(/^(Save|Remove) /, '')}`);
        button.textContent = saved ? '♡' : '♥';
        showToast(saved ? 'Removed from your saved homes' : 'Saved to your homes');
      } catch (error) {
        showToast(error.message === 'Authentication required' ? 'Sign in to save properties' : error.message);
      }
    }));
    grid.querySelectorAll('[data-share-listing]').forEach(button => button.addEventListener('click', async event => {
      event.stopPropagation();
      const listing = listings.find(item => String(item.id) === button.dataset.shareListing);
      if (!listing) return;
      const url = new URL(listing.propertyGroupId ? propertyGroupUrl(listing.propertyGroupId) : listingDetailUrl(listing), location.origin).href;
      try {
        if (navigator.share) await navigator.share({ title: listing.title, url });
        else {
          if (!navigator.clipboard?.writeText) throw new Error('Sharing is not available in this browser');
          await navigator.clipboard.writeText(url);
          showToast('Listing link copied');
        }
      } catch (error) {
        if (error.name !== 'AbortError') showToast(error.message || 'Unable to share this listing');
      }
    }));
    grid.querySelectorAll('[data-compare-listing]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      const listing = listings.find(item => String(item.id) === button.dataset.compareListing);
      if (listing) addToComparison(listing);
    }));
  } catch (error) {
    if (error.name === 'AbortError') return;
    if (silent) {
      console.warn('Live listing updates could not be loaded:', error);
      return;
    }
    currentListings = [];
    renderDiscoveryMap(currentListings);
    resultNote.textContent = '';
    pagination.hidden = true;
    grid.innerHTML = `<p class="feed-empty">${escapeHtml(error.message)}</p>`;
  } finally {
    if (searchController === controller) searchRequestActive = false;
  }
}
setInterval(() => {
  if (document.visibilityState === 'visible' && (!detail || detail.hidden) && !searchRequestActive && !searchTimer) {
    void loadListings(null, { historyMode: 'none', silent: true });
  }
}, 30_000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (!detail || detail.hidden) && !searchRequestActive && !searchTimer) {
    void loadListings(null, { historyMode: 'none', silent: true });
  }
});
mapToggle.addEventListener('click', () => {
  const showMap = map.hidden;
  map.hidden = !showMap;
  grid.hidden = showMap;
  mapToggle.setAttribute('aria-pressed', String(showMap));
  mapToggle.textContent = showMap ? 'List view' : 'Map view';
  if (showMap) renderDiscoveryMap(currentListings);
});
function detailMediaMarkup(media, title) {
  return media.map((item, index) => item.mediaType === 'video'
    ? `<video class="listing-page-media ${index === 0 ? 'listing-page-cover-media' : ''}" src="${escapeHtml(imageUrl(item.mediaUrl))}" controls playsinline preload="metadata"></video>`
    : `<img class="listing-page-media ${index === 0 ? 'listing-page-cover-media' : ''}" src="${escapeHtml(imageUrl(item.mediaUrl))}" alt="${escapeHtml(item.caption || title)}" loading="lazy" data-image-fallback="/assets/ezgif-frame-018.jpg">`).join('');
}
function detailMarkup(result) {
  const listing = result.listing;
  const media = Array.isArray(result.media) && result.media.length ? result.media : [{ mediaUrl: listing.coverUrl, mediaType: 'image' }];
  const amenities = String(listing.amenities || '').split(',').filter(Boolean);
  const agentName = `${listing.firstName || ''} ${listing.lastName || ''}`.trim() || listing.agencyName || 'Makazi Go agent';
  const categoryFacts = listing.propertyType === 'land'
    ? `<p class="listing-page-facts">${listing.plotSize ? `${escapeHtml(listing.plotSize)} ${escapeHtml(listing.plotSizeUnit || '')}` : 'Plot size not provided'} · ${escapeHtml(listing.landUse || 'Land use not provided')} · Advertiser-reported ${escapeHtml((listing.titleStatus || 'unknown').replaceAll('_', ' '))} title information</p>`
    : listing.propertyType === 'commercial'
      ? `<p class="listing-page-facts">${listing.floorArea ? `${escapeHtml(listing.floorArea)} m²` : 'Floor area not provided'} · ${escapeHtml((listing.commercialUse || 'Use not provided').replaceAll('_', ' '))}</p>`
      : '';
  return `<button class="listing-back-button" type="button" id="backToListings">← All listings</button>
    <div class="listing-page-gallery">${detailMediaMarkup(media, listing.title)}</div>
    <div class="listing-page-layout">
      <article class="listing-page-main"><p class="eyebrow">${escapeHtml(listing.propertyType || 'Makazi Go home')} · ${escapeHtml(listing.transactionType || 'stay')} · ${listing.verifiedAgent ? 'Verified agent' : 'Makazi Go agent'}</p><h1>${escapeHtml(listing.title)}</h1><p class="listing-page-location">${escapeHtml([listing.neighborhood, listing.city, listing.region].filter(Boolean).join(', '))}</p><div class="listing-page-facts"><span>${listing.bedrooms || 0} bedrooms</span><span>${listing.bathrooms || 0} bathrooms</span><span>Up to ${listing.maxGuests || 0} guests</span><span>${escapeHtml(listing.rentalMode || 'Flexible stay')}</span></div>${categoryFacts}<p class="listing-page-description">${escapeHtml(listing.description || 'A carefully presented Makazi Go home in Tanzania.')}</p>${amenities.length ? `<h2>Amenities</h2><div class="listing-page-amenities">${amenities.map(item => `<span>${escapeHtml(item)}</span>`).join('')}</div>` : ''}<h2>About this location</h2><p class="listing-page-description">The exact address remains private until booking. Use the map and contact the responsible agent for more information about the area.</p></article>
      <aside class="listing-page-aside"><div class="listing-page-price"><strong>${escapeHtml(money(listing))}</strong><span>${listing.rating ? `★ ${Number(listing.rating).toFixed(1)} (${listing.reviewCount || 0} reviews)` : 'New listing'}</span></div><div class="listing-page-agent"><img src="${escapeHtml(imageUrl(listing.profileImageUrl))}" alt="${escapeHtml(agentName)}" data-image-fallback="/assets/staynest-mark.svg"><div><strong>${escapeHtml(agentName)} ${listing.verifiedAgent ? '✓' : ''}</strong><small>${escapeHtml(listing.agencyName || 'Responsible Makazi Go agent')}</small></div><button type="button" class="outline-btn" id="viewAgent" data-agent-id="${escapeHtml(listing.agentId || '')}">View agent</button></div><button type="button" class="primary listing-page-book" id="requestBooking">Request to book <span>→</span></button><div class="listing-page-actions"><button type="button" class="outline-btn" id="saveListing">${listing.saved ? 'Saved' : 'Save'}</button><button type="button" class="outline-btn" id="shareListing">Share</button><button type="button" class="outline-btn" id="compareListing">Compare</button><button type="button" class="outline-btn" id="messageAgent">Message agent</button><button type="button" class="outline-btn" id="reportListing">Report listing</button></div></aside>
    </div>`;
}
async function getCsrf() { return (await api('/api/auth/csrf')).token; }
function showListingResults({ historyMode = 'none' } = {}) {
  detailController?.abort();
  const url = new URL(location.href);
  url.searchParams.delete('listing');
  url.searchParams.delete('group');
  if (historyMode !== 'none') history[`${historyMode}State`]({ filters: url.searchParams.toString() }, '', `${url.pathname}${url.search}`);
  inlineDetail.hidden = true;
  filters.hidden = false;
  resultNote.hidden = false;
  grid.hidden = false;
  void loadListings(null, { historyMode: 'none' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function syncFiltersFromUrl() {
  const params = new URLSearchParams(location.search);
  for (const name of [
    'q', 'location', 'region', 'district', 'ward', 'neighborhood', 'propertyType',
    'transactionType', 'rentalMode', 'pricePeriod', 'currency', 'minPrice', 'maxPrice',
    'minBedrooms', 'maxBedrooms', 'minBathrooms', 'minSize', 'maxSize', 'furnished',
    'availableFrom', 'availableTo', 'verificationStatus', 'sort', 'page'
  ]) {
    const control = filters.elements.namedItem(name);
    if (!control) continue;
    const values = params.getAll(name);
    if (control instanceof HTMLSelectElement && control.multiple) {
      for (const option of control.options) option.selected = values.includes(option.value);
      continue;
    }
    const value = values[0] ?? (name === 'sort' ? 'new' : name === 'page' ? '1' : '');
    if (control instanceof HTMLSelectElement && ![...control.options].some(option => option.value === value)) continue;
    control.value = value;
  }
  updateCategoryHeading();
}
async function openDetail(id, { updateHistory = true } = {}) {
  detailController?.abort();
  const controller = new AbortController();
  detailController = controller;
  const url = new URL(location.href);
  url.searchParams.set('listing', id);
  if (updateHistory) history.pushState({ listingId: String(id) }, '', `${url.pathname}${url.search}`);
  inlineDetail.hidden = false;
  filters.hidden = true;
  resultNote.hidden = true;
  grid.hidden = true;
  inlineDetail.innerHTML = '<p class="feed-empty" role="status">Loading property details...</p>';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  try {
    const result = await api(publicListingsApiUrl(`/api/listings/${encodeURIComponent(id)}/details`), publicListingsRequestOptions({ signal: controller.signal }));
    if (controller.signal.aborted) return;
    inlineDetail.innerHTML = sharedDetailMarkup(result);
    wireListingDetail(result.listing, { onBack: () => showListingResults({ historyMode: 'replace' }) });
  } catch (error) {
    if (error.name === 'AbortError') return;
    inlineDetail.innerHTML = `<button class="listing-back-button" type="button" data-return-to-results>← All listings</button><p class="feed-empty">${escapeHtml(error.message)}</p>`;
    inlineDetail.querySelector('[data-return-to-results]').onclick = () => showListingResults({ historyMode: 'replace' });
  }
}
function propertyGroupMarkup(result) {
  const group=result.group;
  const units=Array.isArray(result.units)?result.units:[];
  return `<button class="listing-back-button" type="button" data-group-back>← All listings</button>
    <div class="property-group-heading"><p class="eyebrow">${escapeHtml(group.propertyType)} · ${Number(group.unitCount)||units.length} properties</p><h1>${escapeHtml(group.name)}</h1><p>${escapeHtml([group.city,group.region].filter(Boolean).join(', '))}</p><p>${escapeHtml(group.description||'Choose an individual property to view its complete details and booking or purchase options.')}</p><strong>Owned by ${escapeHtml(group.ownerName||'Property owner')}</strong></div>
    <div class="property-group-units">${units.length?units.map(unit=>`<a class="property-group-unit" href="${escapeHtml(listingDetailUrl(unit))}"><img src="${escapeHtml(imageUrl(unit.coverUrl))}" data-image-fallback="/assets/ezgif-frame-018.jpg" alt="${escapeHtml(unit.title)}" loading="lazy"><div><h2>${escapeHtml(unit.title)}</h2><p>${escapeHtml([unit.neighborhood,unit.city].filter(Boolean).join(', '))}</p><strong>${escapeHtml(money(unit))}</strong><p>${Number(unit.bedrooms)||0} bedrooms · ${Number(unit.bathrooms)||0} bathrooms · Up to ${Number(unit.maxGuests)||0} guests</p><span>View details and booking options →</span></div></a>`).join(''):'<p class="feed-empty">No published units are available right now.</p>'}</div>`;
}
async function openPropertyGroup(id, { updateHistory = true } = {}) {
  detailController?.abort();
  const controller=new AbortController();
  detailController=controller;
  const url=new URL(location.href);
  url.searchParams.delete('listing');
  url.searchParams.set('group',String(id));
  if(updateHistory)history.pushState({propertyGroupId:String(id)},'',`${url.pathname}${url.search}`);
  inlineDetail.hidden=false;filters.hidden=true;resultNote.hidden=true;grid.hidden=true;
  inlineDetail.innerHTML='<p class="feed-empty" role="status">Loading property details...</p>';
  window.scrollTo({top:0,behavior:'smooth'});
  try{
    const result=await api(publicListingsApiUrl(`/api/property-groups/${encodeURIComponent(id)}/details`),publicListingsRequestOptions({signal:controller.signal}));
    if(controller.signal.aborted)return;
    inlineDetail.innerHTML=propertyGroupMarkup(result);
    inlineDetail.querySelector('[data-group-back]').onclick=()=>showListingResults({historyMode:'replace'});
  }catch(error){
    if(error.name==='AbortError')return;
    inlineDetail.innerHTML=`<button class="listing-back-button" type="button" data-return-to-results>← All listings</button><p class="feed-empty">${escapeHtml(error.message)}</p>`;
    inlineDetail.querySelector('[data-return-to-results]').onclick=()=>showListingResults({historyMode:'replace'});
  }
}
function wireDetail(listing) {
  document.querySelector('#backToListings').onclick = () => showListingResults({ historyMode: 'push' });
  document.querySelector('#viewAgent').onclick = () => { if (listing.agentId) location.href = `/index.html?view=agent&agent=${encodeURIComponent(listing.agentId)}`; };
  document.querySelector('#requestBooking').onclick = () => {
    location.href = ['stay', 'both'].includes(listing.transactionType)
      ? `/index.html?listing=${encodeURIComponent(listing.id)}&book=1`
      : `/index.html?messageAgent=${encodeURIComponent(listing.agentId || '')}`;
  };
  document.querySelector('#shareListing').onclick = async () => { const url = location.href; if (navigator.share) await navigator.share({ title: listing.title, url }); else { await navigator.clipboard.writeText(url); showToast('Listing link copied'); } };
  document.querySelector('#compareListing').onclick = () => { const items = JSON.parse(localStorage.getItem('staynest.compareListings') || '[]').filter(item => String(item.id) !== String(listing.id)); items.push({ id: listing.id, title: listing.title, city: listing.city, price: listing.nightlyPrice || listing.monthlyPrice || listing.yearlyPrice }); localStorage.setItem('staynest.compareListings', JSON.stringify(items.slice(-3))); showToast('Listing added to comparison'); };
  document.querySelector('#saveListing').onclick = async event => { try { const csrf = await getCsrf(); const saved = event.currentTarget.textContent.trim() === 'Saved'; await api(`/api/listings/${listing.id}/save`, { method: saved ? 'DELETE' : 'POST', headers: { 'X-CSRF-Token': csrf } }); event.currentTarget.textContent = saved ? 'Save' : 'Saved'; showToast(saved ? 'Removed from saved homes' : 'Saved to your homes'); } catch (error) { showToast(error.message); } };
  document.querySelector('#messageAgent').onclick = () => { if (listing.agentId) location.href = `/index.html?messageAgent=${encodeURIComponent(listing.agentId)}`; };
  document.querySelector('#reportListing').onclick = async () => { const reason = window.prompt('Tell Makazi Go why you are reporting this listing:'); if (!reason) return; try { await api('/api/reports', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': await getCsrf() }, body: JSON.stringify({ entityType: 'listing', entityId: listing.id, reason: 'other', details: reason }) }); showToast('Report sent to Makazi Go administrators'); } catch (error) { showToast(error.message); } };
}
filters.addEventListener('submit', event => loadListings(event, { historyMode: 'push' }));
filters.elements.q.addEventListener('input', () => {
  filters.elements.page.value = '1';
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTimer = null;
    void loadListings(null);
  }, 280);
});
filters.querySelectorAll('select').forEach(select => select.addEventListener('change', () => {
  filters.elements.page.value = '1';
  void loadListings(null);
}));
document.querySelector('#listingsPrevious').addEventListener('click', () => {
  filters.elements.page.value = String(Math.max(1, Number(filters.elements.page.value) - 1));
  void loadListings(null, { historyMode: 'push' });
});
document.querySelector('#listingsNext').addEventListener('click', () => {
  filters.elements.page.value = String(Number(filters.elements.page.value) + 1);
  void loadListings(null, { historyMode: 'push' });
});
syncFiltersFromUrl();
window.addEventListener('popstate', () => { syncFiltersFromUrl(); const params=new URLSearchParams(location.search),listingId=params.get('listing'),groupId=params.get('group');if(listingId)location.replace(listingDetailUrl(listingId));else if(groupId)void openPropertyGroup(groupId,{updateHistory:false});else showListingResults(); });
const initialListing = new URLSearchParams(location.search).get('listing');
const initialGroup = new URLSearchParams(location.search).get('group');
if (!dailyPlansRedirecting) {
  if (initialListing) location.replace(listingDetailUrl(initialListing));
  else if (initialGroup) void openPropertyGroup(initialGroup,{updateHistory:false});
  else void loadListings();
}

document.querySelector('#saveListingSearch').addEventListener('click', async event => {
  const message = document.querySelector('#saveListingSearchMessage');
  const button = event.currentTarget;
  const savedFilters = {};
  for (const [key, rawValue] of new FormData(filters)) {
    const value = String(rawValue).trim();
    if (!value || key === 'page' || (key === 'sort' && value === 'new')) continue;
    if (key in savedFilters) {
      savedFilters[key] = Array.isArray(savedFilters[key]) ? [...savedFilters[key], value] : [savedFilters[key], value];
    } else {
      savedFilters[key] = value;
    }
  }
  if (!Object.keys(savedFilters).length) {
    message.textContent = 'Choose at least one search filter before saving.';
    return;
  }

  const nameParts = ['q', 'location', 'district', 'neighborhood', 'propertyType', 'transactionType']
    .map(key => savedFilters[key])
    .filter(value => typeof value === 'string');
  const name = window.prompt('Name this search', nameParts.join(' · ') || 'My property search');
  if (name === null) return;
  if (!name.trim()) {
    message.textContent = 'Enter a name for this search.';
    return;
  }

  button.disabled = true;
  message.textContent = '';
  try {
    const csrf = await api('/api/auth/csrf');
    await api('/api/search-alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf.token },
      body: JSON.stringify({ name: name.trim(), filters: savedFilters, frequency: 'daily' }),
    });
    message.textContent = 'Search saved.';
  } catch (error) {
    message.textContent = error.message === 'Authentication required'
      ? 'Sign in to save this search.'
      : error.message;
  } finally {
    button.disabled = false;
  }
});
