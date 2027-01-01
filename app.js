import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { installLiveFormValidation } from './form-validation.js';
import { installImageFallbacks } from './image-fallback.js';
import { bedroomSummary } from './listing-presentation.js';
import { prepareListingPhoto } from './listing-photo.js';
import { publicListingsApiUrl, publicListingsRequestOptions } from './public-listings-api.js';
import { redirectToDailySubscriptionPlans } from './daily-subscription-prompt.js';
import './makazi-loaders.js';

const appLoader=document.querySelector('#appLoader');
if(appLoader){
  const dismissAppLoader=()=>{appLoader.classList.add('is-hidden');window.setTimeout(()=>appLoader.remove(),260)};
  if(document.readyState==='complete')dismissAppLoader();
  else window.addEventListener('load',dismissAppLoader,{once:true});
  window.setTimeout(dismissAppLoader,6000);
}

installLiveFormValidation();
installImageFallbacks();
const dailyPlansRedirecting = redirectToDailySubscriptionPlans();

const listings=[];
const grid=document.querySelector('#listingGrid'),toast=document.querySelector('#toast'),pageMain=document.querySelector('main'),homeMarkup=pageMain.innerHTML;
let currentListings=[];
const propertyCategoryOptions=[
  {value:'house',label:'Homes',caption:'Room to grow',image:'/assets/makazi-category-home.webp',icon:'<path d="m3 10 9-7 9 7M5.5 9v12h13V9M9 21v-7h6v7"/>'},
  {value:'apartment',label:'Apartments',caption:'City living, made easy',image:'/assets/makazi-category-apartment.webp',icon:'<path d="M6 21V4h12v17M3 21h18M9 8h.01M15 8h.01M9 12h.01M15 12h.01M9 16h.01M15 16h.01"/>'},
  {value:'land',label:'Land',caption:'Build your future',image:'/assets/makazi-category-land.webp',icon:'<path d="M12 21s7-5.5 7-12a7 7 0 1 0-14 0c0 6.5 7 12 7 12Z"/><circle cx="12" cy="9" r="2"/>'},
  {value:'hotel',label:'Hotels',caption:'Welcoming stays',image:'/assets/makazi-category-hotel.webp',icon:'<path d="M4 20V5m0 10h16v5M7 14V9h5v5m2 0v-3a3 3 0 0 1 6 0v3M3 21h18"/>'},
  {value:'commercial',label:'Commercial',caption:'Room to do business',image:'/assets/makazi-category-commercial.webp',icon:'<path d="M4 21V9h16v12M3 9l2-5h14l2 5M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M9 21v-6h6v6"/>'},
  {value:'venue',label:'Venues',caption:'Spaces for celebrations and events',image:'/assets/makazi-category-commercial.webp',icon:'<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-7h6v7M8 9h.01M16 9h.01"/>'}
];
function mountPropertyCategories(){
  const hero=document.querySelector('.hero');
  if(!hero||document.querySelector('.property-category-nav'))return;
  const section=document.createElement('section');
  section.className='property-category-section';
  section.id='showcase';
  section.setAttribute('aria-label','Browse property categories');
  section.innerHTML=`<div class="property-category-inner"><div class="property-category-heading"><div><p class="eyebrow">Find your place</p><h2>Explore by property type</h2></div><button class="property-category-reset" type="button" data-property-category-reset>All properties</button></div><nav class="property-category-nav" aria-label="Property type">${propertyCategoryOptions.map(({value,label,caption,image,icon})=>`<button type="button" class="property-category" data-property-category="${value}" aria-pressed="false"><span class="property-category-photo"><img src="${image}" alt="" loading="lazy"></span><span class="property-category-shade"></span><span class="property-category-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${icon}</svg></span><span class="property-category-copy"><strong>${label}</strong><small>${caption}</small></span></button>`).join('')}</nav></div>`;
  hero.after(section);
  section.querySelectorAll('[data-property-category]').forEach(button=>button.addEventListener('click',()=>{
    location.href=`/listings.html?propertyType=${encodeURIComponent(button.dataset.propertyCategory)}`;
  }));
  section.querySelector('[data-property-category-reset]').addEventListener('click',()=>{
    location.href='/listings.html';
  });
}
mountPropertyCategories();
const homePeopleSection=document.createElement('section');
homePeopleSection.className='section home-professional-section';
homePeopleSection.hidden=true;
homePeopleSection.innerHTML='<div class="section-heading"><div><p class="eyebrow">Local people to know</p><h2>Recommended agents and owners</h2></div></div><p class="home-professional-location" data-home-professional-location></p><div class="home-professional-grid" data-home-professional-grid></div><p class="home-professional-error" data-home-professional-error hidden></p>';
document.querySelector('#explore')?.after(homePeopleSection);
const DEFAULT_AGENT_AVATAR='/assets/default-avatar.svg';
function applyMakaziBrand(){document.title='Makazi Go | Find your place. Make your move.';document.querySelector('meta[name="description"]')?.setAttribute('content','Discover homes, apartments, land, hotels, venues, and commercial property across Tanzania with Makazi Go.');document.querySelector('meta[name="theme-color"]')?.setAttribute('content','#062b22');document.querySelectorAll('.brand').forEach(brand=>{brand.setAttribute('aria-label','Makazi Go home');brand.innerHTML='<span class="brand-mark" aria-hidden="true">⌂</span><span>Makazi <span>Go</span></span>'});document.querySelector('.admin-shortcut')?.remove();const eyebrow=document.querySelector('.hero-copy .eyebrow'),heading=document.querySelector('.hero-copy h1'),lead=document.querySelector('.hero-lead');if(eyebrow)eyebrow.textContent='Find your place in Tanzania';if(heading)heading.innerHTML='Find your place.<br><em>Make your move.</em>';if(lead)lead.textContent='Discover homes, apartments, land, hotels, venues, and commercial spaces in one trusted marketplace';const footer=document.querySelector('footer .footer-brand p');if(footer)footer.textContent='Find your place. Make your move.';document.querySelectorAll('footer h4').forEach(heading=>{if(heading.textContent.trim()==='Makazi Go')heading.textContent='Makazi Go'})}
applyMakaziBrand();
function configureMarketplaceSearch(){
  const propertyType=document.querySelector('#searchType');
  const rentalTerm=document.querySelector('#dateInput');
  if(propertyType){
    propertyType.innerHTML='<option value="">All properties</option><option value="house">Homes</option><option value="apartment">Apartments</option><option value="land">Land</option><option value="hotel">Hotels</option><option value="commercial">Commercial</option><option value="venue">Venues</option>';
    propertyType.setAttribute('aria-label','Property type');
    const label=propertyType.closest('.search-field')?.querySelector('label');
    if(label)label.textContent='Property type';
  }
  if(rentalTerm){
    const select=document.createElement('select');
    select.id='dateInput';select.setAttribute('aria-label','Rental term');
    select.innerHTML='<option value="">Any rental term</option><option value="short_term">Short-term stays</option><option value="long_term">Long-term rentals</option>';
    rentalTerm.replaceWith(select);
    const label=document.querySelector('.search-field.dates label');
    if(label)label.textContent='Rental term';
  }
  const locationInput=document.querySelector('#locationInput');
  if(locationInput)locationInput.placeholder='City, neighbourhood, or property name';
}
configureMarketplaceSearch();
document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]').forEach(link=>{link.href='/assets/makazi-go-icon-192.png';link.type='image/png'});
const cacheBustUrl=value=>{const url=String(value||'');return url&&url.startsWith('/')?`${url}${url.includes('?')?'&':'?'}v=${Date.now()}`:url};
const agentBadge=active=>active?'<span class="agent-badge" role="img" aria-label="Verified agent" title="Verified agent">✓</span>':'';
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeMediaUrl=value=>{const url=String(value||'').trim();return /^(?:https?:\/\/|\/|data:image\/(?:svg\+xml|png|jpeg|webp);)/i.test(url)?(window.cloudinaryAssetUrl?.(url)||url):DEFAULT_AGENT_AVATAR};
const mediaUrl=value=>cacheBustUrl(safeMediaUrl(value));
const avatarMarkup=(value,alt='')=>`<img data-profile-avatar data-avatar-role="tenant" class="tenant-story-avatar" src="${escapeHtml(safeMediaUrl(value))}" alt="${escapeHtml(alt)}">`;
function updateOwnProfileAvatar(value,role){const source=safeMediaUrl(value);const versioned=source.startsWith('data:')?source:`${source}${source.includes('?')?'&':'?'}v=${Date.now()}`;const avatarId=role==='agent'?'agentProfileAvatar':'tenantProfileAvatar';const avatarRole=role==='agent'?'agent':role==='property_owner'?'property_owner':'tenant';document.querySelectorAll(`#${avatarId},.agent-page-avatar,.agent-profile-avatar`).forEach(image=>{delete image.dataset.avatarFallback;image.dataset.avatarRole=avatarRole;image.src=versioned});if(currentUser)currentUser[role==='agent'?'profileImageUrl':'avatarUrl']=value}
function renderAvatarFallback(image){const fallback=document.createElement('span');fallback.className=`${image.className} makazi-avatar-fallback`.trim();fallback.textContent='MG';fallback.setAttribute('role','img');fallback.setAttribute('aria-label',image.alt||'Profile image unavailable');if(image.dataset.avatarRole)fallback.dataset.avatarRole=image.dataset.avatarRole;const style=getComputedStyle(image);for(const property of ['width','height','minWidth','minHeight','borderRadius','flex','margin'])fallback.style[property]=style[property];image.replaceWith(fallback)}
document.addEventListener('error',event=>{const image=event.target;if(!(image instanceof HTMLImageElement)||!(image.matches('[data-profile-avatar],#agentProfileAvatar,#tenantProfileAvatar,.agent-page-avatar,.agent-profile-avatar')||image.closest('.search-result[data-agent-id]')))return;if(image.dataset.avatarFallback||new URL(image.src,location.href).pathname===DEFAULT_AGENT_AVATAR){renderAvatarFallback(image);return}image.dataset.avatarFallback='true';image.src=DEFAULT_AGENT_AVATAR;queueMicrotask(()=>image.style.removeProperty('display'))},true);
const agentAvatar=(src,_active,alt='')=>`<img data-profile-avatar data-avatar-role="agent" class="search-result-avatar agent-story-avatar" src="${escapeHtml(safeMediaUrl(src))}" alt="${escapeHtml(alt)}" loading="lazy">`;
async function recordPostView(id,node){if(!node||node.dataset.viewed==='true')return;const counter=node.querySelector('[data-post-views],[data-views]');try{const result=await apiJson(`/api/listings/${encodeURIComponent(id)}/view`,{method:'POST',cache:'no-store'});node.dataset.viewed='true';if(counter&&result.views!==undefined)counter.textContent=`${result.views} views`}catch(error){delete node.dataset.viewed;console.warn('Makazi Go view tracking failed',error.message)}}
async function togglePostLike(id,node){if(!requireAccount('like posts'))return;try{const liked=node.dataset.liked==='true',csrf=(await apiJson('/api/auth/csrf')).token,result=await apiJson(`/api/listings/${id}/like`,{method:liked?'DELETE':'POST',headers:{'X-CSRF-Token':csrf}});node.dataset.liked=String(result.liked);node.classList.toggle('liked',result.liked);const counter=node.querySelector('[data-post-likes]');if(counter)counter.textContent=`${result.likes} likes`}catch(error){showToast(error.message)}}
function setupPostEngagement(root){root.querySelectorAll('[data-post-id]').forEach(post=>{recordPostView(post.dataset.postId,post);post.addEventListener('pointerenter',()=>recordPostView(post.dataset.postId,post),{once:true});post.addEventListener('click',()=>recordPostView(post.dataset.postId,post),{once:true});post.querySelector('[data-post-like]')?.addEventListener('click',event=>{event.stopPropagation();togglePostLike(post.dataset.postId,post)})})}
function updateAgentFollowUI(result){const buttons=document.querySelectorAll('#followAgentAction');buttons.forEach(button=>{button.textContent=result.following?'Unfollow':'Follow agent';button.setAttribute('aria-pressed',String(result.following));button.disabled=false});document.querySelectorAll('#followersStat strong,.agent-profile-stats span:nth-child(2) strong').forEach(stat=>{if(result.followers!==undefined)stat.textContent=String(result.followers)})}
let currentUser=null,currentListingDetailId=null;
function requireAccount(){if(currentUser)return true;if(modal?.classList.contains('open')&&Number.isSafeInteger(Number(currentListingDetailId))&&Number(currentListingDetailId)>0)sessionStorage.setItem('makazigo.pendingListingReturn',String(currentListingDetailId));showMemberGate();return false}
function showMemberGate(){openModal('<p class="eyebrow">Members only</p><h2>Sign in to request a booking</h2><p>Create a free Makazi Go account or sign in to access profiles, bookings, messaging, saved homes, and personalized features.</p><div class="auth-prompt-actions"><button class="primary" id="promptSignup">Create an account <span>→</span></button><button class="outline-btn" id="promptLogin">Already have an account? Sign in</button></div>');content.querySelector('#promptSignup').onclick=()=>auth('signup');content.querySelector('#promptLogin').onclick=()=>auth('login');}
const openTenantDeleteAccount=()=>openAccountDeletionRequest();
const savedIds=new Set(JSON.parse(localStorage.getItem('staynest_saved')||'[]'));
const bookings=JSON.parse(localStorage.getItem('staynest_bookings')||'[]');
function updatePersonalGreeting(user){const greeting=document.querySelector('#personalGreeting'),detail=document.querySelector('#personalGreetingDetail');if(!greeting||!detail)return;const hour=new Date().getHours(),timeGreeting=hour<5?'Good night':hour<12?'Good morning':hour<18?'Good afternoon':'Good evening';if(user?.firstName){greeting.textContent=`${timeGreeting}, ${user.firstName}`;detail.textContent='Your Makazi Go recommendations are ready';}else{greeting.textContent=`${timeGreeting}`;detail.textContent='Discover homes made for real life';}}
function getWebSecurityDeviceId(){const key='makazigo.security_device_id.v1';try{let value=localStorage.getItem(key);if(!/^[A-Za-z0-9._-]{16,128}$/.test(value||'')){value=typeof crypto?.randomUUID==='function'?crypto.randomUUID().replaceAll('-',''):`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;localStorage.setItem(key,value)}return value}catch{return''}}
const clientErrorReportedAt=new Map();
function reportWebClientError(kind){const now=Date.now();if(now-(clientErrorReportedAt.get(kind)||0)<60000)return;clientErrorReportedAt.set(kind,now);void fetch('/api/telemetry/client-error',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({platform:'web',kind}),keepalive:true}).then(response=>{if(!response.ok)console.warn('Makazi Go client error report was rejected.')}).catch(()=>console.warn('Makazi Go client error report could not be sent.'))}
window.addEventListener('error',()=>reportWebClientError('unhandled_error'));
window.addEventListener('unhandledrejection',()=>reportWebClientError('unhandled_rejection'));
async function apiJson(url,options={},retryInvalidCsrf=true){
  const headers=new Headers(options.headers||{});
  if(marketplaceGuestMode&&new URL(url,location.href).origin===location.origin)headers.set('X-StayNest-Guest','1');
  let response;
  try{response=await fetch(url,{credentials:'same-origin',cache:'no-store',...options,headers})}
  catch(error){if(error.name==='AbortError')throw error;throw new Error('Makazi Go is temporarily unavailable. Please make sure the app is running and try again.')}
  const text=await response.text();
  let data={};
  try{data=text?JSON.parse(text):{}}
  catch{throw new Error(response.status===404?'The requested Makazi Go service could not be found. Refresh the page and try again.':response.status===429?'Too many attempts. Please wait a few minutes and try again.':response.ok?'The server returned an invalid response.':`Makazi Go could not complete the request (HTTP ${response.status}).`)}
  if(!response.ok&&response.status===403&&data.error==='Invalid CSRF token'&&retryInvalidCsrf&&headers.has('X-CSRF-Token')){
    try{
      const csrfResponse=await fetch('/api/auth/csrf',{credentials:'same-origin',cache:'no-store'});
      const csrfData=await csrfResponse.json();
      if(csrfResponse.ok&&csrfData.token){headers.set('X-CSRF-Token',csrfData.token);return apiJson(url,{...options,headers},false)}
    }catch{}
  }
  if(!response.ok){
    if(response.status===429)throw new Error('Too many attempts. Please wait a few minutes and try again.');
    const message=data.error||`Makazi Go could not complete the request (HTTP ${response.status}).`;
    const requestError=new Error(data.requestId?`${message} Reference: ${data.requestId}`:message);
    if(data.code==='PLAN_LIMIT_REACHED'){
      Object.assign(requestError,{code:data.code,limit:data.limit,currentUsage:data.currentUsage,limitValue:data.limitValue,suggestedUpgradePlan:data.suggestedUpgradePlan});
      window.dispatchEvent(new CustomEvent('makazi:plan-limit',{detail:data}));
    }
    throw requestError;
  }
  return data;
}
window.addEventListener('makazi:plan-limit',event=>{
  const detail=event.detail||{},existing=document.querySelector('[data-plan-limit-alert]');
  existing?.remove();
  const audience=currentUser?.roles?.includes('property_owner')?'owners':'agents';
  const alert=document.createElement('aside');
  alert.dataset.planLimitAlert='true';
  alert.setAttribute('role','alert');
  Object.assign(alert.style,{position:'fixed',zIndex:'10000',right:'18px',bottom:'18px',maxWidth:'min(440px,calc(100vw - 36px))',padding:'18px',border:'1px solid #d6e5dc',borderRadius:'16px',background:'#fff',boxShadow:'0 16px 48px rgba(13,42,29,.22)',color:'#173a2d'});
  const title=document.createElement('strong');
  title.textContent='Plan limit reached';
  const description=document.createElement('p');
  const usage=Number.isFinite(detail.currentUsage)&&Number.isFinite(detail.limitValue)?` (${detail.currentUsage} of ${detail.limitValue})`:'';
  description.textContent=`${String(detail.limit||'This feature').replaceAll('_',' ')} limit reached${usage}. ${detail.suggestedUpgradePlan?.name?`Upgrade to ${detail.suggestedUpgradePlan.name}.`:'Compare plans to unlock more.'}`;
  const link=document.createElement('a');
  link.href=`/subscription-plans.html?audience=${audience}`;
  link.textContent='Compare plans';
  link.className='primary';
  link.style.marginRight='10px';
  const close=document.createElement('button');
  close.type='button';
  close.textContent='Dismiss';
  close.className='outline-btn';
  close.addEventListener('click',()=>alert.remove());
  alert.append(title,description,link,close);
  document.body.append(alert);
});
function render(filter='all'){const data=filter==='popular'?currentListings.filter(x=>Number(x.rating||0)>0||Number(x.reviewCount||0)>0):filter==='new'?currentListings.slice().sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))):filter==='short'?currentListings.filter(x=>x.rentalMode==='short_term'||x.rentalMode==='both'):filter==='long'?currentListings.filter(x=>x.rentalMode==='long_term'||x.rentalMode==='both'):filter==='venues'?currentListings.filter(x=>x.propertyType==='venue'||x.structureType==='venue'):currentListings;if(!grid)return;if(!data.length){grid.innerHTML='<div class="feed-empty">No published homes match these filters yet. Try another location or clear the filters.</div>';return}grid.innerHTML=data.map(x=>{const price=x.nightlyPrice?`${x.currency} ${Number(x.nightlyPrice).toLocaleString()} / night`:x.monthlyPrice?`${x.currency} ${Number(x.monthlyPrice).toLocaleString()} / month`:`${x.currency} ${Number(x.yearlyPrice||0).toLocaleString()} / year`;const image=safeMediaUrl(x.coverUrl||'/assets/ezgif-frame-018.jpg');const rating=Number(x.rating||0);return `<article class="listing-card reveal-on-scroll is-visible" data-listing-id="${escapeHtml(x.id)}"><div class="listing-photo"><img class="listing-card-image" src="${escapeHtml(image)}" alt="${escapeHtml(x.title)}" loading="lazy" data-image-fallback="/assets/ezgif-frame-018.jpg"><button class="heart ${x.saved?'saved':''}" data-id="${escapeHtml(x.id)}" aria-label="${x.saved?'Remove':'Save'} ${escapeHtml(x.title)}" aria-pressed="${Boolean(x.saved)}">${x.saved?'♥':'♡'}</button>${x.propertyType?`<span class="rating">${escapeHtml(x.propertyType)}</span>`:''}</div><div class="listing-info"><h3>${escapeHtml(x.title)}</h3><div class="listing-meta">${escapeHtml([x.neighborhood,x.city].filter(Boolean).join(', '))} · ${escapeHtml(x.propertyType||'Home')} · ${bedroomSummary(x)}</div><div class="listing-price"><strong>${escapeHtml(price)}</strong> <span class="listing-meta">${rating?` · ★ ${rating.toFixed(1)} (${x.reviewCount||0})`: ' · New listing'}</span></div></div></article>`}).join('');grid.querySelectorAll('.heart').forEach(btn=>btn.addEventListener('click',async event=>{event.stopPropagation();if(!requireAccount('save homes'))return;const saved=btn.classList.contains('saved');btn.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson(`/api/listings/${encodeURIComponent(btn.dataset.id)}/save`,{method:saved?'DELETE':'POST',headers:{'X-CSRF-Token':csrf}});btn.classList.toggle('saved',!saved);btn.textContent=saved?'♡':'♥';btn.setAttribute('aria-pressed',String(!saved));btn.setAttribute('aria-label',`${saved?'Save':'Remove'} ${btn.getAttribute('aria-label').replace(/^(Save|Remove) /,'')}`);showToast(saved?'Removed from your wishlist':'Saved to your wishlist')}catch(error){showToast(error.message,'error')}finally{btn.disabled=false}}));grid.querySelectorAll('.listing-card').forEach(card=>card.addEventListener('click',e=>{if(e.target.closest('.heart'))return;void openListingDetails({id:card.dataset.listingId})}))}
async function loadRecommendedProfessionals(){
  const cards=homePeopleSection.querySelector('[data-home-professional-grid]');
  const locationLabel=homePeopleSection.querySelector('[data-home-professional-location]');
  const errorLabel=homePeopleSection.querySelector('[data-home-professional-error]');
  if(!cards||!locationLabel||!errorLabel)return;
  try{
    const result=await apiJson('/api/recommendations/professionals');
    const professionals=Array.isArray(result.professionals)?result.professionals:[];
    if(!professionals.length){homePeopleSection.hidden=true;return}
    homePeopleSection.hidden=false;
    locationLabel.textContent=result.location?`Selected for ${result.location} using verified reviews, active listings, guest bookings, and local interest.`:'Ranked using verified reviews, active listings, guest bookings, and local search interest.';
    cards.innerHTML=professionals.map(person=>{
      const owner=person.role==='property_owner',name=`${person.firstName||''} ${person.lastName||''}`.trim()||'Makazi Go professional';
      const rating=Number(person.rating||0),reviews=Number(person.reviewCount||0);
      return `<button type="button" class="home-professional-card" data-home-professional-id="${escapeHtml(person.id)}"><img class="home-professional-avatar agent-story-avatar ${owner?'owner-story-avatar':''}" data-avatar-role="${owner?'property_owner':'agent'}" src="${escapeHtml(safeMediaUrl(person.profileImageUrl||DEFAULT_AGENT_AVATAR))}" alt="${escapeHtml(name)} profile photo" loading="lazy"><span class="home-professional-copy"><strong>${escapeHtml(name)}</strong><small>${owner?'Property owner':'Agent'}${person.identityVerified?' · Identity verified':''}</small><small>${escapeHtml(person.city||'Tanzania')} · ${Number(person.listingCount||0)} active listings</small><small>${rating?`★ ${rating.toFixed(1)} · ${reviews} verified reviews`:'Building a review history'}</small><small class="home-professional-reason">${escapeHtml(person.recommendationReason||'Recommended for you')}</small></span></button>`;
    }).join('');
    cards.querySelectorAll('[data-home-professional-id]').forEach(button=>button.addEventListener('click',()=>openAgentProfile(button.dataset.homeProfessionalId,false)));
    errorLabel.hidden=true;
  }catch(error){
    homePeopleSection.hidden=false;
    cards.replaceChildren();
    errorLabel.hidden=false;
    errorLabel.textContent='Local professional recommendations are temporarily unavailable.';
    console.warn('Local professional recommendations could not be loaded:',error);
  }
}
const initialHomeSearchParams=new URLSearchParams(location.search);
const initialHomeFilters={sort:'recommended'};
for(const name of ['q','location','propertyType','rentalMode']){
  const value=initialHomeSearchParams.get(name);
  if(value)initialHomeFilters[name]=value;
}
const initialHomePropertyType=document.querySelector('#searchType');
if(initialHomeFilters.propertyType&&initialHomePropertyType)initialHomePropertyType.value=initialHomeFilters.propertyType;
if(initialHomeFilters.q||initialHomeFilters.location)document.querySelector('#locationInput').value=initialHomeFilters.q||initialHomeFilters.location;
if(initialHomeFilters.rentalMode)document.querySelector('#dateInput').value=initialHomeFilters.rentalMode;
let homeListingController;
let homeListingRequestActive=false;
let activeHomeFilters=initialHomeFilters;
async function loadListings(filters=initialHomeFilters,{silent=false}={}){
  if(!grid)return;
  activeHomeFilters=filters;
  homeListingController?.abort();
  const controller=new AbortController();
  homeListingController=controller;
  homeListingRequestActive=true;
  if(!silent)grid.innerHTML='<div class="feed-empty">Finding published homes…</div>';
  try{
    const params=new URLSearchParams(filters);
    const result=await apiJson(publicListingsApiUrl(`/api/listings/discover?${params}`),publicListingsRequestOptions({signal:controller.signal}));
    if(controller.signal.aborted)return;
    const live=Array.isArray(result.listings)?result.listings:[];
    const hasFilters=Object.entries(filters).some(([key,value])=>!['sort','page','limit'].includes(key)&&Boolean(value));
    const updatedListings=hasFilters?live:(live.length?live:listings).slice(0,8);
    const changed=JSON.stringify(updatedListings)!==JSON.stringify(currentListings);
    currentListings=updatedListings;
    if(silent&&!changed)return;
    render(document.querySelector('.chip.active')?.dataset.filter||'all');
  }catch(error){
    if(controller.signal.aborted||error.name==='AbortError')return;
    if(silent){console.warn('Live home listing updates could not be loaded:',error);return}
    currentListings=listings;
    render(document.querySelector('.chip.active')?.dataset.filter||'all');
  }finally{
    if(homeListingController===controller)homeListingRequestActive=false;
  }
}
function decorateRecommendationCards(){
  if(!grid)return;
  const canDismiss=['recommended','spotlight'].includes(activeHomeFilters.sort);
  grid.querySelectorAll('.listing-card[data-listing-id]').forEach(card=>{
    const listing=currentListings.find(item=>String(item.id)===card.dataset.listingId);
    if(!listing)return;
    if(listing.isFeatured&&!card.querySelector('.listing-sponsored-label')){
      const sponsored=document.createElement('span');
      sponsored.className='listing-sponsored-label';
      sponsored.textContent='Sponsored';
      card.querySelector('.listing-photo')?.append(sponsored);
    }
    if(listing.recommendationReason&&!card.querySelector('.listing-recommendation-reason')){
      const label=document.createElement('small');
      label.className='listing-recommendation-reason';
      label.textContent=listing.recommendationReason;
      card.querySelector('.listing-info')?.prepend(label);
    }
    if(!canDismiss)card.querySelector('.listing-not-interested')?.remove();
    if(currentUser&&canDismiss&&!card.querySelector('.listing-not-interested')){
      const button=document.createElement('button');
      button.type='button';
      button.className='listing-not-interested';
      button.textContent='Not for me';
      button.setAttribute('aria-label',`Hide ${listing.title} from recommendations`);
      button.addEventListener('click',async event=>{
        event.stopPropagation();
        if(button.disabled)return;
        button.disabled=true;
        try{
          const csrf=(await apiJson('/api/auth/csrf')).token;
          await apiJson('/api/recommendations/feedback',{
            method:'POST',
            headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
            body:JSON.stringify({listingId:listing.id,feedback:'not_interested'})
          });
          currentListings=currentListings.filter(item=>item.id!==listing.id);
          card.remove();
          showToast('We’ll show you fewer homes like this.');
        }catch(error){
          button.disabled=false;
          showToast(`Recommendation feedback could not be saved: ${error.message}`,'error');
        }
      });
      card.querySelector('.listing-info')?.append(button);
    }
  });
}

if(grid){
  const spotlightChip=document.querySelector('.chip[data-filter="popular"]');
  if(spotlightChip)spotlightChip.textContent='Spotlight';
  const homeHeading=document.querySelector('#explore .section-heading h2');
  if(homeHeading)homeHeading.textContent='Homes picked for you';
  grid.closest('.section')?.querySelector('.section-heading .eyebrow')?.replaceChildren('Curated from your area and interests');
  const recommendationCardObserver=new MutationObserver(decorateRecommendationCards);
  recommendationCardObserver.observe(grid,{childList:true});
  grid.closest('.section')?.addEventListener('click',event=>{
    const chip=event.target.closest('.chip');
    if(!chip)return;
    const filter=chip.dataset.filter;
    const sort=filter==='popular'?'spotlight':filter==='new'?'new':'recommended';
    const nextFilters={...activeHomeFilters,sort};
    setTimeout(()=>{
      void loadListings(nextFilters,{silent:true}).then(()=>render(filter==='popular'?'all':filter));
    },0);
  });
}
if(grid){
  setInterval(()=>{if(!document.hidden&&!homeListingRequestActive)void loadListings(activeHomeFilters,{silent:true})},30_000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!homeListingRequestActive)void loadListings(activeHomeFilters,{silent:true})});
}
let toastTimer;
function showToast(message,type='success'){
  if(!toast)return;
  const text=String(message||'');
  const isError=type==='error'||/invalid|unable|error|failed|could not|not available|expired|unavailable/i.test(text);
  const icon=toast.querySelector('.toast-icon'),messageNode=toast.querySelector('.toast-message'),progress=toast.querySelector('.toast-progress');
  if(messageNode)messageNode.textContent=text;else toast.textContent=text;
  if(icon)icon.textContent=isError?'!':'✓';
  toast.classList.toggle('error',isError);
  toast.hidden=false;
  toast.classList.remove('show');
  void toast.offsetWidth;
  toast.classList.add('show');
  if(progress){progress.style.animation='none';void progress.offsetWidth;progress.style.animation='toast-countdown 4.2s linear forwards'}
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{toast.classList.remove('show');setTimeout(()=>{if(!toast.classList.contains('show'))toast.hidden=true},320)},4200);
}
function dismissNotificationPrompt(){
  const prompt=document.querySelector('#notificationPrompt');
  if(prompt)prompt.hidden=true;
}
function showNotificationPrompt(notification,count=1){
  let prompt=document.querySelector('#notificationPrompt');
  if(!prompt){
    prompt=document.createElement('section');
    prompt.id='notificationPrompt';
    prompt.className='notification-prompt';
    prompt.setAttribute('role','status');
    prompt.setAttribute('aria-live','polite');
    document.body.append(prompt);
  }
  prompt.innerHTML=`<div class="notification-prompt-head"><span class="notification-prompt-mark" aria-hidden="true">⌂</span><span class="notification-prompt-label">Makazi Go update</span><button class="notification-prompt-close" type="button" aria-label="Dismiss notification preview">×</button></div><strong class="notification-prompt-title">${escapeHtml(notification.title||'New update')}</strong>${notification.body?`<p class="notification-prompt-body">${escapeHtml(notification.body)}</p>`:''}<div class="notification-prompt-footer"><span>${count>1?`${count} new updates`:'Important account activity'}</span><button class="notification-prompt-action" type="button">View notifications</button></div>`;
  prompt.hidden=false;
  prompt.querySelector('.notification-prompt-close').onclick=dismissNotificationPrompt;
  prompt.querySelector('.notification-prompt-action').onclick=()=>{dismissNotificationPrompt();void openNotifications()};
}
document.querySelector('#toast .toast-close')?.addEventListener('click',()=>{clearTimeout(toastTimer);toast.classList.remove('show');setTimeout(()=>{toast.hidden=true},320)});
if(new URLSearchParams(location.search).get('feature')==='makazi-go-ai')showToast('Makazi Go AI recommendations are not available yet. Use marketplace search to browse available properties.','info');
const modal=document.querySelector('#modal'),content=document.querySelector('#modalContent'),modalContentParent=content.parentElement;
const hasKnownAccountSession = Boolean(sessionStorage.getItem('stayNest.tabUser'));
const sharedListingLink = new URLSearchParams(location.search).has('listing')
  && new URLSearchParams(location.search).get('book') !== '1';
let marketplaceGuestMode = ['/','/index.html'].includes(location.pathname)
  && !new URLSearchParams(location.search).has('auth')
  && !['view','agent','discover'].some(key => new URLSearchParams(location.search).has(key))
  && (sharedListingLink || !hasKnownAccountSession);
const nativeInnerHTML=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
const safeMarkup=value=>{
  const template=document.createElement('template');
  template.innerHTML=String(value??'');
  template.content.querySelectorAll('script,iframe,object,embed,link,style').forEach(node=>node.remove());
  template.content.querySelectorAll('*').forEach(node=>{
    [...node.attributes].forEach(attribute=>{
      const name=attribute.name.toLowerCase(), value=attribute.value.trim();
      if(name.startsWith('on')||name==='style'||(['src','href','action','formaction','xlink:href'].includes(name)&&/^(?:javascript:|vbscript:|data:(?!image\/(?:svg\+xml|png|jpeg|webp);))/i.test(value))) node.removeAttribute(attribute.name);
    });
  });
  return template.innerHTML;
};
const setSafeMarkup=(element,markup)=>nativeInnerHTML.set.call(element,safeMarkup(markup));
if(pageMain&&nativeInnerHTML)Object.defineProperty(pageMain,'innerHTML',{configurable:true,get:()=>nativeInnerHTML.get.call(pageMain),set:value=>setSafeMarkup(pageMain,value)});
function stopLiveDialogRefresh(){clearInterval(window.stayNestDialogRefreshTimer);window.stayNestDialogRefreshTimer=null;window.stayNestOpenConversationId=null}
const ownerWorkspaceScreen=document.createElement('main');
ownerWorkspaceScreen.id='ownerWorkspaceScreen';
ownerWorkspaceScreen.className='owner-workspace-screen';
ownerWorkspaceScreen.hidden=true;
document.body.append(ownerWorkspaceScreen);
function hideOwnerWorkspaceScreen(){
  if(ownerWorkspaceScreen.contains(content))modalContentParent.append(content);
  ownerWorkspaceScreen.hidden=true;
  document.body.classList.remove('owner-workspace-page-open');
}
function closeModal(){stopLiveDialogRefresh();hideOwnerWorkspaceScreen();modal.classList.remove('open','owner-management-page');modal.querySelector('.modal')?.classList.remove('professional-workspace-modal','owner-management-screen');document.body.classList.remove('modal-open');currentListingDetailId=null}
const identityRegistrationFields=`<fieldset class="identity-registration-fields" data-identity-fields hidden disabled><legend>Identity verification (required for owners and agents)</legend><p class="search-note">Submit the front and back of your NIDA or passport and a selfie holding the same document. Files are submitted securely for admin review.</p><div class="form-grid"><label>ID type<select name="documentType" data-identity-required><option value="national_id">Tanzanian NIDA</option><option value="passport">Passport</option></select></label><label>ID number<input name="idNumber" maxlength="40" data-identity-required></label><label>Full name as shown on ID<input name="fullName" maxlength="160" data-identity-required></label><label>Date of birth<input name="dateOfBirth" type="date" data-identity-required></label><label><span data-front-document-label>Front of NIDA (photo or PDF)</span><input name="document" type="file" accept="image/jpeg,image/png,application/pdf"></label><label><span data-back-document-label>Back of NIDA (photo or PDF)</span><input name="backDocument" type="file" accept="image/jpeg,image/png,application/pdf"></label><label>Capture front with camera<input name="documentCamera" type="file" accept="image/jpeg,image/png" capture="environment"></label><label>Capture back with camera<input name="backDocumentCamera" type="file" accept="image/jpeg,image/png" capture="environment"></label><label><span data-selfie-label>Selfie holding the NIDA</span><input name="selfie" type="file" accept="image/jpeg,image/png"></label><label>Take selfie with camera<input name="selfieCamera" type="file" accept="image/jpeg,image/png" capture="user"></label><label class="check-row form-wide"><input name="consent" type="checkbox" value="true" data-identity-required> I consent to secure identity processing and admin review.</label></div></fieldset>`;
function setupIdentityRegistrationFields(form){
  const fieldset=form.querySelector('[data-identity-fields]');
  if(!fieldset)return;
  const documentType=form.elements.documentType;
  const updateDocumentLabels=()=>{
    const isPassport=documentType.value==='passport';
    fieldset.querySelector('[data-front-document-label]').textContent=`Front of ${isPassport?'passport':'NIDA'} (photo or PDF)`;
    fieldset.querySelector('[data-back-document-label]').textContent=`Back of ${isPassport?'passport':'NIDA'} (photo or PDF)`;
    fieldset.querySelector('[data-selfie-label]').textContent=`Selfie holding the ${isPassport?'passport':'NIDA'}`;
    form.elements.idNumber.maxLength=isPassport?40:20;
    form.elements.idNumber.inputMode=isPassport?'text':'numeric';
  };
  const update=()=>{
    const required=['agent','property_owner'].includes(form.elements.role?.value);
    fieldset.hidden=!required;
    fieldset.disabled=!required;
    fieldset.querySelectorAll('[data-identity-required]').forEach(field=>{field.required=required});
    fieldset.querySelector('[name="backDocument"]').required=required;
  };
  documentType?.addEventListener('change',()=>{
    ['document','backDocument','selfie','documentCamera','backDocumentCamera','selfieCamera'].forEach(name=>{form.elements.namedItem(name).value=''});
    form.elements.idNumber.value='';
    updateDocumentLabels();
    update();
  });
  form.querySelectorAll('[name="role"]').forEach(role=>role.addEventListener('change',update));
  updateDocumentLabels();
  update();
}
function validateIdentityRegistration(form){
  if(!['agent','property_owner'].includes(form.elements.role?.value))return {submission:new FormData(form)};
  const documentType=form.elements.documentType.value;
  const idNumber=form.elements.idNumber.value.trim();
  const dateOfBirth=form.elements.dateOfBirth.value;
  if(documentType==='national_id'){
    if(!/^\d{20}$/.test(idNumber))return {error:'NIDA number must be 20 digits: YYYYMMDD followed by 12 digits.'};
    const datePrefix=`${idNumber.slice(0,4)}-${idNumber.slice(4,6)}-${idNumber.slice(6,8)}`;
    if(datePrefix!==dateOfBirth)return {error:'The date in the NIDA number must match the date of birth.'};
  }
  const fields=['document','backDocument','selfie'];
  const files={};
  for(const name of fields){
    const upload=form.elements.namedItem(name);
    const camera=form.elements.namedItem(`${name}Camera`);
    const file=upload.files?.[0]||camera.files?.[0];
    if(!file)return {error:`Add the ${name==='document'?'front':name==='backDocument'?'back':'selfie'} image or capture it with your camera.`};
    if(file.size>8*1024*1024)return {error:'Each identity photo or document must be 8 MB or smaller.'};
    const allowed=name==='selfie'?['image/jpeg','image/png']:['image/jpeg','image/png','application/pdf'];
    if(!allowed.includes(file.type))return {error:'Identity documents must be JPG, PNG, or PDF. Selfies must be JPG or PNG.'};
    files[name]=file;
  }
  const submission=new FormData(form);
  fields.forEach(name=>{
    submission.delete(`${name}Camera`);
    submission.set(name,files[name],files[name].name);
  });
  submission.set('idNumber',idNumber);
  return {submission};
}
function openModal(html){
  stopLiveDialogRefresh();
  hideOwnerWorkspaceScreen();
  modal.classList.remove('owner-management-page');
  modal.querySelector('.modal')?.classList.remove('professional-workspace-modal');
  modal.querySelector('.modal')?.classList.remove('owner-management-screen');
  setSafeMarkup(content,html);
  modal.classList.add('open');
  document.body.classList.add('modal-open');
  const registrationForm=content.querySelector('form[data-auth="register"]');
  const googleSetupForm=content.querySelector('#googleSetupForm');
  if(registrationForm){
    registrationForm.elements.lastName?.closest('label')?.insertAdjacentHTML('afterend',identityRegistrationFields);
    setupIdentityRegistrationFields(registrationForm);
  }else if(googleSetupForm){
    googleSetupForm.elements.role?.closest('label')?.insertAdjacentHTML('afterend',identityRegistrationFields);
    setupIdentityRegistrationFields(googleSetupForm);
  }
  const form=content.querySelector('form');
  if(form?.dataset.auth==='login'){
    const identifier=form.elements.email;
    if(identifier){identifier.type='text';identifier.autocomplete='username';identifier.placeholder='you@example.com or username';if(identifier.previousElementSibling?.tagName==='LABEL')identifier.previousElementSibling.textContent='Email or username'}
    const divider=form.previousElementSibling?.classList.contains('auth-divider')?form.previousElementSibling.querySelector('span'):null;
    if(divider)divider.textContent='or use your email or username';
    const recovery=document.createElement('button');
    recovery.type='button';
    recovery.className='auth-recovery';
    recovery.textContent='Forgot password?';
    recovery.addEventListener('click',()=>openPasswordReset());
    form.after(recovery);
  }
  if(content.querySelector('.message-list,.conversation-list,.live-notification-list'))startLiveDialogRefresh();
}
function openOwnerPage(html,onBack,backLabel='owner workspace'){
  stopLiveDialogRefresh();
  modal.classList.remove('open','owner-management-page');
  modal.querySelector('.modal')?.classList.remove('professional-workspace-modal','owner-management-screen');
  document.body.classList.remove('modal-open');
  ownerWorkspaceScreen.hidden=false;
  ownerWorkspaceScreen.append(content);
  setSafeMarkup(content,`<div class="owner-management-content"><button type="button" class="outline-btn owner-page-back" data-owner-page-back>← Back to ${escapeHtml(backLabel)}</button>${html}</div>`);
  document.body.classList.add('owner-workspace-page-open');
  content.querySelector('[data-owner-page-back]')?.addEventListener('click',()=>onBack());
}
function accountAvatarRole(roles=[],activeRole=''){
  return roles.includes(activeRole)?activeRole:['administrator','property_owner','agent','agency','developer','tenant'].find(role=>roles.includes(role))||'client';
}
function setAccountAvatarRole(roles,agentButton,agentAvatar,tenantButton,tenantAvatar,activeRole=''){
  const defaultRole=accountAvatarRole(roles,activeRole);
  const professionalRole=['property_owner','agent','agency','developer'].includes(activeRole)&&roles.includes(activeRole)
    ?activeRole
    :['property_owner','agent','agency','developer'].find(role=>roles.includes(role))||defaultRole;
  for(const element of [agentButton,agentAvatar])if(element)element.dataset.avatarRole=professionalRole;
  const tenantRole=roles.includes('tenant')?'tenant':defaultRole;
  for(const element of [tenantButton,tenantAvatar])if(element)element.dataset.avatarRole=tenantRole;
}
function liveMessageMarkup(message){
  const isMine=Number(message.senderId)===Number(currentUser?.id);
  return `<div class="conversation-message ${isMine?'mine':''}"><p>${escapeHtml(message.body)}</p><small>${escapeHtml(new Date(message.createdAt).toLocaleString())}</small></div>`;
}
function liveNotificationMarkup(notification){
  const data=(()=>{try{return typeof notification.data==='string'?JSON.parse(notification.data):(notification.data||{})}catch{return {}}})();
  const type=String(notification.type||'');
  const category=type.startsWith('booking_')||type==='booking_request'||type==='response_time_nudge'?'Booking update':type==='plan_limit_reached'||type.startsWith('subscription_')?'Plan update':type==='listing_review_received'?'Review update':type.startsWith('verification_')||type.startsWith('agent_')||type==='role_changed'?'Account update':type.startsWith('owner_')||type.startsWith('business_')||type.startsWith('organization_')||type.startsWith('subagent_')||type==='team_access_updated'?'Organization update':'Important update';
  const bookingId=Number(data.bookingId)||0,listingId=Number(data.listingId)||0;
  const action=type.startsWith('booking_')||type==='booking_request'
    ?`<button class="outline-btn notification-action" data-booking-id="${bookingId}">View booking</button>`
    :(['listing_review_received','listing_agent_revoked','listing_agent_invitation_accepted','listing_agent_invitation_declined'].includes(type)||(type==='listing_agent_invitation'&&!Number(data.invitationId)))&&listingId?`<button class="outline-btn notification-action" data-listing-id="${listingId}">View property</button>`
      :type==='organization_agent_invitation'&&Number(data.organizationInvitationId)?`<div class="booking-actions"><button class="primary" data-organization-invitation="${Number(data.organizationInvitationId)}" data-decision="accepted">Accept invitation</button><button class="outline-btn" data-organization-invitation="${Number(data.organizationInvitationId)}" data-decision="declined">Decline</button></div>`
      :type==='listing_agent_invitation'&&Number(data.invitationId)?`<div class="booking-actions"><button class="primary" data-listing-invitation="${Number(data.invitationId)}" data-decision="accepted">Accept invitation</button><button class="outline-btn" data-listing-invitation="${Number(data.invitationId)}" data-decision="declined">Decline</button></div>`
        :type==='organization_access_request'&&currentUser?.roles?.includes('property_owner')&&Number(data.organizationId||data.businessId)?`<button class="outline-btn notification-action" data-owner-organization-agents="${Number(data.organizationId||data.businessId)}">Review access request</button>`
        :currentUser?.roles?.includes('agent')&&(type.startsWith('organization_agent_')||type.startsWith('organization_access_request'))?`<button class="outline-btn notification-action" data-agent-organization-access>Open organization access</button>`
        :type==='listing_agent_access_request'&&currentUser?.roles?.includes('property_owner')?`<button class="outline-btn notification-action" data-owner-workspace>Review agent access request</button>`
          :type==='new_message'?`<button class="outline-btn notification-action" data-open-inbox>Open conversation</button>`
            :['professional_registration_pending','verification_status_changed','identity_verification_pending'].includes(type)?`<button class="outline-btn notification-action" data-open-workspace>Review verification status</button>`
              :((type.startsWith('subscription_')||type.startsWith('plan_')||Number(data.subscriptionId)||(type.startsWith('payment_')&&Number(data.paymentId)))?`<button class="outline-btn notification-action" data-plan-link>View plan</button>`
                :currentUser?.roles?.includes('property_owner')&&Number(data.businessId||data.organizationId)?`<button class="outline-btn notification-action" data-owner-business="${Number(data.businessId||data.organizationId)}">View organization</button>`
                  :currentUser?.roles?.includes('property_owner')&&(type.startsWith('owner_')||type.startsWith('business_verification_'))?`<button class="outline-btn notification-action" data-owner-workspace>Open owner workspace</button>`
                    :['password_changed','account_email_verification'].includes(type)||type.startsWith('security_')?`<button class="outline-btn notification-action" data-open-settings>Review account settings</button>`:'');
  return `<article class="notification-item ${notification.readAt?'':'unread'}" data-notification-id="${Number(notification.id)||0}"><span class="notification-category">${escapeHtml(category)}</span><strong>${escapeHtml(notification.title)}</strong><p>${escapeHtml(notification.body||'')}</p><small>${new Date(notification.createdAt).toLocaleString()}</small>${action}</article>`;
}
function wireLiveNotificationActions(root){
  root.querySelectorAll('[data-booking-id]').forEach(button=>button.onclick=()=>openBookingDetails(Number(button.dataset.bookingId)));
  root.querySelectorAll('[data-listing-id]').forEach(button=>button.onclick=()=>{location.href=`/listing-detail.html?listing=${encodeURIComponent(button.dataset.listingId)}`});
  root.querySelectorAll('[data-plan-link]').forEach(button=>button.onclick=()=>currentUser?.roles?.includes('tenant')?void openTenantPlans().catch(error=>showToast(`Plans could not be opened: ${error.message}`)):void openAgentPlans().catch(error=>showToast(`Plans could not be opened: ${error.message}`)));
  root.querySelectorAll('[data-owner-business]').forEach(button=>button.onclick=()=>void openOwnerOrganizationManager(Number(button.dataset.ownerBusiness)));
  root.querySelectorAll('[data-owner-organization-agents]').forEach(button=>button.onclick=()=>void openOwnerOrganizationAgentsScreen(Number(button.dataset.ownerOrganizationAgents)));
  root.querySelectorAll('[data-organization-invitation]').forEach(button=>button.onclick=()=>void respondToOrganizationInvitation(Number(button.dataset.organizationInvitation),button.dataset.decision));
  root.querySelectorAll('[data-agent-organization-access]').forEach(button=>button.onclick=()=>void openAgentOrganizationInvitationsScreen());
  root.querySelectorAll('[data-listing-invitation]').forEach(button=>button.onclick=()=>void respondToListingInvitation(Number(button.dataset.listingInvitation),button.dataset.decision));
  root.querySelectorAll('[data-owner-workspace]').forEach(button=>button.onclick=()=>void openOwnerWorkspace());
  root.querySelectorAll('[data-open-inbox]').forEach(button=>button.onclick=()=>void openMessages());
  root.querySelectorAll('[data-open-workspace]').forEach(button=>button.onclick=()=>currentUser?.roles?.includes('property_owner')?void openOwnerWorkspace():void openAgentSettings().catch(error=>showToast(`Workspace could not be opened: ${error.message}`)));
  root.querySelectorAll('[data-open-settings]').forEach(button=>button.onclick=()=>void openSettings().catch(error=>showToast(`Account settings could not be opened: ${error.message}`)));
}
async function refreshLiveDialog(){
  if(!modal.classList.contains('open'))return;
  const conversationList=content.querySelector('.conversation-list');
  if(conversationList){
    const id=conversationList.dataset.conversationId;
    if(!id)return;
    const result=await apiJson(`/api/messages/${encodeURIComponent(id)}`);
    if(content.querySelector('.conversation-list')!==conversationList)return;
    const nearBottom=conversationList.scrollHeight-conversationList.scrollTop-conversationList.clientHeight<100;
    conversationList.innerHTML=result.messages.map(liveMessageMarkup).join('');
    if(nearBottom)conversationList.scrollTop=conversationList.scrollHeight;
    void refreshMessageBadge();
    return;
  }
  const messageList=content.querySelector('.message-list');
  if(messageList){
    const result=await apiJson('/api/messages');
    if(content.querySelector('.message-list')!==messageList)return;
    messageList.innerHTML=result.conversations.length?result.conversations.map(item=>`<button class="message-thread ${Number(item.unread)>0?'unread':''}" data-conversation-id="${item.conversationId}" data-recipient-id="${item.otherUserId}"><span><strong>${escapeHtml(item.otherDisplayName||[item.otherFirstName,item.otherLastName].filter(Boolean).join(' ')||'Makazi Go member')}</strong><small>${escapeHtml(item.lastMessage||'No messages yet')}</small></span><time>${item.lastMessageAt?new Date(item.lastMessageAt).toLocaleString():''}</time></button>`).join(''):'<p class="empty-copy">Your inbox is empty. Open an agent profile to start a secure conversation.</p>';
    messageList.querySelectorAll('[data-conversation-id]').forEach(thread=>thread.addEventListener('click',()=>openConversation(thread.dataset.conversationId,thread.querySelector('strong').textContent,thread.dataset.recipientId)));
    void refreshMessageBadge();
    return;
  }
  const notificationList=content.querySelector('.live-notification-list');
  if(notificationList){
    const result=await apiJson('/api/notifications');
    if(content.querySelector('.live-notification-list')!==notificationList)return;
    notificationList.innerHTML=result.notifications.length?result.notifications.map(liveNotificationMarkup).join(''):'<p class="empty-copy">You are all caught up. New updates will appear here.</p>';
    wireLiveNotificationActions(notificationList);
    if(result.unread){
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/notifications/read',{method:'POST',headers:{'X-CSRF-Token':csrf}});
      const badge=document.querySelector('#notificationBadge');
      if(badge){badge.hidden=true;badge.textContent='0'}
    }
  }
}
function startLiveDialogRefresh(){
  stopLiveDialogRefresh();
  window.stayNestDialogRefreshTimer=setInterval(()=>{
    if(!document.hidden)void refreshLiveDialog().catch(error=>console.warn('Live dialog update failed:',error.message));
  },8000);
}
function showAgentApproval(result){const contact=result?.approvalContact||{email:'cleysir54@gmail.com',whatsapp:'255794442907',displayPhone:'0794 442 907'};const label=result?.role==='property_owner'?'property owner':'agent';openModal(`<div class="approval-message"><div class="approval-icon" aria-hidden="true">✓</div><p class="eyebrow">Application received</p><h2>Your ${label} account is ready to sign in</h2><p>Your account is active. You can sign in now and use tenant features while an administrator reviews your professional profile. Sensitive professional actions, including listing management and booking decisions, remain restricted until approval.</p><div class="approval-contact"><a href="mailto:${contact.email}"><span aria-hidden="true">✉</span><span><strong>Email support</strong><small>${contact.email}</small></span></a><a href="https://wa.me/${contact.whatsapp}" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">◉</span><span><strong>WhatsApp support</strong><small>${contact.displayPhone}</small></span></a></div><button class="primary" id="approvalSignIn">Continue to sign in</button></div>`);content.querySelector('#approvalSignIn').onclick=()=>auth('login')}
function showHostApproval(){const contact={email:'cleysir54@gmail.com',whatsapp:'255794442907',displayPhone:'0794 442 907'};openModal(`<div class="approval-message"><div class="approval-icon" aria-hidden="true">i</div><p class="eyebrow">Hosting requires approval</p><h2>Become a Makazi Go agent</h2><p>To start hosting, your account must be reviewed and approved by a Makazi Go administrator. Your tenant account and bookings remain unchanged while the hosting request is reviewed.</p><p class="search-note">Please provide accurate identity and property information. Do not publish or accept bookings outside Makazi Go before approval.</p><div class="approval-contact"><a href="mailto:${contact.email}"><span aria-hidden="true">✉</span><span><strong>Admin email</strong><small>${contact.email}</small></span></a><a href="https://wa.me/${contact.whatsapp}" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">◉</span><span><strong>WhatsApp</strong><small>${contact.displayPhone}</small></span></a></div><button class="primary" id="hostApprovalContinue">Apply for agent access <span>→</span></button></div>`);content.querySelector('#hostApprovalContinue').onclick=()=>auth('host')}
async function openListingDetails(x){
  try{
    const result=await apiJson(publicListingsApiUrl(`/api/listings/${encodeURIComponent(x.id)}/details`),publicListingsRequestOptions());
    const listing=result.listing;
    void window.trackMakaziEvent?.('listing_view',listing.propertyType||'all');
    currentListingDetailId=Number(listing.id)||null;
    const reviews=Array.isArray(result.reviews)?result.reviews:[];
    const media=Array.isArray(result.media)&&result.media.length?result.media:[{mediaType:'image',mediaUrl:listing.coverUrl}];
    const recent=JSON.parse(localStorage.getItem('staynest.recentListings')||'[]').filter(id=>Number(id)!==Number(listing.id));
    localStorage.setItem('staynest.recentListings',JSON.stringify([Number(listing.id),...recent].slice(0,12)));
    const mediaMarkup=media.map(item=>item.mediaType==='video'
      ?`<video class="listing-detail-media" src="${escapeHtml(mediaUrl(item.mediaUrl))}" controls playsinline preload="metadata"></video>`
      :`<img class="listing-detail-media" src="${escapeHtml(mediaUrl(item.mediaUrl))}" alt="${escapeHtml(item.caption||listing.title)}" loading="lazy" data-image-fallback="/assets/ezgif-frame-018.jpg">`).join('');
    const rating=Number(listing.rating||0);
    const categoryData=typeof listing.categoryDetails==='string'?JSON.parse(listing.categoryDetails):listing.categoryDetails;
    const categoryDetailsMarkup=categoryData&&typeof categoryData==='object'
      ?Object.entries(categoryData).map(([name,value])=>`<div><b>+</b><span><strong>${escapeHtml(name.replace(/([A-Z])/g,' $1'))}</strong><small>${escapeHtml(String(value).replaceAll('_',' '))}</small></span></div>`).join('')
      :'';
    const amenities=String(listing.amenities||'').split(',').filter(Boolean);
    const latitude=listing.locationLatitude;
    const longitude=listing.locationLongitude;
    const hasPublicPin=latitude!==null&&latitude!==undefined&&longitude!==null&&longitude!==undefined
      &&Number.isFinite(Number(latitude))&&Number.isFinite(Number(longitude));
    const osmUrl=hasPublicPin
      ?`https://www.openstreetmap.org/?mlat=${encodeURIComponent(latitude)}&mlon=${encodeURIComponent(longitude)}#map=13/${encodeURIComponent(latitude)}/${encodeURIComponent(longitude)}`
      :null;
    const reviewMarkup=reviews.length?reviews.map(review=>`<article class="review-item" data-property-review="${Number(review.id)}">
      <strong>${escapeHtml(`${review.firstName||''} ${review.lastName||''}`.trim()||'Makazi Go member')}</strong>
      <span>★ ${Number(review.rating).toFixed(1)}</span>
      <small class="review-verified">Verified completed stay</small>
      <p>${escapeHtml(review.comment||'')}</p>
      ${review.hostReply?`<div class="review-response"><strong>Host response</strong><p>${escapeHtml(review.hostReply)}</p></div>`:''}
      ${listing.canRespondToReviews&&!review.hostReply?`<form class="review-response-form" data-property-review-reply="${Number(review.id)}"><label>Reply to this review<textarea name="reply" maxlength="2000" required></textarea></label><p class="form-error" role="alert"></p><button class="outline-btn" type="submit">Publish response</button></form>`:''}
      ${currentUser?`<button class="outline-btn" type="button" data-report-property-review="${Number(review.id)}">Report review</button>`:''}
    </article>`).join(''):'<p class="empty-copy">No reviews yet. Be the first guest to share your experience.</p>';
    openModal(`<p class="eyebrow">Listing details</p><h2>${escapeHtml(listing.title)}</h2><p>${escapeHtml(listing.city||'')} ${listing.neighborhood?`· ${escapeHtml(listing.neighborhood)}`:''}${rating?` · ★ ${rating.toFixed(1)} (${listing.reviewCount||0} reviews)`: ' · New listing'}</p><div class="listing-detail-media-grid">${mediaMarkup}</div>${hasPublicPin?`<h3>Estate location</h3><div id="tenantListingMap" class="tenant-listing-map"></div><p class="map-status">Approximate map location selected by the advertiser.</p><a class="outline-btn" href="${osmUrl}" target="_blank" rel="noopener noreferrer">View approximate location on OpenStreetMap</a>`:''}<p>${escapeHtml(listing.description||'')}</p>${categoryDetailsMarkup?`<div class="feature-list">${categoryDetailsMarkup}</div><small class="listing-detail-note">Category details are advertiser-provided and have not been independently verified.</small>`:''}<div class="feature-list"><div><b>01</b><span><strong>${listing.currency} ${Number(listing.nightlyPrice||listing.monthlyPrice||listing.yearlyPrice||0).toLocaleString()} ${listing.nightlyPrice?'/ night':listing.monthlyPrice?'/ month':'/ year'}</strong><small>${escapeHtml(listing.rentalMode||'Flexible stay')} · ${escapeHtml(listing.propertyType||'Home')} · ${bedroomSummary(listing)} · ${listing.bathrooms||0} bathrooms · Up to ${listing.maxGuests||'—'} guests</small></span></div></div>${amenities.length?`<h3>Amenities</h3><p>${amenities.map(item=>`<span class="amenity-pill">${escapeHtml(item)}</span>`).join(' ')}</p>`:''}<h3>Host</h3><p>${escapeHtml(`${listing.firstName||''} ${listing.lastName||''}`.trim()||listing.agencyName||'Makazi Go host')}${listing.verifiedAgent?' · Verified agent':''}</p><div class="listing-actions"><button class="primary" id="detailBook">Request booking <span>→</span></button><button class="outline-btn" id="detailSave">${listing.saved?'Saved':'Save favorite'}</button><button class="outline-btn" id="detailMessage">Contact agent</button><button class="outline-btn" id="detailCompare">Compare</button><button class="outline-btn" id="detailShare">Share</button><button class="outline-btn" id="detailReport">Report listing</button></div><h3>Reviews</h3>${reviewMarkup}<h3>Similar listings</h3>${result.similar.length?result.similar.map(item=>`<button class="search-result" data-similar-id="${item.id}"><img src="${safeMediaUrl(item.coverUrl||DEFAULT_AGENT_AVATAR)}" alt=""><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.city)} · ${item.currency} ${item.nightlyPrice||item.monthlyPrice||'Contact agent'}</small></span></button>`).join(''):'<p class="empty-copy">No similar listings found yet.</p>'}`);
    const tenantMapHost=content.querySelector('#tenantListingMap');
    if(tenantMapHost){
      const latitude=Number(listing.locationLatitude),longitude=Number(listing.locationLongitude);
      try{
        const tenantMap=L.map(tenantMapHost,{scrollWheelZoom:false}).setView([latitude,longitude],16);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:19}).addTo(tenantMap);
        L.marker([latitude,longitude]).addTo(tenantMap);
        const resize=()=>tenantMap.invalidateSize({pan:false});
        requestAnimationFrame(()=>{resize();setTimeout(resize,250)});
      }catch(error){
        tenantMapHost.insertAdjacentHTML('afterend','<p class="form-error">The map could not be loaded. The listing location is still available.</p>');
        console.warn('Listing map unavailable:',error.message);
      }
    }
    content.querySelector('#detailBook').onclick=()=>{
      closeModal();
      openListing({...listing,id:listing.id,_booking:true,title:listing.title,location:listing.city,image:listing.coverUrl,rating:listing.rating,reviews:listing.reviewCount,tag:'Listing request'});
    };
    content.querySelector('#detailSave').onclick=async()=>{
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        const saved=content.querySelector('#detailSave').textContent==='Saved';
        if(saved)await apiJson(`/api/listings/${listing.id}/save`,{method:'DELETE',headers:{'X-CSRF-Token':csrf}});
        else await apiJson(`/api/listings/${listing.id}/save`,{method:'POST',headers:{'X-CSRF-Token':csrf}});
        content.querySelector('#detailSave').textContent=saved?'Save favorite':'Saved';
        showToast(saved?'Removed from favorites':'Saved to favorites');
      }catch(error){showToast(error.message)}
    };
    content.querySelector('#detailMessage').onclick=()=>openAgentMessage(listing.agentId,`${listing.firstName||'Listing'} ${listing.lastName||'agent'}`);
    content.querySelector('#detailCompare').onclick=()=>{
      const selected=JSON.parse(localStorage.getItem('staynest.compareListings')||'[]').filter(item=>Number(item.id)!==Number(listing.id));
      selected.push({id:listing.id,title:listing.title,price:listing.nightlyPrice||listing.monthlyPrice||listing.yearlyPrice||'Contact agent',city:listing.city,bedrooms:listing.bedrooms,bathrooms:listing.bathrooms,rating:listing.rating});
      localStorage.setItem('staynest.compareListings',JSON.stringify(selected.slice(-3)));
      openModal(`<p class="eyebrow">Listing comparison</p><h2>Compare saved listings</h2><div class="compare-grid">${selected.slice(-3).map(item=>`<div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.city||'')}<br>${item.price}<br>${bedroomSummary(item)} · ${item.bathrooms||0} bathrooms<br>★ ${Number(item.rating||0).toFixed(1)}</small></div>`).join('')}</div>`);
    };
    content.querySelector('#detailShare').onclick=async()=>{
      const url=`${location.origin}/index.html?listing=${listing.id}`;
      if(navigator.share)await navigator.share({title:listing.title,url});
      else await navigator.clipboard.writeText(url);
      showToast('Listing link copied');
    };
    content.querySelector('#detailReport').onclick=()=>openListingReport(listing.id);
    content.querySelectorAll('[data-report-property-review]').forEach(button=>button.addEventListener('click',async()=>{
      if(!requireAccount('report a review'))return;
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({entityType:'review',entityId:Number(button.dataset.reportPropertyReview),reason:'Potentially inappropriate review'})});
        button.textContent='Review reported';
        showToast('Review report submitted');
      }catch(error){button.disabled=false;showToast(error.message)}
    }));
    content.querySelectorAll('[data-property-review-reply]').forEach(form=>form.addEventListener('submit',async event=>{
      event.preventDefault();
      const replyForm=event.currentTarget,button=replyForm.querySelector('button[type="submit"]');
      const errorBox=replyForm.querySelector('.form-error');
      button.disabled=true;
      errorBox.textContent='';
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        const reply=replyForm.elements.reply.value.trim();
        await apiJson(`/api/listings/${listing.id}/reviews/${replyForm.dataset.propertyReviewReply}/reply`,{
          method:'POST',
          headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
          body:JSON.stringify({reply})
        });
        replyForm.outerHTML=`<div class="review-response"><strong>Host response</strong><p>${escapeHtml(reply)}</p></div>`;
      }catch(error){
        errorBox.textContent=error.message;
        button.disabled=false;
      }
    }));
    content.querySelectorAll('[data-similar-id]').forEach(button=>button.onclick=()=>openListingDetails({id:button.dataset.similarId}));
  }catch(error){showToast(error.message)}
}
function openListingReport(id){openModal(`<p class="eyebrow">Safety report</p><h2>Report this listing</h2><form id="listingReportForm"><label>Reason<select name="reason" required><option value="fake">Fake listing</option><option value="misleading">Misleading information</option><option value="scam">Possible scam</option><option value="other">Other safety concern</option></select></label><label>Details<textarea name="details" maxlength="1000" required></textarea></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Send report</button></form>`);content.querySelector('#listingReportForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{await apiJson('/api/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entityType:'listing',entityId:id,reason:form.elements.reason.value,details:form.elements.details.value})});closeModal();showToast('Report sent to Makazi Go administrators')}catch(error){form.querySelector('.form-error').textContent=error.message}}}
function openListing(x){if(x.id&&!x._booking)return openListingDetails(x);if(currentUser?.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role))){openModal(`<p class="eyebrow">Agent account</p><h2>Booking is for tenants</h2><p>Agent accounts manage listings and booking requests. Sign in with a tenant account to request a stay.</p>`);return}if(x.isDemo){openModal(`<p class="eyebrow">Preview home</p><h2>${x.title}</h2><p>${x.location} · ★ ${x.rating} (${x.reviews} reviews)</p><div class="listing-photo" style="height:180px;background-image:url('${x.image}');margin:20px 0"></div><p>This is a featured preview. Search for this home to request a booking from its assigned agent.</p>${currentUser?.roles?.includes('tenant')?'<p class="form-error">Search for this home to request a booking.</p>':'<button class="primary" id="loginToBook">Sign in to book <span>→</span></button>'}`);if(!currentUser)content.querySelector('#loginToBook').onclick=()=>auth('login');return}if(!currentUser&&!requireAccount('request a booking'))return;if(!currentUser?.roles?.includes('tenant'))return;openModal(`<p class="eyebrow">${x.tag||'Verified home'}</p><h2>${x.title}</h2><p>${x.location} · ★ ${x.rating} (${x.reviews} reviews)</p><div class="listing-photo" style="height:180px;background-image:url('${x.image||x.coverUrl||DEFAULT_AGENT_AVATAR}');margin:20px 0"></div><p>Send a booking request to the assigned agent. Your dates are held while the agent reviews the request.</p><form id="bookingForm"><label>Check-in</label><input name="checkIn" type="date" required><label>Check-out</label><input name="checkOut" type="date" required><label>Request type<select name="bookingKind"><option value="stay">Book a stay</option><option value="viewing">Request a viewing</option></select></label><label>Guests</label><input name="guests" type="number" min="1" max="20" value="1" required><p class="form-error" role="alert"></p><button class="primary" type="submit">Request to book <span>→</span></button></form>`);content.querySelector('#bookingForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget;try{const csrf=(await apiJson('/api/auth/csrf')).token;const result=await apiJson('/api/bookings',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({listingId:x.id,checkIn:form.elements.checkIn.value,checkOut:form.elements.checkOut.value,guests:Number(form.elements.guests.value),bookingKind:form.elements.bookingKind.value})});closeModal();showToast(`Booking request ${result.bookingCode} sent to the agent`)}catch(error){form.querySelector('.form-error').textContent=error.message}})}
function openBookingRequest(listing){
  if(!currentUser&&!requireAccount('request a booking'))return;
  if(!currentUser?.roles?.some(role=>['tenant','agent','property_owner','agency','developer'].includes(role))){
    showToast('Sign in with a tenant or professional account to request a booking.');
    return;
  }
  if(listing.propertyType==='venue'||listing.structureType==='venue')return openVenueBookingRequest(listing);
  const canStay=['stay','both'].includes(listing.transactionType);
  const initialKind=canStay?'stay':'viewing';
  const nightlyRate=Number(listing.nightlyPrice||0);
  const today=new Date();
  const todayValue=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  openModal(`<p class="eyebrow">Booking request</p><h2>${escapeHtml(listing.title)}</h2><p>${escapeHtml([listing.neighborhood,listing.city].filter(Boolean).join(', '))} · ${escapeHtml(moneyLabel(listing))}</p><p class="search-note">The exact address remains private until the host confirms your request. Sending a request does not guarantee availability.</p><form id="bookingRequestForm"><label>Request type<select name="bookingKind" ${canStay?'':'disabled'}>${canStay?'<option value="stay">Request a stay</option><option value="viewing">Request a viewing</option>':'<option value="viewing">Request a viewing</option>'}</select></label><div id="stayRequestFields"><label>Check-in<input name="checkIn" type="date" min="${todayValue}" ${canStay?'required':''}></label><label>Check-out<input name="checkOut" type="date" min="${todayValue}" ${canStay?'required':''}></label><label>Guests<input name="guests" type="number" min="1" max="${Math.max(1,Number(listing.maxGuests||20))}" value="1" required></label></div><div id="viewingRequestFields" hidden><label>Preferred viewing time<input name="appointmentAt" type="datetime-local"></label><p class="search-note">The host will confirm a suitable time. Viewings do not reserve overnight dates.</p></div><p id="bookingEstimate" class="search-note"></p><p class="form-error" role="alert"></p><button class="primary" type="submit">Send ${initialKind==='stay'?'stay':'viewing'} request <span>→</span></button></form>`);
  const form=content.querySelector('#bookingRequestForm');
  const kind=form.elements.bookingKind;
  if(Array.isArray(listing.bookingOptions)){
    kind.replaceChildren(...listing.bookingOptions.map(value=>new Option(value==='stay'?'Request a stay':'Request a viewing',value)));
    kind.disabled=listing.bookingOptions.length===1;
    kind.value=listing.initialBookingKind||listing.bookingOptions[0];
  }
  const stayFields=form.querySelector('#stayRequestFields');
  const viewingFields=form.querySelector('#viewingRequestFields');
  const submit=form.querySelector('button[type="submit"]');
  const updateForm=()=>{
    const viewing=kind.value==='viewing';
    stayFields.hidden=viewing;
    viewingFields.hidden=!viewing;
    form.elements.checkIn.required=!viewing;
    form.elements.checkOut.required=!viewing;
    form.elements.guests.required=!viewing;
    form.elements.appointmentAt.required=viewing;
    form.elements.checkIn.min=todayValue;
    const checkoutBase=form.elements.checkIn.value>todayValue?form.elements.checkIn.value:todayValue;
    const checkoutDate=new Date(`${checkoutBase}T00:00:00`);
    checkoutDate.setDate(checkoutDate.getDate()+1);
    form.elements.checkOut.min=`${checkoutDate.getFullYear()}-${String(checkoutDate.getMonth()+1).padStart(2,'0')}-${String(checkoutDate.getDate()).padStart(2,'0')}`;
    submit.innerHTML=`Send ${viewing?'viewing':'stay'} request <span>→</span>`;
    const start=new Date(`${form.elements.checkIn.value}T00:00:00`);
    const end=new Date(`${form.elements.checkOut.value}T00:00:00`);
    const nights=(end-start)/86400000;
    const total=Number.isInteger(nights)&&nights>0?nightlyRate*nights:0;
    content.querySelector('#bookingEstimate').textContent=!viewing&&total
      ? `Estimated accommodation total: ${listing.currency||'TZS'} ${total.toLocaleString()} for ${nights} night${nights===1?'':'s'}; the host will confirm your request.`
      : viewing?'No accommodation charge is created for a viewing request.':'Choose your dates to see an estimated accommodation total.';
  };
  kind.addEventListener('change',updateForm);
  form.elements.checkIn.addEventListener('change',updateForm);
  form.elements.checkOut.addEventListener('change',updateForm);
  updateForm();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const errorBox=form.querySelector('.form-error');
    submit.disabled=true;
    errorBox.textContent='';
    try{
      const viewing=kind.value==='viewing';
      const body={
        listingId:listing.id,
        bookingKind:kind.value,
        guests:viewing?1:Number(form.elements.guests.value),
      };
      if(viewing){
        const requestedTime=new Date(form.elements.appointmentAt.value);
        if(!form.elements.appointmentAt.value||!Number.isFinite(requestedTime.getTime())||requestedTime<=new Date())throw new Error('Choose a future viewing time.');
        body.appointmentAt=requestedTime.toISOString();
      }else{
        body.checkIn=form.elements.checkIn.value;
        body.checkOut=form.elements.checkOut.value;
        if(!body.checkIn||!body.checkOut||body.checkOut<=body.checkIn)throw new Error('Choose a check-out date after check-in.');
      }
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const requestId=crypto.randomUUID?.();
      const result=await apiJson('/api/bookings',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...(requestId?{'Idempotency-Key':requestId}:{})},body:JSON.stringify(body)});
      void window.trackMakaziEvent?.('booking_request',listing.propertyType||'all');
      closeModal();
      showToast(`${viewing?'Viewing':'Stay'} request ${result.bookingCode} sent to the host.`);
    }catch(error){errorBox.textContent=error.message;submit.disabled=false}
  });
}
function openVenueBookingRequest(listing){
  const capacity=Math.min(100,Math.max(1,Number(listing.maxGuests||listing.seatedCapacity||listing.standingCapacity||100)));
  const today=new Date();
  const todayValue=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  openModal(`<p class="eyebrow">Venue booking</p><h2>${escapeHtml(listing.title)}</h2><p>${escapeHtml([listing.neighborhood,listing.city].filter(Boolean).join(', '))} · ${escapeHtml(moneyLabel(listing))}</p><p class="search-note">Choose your event date and hours. The agent will review venue availability and confirm the final price.</p><form id="venueBookingForm"><label>Event date<input name="date" type="date" min="${todayValue}" required></label><div class="form-grid"><label>Start time<input name="startTime" type="time" required></label><label>End time<input name="endTime" type="time" required></label></div><label>Attendees<input name="guests" type="number" min="1" max="${capacity}" value="1" required></label><label>Event type<input name="eventType" maxlength="80" placeholder="Wedding, meeting, celebration" required></label><label>Optional add-ons<input name="addons" maxlength="500" placeholder="Catering, sound equipment"></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Send venue request <span>→</span></button></form>`);
  const form=content.querySelector('#venueBookingForm');
  const submit=form.querySelector('button[type="submit"]');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const errorBox=form.querySelector('.form-error');
    submit.disabled=true;
    errorBox.textContent='';
    try{
      const eventDate=form.elements.date.value;
      const startTime=form.elements.startTime.value;
      const endTime=form.elements.endTime.value;
      const guests=Number(form.elements.guests.value);
      if(!eventDate||eventDate<todayValue)throw new Error('Choose today or a future event date.');
      if(!startTime||!endTime||endTime<=startTime)throw new Error('Choose an end time after the start time.');
      if(!Number.isSafeInteger(guests)||guests<1||guests>capacity)throw new Error(`Enter between 1 and ${capacity} attendees.`);
      const eventType=form.elements.eventType.value.trim();
      if(!eventType||eventType.length>80)throw new Error('Enter an event type of 1 to 80 characters.');
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const requestId=crypto.randomUUID?.();
      const result=await apiJson('/api/bookings',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...(requestId?{'Idempotency-Key':requestId}:{})},body:JSON.stringify({listingId:listing.id,bookingKind:'venue',checkIn:eventDate,startTime,endTime,guests,eventType,addons:form.elements.addons.value.split(',').map(value=>value.trim()).filter(Boolean)})});
      void window.trackMakaziEvent?.('booking_request','venue');
      closeModal();
      showToast(`Venue request ${result.bookingCode} sent to the host.`);
    }catch(error){errorBox.textContent=error.message;submit.disabled=false}
  });
}
function openRentalBookingRequest(listing){
  if(!currentUser&&!requireAccount('request a rental'))return;
  if(!currentUser?.roles?.some(role=>['tenant','agent','property_owner','agency','developer'].includes(role))){
    showToast('Sign in with a tenant or professional account to request a rental.');
    return;
  }
  const rentalOptions=[['monthly',Number(listing.monthlyPrice)],['yearly',Number(listing.yearlyPrice)]]
    .filter(([,price])=>price>0);
  if(!rentalOptions.length)throw new Error('This listing has no valid monthly or yearly rental price.');
  const today=new Date();
  const todayValue=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  const options=rentalOptions.map(([period,price])=>`<option value="${period}">${period==='monthly'?'Monthly':'Yearly'} · ${escapeHtml(listing.currency||'TZS')} ${price.toLocaleString()}</option>`).join('');
  openModal(`<p class="eyebrow">Long-term rental</p><h2>${escapeHtml(listing.title)}</h2><p>${escapeHtml([listing.neighborhood,listing.city].filter(Boolean).join(', '))}</p><p class="search-note">Choose a start date and rent period. This is a quote only; no payment is charged when you request the rental.</p><form id="rentalBookingForm"><label>Rental start date<input name="startDate" type="date" min="${todayValue}" required></label><label>Rate period<select name="rentalPeriod">${options}</select></label><label>Number of periods<input name="rentalPeriods" type="number" min="1" max="120" value="1" required></label><p class="search-note" id="rentalEstimate"></p><p class="form-error" role="alert"></p><button class="primary" type="submit">Request this rental <span>→</span></button><button class="outline-btn" type="button" id="rentalViewingAction">Request a viewing instead</button></form>`);
  const form=content.querySelector('#rentalBookingForm');
  const submit=form.querySelector('button[type="submit"]');
  const updateQuote=()=>{
    const period=form.elements.rentalPeriod.value;
    const periods=Number(form.elements.rentalPeriods.value);
    const rate=period==='monthly'?Number(listing.monthlyPrice):Number(listing.yearlyPrice);
    form.elements.rentalPeriods.max=period==='monthly'?'120':'20';
    const estimate=document.querySelector('#rentalEstimate');
    estimate.textContent=Number.isSafeInteger(periods)&&periods>0&&periods<=(period==='monthly'?120:20)
      ?`Estimated quote: ${listing.currency||'TZS'} ${(periods*rate).toLocaleString()} for ${periods} ${period==='monthly'?'month':'year'}${periods===1?'':'s'}.`
      :'Enter a valid rental period count to see an estimate.';
  };
  form.elements.rentalPeriod.addEventListener('change',updateQuote);
  form.elements.rentalPeriods.addEventListener('input',updateQuote);
  updateQuote();
  content.querySelector('#rentalViewingAction').addEventListener('click',()=>{
    closeModal();
    existingOpenBookingRequest(listing);
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const errorBox=form.querySelector('.form-error');
    submit.disabled=true;
    errorBox.textContent='';
    try{
      const startDate=form.elements.startDate.value;
      const rentalPeriod=form.elements.rentalPeriod.value;
      const rentalPeriods=Number(form.elements.rentalPeriods.value);
      const maximum=rentalPeriod==='monthly'?120:20;
      if(!startDate||startDate<todayValue)throw new Error('Choose today or a future rental start date.');
      if(!Number.isSafeInteger(rentalPeriods)||rentalPeriods<1||rentalPeriods>maximum)throw new Error(`Choose between 1 and ${maximum} ${rentalPeriod} rental periods.`);
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const requestId=crypto.randomUUID?.();
      const result=await apiJson('/api/bookings',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...(requestId?{'Idempotency-Key':requestId}:{})},body:JSON.stringify({
        listingId:listing.id,
        bookingKind:'rental',
        startDate,
        rentalPeriod,
        rentalPeriods,
      })});
      void window.trackMakaziEvent?.('booking_request',listing.propertyType||'all');
      closeModal();
      showToast(`Rental request ${result.bookingCode} sent to the host.`);
    }catch(error){
      errorBox.textContent=error.message;
      submit.disabled=false;
    }
  });
}
const existingOpenBookingRequest=openBookingRequest;
openBookingRequest=listing=>{
  const category=String(listing.propertyType||listing.structureType||'').trim().toLowerCase();
  const transaction=String(listing.transactionType||'').trim().toLowerCase();
  const rentalMode=String(listing.rentalMode||'').trim().toLowerCase();
  const stayAllowed=['stay','both'].includes(transaction)
    &&['short_term','both'].includes(rentalMode)
    &&Number(listing.nightlyPrice)>0;
  const rentalAllowed=['rent','both'].includes(transaction)
    &&['long_term','both'].includes(rentalMode)
    &&(Number(listing.monthlyPrice)>0||Number(listing.yearlyPrice)>0);
  let choices=[];
  if(['house','apartment','room','short_stay'].includes(category)){
    choices=[...(stayAllowed?['stay']:[]),...(rentalAllowed?['rental']:[]),'viewing'];
  }else if(category==='hotel'){
    choices=stayAllowed?['stay']:[];
  }else if(category==='land'){
    choices=['viewing'];
  }else if(category==='commercial'){
    choices=[...(rentalAllowed?['rental']:[]),'viewing'];
  }else if(category==='venue'){
    choices=['venue','viewing'];
  }
  if(!choices.length){showToast('This property does not have a supported request option.','error');return}
  const selectKind=kind=>{
    void window.trackMakaziEvent?.('booking_start',category||'all');
    if(kind==='venue')return openVenueBookingRequest(listing);
    if(kind==='rental')return openRentalBookingRequest(listing);
    if(kind==='viewing')return existingOpenBookingRequest({...listing,propertyType:'',structureType:'',transactionType:'sale',nightlyPrice:0,monthlyPrice:0,yearlyPrice:0,bookingOptions:['viewing'],initialBookingKind:'viewing'});
    return existingOpenBookingRequest({...listing,bookingOptions:choices.filter(option=>option==='stay'||option==='viewing'),initialBookingKind:'stay'});
  };
  if(choices.length===1){selectKind(choices[0]);return}
  const labels={stay:'Request a stay',rental:'Long-term rental',viewing:'Request a viewing',venue:'Book this venue'};
  openModal(`<p class="eyebrow">Booking request</p><h2>${escapeHtml(listing.title)}</h2><p class="search-note">Every request is reviewed by the responsible owner or agent before it is confirmed.</p><div class="booking-actions">${choices.map(kind=>`<button class="${kind==='stay'?'primary':'outline-btn'}" type="button" data-request-kind="${kind}">${labels[kind]}</button>`).join('')}</div>`);
  content.querySelectorAll('[data-request-kind]').forEach(button=>button.addEventListener('click',()=>{
    const kind=button.dataset.requestKind;
    closeModal();
    selectKind(kind);
  }));
};
const legacyOpenListing = openListing;
openListing = listing => listing?._booking ? openBookingRequest(listing) : legacyOpenListing(listing);
function moneyLabel(listing){
  const price=listing.salePrice?`${listing.currency||'TZS'} ${Number(listing.salePrice).toLocaleString()} for sale`
    :listing.nightlyPrice?`${listing.currency||'TZS'} ${Number(listing.nightlyPrice).toLocaleString()} / night`
      :listing.monthlyPrice?`${listing.currency||'TZS'} ${Number(listing.monthlyPrice).toLocaleString()} / month`
        :listing.yearlyPrice?`${listing.currency||'TZS'} ${Number(listing.yearlyPrice).toLocaleString()} / year`:'Contact agent for pricing';
  return price;
}

function openForcedPasswordChange(){openModal(`<p class="eyebrow">Account security</p><h2>Set a new password</h2><p>This temporary password must be replaced before you can use your account.</p><form id="forcedPasswordForm"><label>New password</label><input name="password" type="password" autocomplete="new-password" minlength="12" required><label>Confirm password</label><input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" required><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">Update password <span>→</span></button></form>`);const form=content.querySelector('#forcedPasswordForm');form.onsubmit=async event=>{event.preventDefault();const error=form.querySelector('.form-error'),button=form.querySelector('button');if(form.elements.password.value!==form.elements.confirmPassword.value){error.textContent='Passwords do not match.';return}button.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson('/api/account/change-password',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf.token},body:JSON.stringify({password:form.elements.password.value})});closeModal();showToast('Password updated. Your account is ready.');location.reload()}catch(error){error.textContent=error.message}finally{button.disabled=false}}}
function openPasswordReset(token){
 if(typeof token==='string'&&token){
   openModal(`<p class="eyebrow">Account recovery</p><h2>Choose a new password</h2><p>This reset link expires after 30 minutes. Use a strong password with at least 12 characters.</p><form id="completePasswordReset"><label>New password<input name="password" type="password" minlength="12" autocomplete="new-password" required></label><label>Confirm new password<input name="confirmPassword" type="password" minlength="12" autocomplete="new-password" required></label><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">Update password</button></form>`);
   const form=content.querySelector('#completePasswordReset');
   form.onsubmit=async event=>{
     event.preventDefault();
     const errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
     if(form.elements.password.value!==form.elements.confirmPassword.value){errorNode.textContent='Passwords do not match.';return}
     button.disabled=true;
     try{
       const csrf=(await apiJson('/api/auth/csrf')).token;
       await apiJson('/api/auth/password-reset/complete',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({token,password:form.elements.password.value})});
       history.replaceState({},'',window.location.pathname);
       closeModal();
       auth('login','Your password was changed. Sign in with your new password.');
     }catch(error){errorNode.textContent=error.message}
     finally{button.disabled=false}
   };
   return;
 }
 openModal(`<p class="eyebrow">Account recovery</p><h2>Forgot your password?</h2><p>Enter your account email. If it matches, we will email a secure reset link that expires in 30 minutes.</p><form id="passwordResetForm"><label>Email address</label><input name="identifier" type="email" autocomplete="email" placeholder="you@example.com" required><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">Send reset link</button></form><p class="auth-switch"><button type="button" id="backToLogin">Back to sign in</button></p>`);
 const form=content.querySelector('#passwordResetForm');
 form.onsubmit=async event=>{
   event.preventDefault();
   const errorBox=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
   button.disabled=true;
   try{
     const csrf=(await apiJson('/api/auth/csrf')).token;
     const result=await apiJson('/api/auth/password-reset/request',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({identifier:form.elements.identifier.value})});
     closeModal();
     showToast(result.message);
   }catch(error){errorBox.textContent=error.message}
   finally{button.disabled=false}
 };
 content.querySelector('#backToLogin')?.addEventListener('click',()=>auth('login'));
}
function auth(mode,notice=''){const host=mode==='host';let signup=mode==='signup'||host;const renderAuth=()=>{openModal(`<p class="eyebrow">${host?'Join as an agent':signup?'Join Makazi Go':'Welcome to Makazi Go'}</p><h2>${host?'Start managing homes':signup?'Create your account':'Welcome back'}</h2><p>${signup?'Choose Tenant to book homes or Agent to manage properties.':'Sign in to access your bookings, messages, profile, and role workspace.'}</p>${notice?`<p class="search-note">${escapeHtml(notice)}</p>`:''}<a class="google-auth-btn" href="/api/auth/google" aria-label="Sign in with Google" title="Sign in with Google"><svg class="google-logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.23c0-.74-.07-1.46-.21-2.14H12v4.06h5.24a4.48 4.48 0 0 1-1.94 2.94v2.45h3.14c1.84-1.69 2.91-4.18 2.91-7.31Z"/><path fill="#34A853" d="M12 21.5c2.63 0 4.84-.87 6.46-2.36l-3.14-2.45c-.87.58-1.98.92-3.32.92-2.55 0-4.71-1.72-5.49-4.03H3.27v2.53A9.75 9.75 0 0 0 12 21.5Z"/><path fill="#FBBC05" d="M6.51 13.58A5.86 5.86 0 0 1 6.2 12c0-.55.11-1.08.31-1.58V7.89H3.27A9.5 9.5 0 0 0 2.25 12c0 1.48.36 2.88 1.02 4.11l3.24-2.53Z"/><path fill="#EA4335" d="M12 6.39c1.43 0 2.71.49 3.72 1.45l2.79-2.79C16.84 3.36 14.63 2.5 12 2.5a9.75 9.75 0 0 0-8.73 5.39l3.24 2.53C7.29 8.11 9.45 6.39 12 6.39Z"/></svg><span>Continue with Google</span></a><div class="auth-divider"><span>or use your email</span></div><form data-auth="${signup?'register':'login'}">${signup?`<label>I want to</label><select name="role" required><option value="tenant">Tenant — rent or book a home</option><option value="property_owner">Property owner - list and manage your property</option><option value="agent" ${host?'selected':''}>Agent — manage properties and bookings</option></select><label>First name</label><input name="firstName" autocomplete="given-name" required><label>Last name</label><input name="lastName" autocomplete="family-name" required>`:''}<label>Email address</label><input name="email" type="email" autocomplete="email" placeholder="you@example.com" required><label>Password</label><input name="password" type="password" autocomplete="${signup?'new-password':'current-password'}" minlength="12" placeholder="At least 12 characters" required>${!signup?'':''}<label class="check-row"><input name="rememberMe" type="checkbox"> Remember me on this device</label><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">${signup?'Create account':'Sign in'} <span>→</span></button></form><p class="auth-switch">${signup?'Already have an account?':'New to Makazi Go?'} <button type="button" id="authSwitch">${signup?'Sign in':'Create an account'}</button></p>`);const form=content.querySelector('form'),submit=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('.form-error');form.addEventListener('submit',async e=>{e.preventDefault();errorBox.textContent='';submit.disabled=true;submit.classList.add('loading');const data=Object.fromEntries(new FormData(form));data.rememberMe=Boolean(form.elements.rememberMe.checked);try{const csrf=await apiJson('/api/auth/csrf');const result=await apiJson(`/api/auth/${form.dataset.auth}`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf.token},body:JSON.stringify(data)});if(result.mfaRequired){errorBox.textContent='Multi-factor authentication is not available in this login form yet.';return}if(result.pendingApproval){showAgentApproval(result);return}if(result.requirePasswordChange){openForcedPasswordChange();return}marketplaceGuestMode=false;closeModal();const signedInUser=(await apiJson('/api/auth/me')).user;sessionStorage.setItem('stayNest.tabUser',JSON.stringify({id:signedInUser?.id,roles:signedInUser?.roles||[]}));await updateAuthControls(signedInUser);showToast(signup?'Account created — you are now signed in.':'Signed in successfully.');if(signup&&data.role==='tenant'){window.location.assign('/index.html#explore');return}else showRoleDashboard(result.roles||[data.role]);}catch(error){errorBox.textContent=error.message;showToast(error.message)}finally{submit.disabled=false;submit.classList.remove('loading')}});content.querySelector('#authSwitch').onclick=()=>{signup=!signup;renderAuth()}};renderAuth()}
function openGoogleSetup(){openModal(`<p class="eyebrow">Complete your profile</p><h2>Welcome to Makazi Go</h2><p>Your Google email is verified. Set a Makazi Go password so you can also sign in with this email when Google is unavailable.</p><form id="googleSetupForm"><label>Phone number</label><input name="phone" type="tel" autocomplete="tel" placeholder="+255 700 000 000" required><label>City or location</label><input name="location" autocomplete="address-level2" placeholder="Dar es Salaam" maxlength="100" required><label>How will you use Makazi Go?</label><select name="role" required><option value="tenant">Tenant — rent or book a home</option><option value="property_owner">Property owner - list and manage your property</option><option value="agent">Agent — manage properties and bookings</option></select><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">Create my Makazi Go account <span>→</span></button></form>`);content.querySelector('#googleSetupForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,errorNode=form.querySelector('.form-error'),button=form.querySelector('button');button.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;const result=await apiJson('/api/auth/google/complete',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({phone:form.elements.phone.value,location:form.elements.location.value,role:form.elements.role.value})});if(result.pendingApproval){showAgentApproval(result);return}closeModal();const googleUser=(await apiJson('/api/auth/me')).user;sessionStorage.setItem('stayNest.tabUser',JSON.stringify({id:googleUser?.id,roles:googleUser?.roles||[]}));await updateAuthControls(googleUser);showToast('Your Makazi Go account is ready.');if(form.elements.role.value==='tenant')location.hash='explore';else showRoleDashboard(result.roles||['agent']);}catch(error){errorNode.textContent=error.message;button.disabled=false}})}
async function showRoleDashboard(roles){if(roles.includes('verification_officer'))return openVerificationOfficerWorkspace();const requestedRole=currentUser?.activeRole;const role=roles.includes(requestedRole)&&['agent','property_owner','agency','developer','tenant'].includes(requestedRole)?requestedRole:roles.includes('agent')?'agent':roles.some(item=>['property_owner','agency','developer'].includes(item))?(roles.includes('property_owner')?'property_owner':roles.includes('agency')?'agency':'developer'):'tenant';let data={};try{data=await apiJson(role==='tenant'?'/api/account/summary':'/api/agent/summary')}catch(error){showToast(error.message);return}const contentByRole=role!=='tenant'?{title:role==='agent'?'Agent workspace':role==='property_owner'?'Property owner workspace':role==='agency'?'Agency workspace':'Developer workspace',intro:'Manage assigned homes and booking operations.',items:[`${data.assignedListings||0} assigned listings`,` ${data.pendingBookings||0} pending booking requests`,'Create a listing','Upload identity documents','Manage listing media']}:{title:'Your tenant workspace',intro:'Book homes and manage your stays from one secure account.',items:[`${data.upcomingBookings||0} upcoming bookings`,`${data.savedHomes||0} saved homes`,`${data.searchAlerts||0} active search alerts`,'Messages with agents','Reviews and ratings']};openModal(`<p class="eyebrow">${role} workspace</p><h2>${contentByRole.title}</h2><p>${contentByRole.intro}</p><div class="feature-list">${contentByRole.items.map((item,index)=>`<div><b>0${index+1}</b><span><strong>${item}</strong><small>Available from your authenticated ${role} account</small></span></div>`).join('')}</div>${role!=='tenant'?'<button class="primary" id="createListingAction">Create listing <span>→</span></button><button class="outline-btn" id="listingManagerAction">My listings</button><button class="outline-btn" id="bookingRequestsAction">Review booking requests</button><button class="outline-btn" id="profileAction">Manage public profile</button><button class="outline-btn" id="professionalProfileAction">Professional profile &amp; analytics</button>':'<button class="primary" id="bookingsAction">Open my bookings <span>→</span></button>'}`);content.querySelector('#createListingAction, #bookingsAction').addEventListener('click',()=>{if(role!=='tenant')openAgentListingForm();else loadTenantBookings()});content.querySelector('#listingManagerAction')?.addEventListener('click',openAgentListings);content.querySelector('#bookingRequestsAction')?.addEventListener('click',loadAgentBookings);content.querySelector('#profileAction')?.addEventListener('click',openOwnAgentProfile);content.querySelector('#professionalProfileAction')?.addEventListener('click',openProfessionalProfileTools)}
async function openOwnProfile(preferredRole=''){const result=await apiJson('/api/auth/me');const user=result.user;if(!user?.id)return requireAccount('view your profile');const roles=Array.isArray(user.roles)?user.roles:[];const role=preferredRole&&roles.includes(preferredRole)?preferredRole:roles.includes(user.activeRole)?user.activeRole:roles.includes('agent')?'agent':roles.some(item=>['property_owner','agency','developer'].includes(item))?'professional':roles.includes('tenant')?'tenant':'';if(role==='tenant')return openOwnTenantProfile();if(role==='agent'||role==='property_owner'||role==='professional')return openOwnAgentProfile();showToast('Your account does not have a profile workspace yet');return false}
async function openOwnAgentProfile(){closeModal();const me=(await apiJson('/api/auth/me')).user;if(!me?.id||!me.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role)))return openOwnProfile('tenant');document.body.classList.remove('tenant-view');document.body.classList.add('role-view');history.replaceState({},'',`/index.html?view=agent&agent=${encodeURIComponent(me.mainAgentId||me.id)}`);return openAgentProfile(me.mainAgentId||me.id,true,me.activeRole==='property_owner'?'property_owner':'agent')}
async function openOwnTenantProfile(){
  closeModal();
  const me=(await apiJson('/api/auth/me')).user;
  if(!me?.id||!me.roles?.includes('tenant'))return openOwnProfile('agent');
  document.body.classList.remove('agent-marketplace-view','role-view');
  document.body.classList.add('tenant-view');
  history.replaceState({},'','/index.html?view=tenant');
  const {profile,following,wishlist}=await apiJson('/api/tenant/profile');
  profile.avatarUrl=cacheBustUrl(profile.avatarUrl);
  let currentPlan=null,planError='';
  try{currentPlan=(await apiJson('/api/account/monetization-plans')).currentSubscription||null}
  catch(error){planError=error.message;console.warn('Tenant plan details could not be loaded:',error.message)}
  pageMain.innerHTML=`<section class="agent-page tenant-page"><div class="agent-page-top"><button class="outline-btn" id="tenantBackHome">← Explore Makazi Go</button><span class="eyebrow">Your private Makazi Go profile</span></div><div class="agent-page-hero"><img class="agent-page-avatar" src="${profile.avatarUrl||DEFAULT_AGENT_AVATAR}" alt="${profile.firstName} ${profile.lastName}"><div class="agent-page-copy"><p class="eyebrow">Tenant profile</p><h1>${profile.firstName} ${profile.lastName}</h1><p class="agent-page-bio">${profile.bio||'Your saved homes and trusted agents, all in one place.'}</p><div class="agent-page-stats"><span><strong>${wishlist.length}</strong>saved homes</span><span><strong>${following.length}</strong>following</span></div><p class="agent-page-contact">${profile.email}</p><div class="agent-profile-actions"><button class="primary" id="editTenantProfile">Edit profile <span>→</span></button><button class="outline-btn" id="tenantBookingsProfile">My bookings</button></div></div></div><section class="professional-workspace-section tenant-current-plan"><div class="professional-section-heading"><div><p class="eyebrow">Membership</p><h2>Current plan</h2></div><span class="professional-plan-state">${escapeHtml(currentPlan?.status||'not loaded')}</span></div>${currentPlan?`<h3>${escapeHtml(currentPlan.planName)}</h3><p class="professional-help">${escapeHtml(currentPlan.currency)} ${Number(currentPlan.amount).toLocaleString()} · ${escapeHtml(String(currentPlan.status).replaceAll('_',' '))}${currentPlan.expiresAt?` · renew by ${escapeHtml(String(currentPlan.expiresAt).slice(0,10))}`:''}</p>`:`<p class="professional-help">${escapeHtml(planError||'Your Freemium plan and available upgrades will appear here.')}</p>`}<button class="primary" id="tenantSubscriptionProfile">View details or change plan <span>→</span></button></section><div class="tenant-sections"><div><div class="agent-page-toolbar"><h2>Following</h2><span>Agents you trust</span></div>${following.length?following.map(agent=>`<button class="search-result" data-agent-id="${agent.id}">${agentAvatar(agent.profileImageUrl,agent.badgeLabel,`${agent.firstName} ${agent.lastName}`)}<span><strong>${agent.firstName} ${agent.lastName}</strong><small>${agent.bio||'Makazi Go agent'}</small></span></button>`).join(''):'<p class="empty-copy">You are not following any agents yet. Explore an agent profile to follow them.</p>'}</div><div><div class="agent-page-toolbar"><h2>Wishlist</h2><span>Homes you saved</span></div><div class="tenant-wishlist">${wishlist.length?wishlist.map(home=>`<article class="search-result" data-listing-id="${home.id}" role="button" tabindex="0"><img src="${home.coverUrl||DEFAULT_AGENT_AVATAR}" alt=""><span><strong>${home.title}</strong><small>${home.city} · ${home.currency} ${home.nightlyPrice||home.monthlyPrice||'Contact agent'}</small></span></article>`).join(''):'<p class="empty-copy">Your wishlist is empty. Save a home while exploring to see it here.</p>'}</div></div></div></section>`;
  pageMain.querySelector('.agent-page-avatar')?.setAttribute('data-avatar-role','tenant');
  document.querySelector('#tenantBackHome').onclick=()=>location.href='/index.html?v=20260912-auth-bookings1#top';
  document.querySelectorAll('[data-agent-id]').forEach(button=>button.onclick=()=>openAgentProfile(button.dataset.agentId,false));
  document.querySelectorAll('.tenant-wishlist .search-result').forEach(button=>button.onclick=()=>openListing({id:button.dataset.listingId}));
  document.querySelector('#editTenantProfile').onclick=()=>openTenantProfileEditor(profile);
  document.querySelector('#tenantBookingsProfile').onclick=loadTenantBookings;
  document.querySelector('#tenantSubscriptionProfile').onclick=()=>openTenantPlans().catch(error=>showToast(`Plans could not be opened: ${error.message}`));
  window.scrollTo({top:0,behavior:'smooth'});
}
function openTenantProfileEditor(profile){openModal(`<p class="eyebrow">Tenant profile</p><h2>Edit your profile</h2><form id="tenantProfileForm"><label>Profile photo</label><input name="profilePic" type="file" accept="image/jpeg,image/png,image/webp,image/avif"><label>First name</label><input name="firstName" value="${escapeHtml(profile.firstName||'')}" maxlength="80" required><label>Last name</label><input name="lastName" value="${escapeHtml(profile.lastName||'')}" maxlength="80" required><label>Phone number</label><input name="phone" type="tel" value="${escapeHtml(profile.phone||'')}" placeholder="+255 700 000 000"><label>City or location</label><input name="city" value="${escapeHtml(profile.city||'')}" maxlength="100" placeholder="Dar es Salaam"><label>About you</label><textarea name="bio" maxlength="5000">${escapeHtml(profile.bio||'')}</textarea><p class="form-error" role="alert"></p><button class="primary" type="submit">Save profile</button></form>`);content.querySelector('#tenantProfileForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{const csrf=(await apiJson('/api/auth/csrf')).token;const photo=form.elements.profilePic.files[0];if(photo){const data=new FormData();data.append('profilePic',photo);const uploaded=await apiJson('/api/tenant/profile/photo',{method:'POST',headers:{'X-CSRF-Token':csrf},body:data});profile.avatarUrl=uploaded.avatarUrl;updateOwnProfileAvatar(uploaded.avatarUrl,'tenant')}await apiJson('/api/tenant/profile',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({firstName:form.elements.firstName.value,lastName:form.elements.lastName.value,phone:form.elements.phone.value,city:form.elements.city.value,bio:form.elements.bio.value})});closeModal();showToast('Profile updated');await openOwnTenantProfile();await updateAuthControls((await apiJson('/api/auth/me')).user)}catch(error){form.querySelector('.form-error').textContent=error.message}}}
function openOwnerProfileEditor(profile){
  openModal(`<p class="eyebrow">Owner profile</p><h2>Edit your profile</h2><form id="ownerProfileForm"><label>Profile photo</label><input name="profilePic" type="file" accept="image/jpeg,image/png,image/webp,image/avif"><label>First name</label><input name="firstName" value="${escapeHtml(profile.firstName||'')}" maxlength="80" required><label>Last name</label><input name="lastName" value="${escapeHtml(profile.lastName||'')}" maxlength="80" required><label>Phone number</label><input name="phone" type="tel" value="${escapeHtml(profile.phone||'')}" placeholder="+255 700 000 000"><label>City or location</label><input name="city" value="${escapeHtml(profile.city||'')}" maxlength="100" placeholder="Dar es Salaam"><label>About you</label><textarea name="bio" maxlength="5000">${escapeHtml(profile.bio||'')}</textarea><p class="form-error" role="alert"></p><button class="primary" type="submit">Save profile</button></form>`);
  content.querySelector('#ownerProfileForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const errorBox=form.querySelector('.form-error');
    const button=form.querySelector('button[type="submit"]');
    button.disabled=true;
    errorBox.textContent='';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const photo=form.elements.profilePic.files[0];
      if(photo){
        const data=new FormData();
        data.append('profilePic',photo);
        const uploaded=await apiJson('/api/owner/profile/photo',{method:'POST',headers:{'X-CSRF-Token':csrf},body:data});
        profile.avatarUrl=uploaded.avatarUrl;
      }
      await apiJson('/api/owner/profile',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({
        firstName:form.elements.firstName.value,
        lastName:form.elements.lastName.value,
        phone:form.elements.phone.value,
        city:form.elements.city.value,
        bio:form.elements.bio.value
      })});
      closeModal();
      showToast('Owner profile updated');
      await updateAuthControls((await apiJson('/api/auth/me')).user);
      await openOwnAgentProfile();
    }catch(error){
      errorBox.textContent=error.message;
      button.disabled=false;
    }
  };
}
async function openAgentFollowList(id,kind){const result=await apiJson(`/api/agents/${id}/${kind}`);openModal(`<p class="eyebrow">Agent network</p><h2>${kind==='followers'?'Followers':'Following'}</h2>${result.users.length?result.users.map(user=>`<button class="search-result" data-user-id="${user.id}" data-role="${user.role}">${user.role==='agent'?agentAvatar(user.profileImageUrl,user.badgeLabel,`${user.firstName} ${user.lastName}`):''}<span><strong>${user.firstName} ${user.lastName}</strong><small>${user.role==='agent'?'Open agent profile':'Makazi Go tenant'}</small></span></button>`).join(''):'<p>No profiles here yet.</p>'}`);content.querySelectorAll('[data-user-id]').forEach(button=>button.onclick=()=>{if(button.dataset.role!=='agent'){showToast('Tenant profiles are private');return}closeModal();openAgentProfile(button.dataset.userId,false)})}
function openAgentMessage(id,name){if(!requireAccount('message other members'))return;openModal(`<p class="eyebrow">Private message</p><h2>Message ${escapeHtml(name)}</h2><p>Your message will open a secure conversation with this Makazi Go member.</p><form id="messageForm"><textarea name="body" maxlength="2000" minlength="1" required placeholder="Write a respectful message"></textarea><p class="form-error" role="alert"></p><div class="auth-prompt-actions"><button class="primary" type="submit">Send message <span>→</span></button><button class="outline-btn" type="button" id="openInboxAfterMessage">Open inbox</button></div></form>`);content.querySelector('#openInboxAfterMessage').onclick=openMessages;content.querySelector('#messageForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]');button.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson('/api/messages',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({recipientId:Number(id),body:form.elements.body.value.trim()})});closeModal();showToast('Message sent securely. Open your inbox to continue the conversation.');openMessages()}catch(error){form.querySelector('.form-error').textContent=error.message;button.disabled=false}})}
async function openAgentProfileModal(id,owner=false){if(!requireAccount('view agent profiles'))return;const result=await apiJson(`/api/agents/${id}/profile`);const {profile,posts}=result;const professional=(await apiJson(`/api/agents/${id}/professional-profile`)).profile;const professionalLabels={residential_sales:'Residential sales',long_term_rentals:'Long-term rentals',short_stays:'Short stays',land:'Land',commercial:'Commercial',property_management:'Property management'};const professionalTags=[...(professional.specializations||[]).map(item=>professionalLabels[item]||item),...(professional.serviceAreas||[])];const professionalMarkup=`${professional.identityVerified?'<span class="agent-verification-tag">Identity checked</span>':''}${professional.agencyVerified?`<span class="agent-verification-tag">Verified ${escapeHtml(professional.businessType||'business')}: ${escapeHtml(professional.verifiedBusinessName||'')}</span>`:''}${professionalTags.map(item=>`<span class="agent-professional-tag">${escapeHtml(item)}</span>`).join('')}`;const reviews=Array.isArray(result.reviews)?result.reviews:[];let isFollowing=Boolean(result.following);const avatar=safeMediaUrl(profile.profileImageUrl||profile.avatarUrl);const postMarkup=posts.length?posts.map(post=>`<article class="agent-post ${post.status==='pending_review'?'agent-post-pending':''}" data-post-id="${post.id}" data-liked="${post.liked?'true':'false'}" title="${post.title}">${post.status==='pending_review'?'<span class="agent-post-status">Pending review</span>':''}${post.mediaType==='video'?`<video src="${post.coverUrl||''}" muted preload="metadata"></video>`:`<img src="${post.coverUrl||''}" alt="${post.title}" loading="lazy">`}<div class="agent-post-overlay"><button class="post-like-button" data-post-like="${post.id}" aria-label="Like post">♥</button><span><b data-post-likes>${post.likes||0}</b> likes · <b data-post-views>${post.views||0}</b> views</span></div></article>`).join(''):'<div class="agent-post-empty">No published posts yet. Create a listing and it will appear here after moderation.</div>';const reviewMarkup=reviews.length?reviews.map(review=>`<article class="listing-review"><div><strong>${escapeHtml(`${review.firstName||''} ${review.lastName||''}`.trim()||'Makazi Go guest')}</strong><span>★ ${Number(review.rating).toFixed(1)} / 5</span></div><small>${escapeHtml(review.listingTitle||'Completed stay')} · ${review.createdAt?new Date(review.createdAt).toLocaleDateString():''}</small><p>${escapeHtml(review.comment||'Guest left a rating.')}</p></article>`).join(''):'<p class="empty-copy">No published guest reviews yet.</p>';openModal(`<div class="agent-profile"><p class="eyebrow">Makazi Go agent profile</p><div class="agent-profile-head"><img class="agent-profile-avatar" src="${avatar}" alt="${profile.firstName} ${profile.lastName}"><div><h2>${profile.firstName} ${profile.lastName}${agentBadge(profile.badgeLabel)}</h2><p>${profile.bio||'Makazi Go property professional.'}</p><div class="agent-professional-tags">${professionalMarkup||'<span class="agent-professional-tag">Local property professional</span>'}</div><div class="agent-profile-stats"><span><strong>${posts.length}</strong>posts</span><span><strong>${profile.followers||0}</strong>followers</span><span><strong>${profile.following||0}</strong>following</span><span><strong>${Number(profile.agentRating||0).toFixed(1)}</strong>rating</span><span><strong>${Number(profile.agentReviewCount||0)}</strong>reviews</span></div><small>${profile.phone||'Phone not provided'} · ${profile.email||''}</small></div></div><div class="agent-profile-actions">${owner?'<button class="primary" id="createProfilePost">Create post <span>→</span></button><button class="outline-btn" id="editProfileAction">Edit profile</button>':`<button class="primary" id="messageAgentAction">✉ Message</button><button class="outline-btn" id="followAgentAction">${isFollowing?'Unfollow':'Follow agent'}</button>`}</div><h3>Guest reviews</h3><div class="agent-profile-reviews">${reviewMarkup}</div><h3>Posts</h3><div class="agent-post-grid">${postMarkup}</div></div>`);setupPostEngagement(content);content.querySelector('#followAgentAction')?.addEventListener('click',async()=>{try{const button=content.querySelector('#followAgentAction');button.disabled=true;const csrf=(await apiJson('/api/auth/csrf')).token;const result=await apiJson(`/api/agents/${id}/follow`,{method:isFollowing?'DELETE':'POST',headers:{'X-CSRF-Token':csrf}});updateAgentFollowUI(result);isFollowing=Boolean(result.following);showToast(result.following?'Agent followed':'Agent unfollowed')}catch(error){content.querySelector('#followAgentAction').disabled=false;showToast(error.message)}});content.querySelector('#messageAgentAction')?.addEventListener('click',()=>openAgentMessage(id,`${profile.firstName} ${profile.lastName}`));content.querySelector('#editProfileAction')?.addEventListener('click',()=>openAgentProfileEditor(profile));content.querySelector('#createProfilePost')?.addEventListener('click',openAgentListingForm)}
async function openAgentProfile(id,owner=false,role='agent'){
  if(owner&&!currentUser)return requireAccount('manage your agent profile');
  if(owner)document.body.classList.add('role-view');
  history.replaceState({},'',`/index.html?view=agent&agent=${encodeURIComponent(id)}`);
  const result=await apiJson(`/api/agents/${id}/profile`);
  const {profile,posts}=result;
  const reviews=Array.isArray(result.reviews)?result.reviews:[];
  let isFollowing=Boolean(result.following);
  const avatar=cacheBustUrl(safeMediaUrl(profile.profileImageUrl||profile.avatarUrl));
  const reviewMarkup=reviews.length?reviews.map(review=>`<article class="listing-review">
    <div><strong>${escapeHtml(`${review.firstName||''} ${review.lastName||''}`.trim()||'Makazi Go guest')}</strong><span>★ ${Number(review.rating).toFixed(1)} / 5</span></div>
    <small class="review-verified">Verified completed stay · ${escapeHtml(review.listingTitle||'Stay')}${review.createdAt?` · ${new Date(review.createdAt).toLocaleDateString()}`:''}</small>
    <p>${escapeHtml(review.comment||'')}</p>
    ${review.agentReply?`<div class="review-response"><strong>Agent response</strong><p>${escapeHtml(review.agentReply)}</p></div>`:''}
    ${Number(currentUser?.mainAgentId||currentUser?.id)===Number(id)&&currentUser?.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role))&&!review.agentReply?`<form class="review-response-form" data-agent-review-reply="${Number(review.id)}"><label>Reply to this review<textarea name="reply" maxlength="2000" required></textarea></label><p class="form-error" role="alert"></p><button class="outline-btn" type="submit">Publish response</button></form>`:''}
    ${currentUser&&!owner?`<button class="outline-btn" type="button" data-report-agent-review="${Number(review.id)}">Report review</button>`:''}
  </article>`).join(''):'<p class="empty-copy">No published verified guest reviews yet.</p>';
  const postMarkup=posts.length?posts.map(post=>`<article class="agent-post ${post.status==='pending_review'?'agent-post-pending':''}" data-post-id="${post.id}" data-liked="${post.liked?'true':'false'}" title="${escapeHtml(post.title)}">${post.status==='pending_review'?'<span class="agent-post-status">Pending review</span>':''}${post.mediaType==='video'?`<video src="${escapeHtml(post.coverUrl||'')}" muted preload="metadata"></video>`:`<img src="${escapeHtml(post.coverUrl||'')}" alt="${escapeHtml(post.title)}" loading="lazy">`}<div class="agent-post-overlay"><button class="post-like-button" data-post-like="${post.id}" aria-label="Like post">♥</button><span><b data-post-likes>${post.likes||0}</b> likes · <b data-post-views>${post.views||0}</b> views</span></div></article>`).join(''):'<div class="agent-post-empty">No published posts yet. Create a post and it will appear here after moderation.</div>';
  const ratingMarkup=profile.agentRating==null
    ?'<span class="muted">No published reviews</span>'
    :`<span><strong>★ ${Number(profile.agentRating).toFixed(1)}</strong>rating</span><span><strong>${Number(profile.agentReviewCount||0)}</strong>verified reviews</span>`;
  pageMain.innerHTML=`<section class="agent-page"><div class="agent-page-top"><button class="outline-btn" id="backHome">← Explore Makazi Go</button><span class="eyebrow">Makazi Go agent</span></div><div class="agent-page-hero"><img class="agent-page-avatar" src="${avatar}" alt="${escapeHtml(`${profile.firstName||''} ${profile.lastName||''}`.trim())}"><div class="agent-page-copy"><p class="eyebrow">Verified property professional</p><h1>${escapeHtml(`${profile.firstName||''} ${profile.lastName||''}`.trim())}${profile.badgeLabel?` ${agentBadge(profile.badgeLabel)}`:''}</h1><p class="agent-page-bio">${profile.agencyName?`${escapeHtml(profile.agencyName)} · `:''}${escapeHtml(profile.bio||'Curating places that feel like home.')}</p><div class="agent-page-stats">${ratingMarkup}<button class="profile-stat-link" id="postsStat"><strong>${posts.length}</strong>posts</button><button class="profile-stat-link" id="followersStat"><strong>${profile.followers||0}</strong>followers</button><button class="profile-stat-link" id="followingStat"><strong>${profile.following||0}</strong>following</button></div><p class="agent-page-contact">${escapeHtml(profile.phone||'Phone not provided')} ${profile.email?`· ${escapeHtml(profile.email)}`:''}</p><div class="agent-profile-actions">${owner?'<button class="primary" id="createProfilePost">Create post <span>→</span></button><button class="outline-btn" id="editProfileAction">Edit profile</button>':`<button class="primary" id="messageAgentAction">✉ Message</button><button class="outline-btn" id="followAgentAction">${isFollowing?'Unfollow':'Follow agent'}</button>`}</div></div></div><section class="agent-page-reviews" aria-label="Verified guest reviews"><div class="agent-page-toolbar"><h2>Guest reviews</h2><span>${Number(profile.agentReviewCount||0)} published</span></div>${reviewMarkup}</section><div class="agent-page-toolbar"><h2>Posts</h2><span>${posts.length} published ${posts.length===1?'post':'posts'}</span></div><div class="agent-post-grid">${postMarkup}</div></section>`;
  const profileAvatar=pageMain.querySelector('.agent-page-avatar');
  if(profileAvatar)profileAvatar.dataset.avatarRole=role==='property_owner'||profile.isOwner||owner&&currentUser?.activeRole==='property_owner'?'property_owner':'agent';
  setupPostEngagement(pageMain);
  document.querySelector('#backHome').onclick=()=>{location.href='/index.html?v=20260912-agent-profile6#top'};
  document.querySelector('#followersStat')?.addEventListener('click',()=>openAgentFollowList(id,'followers'));
  document.querySelector('#followingStat')?.addEventListener('click',()=>openAgentFollowList(id,'following'));
  document.querySelector('#messageAgentAction')?.addEventListener('click',()=>openAgentMessage(id,`${profile.firstName} ${profile.lastName}`));
  document.querySelector('#followAgentAction')?.addEventListener('click',async()=>{
    if(!requireAccount('follow agents'))return;
    const button=document.querySelector('#followAgentAction');
    try{
      button.disabled=true;
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const followResult=await apiJson(`/api/agents/${id}/follow`,{method:isFollowing?'DELETE':'POST',headers:{'X-CSRF-Token':csrf}});
      updateAgentFollowUI(followResult);
      isFollowing=Boolean(followResult.following);
      showToast(followResult.following?'Agent followed':'Agent unfollowed');
      button.disabled=false;
    }catch(error){button.disabled=false;showToast(error.message)}
  });
  document.querySelectorAll('[data-report-agent-review]').forEach(button=>button.addEventListener('click',async()=>{
    if(!requireAccount('report a review'))return;
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({entityType:'agent_review',entityId:Number(button.dataset.reportAgentReview),reason:'Potentially inappropriate review'})});
      button.textContent='Review reported';
      showToast('Review report submitted');
    }catch(error){button.disabled=false;showToast(error.message)}
  }));
  pageMain.querySelectorAll('[data-agent-review-reply]').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();
    const replyForm=event.currentTarget,button=replyForm.querySelector('button[type="submit"]');
    const errorBox=replyForm.querySelector('.form-error');
    button.disabled=true;
    errorBox.textContent='';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const reply=replyForm.elements.reply.value.trim();
      await apiJson(`/api/agents/${id}/reviews/${replyForm.dataset.agentReviewReply}/reply`,{
        method:'POST',
        headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify({reply})
      });
      replyForm.outerHTML=`<div class="review-response"><strong>Agent response</strong><p>${escapeHtml(reply)}</p></div>`;
    }catch(error){
      errorBox.textContent=error.message;
      button.disabled=false;
    }
  }));
  document.querySelector('#editProfileAction')?.addEventListener('click',()=>profile.isOwner&&owner?openOwnerProfileEditor(profile):openAgentProfileEditor(profile));
  document.querySelector('#createProfilePost')?.addEventListener('click',openAgentListingForm);
  window.scrollTo({top:0,behavior:'smooth'});
}
async function openVerificationOfficerWorkspace(){try{const result=await apiJson('/api/verification/listings'),listings=result.listings||[],checks=[['identity_status','Identity'],['location_status','Location'],['authority_status','Owner/agent authorization'],['documents_status','Property documents']];openModal(`<p class="eyebrow">Verification officer</p><h2>Property review queue</h2><p>Review each property check independently. Verification is not a legal title guarantee.</p>${listings.length?listings.map(listing=>`<article class="verification-review-card"><h3>${escapeHtml(listing.title)}</h3><p>${escapeHtml([listing.city,listing.region].filter(Boolean).join(', '))} ? Listing ${escapeHtml(listing.listingStatus)} ? Verification ${escapeHtml(listing.verificationStatus)}</p><div class="verification-review-checks">${checks.map(([check,label])=>`<form data-verification-check data-listing-id="${listing.id}" data-check="${check}"><strong>${label}</strong><span>Current: ${escapeHtml(listing[{identity_status:'identityStatus',location_status:'locationStatus',authority_status:'authorityStatus',documents_status:'documentsStatus'}[check]]||'not reviewed')}</span><select name="status" aria-label="${label} decision"><option value="checked">Checked</option><option value="rejected">Rejected</option></select><input name="reason" maxlength="500" placeholder="Reason required if rejected"><button class="outline-btn" type="submit">Save check</button><p class="form-error" role="alert"></p></form>`).join('')}</div></article>`).join(''):'<p class="empty-copy">No property verifications are waiting for review.</p>'}`);content.querySelectorAll('[data-verification-check]').forEach(form=>form.addEventListener('submit',async event=>{event.preventDefault();const node=event.currentTarget,error=node.querySelector('.form-error'),button=node.querySelector('button');button.disabled=true;error.textContent='';try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson(`/api/verification/listings/${node.dataset.listingId}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({check:node.dataset.check,status:node.elements.status.value,reason:node.elements.reason.value})});showToast('Property verification check recorded.');await openVerificationOfficerWorkspace()}catch(error){error.textContent=error.message;button.disabled=false}}))}catch(error){showToast(`Verification queue could not be loaded: ${error.message}`)}}
async function openProfessionalProfileTools(){
  const specializations=[
    ['residential_sales','Residential sales'],
    ['long_term_rentals','Long-term rentals'],
    ['short_stays','Short stays'],
    ['land','Land'],
    ['commercial','Commercial'],
    ['property_management','Property management']
  ];
  openModal('<section class="professional-workspace"><p class="eyebrow">Professional workspace</p><h2>Profile and performance</h2><p class="professional-workspace-intro" role="status">Loading your professional profile and analytics…</p></section>');
  modal.querySelector('.modal').classList.add('professional-workspace-modal');
  const [profileResult,businessResult,analyticsResult,planResult]=await Promise.allSettled([
    apiJson('/api/agent/professional-profile'),
    apiJson('/api/agent/business'),
    apiJson('/api/agent/analytics'),
    apiJson('/api/agent/monetization-plans')
  ]);
  const profile=profileResult.status==='fulfilled'?profileResult.value.profile||{}:{};
  const business=businessResult.status==='fulfilled'?businessResult.value.business:null;
  const analytics=analyticsResult.status==='fulfilled'?analyticsResult.value.analytics||{}:{};
  const currentPlan=planResult.status==='fulfilled'?planResult.value.currentSubscription:null;
  const analyticsError=analyticsResult.status==='rejected'?analyticsResult.reason.message:'';
  const profileError=profileResult.status==='rejected'?profileResult.reason.message:'';
  const businessError=businessResult.status==='rejected'?businessResult.reason.message:'';
  const planError=planResult.status==='rejected'?planResult.reason.message:'';
  const count=value=>Number(value||0).toLocaleString();
  const rating=value=>value==null?'No published rating':`${Number(value).toFixed(1)} / 5`;
  const alert=(message)=>message?`<p class="professional-inline-error" role="alert">${escapeHtml(message)}</p>`:'';
  const profileDisabled=profileResult.status==='rejected'?'disabled':'';
  const verifiedBusiness=business?.status==='verified';
  const kpis=analyticsError
    ? alert(`Analytics could not be loaded: ${analyticsError}`)
    : `<div class="professional-kpi-grid">
        <article class="professional-kpi"><span>Total listings</span><strong>${count(analytics.totalListings)}</strong><small>${count(analytics.publishedListings)} published</small></article>
        <article class="professional-kpi"><span>Listing views</span><strong>${count(analytics.listingViews)}</strong><small>Across your active listings</small></article>
        <article class="professional-kpi"><span>Listing likes</span><strong>${count(analytics.listingLikes)}</strong><small>Interest from marketplace visitors</small></article>
        <article class="professional-kpi"><span>Pending requests</span><strong>${count(analytics.pendingRequests)}</strong><small>${analytics.responseRate==null?'Response rate needs more completed requests':`${count(analytics.responseRate)}% response rate`}</small></article>
        <article class="professional-kpi"><span>Guest reviews</span><strong>${count(analytics.listingReviewCount)}</strong><small>${escapeHtml(rating(analytics.listingAverageRating))}</small></article>
        <article class="professional-kpi"><span>Professional reviews</span><strong>${analytics.agentReviewAnalyticsAvailable?count(analytics.agentReviewCount):'—'}</strong><small>${analytics.agentReviewAnalyticsAvailable?escapeHtml(rating(analytics.agentAverageRating)):'Available after the reputation migration is installed'}</small></article>
      </div>`;
  setSafeMarkup(content,`<section class="professional-workspace">
    <p class="eyebrow">Professional workspace</p>
    <h2>Profile and performance</h2>
    <p class="professional-workspace-intro">Keep your expertise current, monitor listing performance, and review organization requirements from one place.</p>
    ${currentUser?.roles?.includes('agent')?'<button type="button" class="outline-btn" id="professionalOrganizations">Organizations &amp; invitations</button>':''}
    ${profileError?alert(`Professional profile could not be loaded: ${profileError}`):''}
    <div class="professional-verification-status"><span class="${profile.identityVerified?'is-verified':''}">${profile.identityVerified?'Identity verified':'Identity not verified'}</span><span class="${verifiedBusiness?'is-verified':''}">${verifiedBusiness?'Organization verified':business?.status?`Organization ${escapeHtml(business.status)}`:'Organization not submitted'}</span></div>
    <section class="professional-workspace-section"><div class="professional-section-heading"><div><p class="eyebrow">Your performance</p><h3>Listing analytics</h3></div><button type="button" class="outline-btn" data-refresh-professional>Refresh data</button></div>${kpis}</section>
    <div class="professional-editor-grid">
      <form id="professionalProfileForm" class="professional-workspace-section">
        <p class="eyebrow">Your expertise</p><h3>Professional profile</h3>
        <p class="professional-help">Add the services and locations that help clients find the right professional.</p>
        <fieldset ${profileDisabled}><legend>Specializations</legend><div class="professional-specialization-grid">${specializations.map(([value,label])=>`<label><input type="checkbox" name="specializations" value="${value}" ${profile.specializations?.includes(value)?'checked':''}> ${label}</label>`).join('')}</div>
        <label>Service areas <span class="professional-help">(separate locations with commas)</span><input name="serviceAreas" maxlength="2048" value="${escapeHtml((profile.serviceAreas||[]).join(', '))}" placeholder="Dar es Salaam, Arusha"></label>
        ${alert(profileError)}
        <button class="primary" type="submit" ${profileDisabled}>Save professional profile</button></fieldset>
      </form>
      <form id="businessProfileForm" class="professional-workspace-section">
        <p class="eyebrow">Organization details</p><h3>Agency or developer verification</h3>
        <p class="professional-help">${business?`Application status: <strong>${escapeHtml(business.status)}</strong>${business.legalName?` · ${escapeHtml(business.legalName)}`:''}`:'Submit an organization profile for administrator review.'}</p>
        ${alert(businessError)}
        <fieldset ${verifiedBusiness?'disabled':''}>
          <label>Organization type<select name="businessType" required><option value="agency" ${business?.businessType==='agency'?'selected':''}>Agency</option><option value="developer" ${business?.businessType==='developer'?'selected':''}>Developer</option></select></label>
          <label>Legal name<input name="legalName" maxlength="190" required value="${escapeHtml(business?.legalName||profile.businessName||'')}"></label>
          <label>Registration number<input name="registrationNumber" maxlength="100" value="${escapeHtml(business?.registrationNumber||'')}" placeholder="Optional"></label>
          <p class="form-error" role="alert"></p>
          <button class="outline-btn" type="submit" ${verifiedBusiness?'disabled':''}>${verifiedBusiness?'Verified organization':'Submit for review'}</button>
        </fieldset>
      </form>
    </div>
    <section class="professional-workspace-section"><div class="professional-section-heading"><div><p class="eyebrow">Subscription</p><h3>Current plan</h3></div><span class="professional-plan-state">${escapeHtml(currentPlan?.status||'not loaded')}</span></div>${currentPlan?`<p class="professional-help"><strong>${escapeHtml(currentPlan.planName)}</strong> · ${escapeHtml(currentPlan.currency)} ${Number(currentPlan.amount).toLocaleString()}${currentPlan.expiresAt?` · renew by ${escapeHtml(String(currentPlan.expiresAt).slice(0,10))}`:''}</p>`:`<p class="professional-help">${escapeHtml(planError||'Your current plan could not be loaded.')}</p>`}<button type="button" class="primary" data-open-professional-plans>View details or change plan <span>→</span></button></section>
  </section>`);
  content.querySelector('[data-refresh-professional]')?.addEventListener('click',()=>void openProfessionalProfileTools());
  content.querySelector('#professionalOrganizations')?.addEventListener('click',()=>void openAgentOrganizationInvitationsScreen());
  content.querySelector('[data-open-professional-plans]')?.addEventListener('click',()=>openAgentPlans().catch(error=>showToast(`Plans could not be opened: ${error.message}`)));
  const profileForm=content.querySelector('#professionalProfileForm');
  profileForm?.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget,errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
    errorNode.textContent='';
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const selected=[...form.querySelectorAll('[name="specializations"]:checked')].map(input=>input.value);
      const serviceAreas=form.elements.serviceAreas.value.split(',').map(item=>item.trim()).filter(Boolean);
      await apiJson('/api/agent/professional-profile',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({specializations:selected,serviceAreas})});
      showToast('Professional profile updated.');
      await openProfessionalProfileTools();
    }catch(error){errorNode.textContent=error.message;button.disabled=false}
  });
  const businessForm=content.querySelector('#businessProfileForm');
  businessForm?.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget,errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
    errorNode.textContent='';
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const result=await apiJson('/api/agent/business',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({businessType:form.elements.businessType.value,legalName:form.elements.legalName.value,registrationNumber:form.elements.registrationNumber.value})});
      showToast(`Organization submitted for ${result.business.status} review.`);
      await openProfessionalProfileTools();
    }catch(error){errorNode.textContent=error.message;button.disabled=false}
  });
}
function openAgentProfileEditor(profile){openModal(`<p class="eyebrow">Agent profile</p><h2>Manage your profile</h2><form id="profileForm"><label>Profile photo</label><input name="profilePic" type="file" accept="image/jpeg,image/png,image/webp,image/avif"><label>First name</label><input name="firstName" value="${escapeHtml(profile.firstName||'')}" maxlength="80" required><label>Last name</label><input name="lastName" value="${escapeHtml(profile.lastName||'')}" maxlength="80" required><label>Phone</label><input name="phone" type="tel" value="${escapeHtml(profile.phone||'')}" placeholder="+255 700 000 000"><label>City or location</label><input name="city" value="${escapeHtml(profile.city||'')}" maxlength="100" placeholder="Dar es Salaam"><label>Bio</label><textarea name="bio" maxlength="5000">${escapeHtml(profile.bio||'')}</textarea><p class="form-error" role="alert"></p><button class="primary" type="submit">Save profile</button></form>`);content.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget,errorBox=form.querySelector('.form-error');try{const csrf=(await apiJson('/api/auth/csrf')).token;const photo=form.elements.profilePic.files[0];if(photo){const photoData=new FormData();photoData.append('profilePic',photo);const uploaded=await apiJson('/api/agent/profile/photo',{method:'POST',headers:{'X-CSRF-Token':csrf},body:photoData});profile.profileImageUrl=uploaded.profileImageUrl;updateOwnProfileAvatar(uploaded.profileImageUrl,'agent')}await apiJson('/api/agent/profile',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({firstName:form.elements.firstName.value,lastName:form.elements.lastName.value,phone:form.elements.phone.value,city:form.elements.city.value,bio:form.elements.bio.value})});closeModal();showToast('Profile updated');await updateAuthControls((await apiJson('/api/auth/me')).user);await openOwnAgentProfile()}catch(error){errorBox.textContent=error.message}})}
async function openAgentListings(){try{const result=await apiJson('/api/host/listings');openModal(`<p class="eyebrow">Agent workspace</p><h2>Your listings</h2><p class="search-note">Location or category changes return a published property to review. Archive removes a listing from discovery without deleting its records.</p><div class="listing-manager">${result.listings.length?result.listings.map(listing=>`<div class="listing-manager-row"><span><strong>${escapeHtml(listing.title)}</strong><small>${escapeHtml(listing.status.replaceAll('_',' '))} · ${escapeHtml(listing.property_verification_status||'unverified')} property checks · Updated ${new Date(listing.updated_at).toLocaleString()}</small></span><span class="listing-manager-actions"><span class="status-pill">${escapeHtml(listing.status)}</span><button type="button" class="outline-btn" data-edit-listing="${escapeHtml(listing.id)}">Edit</button><button type="button" class="outline-btn" data-archive-listing="${escapeHtml(listing.id)}">Archive</button></span></div>`).join(''):'<p class="empty-copy">You have not submitted a listing yet.</p>'}</div><button class="primary" id="newListingFromManager">List another place <span>→</span></button>`);content.querySelector('#newListingFromManager').onclick=openAgentListingForm;content.querySelectorAll('[data-edit-listing]').forEach(button=>button.addEventListener('click',()=>{const listing=result.listings.find(item=>String(item.id)===button.dataset.editListing);if(listing)openAgentListingEdit(listing)}));content.querySelectorAll('[data-archive-listing]').forEach(button=>button.addEventListener('click',async()=>{if(!window.confirm('Archive this property? It will no longer appear in discovery.'))return;button.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson(`/api/agent/listings/${encodeURIComponent(button.dataset.archiveListing)}`,{method:'DELETE',headers:{'X-CSRF-Token':csrf}});showToast('Property archived.');await openAgentListings()}catch(error){showToast(error.message);button.disabled=false}}))}catch(error){showToast(error.message)}}
function openAgentListingEdit(listing){const fields=[['title','Title',listing.title],['description','Description',listing.description,'textarea'],['propertyType','Property category',listing.property_type,'select'],['transactionType','Journey',listing.transaction_type,'journey'],['rentalMode','Rental term',listing.rental_mode,'rental'],['salePrice','Sale price (TZS)',listing.sale_price,'number'],['nightlyPrice','Nightly price (TZS)',listing.nightly_price,'number'],['monthlyPrice','Monthly price (TZS)',listing.monthly_price,'number'],['yearlyPrice','Yearly price (TZS)',listing.yearly_price,'number'],['city','City',listing.city],['region','Region',listing.region],['district','District',listing.district],['ward','Ward',listing.ward],['neighborhood','Neighborhood',listing.neighborhood],['addressLine1','Street or plot address',listing.address_line1],['bedrooms','Bedrooms',listing.bedrooms,'number'],['beds','Beds',listing.beds,'number'],['bathrooms','Bathrooms',listing.bathrooms,'number'],['maxGuests','Maximum guests',listing.max_guests,'number'],['propertySize','Property size (m²)',listing.property_size,'number'],['furnished','Furnishing',listing.furnished,'furnishing'],['plotSize','Plot size',listing.plot_size,'number'],['plotSizeUnit','Plot size unit',listing.plot_size_unit,'plot-unit'],['landUse','Land use',listing.land_use],['titleStatus','Advertiser-reported title status',listing.title_status,'title-status'],['floorArea','Commercial floor area (m²)',listing.floor_area,'number'],['commercialUse','Commercial use',listing.commercial_use,'commercial-use'],['privacyType','Privacy type',listing.privacy_type,'privacy']];const options={propertyType:[['house','House'],['apartment','Apartment'],['room','Room'],['land','Land'],['commercial','Commercial'],['hotel','Hotel'],['short_stay','Short-stay accommodation']],journey:[['sale','Buy'],['rent','Rent'],['stay','Stay'],['both','Rent and stay']],rental:[['short_term','Short stay'],['long_term','Long term'],['both','Both']],furnishing:[['furnished','Furnished'],['unfurnished','Unfurnished'],['partially_furnished','Partially furnished']], 'plot-unit':[['sqm','Square metres'],['acres','Acres'],['hectares','Hectares']],'title-status':[['unknown','Unknown'],['title_deed','Title deed reported'],['offer','Offer reported'],['customary','Customary reported'],['other','Other']], 'commercial-use':[['office','Office'],['retail','Retail'],['hospitality','Hospitality'],['warehouse','Warehouse'],['mixed_use','Mixed use'],['other','Other']],privacy:[['entire_place','Entire place'],['private_room','Private room'],['shared_room','Shared room']]};const html=fields.map(([name,label,value,type])=>{const safe=escapeHtml(value??'');if(type==='textarea')return `<label>${label}<textarea name="${name}" maxlength="8000" required>${safe}</textarea></label>`;if(type==='select'||options[type])return `<label>${label}<select name="${name}"><option value="">Not specified</option>${(options[type]||[]).map(([v,text])=>`<option value="${v}" ${String(value)===v?'selected':''}>${text}</option>`).join('')}</select></label>`;return `<label>${label}<input name="${name}" ${type==='number'?'type="number" step="any"':''} value="${safe}" ${name==='title'?'maxlength="180" required':''}></label>`}).join('');openModal(`<p class="eyebrow">Agent workspace</p><h2>Edit property</h2><p>Category-specific land and commercial details are reviewed separately. Changing its category or location restarts property checks.</p><form id="editAgentListingForm" class="listing-edit-form">${html}<p class="form-error" role="alert"></p><button class="primary" type="submit">Save changes <span>→</span></button></form>`);const form=content.querySelector('#editAgentListingForm'),category=form.elements.propertyType;category.addEventListener('change',()=>{if(category.value!=='land')for(const name of ['plotSize','plotSizeUnit','landUse','titleStatus'])if(form.elements[name])form.elements[name].value='';if(category.value!=='commercial')for(const name of ['floorArea','commercialUse'])if(form.elements[name])form.elements[name].value='';if(['land','commercial'].includes(category.value))for(const name of ['propertySize','furnished'])if(form.elements[name])form.elements[name].value=''});form.addEventListener('submit',async event=>{event.preventDefault();const button=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('.form-error');button.disabled=true;errorBox.textContent='';try{const csrf=(await apiJson('/api/auth/csrf')).token,body=Object.fromEntries(new FormData(form).entries());await apiJson(`/api/agent/listings/${encodeURIComponent(listing.id)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});showToast('Property updated and queued for review.');await openAgentListings()}catch(error){errorBox.textContent=error.message;button.disabled=false}})}
function openAgentListingForm(){openModal(`<p class="eyebrow">Agent workspace</p><h2>Create a listing</h2><p>Your registration document and at least one estate image or video are required. Search the address with OpenStreetMap so guests can find the property accurately.</p><form id="agentListingForm" enctype="multipart/form-data"><label>Title</label><input name="title" required><label>Description / caption</label><textarea name="description" required></textarea><label>Address</label><div class="location-search-row"><input name="addressLine1" id="listingAddress" required placeholder="Street address"><button class="outline-btn" type="button" id="findListingLocation">Find on map</button></div><label>City</label><input name="city" required><input type="hidden" name="latitude"><input type="hidden" name="longitude"><div class="listing-map-wrap"><div id="listingMap" aria-label="OpenStreetMap listing location"></div><p id="listingMapStatus" class="map-status">Search for the exact property address to place it on the map.</p></div><label>Bedrooms</label><input name="bedrooms" type="number" min="0" max="99" value="1"><label>Bathrooms</label><input name="bathrooms" type="number" min="0.5" max="99" step="0.5" value="1"><label>Maximum guests</label><input name="maxGuests" type="number" min="1" max="999" value="2"><label>Amenities</label><input name="amenities" maxlength="500" placeholder="Wi-Fi, Parking, Garden"><label>Rental duration</label><select name="rentalMode"><option value="short_term">Nightly</option><option value="long_term">Monthly</option><option value="both">Nightly, monthly, or yearly</option></select><label>Nightly price</label><input name="nightlyPrice" type="number" min="1" step="0.01"><label>Monthly price</label><input name="monthlyPrice" type="number" min="1" step="0.01"><label>Yearly price</label><input name="yearlyPrice" type="number" min="1" step="0.01"><label>Registration document</label><input name="document" type="file" accept=".pdf,image/jpeg,image/png" required><label>Estate image or video</label><input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm" multiple required><label>Media caption</label><input name="caption0" maxlength="255" placeholder="Describe the first image or video"><p class="form-error" role="alert"></p><button class="primary" type="submit">Submit for review <span>→</span></button></form>`);const form=content.querySelector('#agentListingForm'),mapHost=content.querySelector('#listingMap'),status=content.querySelector('#listingMapStatus'),errorBox=form.querySelector('.form-error');const map=L.map(mapHost).setView([-6.8,39.25],12);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:19}).addTo(map);let marker=null;const setLocation=(latitude,longitude,label='Exact estate location selected')=>{form.elements.latitude.value=latitude;form.elements.longitude.value=longitude;if(marker)marker.setLatLng([latitude,longitude]);else{marker=L.marker([latitude,longitude],{draggable:true}).addTo(map);marker.on('dragend',()=>{const point=marker.getLatLng();setLocation(point.lat,point.lng)})}status.textContent=`${label} (${Number(latitude).toFixed(6)}, ${Number(longitude).toFixed(6)})`;status.classList.add('map-status-success')};map.on('click',event=>setLocation(event.latlng.lat,event.latlng.lng));setTimeout(()=>map.invalidateSize(),0);content.querySelector('#findListingLocation').onclick=async()=>{const address=[form.elements.addressLine1.value,form.elements.city.value].filter(Boolean).join(', '),button=content.querySelector('#findListingLocation');if(address.length<4){status.textContent='Enter an address and city first.';return}button.disabled=true;status.textContent='Searching OpenStreetMap…';try{const result=await apiJson(`/api/agent/geocode?address=${encodeURIComponent(address)}`),location=result.location;map.setView([location.latitude,location.longitude],17);setLocation(location.latitude,location.longitude,'Search result - click the map or drag the marker to pinpoint the estate')}catch(error){status.textContent=error.message;status.classList.remove('map-status-success')}finally{button.disabled=false}};form.addEventListener('submit',async e=>{e.preventDefault();try{if(!form.elements.latitude.value)throw new Error('Search and confirm the listing location on the map first.');const csrf=await apiJson('/api/auth/csrf');await apiJson('/api/agent/listings',{method:'POST',headers:{'X-CSRF-Token':csrf.token},body:new FormData(form)});closeModal();showToast('Listing submitted for moderation.');await openOwnAgentProfile()}catch(error){errorBox.textContent=error.message}})}
openAgentListingForm = function openAgentListingFormV2(){
  openModal(`<p class="eyebrow">Agent workspace</p><h2>Create a listing</h2><p>Your registration document and at least five property photos or videos are required. Listing categories, booking options, and category-specific details are shared with the mobile app.</p><form id="agentListingForm" enctype="multipart/form-data">
    <label>Property category<select name="propertyType" required><option value="house">House</option><option value="apartment">Apartment</option><option value="room">Room</option><option value="hotel">Hotel</option><option value="land">Land</option><option value="commercial">Commercial</option><option value="venue">Venue</option></select></label>
    <input name="structureType" type="hidden" value="house">
    <label>Offer<select name="transactionType"><option value="stay">Stay</option><option value="rent">Rent</option><option value="sale">Buy</option><option value="both">Stay and rent</option></select></label>
    <input name="rentalMode" type="hidden" value="short_term">
    <label data-booking-mode>Booking mode<select name="bookingMode"><option value="request">Request approval</option><option value="instant">Instant booking</option></select></label>
    <label data-privacy>Space offered<select name="privacyType"><option value="entire_place">Entire place</option><option value="private_room">Private room</option><option value="shared_room">Shared room</option></select></label>
    <label>Title<input name="title" maxlength="180" required></label>
    <label>Description<textarea name="description" maxlength="8000" required></textarea></label>
    <label>Address<input name="addressLine1" id="listingAddress" required placeholder="Street address"></label>
    <label>City<input name="city" maxlength="100" required></label>
    <div class="form-grid"><label>Region<input name="region" maxlength="100"></label><label>District<input name="district" maxlength="100"></label></div>
    <label>Neighborhood<input name="neighborhood" maxlength="120"></label>
    <div class="location-search-row"><button class="outline-btn" type="button" id="findListingLocation">Find on map</button><button class="outline-btn" type="button" id="clearListingLocation">Remove pin</button></div>
    <input type="hidden" name="latitude"><input type="hidden" name="longitude">
    <div class="listing-map-wrap"><div id="listingMap" aria-label="Optional OpenStreetMap listing location"></div><p id="listingMapStatus" class="map-status">Optional: add a map pin so guests can view the approximate location on OpenStreetMap.</p></div>
    <div data-price="sale" hidden><label>Sale price (TZS)<input name="salePrice" type="number" min="1" step="any"></label></div>
    <div data-price="nightly"><label>Nightly price (TZS)<input name="nightlyPrice" type="number" min="1" step="any"></label></div>
    <div data-price="monthly" hidden><label>Monthly price (TZS)<input name="monthlyPrice" type="number" min="1" step="any"></label></div>
    <div data-price="yearly" hidden><label>Yearly price (TZS)<input name="yearlyPrice" type="number" min="1" step="any"></label></div>
    <div data-category-fields="standard">
      <div class="form-grid"><label>Bedrooms<input name="bedrooms" type="number" min="0" max="99" value="1"></label><label>Beds<input name="beds" type="number" min="0" max="99" value="1"></label></div>
      <label>Bathrooms<input name="bathrooms" type="number" min="0.5" max="99" step="0.5" value="1"></label>
      <label>Property size (m²)<input name="propertySize" type="number" min="0" step="any"></label>
      <label>Furnishing<select name="furnished"><option value="">Not specified</option><option value="furnished">Furnished</option><option value="partially_furnished">Partly furnished</option><option value="unfurnished">Unfurnished</option></select></label>
    </div>
    <label>Maximum guests / attendees<input name="maxGuests" type="number" min="1" max="999" value="2" required></label>
    <div data-category-fields="land" hidden>
      <label>Plot size<input name="plotSize" type="number" min="1" step="any"></label>
      <label>Plot size unit<select name="plotSizeUnit"><option value="sqm">Square metres</option><option value="acres">Acres</option><option value="hectares">Hectares</option></select></label>
      <label>Land use<input name="landUse" maxlength="120"></label>
      <label>Advertiser-reported title status<select name="titleStatus"><option value="unknown">Unknown</option><option value="title_deed">Title deed reported</option><option value="offer">Offer reported</option><option value="customary">Customary reported</option><option value="other">Other</option></select></label>
    </div>
    <div data-category-fields="commercial" hidden>
      <label>Floor area (m²)<input name="floorArea" type="number" min="1" step="any"></label>
      <label>Commercial use<select name="commercialUse"><option value="">Choose use</option><option value="office">Office</option><option value="retail">Retail</option><option value="hospitality">Hospitality</option><option value="warehouse">Warehouse</option><option value="mixed_use">Mixed use</option><option value="other">Other</option></select></label>
    </div>
    <div data-category-fields="venue" hidden>
      <label>Venue type<input name="venueType" maxlength="120"></label>
      <div class="form-grid"><label>Seated capacity<input name="seatedCapacity" type="number" min="1" step="1"></label><label>Standing capacity<input name="standingCapacity" type="number" min="1" step="1"></label></div>
      <label>Venue room count<input name="venueRoomCount" type="number" min="1" step="1"></label>
      <label>Venue amenities<input name="venueAmenities" maxlength="500" placeholder="Parking, sound system, garden"></label>
      <label>Allowed event types<input name="allowedEventTypes" maxlength="500" placeholder="Wedding, meeting, celebration"></label>
      <label>Pricing model<select name="pricingModel"><option value="hourly">Hourly</option><option value="daily">Daily</option></select></label>
      <label>Venue base price (TZS)<input name="basePrice" type="number" min="1" step="any"></label>
      <div class="form-grid"><label>Minimum hours<input name="minimumHours" type="number" min="1" step="any"></label><label>Buffer hours<input name="bufferHours" type="number" min="0" step="any"></label></div>
      <label>Noise cutoff / rules<input name="noiseCutoff" maxlength="500"></label>
      <label>Alcohol allowed<select name="alcoholAllowed"><option value="">Not specified</option><option value="yes">Allowed</option><option value="no">Not allowed</option></select></label>
      <label>Outside catering<select name="outsideCateringAllowed"><option value="">Not specified</option><option value="yes">Allowed</option><option value="no">Not allowed</option></select></label>
      <label>Opening hours as weekday JSON (optional)<textarea name="openingHours" placeholder='{"mon":{"open":"08:00","close":"22:00"}}'></textarea></label>
    </div>
    <label>Amenities<input name="amenities" maxlength="500" placeholder="Wi-Fi, Parking, Garden"></label>
    <label>Your authority to advertise<select name="advertisingAuthorization" required><option value="">Choose authority</option><option value="owner">Owner</option><option value="authorized_agent">Authorized agent</option><option value="agency">Agency</option><option value="other">Other</option></select></label>
    <label>Authority notes<textarea name="authorizationNotes" maxlength="500"></textarea></label>
    <label class="check-row"><input name="authorizationAttested" type="checkbox" value="true" required> I confirm I own or am authorized to advertise this property.</label>
    <label>Registration document<input name="document" type="file" accept=".pdf,image/jpeg,image/png" required></label>
    <label>Property photos/videos (5–10)<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm" multiple required></label>
    <p class="form-error" role="alert"></p><button class="primary" type="submit">Submit for review <span>→</span></button>
  </form>`);
  const form=content.querySelector('#agentListingForm');
  const mapHost=content.querySelector('#listingMap');
  const status=content.querySelector('#listingMapStatus');
  const errorBox=form.querySelector('.form-error');
  const propertyType=form.elements.propertyType;
  const transactionType=form.elements.transactionType;
  const setCategory=()=>{
    const category=propertyType.value;
    form.elements.structureType.value=category==='land'?'land_plot':category;
    if(['land','commercial'].includes(category)&&['stay','both'].includes(transactionType.value)){
      transactionType.value='rent';
      form.elements.nightlyPrice.value='';
    }
    if(category==='venue'&&form.elements.maxGuests.value==='2')form.elements.maxGuests.value='100';
    form.querySelectorAll('[data-category-fields]').forEach(group=>{
      group.hidden=group.dataset.categoryFields!==category
        && !(group.dataset.categoryFields==='standard'&&!['land','commercial','venue'].includes(category));
    });
    const showPrivacy=!['land','commercial'].includes(category);
    form.querySelector('[data-privacy]').hidden=!showPrivacy;
    updateJourney();
  };
  const updateJourney=()=>{
    const kind=transactionType.value;
    form.elements.rentalMode.value=kind==='sale'||kind==='rent'?'long_term':kind==='both'?'both':'short_term';
    const priceVisibility={sale:kind==='sale',nightly:['stay','both'].includes(kind),monthly:['rent','both'].includes(kind),yearly:['rent','both'].includes(kind)};
    Object.entries(priceVisibility).forEach(([name,visible])=>{
      const wrapper=form.querySelector(`[data-price="${name}"]`);
      wrapper.hidden=!visible;
      wrapper.querySelector('input').required=name==='sale'||name==='nightly'&&visible;
      if(!visible)wrapper.querySelector('input').value='';
    });
    const shortStay=['stay','both'].includes(kind);
    form.elements.bookingMode.closest('[data-booking-mode]').hidden=!shortStay;
    if(!shortStay)form.elements.bookingMode.value='request';
  };
  propertyType.addEventListener('change',setCategory);
  transactionType.addEventListener('change',updateJourney);
  setCategory();
  const map=L.map(mapHost).setView([-6.8,39.25],12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:19}).addTo(map);
  let marker=null;
  const setLocation=(latitude,longitude,label='Exact estate location selected')=>{
    form.elements.latitude.value=latitude;
    form.elements.longitude.value=longitude;
    if(marker)marker.setLatLng([latitude,longitude]);
    else{
      marker=L.marker([latitude,longitude],{draggable:true}).addTo(map);
      marker.on('dragend',()=>{const point=marker.getLatLng();setLocation(point.lat,point.lng)});
    }
    status.textContent=`${label} (${Number(latitude).toFixed(6)}, ${Number(longitude).toFixed(6)})`;
    status.classList.add('map-status-success');
  };
  content.querySelector('#clearListingLocation').onclick=()=>{
    form.elements.latitude.value='';
    form.elements.longitude.value='';
    if(marker){map.removeLayer(marker);marker=null}
    status.textContent='No map pin set. Guests will not see an OpenStreetMap location link.';
    status.classList.remove('map-status-success');
  };
  map.on('click',event=>setLocation(event.latlng.lat,event.latlng.lng));
  setTimeout(()=>map.invalidateSize(),0);
  content.querySelector('#findListingLocation').onclick=async()=>{
    const address=[form.elements.addressLine1.value,form.elements.city.value].filter(Boolean).join(', ');
    const button=content.querySelector('#findListingLocation');
    if(address.length<4){status.textContent='Enter an address and city first.';return}
    button.disabled=true;
    status.textContent='Searching OpenStreetMap…';
    try{
      const result=await apiJson(`/api/agent/geocode?address=${encodeURIComponent(address)}`);
      map.setView([result.location.latitude,result.location.longitude],17);
      setLocation(result.location.latitude,result.location.longitude,'Search result - click the map or drag the marker to pinpoint the estate');
    }catch(error){status.textContent=error.message;status.classList.remove('map-status-success')}
    finally{button.disabled=false}
  };
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button[type="submit"]');
    button.disabled=true;
    errorBox.textContent='';
    try{
      const media=Array.from(form.elements.media.files||[]);
      if(media.length<5||media.length>10)throw new Error('Choose between five and ten property photos or videos.');
      if(transactionType.value==='rent'&&!form.elements.monthlyPrice.value&&!form.elements.yearlyPrice.value)throw new Error('Enter a monthly or yearly rental price.');
      if(transactionType.value==='both'&&!form.elements.monthlyPrice.value&&!form.elements.yearlyPrice.value)throw new Error('Enter a monthly or yearly rental price for the long-term option.');
      const details={};
      const detailNames=['venueType','seatedCapacity','standingCapacity','venueRoomCount','venueAmenities','allowedEventTypes','noiseCutoff','alcoholAllowed','outsideCateringAllowed','bufferHours','pricingModel','basePrice','minimumHours','openingHours'];
      const numericDetails=new Set(['seatedCapacity','standingCapacity','venueRoomCount','bufferHours','basePrice','minimumHours']);
      detailNames.forEach(name=>{
        const value=String(form.elements[name]?.value||'').trim();
        if(value)details[name]=numericDetails.has(name)?Number(value):value;
      });
      if(propertyType.value==='venue'){
        const capacity=Math.max(Number(details.seatedCapacity||0),Number(details.standingCapacity||0));
        if(!details.venueType||capacity<1||!Number.isFinite(capacity)||Number(form.elements.maxGuests.value)<capacity)throw new Error('Enter a venue type and capacities no greater than the maximum attendee count.');
        if(!Number.isFinite(Number(details.basePrice))||Number(details.basePrice)<=0)throw new Error('Enter a positive venue base price.');
        if(form.elements.openingHours.value.trim()){
          const hours=JSON.parse(form.elements.openingHours.value);
          if(!hours||typeof hours!=='object'||Array.isArray(hours))throw new Error('Opening hours must be valid weekday JSON.');
        }
      }
      const body=new FormData(form);
      body.set('categoryDetails',JSON.stringify(details));
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/agent/listings',{method:'POST',headers:{'X-CSRF-Token':csrf},body});
      closeModal();
      showToast('Listing submitted for moderation.');
      await openOwnAgentProfile();
    }catch(error){errorBox.textContent=error instanceof Error?error.message:'The listing could not be submitted.';button.disabled=false}
  });
};

async function loadTenantBookings(){
  const result=await apiJson('/api/account/bookings');
  const statusLabel={pending:'Request sent - awaiting agent review',payment_pending:'Approved - payment required',confirmed:'Confirmed',declined:'Declined',cancelled:'Cancelled',completed:'Completed',lapsed:'Expired - no response within 24 hours'};
  const formatAppointment=value=>{
    const normalized=String(value||'').replace(' ','T');
    const date=normalized?new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(normalized)?normalized:`${normalized}Z`):null;
    return date&&Number.isFinite(date.getTime())?date.toLocaleString():'time not provided';
  };
  openModal(`<p class="eyebrow">Tenant workspace</p><h2>My bookings</h2><p class="search-note">Your booking requests and their latest status are loaded directly from Makazi Go. Agents review pending requests and you will be notified when they decide.</p>${result.bookings.length?result.bookings.map(booking=>{
    const isViewing=booking.booking_kind==='viewing';
    const isVenue=booking.booking_kind==='venue';
    const venueTime=[booking.start_time,booking.end_time].filter(Boolean).map(value=>String(value).slice(0,5)).join('–');
    const schedule=isViewing?`Viewing requested · ${formatAppointment(booking.appointment_at)}`:isVenue?`Venue · ${booking.check_in}${venueTime?` · ${venueTime}`:''}${booking.event_type?` · ${booking.event_type}`:''}`:`Stay · ${booking.check_in} to ${booking.check_out}`;
    const amount=isViewing?'No accommodation charge':`${booking.currency} ${booking.total_amount}`;
    const reviewActions=booking.booking_kind==='stay'&&booking.status==='completed'?`${booking.listing_review_id?`<small>Property review · ${escapeHtml(booking.listing_review_status||'submitted')}</small><button class="outline-btn" data-booking-review="${Number(booking.id)}" data-listing-id="${Number(booking.listing_id)}" data-agent-id="${Number(booking.agent_id)}" data-review-kind="property" data-review-id="${Number(booking.listing_review_id)}" data-rating="${Number(booking.listing_review_rating||5)}" data-comment="${escapeHtml(booking.listing_review_comment||'')}">Edit property review</button>`:`<button class="outline-btn" data-booking-review="${Number(booking.id)}" data-listing-id="${Number(booking.listing_id)}" data-agent-id="${Number(booking.agent_id)}" data-review-kind="property">Review property</button>`}${booking.agent_review_id?`<small>Agent review · ${escapeHtml(booking.agent_review_status||'submitted')}</small><button class="outline-btn" data-booking-review="${Number(booking.id)}" data-listing-id="${Number(booking.listing_id)}" data-agent-id="${Number(booking.agent_id)}" data-review-kind="agent" data-review-id="${Number(booking.agent_review_id)}" data-rating="${Number(booking.agent_review_rating||5)}" data-comment="${escapeHtml(booking.agent_review_comment||'')}">Edit agent review</button>`:`<button class="outline-btn" data-booking-review="${Number(booking.id)}" data-listing-id="${Number(booking.listing_id)}" data-agent-id="${Number(booking.agent_id)}" data-review-kind="agent">Review agent</button>`}`:'';
    const canPay=['stay','venue'].includes(booking.booking_kind)&&['payment_pending','confirmed','completed'].includes(booking.status)&&['unpaid','failed'].includes(booking.payment_status);
    const hasPendingPayment=Boolean(booking.pending_payment_order_id);
    const paymentActions=canPay?`<span class="booking-payment"><strong>Payment due · ${escapeHtml(booking.currency)} ${escapeHtml(booking.total_amount)}</strong>${result.onlinePaymentAvailable?hasPendingPayment?`${booking.pending_payment_method==='hosted'&&booking.pending_payment_checkout_url?`<button class="outline-btn" data-payment-url="${escapeHtml(booking.pending_payment_checkout_url)}">Continue to Selcom</button>`:''}<button class="outline-btn" data-payment-check="${escapeHtml(booking.pending_payment_order_id)}">Check payment status</button>`:`<button class="primary" data-start-payment="${Number(booking.id)}" data-payment-method="hosted">Pay securely with Selcom</button><button class="outline-btn" data-start-payment="${Number(booking.id)}" data-payment-method="wallet_push">Pay by mobile money</button>`:hasPendingPayment?'<small>A Selcom payment is already in progress. Contact support before arranging another payment.</small>':'<small>Online payments are not available yet. Coordinate payment directly with the property owner. This booking remains unpaid until receipt is recorded.</small>'}</span>`:'';
    const canCancel=['pending','payment_pending','confirmed'].includes(booking.status)&&['unpaid','failed'].includes(booking.payment_status)&&!hasPendingPayment;
    const statusText=booking.status==='confirmed'&&['stay','venue'].includes(booking.booking_kind)&&booking.payment_status!=='paid'?'Confirmed · payment due':statusLabel[booking.status]||booking.status.replaceAll('_',' ');
    return `<div class="feature-list booking-card"><div><b class="booking-status ${escapeHtml(booking.status)}">${escapeHtml(statusText)}</b><span><strong>${escapeHtml(booking.title)}</strong><small>${escapeHtml(schedule)} · ${escapeHtml(amount)} · ${escapeHtml(booking.booking_code||'Booking request')}</small></span>${paymentActions}${booking.booking_kind==='stay'&&['pending','confirmed'].includes(booking.status)?`<button class="outline-btn" data-reschedule-booking="${Number(booking.id)}">Reschedule</button>`:''}${reviewActions}${canCancel?`<button class="outline-btn" data-cancel-booking="${Number(booking.id)}">Cancel request</button>`:''}</div></div>`;
  }).join(''):'<p class="empty-copy">You have no bookings yet. Search for a published home to send a request.</p>'}`);
  content.querySelectorAll('[data-cancel-booking]').forEach(button=>button.onclick=async()=>{
    if(!window.confirm('Cancel this booking request?'))return;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson(`/api/bookings/${button.dataset.cancelBooking}/cancel`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({reason:'Cancelled by tenant'})});
      showToast('Booking request cancelled');
      await loadTenantBookings();
    }catch(error){showToast(error.message)}
  });
  content.querySelectorAll('[data-start-payment]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const payment=await apiJson(`/api/bookings/${button.dataset.startPayment}/payments`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({method:button.dataset.paymentMethod})});
      if(payment.method==='hosted'&&payment.checkoutUrl){
        const checkoutUrl=new URL(payment.checkoutUrl);
        if(checkoutUrl.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');
        window.location.assign(checkoutUrl.toString());
        return;
      }
      showToast(payment.message||'Approve the payment request on your phone');
      await loadTenantBookings();
    }catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelectorAll('[data-payment-url]').forEach(button=>button.onclick=()=>{
    try{
      const checkoutUrl=new URL(button.dataset.paymentUrl);
      if(checkoutUrl.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');
      window.location.assign(checkoutUrl.toString());
    }catch(error){showToast(error.message)}
  });
  content.querySelectorAll('[data-payment-check]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const payment=await apiJson(`/api/payments/selcom/${encodeURIComponent(button.dataset.paymentCheck)}`);
      showToast(payment.status==='succeeded'?'Payment complete — your booking is confirmed':payment.status==='failed'?'Payment was not completed. You can try another method.':'Payment is still processing');
      await loadTenantBookings();
    }catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelectorAll('[data-reschedule-booking]').forEach(button=>button.onclick=()=>openRescheduleBooking(button.dataset.rescheduleBooking));
  content.querySelectorAll('[data-booking-review]').forEach(button=>button.onclick=()=>openBookingReview(
    button.dataset.bookingReview,
    button.dataset.listingId,
    button.dataset.agentId,
    button.dataset.reviewKind,
    button.dataset.reviewId||null,
    Number(button.dataset.rating||5),
    button.dataset.comment||''
  ));
}
function openRescheduleBooking(id){openModal(`<p class="eyebrow">Booking change</p><h2>Reschedule request</h2><form id="rescheduleForm"><label>New check-in<input name="checkIn" type="date" required></label><label>New check-out<input name="checkOut" type="date" required></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Request new dates</button></form>`);content.querySelector('#rescheduleForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson(`/api/bookings/${id}/reschedule`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({checkIn:form.elements.checkIn.value,checkOut:form.elements.checkOut.value})});closeModal();showToast('Reschedule request sent');await loadTenantBookings()}catch(error){form.querySelector('.form-error').textContent=error.message}}}
function openBookingReview(bookingId,listingId,agentId,kind,reviewId=null,rating=5,comment=''){
  const isAgentReview=kind==='agent';
  const reviewName=isAgentReview?'your agent':'the property';
  const action=reviewId?'Update review':'Submit review';
  openModal(`<p class="eyebrow">Verified guest review</p><h2>${reviewId?'Edit review of':'Review'} ${reviewName}</h2><p class="search-note">Reviews are checked by our team before they appear publicly. Comments are optional.</p><form id="bookingReviewForm"><label>Rating<select name="rating">${[[5,'Excellent'],[4,'Good'],[3,'Average'],[2,'Poor'],[1,'Very poor']].map(([value,label])=>`<option value="${value}" ${Number(rating)===value?'selected':''}>${value} — ${label}</option>`).join('')}</select></label><label>Optional comment<textarea name="comment" maxlength="5000">${escapeHtml(comment)}</textarea></label><p class="form-error" role="alert"></p><button class="primary" type="submit">${action}</button></form>`);
  content.querySelector('#bookingReviewForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget,button=form.querySelector('button[type="submit]');
    button.disabled=true;
    button.textContent=reviewId?'Updating…':'Submitting…';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const endpoint=isAgentReview?`/api/agents/${agentId}/reviews`:`/api/listings/${listingId}/reviews`;
      await apiJson(reviewId?`${endpoint}/${reviewId}`:endpoint,{
        method:reviewId?'PATCH':'POST',
        headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},
        body:JSON.stringify({...(reviewId?{}:{bookingId}),rating:Number(form.elements.rating.value),comment:form.elements.comment.value})
      });
      closeModal();
      showToast(reviewId?'Review updated and sent for moderation':'Review submitted for moderation');
      await loadTenantBookings();
    }catch(error){
      form.querySelector('.form-error').textContent=error.message;
      button.disabled=false;
      button.textContent=action;
    }
  };
}
async function loadAgentBookings(){
  const result=await apiJson('/api/agent/bookings');
  const timeLabel=value=>{
    const normalized=String(value||'').replace(' ','T');
    const date=normalized?new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(normalized)?normalized:`${normalized}Z`):null;
    return date&&Number.isFinite(date.getTime())?date.toLocaleString():'time not provided';
  };
  openModal(`<p class="eyebrow">Agent workspace</p><h2>Booking requests</h2>${result.bookings.length?result.bookings.map(booking=>{
    const isViewing=booking.bookingKind==='viewing';
    const isVenue=booking.bookingKind==='venue';
    const venueTime=[booking.startTime,booking.endTime].filter(Boolean).map(value=>String(value).slice(0,5)).join('–');
    const schedule=isViewing?`Viewing requested · ${timeLabel(booking.appointmentAt)}`:isVenue?`Venue · ${booking.checkIn}${venueTime?` · ${venueTime}`:''}${booking.eventType?` · ${booking.eventType}`:''} · ${booking.guests} guest(s)`:`Stay · ${booking.checkIn} to ${booking.checkOut} · ${booking.guests} guest(s)`;
    const total=isViewing?'No accommodation charge':`${booking.currency} ${booking.totalAmount}`;
    const guestName=`${booking.firstName||''} ${booking.lastName||''}`.trim()||'Makazi Go member';
    const offlinePaymentDue=['stay','venue'].includes(booking.bookingKind)&&['confirmed','completed','payment_pending'].includes(booking.status)&&booking.payment_status!=='paid';
    const canRecordOffline=booking.canRecordOfflinePayment&&offlinePaymentDue&&['unpaid','failed'].includes(booking.payment_status)&&!booking.pendingPaymentOrderId;
    return `<div class="booking-request"><div><strong>${escapeHtml(booking.title)}</strong><small>${escapeHtml(guestName)} · ${escapeHtml(booking.email||booking.phone||'Contact available in profile')}<br>${escapeHtml(schedule)} · ${escapeHtml(total)} · ${escapeHtml(booking.status)}${['stay','venue'].includes(booking.bookingKind)?` · payment ${escapeHtml(booking.payment_status||'unpaid')}`:''}</small></div>${booking.status==='pending'?`<div class="booking-actions"><button class="primary" data-booking-decision="${Number(booking.id)}" data-status="confirmed">Approve</button><button class="outline-btn" data-booking-decision="${Number(booking.id)}" data-status="declined">Decline</button><button class="icon-btn" data-booking-message="${Number(booking.tenantId)}" data-name="${escapeHtml(guestName)}" aria-label="Message ${escapeHtml(guestName)}">✉</button></div>`:canRecordOffline?`<div class="booking-actions"><span class="booking-status">Payment due</span><button class="outline-btn" data-offline-payment="${Number(booking.id)}">Record offline payment</button></div>`:`<span class="booking-status">${escapeHtml(booking.status)}</span>`}</div>`;
  }).join(''):'<p class="empty-copy">No booking requests yet.</p>'}`);
  content.querySelectorAll('[data-booking-decision]').forEach(button=>button.onclick=async()=>{
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const decision=await apiJson(`/api/agent/bookings/${button.dataset.bookingDecision}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status:button.dataset.status})});
      showToast(button.dataset.status!=='confirmed'?'Booking declined and tenant notified':decision.bookingStatus==='payment_pending'?'Booking approved. The guest can now pay securely.':'Booking approved. It remains unpaid; coordinate payment directly with the guest.');
      await loadAgentBookings();
    }catch(error){showToast(error.message)}
  });
  content.querySelectorAll('[data-offline-payment]').forEach(button=>button.onclick=async()=>{
    const booking=result.bookings.find(item=>Number(item.id)===Number(button.dataset.offlinePayment));
    if(!booking||!window.confirm(`Record the full ${booking.currency} ${Number(booking.totalAmount).toLocaleString()} offline payment as received? This does not charge the guest.`))return;
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson(`/api/bookings/${button.dataset.offlinePayment}/offline-payment`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({})});
      showToast('Offline payment recorded and guest notified');
      await loadAgentBookings();
    }catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelectorAll('[data-booking-message]').forEach(button=>button.onclick=()=>openAgentMessage(button.dataset.bookingMessage,button.dataset.name));
}
async function openAgentPlans(audience){
  const audienceQuery=audience?`?audience=${encodeURIComponent(audience)}`:'';
  const [catalog,subscriptionResult]=await Promise.all([
    apiJson(`/api/agent/monetization-plans${audienceQuery}`),
    apiJson(`/api/agent/subscriptions${audienceQuery}`)
  ]);
  const subscriptions=subscriptionResult.subscriptions||[];
  openModal(`<p class="eyebrow">Professional services</p><h2>Plans &amp; subscriptions</h2><p class="search-note">Plan charges are processed by Selcom after you choose a checkout method. Subscription renewals are manual; Makazi Go does not charge automatically.</p>${!catalog.checkoutAvailable?'<p class="form-error">Selcom checkout is not configured. Contact the platform administrator before accepting payments.</p>':''}${subscriptions.length?`<div class="subagent-list">${subscriptions.map(item=>`<div class="subagent-row"><span><strong>${escapeHtml(item.planName)}</strong><small>${escapeHtml(item.currency)} ${escapeHtml(item.amount)} · ${escapeHtml(item.billingInterval)} · ${escapeHtml(item.status.replaceAll('_',' '))}${item.expiresAt?` · expires ${escapeHtml(String(item.expiresAt).slice(0,10))}`:''}</small></span>${item.pendingPaymentOrderId?`<span class="booking-actions">${item.pendingPaymentMethod==='hosted'&&item.pendingPaymentCheckoutUrl?`<button class="outline-btn" data-plan-url="${escapeHtml(item.pendingPaymentCheckoutUrl)}">Continue checkout</button>`:''}<button class="outline-btn" data-plan-check="${escapeHtml(item.pendingPaymentOrderId)}">Check payment</button></span>`:''}</div>`).join('')}</div>`:'<p class="empty-copy">You do not have any plan purchases yet.</p>'}${catalog.plans?.length?`<div class="subagent-list">${catalog.plans.map(plan=>`<div class="subagent-row"><span><strong>${escapeHtml(plan.name)}</strong><small>${escapeHtml(plan.description)} · ${escapeHtml(plan.currency)} ${escapeHtml(plan.priceAmount)} / ${escapeHtml(plan.billingInterval.replace('_',' '))}</small></span>${catalog.checkoutAvailable?`<span class="booking-actions"><button class="primary" data-plan-purchase="${escapeHtml(plan.planKey)}" data-payment-method="hosted">Pay with Selcom</button><button class="outline-btn" data-plan-purchase="${escapeHtml(plan.planKey)}" data-payment-method="wallet_push">Mobile money</button></span>`:''}</div>`).join('')}</div>`:'<p class="empty-copy">No plans are enabled for your professional account yet.</p>'}`);
  catalog.plans?.filter(plan=>Number(plan.priceAmount)===0).forEach(plan=>{
    const purchaseButton=[...content.querySelectorAll('[data-plan-purchase]')].find(button=>button.dataset.planPurchase===plan.planKey);
    const row=purchaseButton?.closest('.subagent-row');
    row?.querySelector('.booking-actions')?.remove();
    row?.querySelector('span')?.insertAdjacentHTML('beforeend','<small>Freemium is activated automatically.</small>');
  });
  content.querySelectorAll('[data-plan-purchase]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const checkout=await apiJson(`/api/agent/monetization-plans/${encodeURIComponent(button.dataset.planPurchase)}/checkout`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({method:button.dataset.paymentMethod})});
      if(checkout.method==='hosted'&&checkout.checkoutUrl){
        const url=new URL(checkout.checkoutUrl);
        if(url.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');
        location.assign(url.toString());
        return;
      }
      showToast(checkout.message||'Approve the payment request on your phone');
      await openAgentPlans(audience);
    }catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelectorAll('[data-plan-url]').forEach(button=>button.onclick=()=>{
    try{
      const url=new URL(button.dataset.planUrl);
      if(url.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');
      location.assign(url.toString());
    }catch(error){showToast(error.message)}
  });
  content.querySelectorAll('[data-plan-check]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const payment=await apiJson(`/api/payments/selcom/${encodeURIComponent(button.dataset.planCheck)}`);
      showToast(payment.status==='succeeded'?'Professional plan activated':payment.status==='failed'?'Payment was not completed':'Payment is still processing');
      await openAgentPlans(audience);
    }catch(error){showToast(error.message);button.disabled=false}
  });
}
async function openMessages(){try{const result=await apiJson('/api/messages');openModal(`<p class="eyebrow">Makazi Go inbox</p><h2>Your messages</h2><p class="modal-intro">Continue conversations with tenants and agents from one secure inbox.</p><div class="message-list">${result.conversations.length?result.conversations.map(item=>`<button class="message-thread ${Number(item.unread)>0?'unread':''}" data-conversation-id="${item.conversationId}" data-recipient-id="${item.otherUserId}"><span><strong>${escapeHtml(item.otherDisplayName||[item.otherFirstName,item.otherLastName].filter(Boolean).join(' ')||'Makazi Go member')}</strong><small>${escapeHtml(item.lastMessage||'No messages yet')}</small></span><time>${item.lastMessageAt?new Date(item.lastMessageAt).toLocaleString():''}</time></button>`).join(''):'<p class="empty-copy">Your inbox is empty. Open an agent profile to start a conversation.</p>'}</div>`);content.querySelectorAll('[data-conversation-id]').forEach(thread=>thread.addEventListener('click',()=>openConversation(thread.dataset.conversationId,thread.querySelector('strong').textContent,thread.dataset.recipientId)))}catch(error){showToast(error.message)}}
async function openPendingEmailAction(roles=[]){
  const raw=sessionStorage.getItem('makazigo.pendingEmailAction');
  if(!raw)return false;
  sessionStorage.removeItem('makazigo.pendingEmailAction');
  let action;
  try{action=JSON.parse(raw)}catch{showToast('The email link could not be opened. Please use the notification center.','error');return true}
  if(action.type==='booking'&&Number.isSafeInteger(action.id)&&action.id>0)await openBookingDetails(action.id);
  else if(action.type==='conversation'&&Number.isSafeInteger(action.id)&&action.id>0){
    const inbox=await apiJson('/api/messages');
    const conversation=inbox.conversations.find(item=>Number(item.id||item.conversationId)===action.id);
    if(conversation)await openConversation(action.id,conversation.otherDisplayName,conversation.otherUserId);
    else await openMessages();
  }else if(action.type==='messages')await openMessages();
  else if(action.type==='notifications')await openNotifications();
  else if(action.type==='plans'){
    if(roles.some(role=>['agent','property_owner','agency','developer'].includes(role)))await openAgentPlans();
    else if(roles.includes('tenant'))await openTenantPlans();
    else showToast('No subscription plans are available for this account.');
  }else return false;
  return true;
}
async function refreshMessageBadge(){
  const badge=document.querySelector('#messageBadge');
  if(!badge||!currentUser)return;
  try{
    const result=await apiJson('/api/messages/unread-count');
    badge.textContent=result.unread>99?'99+':String(result.unread||0);
    badge.hidden=!result.unread;
  }catch(error){console.warn('Message unread count unavailable:',error.message)}
}
async function openConversation(id,name='',recipientId=''){
  try{
    const result=await apiJson(`/api/messages/${id}`);
    const otherMessage=result.messages.find(message=>Number(message.senderId)!==Number(currentUser?.id));
    name=name||[otherMessage?.firstName,otherMessage?.lastName].filter(Boolean).join(' ')||'Makazi Go member';
    recipientId=recipientId||otherMessage?.senderId;
    openModal(`<p class="eyebrow">Conversation</p><h2>${escapeHtml(name)}</h2><p class="conversation-participants"><strong>From:</strong> ${escapeHtml(name)} <span>↔</span> <strong>To:</strong> ${escapeHtml(currentUser?.firstName||'You')} ${escapeHtml(currentUser?.lastName||'')}</p><div class="conversation-list">${result.messages.map(message=>`<div class="conversation-message ${Number(message.senderId)===Number(currentUser?.id)?'mine':''}"><p>${escapeHtml(message.body)}</p><small>${new Date(message.createdAt).toLocaleString()}</small></div>`).join('')}</div><form id="replyMessageForm"><textarea name="body" maxlength="2000" required placeholder="Write a reply to ${escapeHtml(name)}"></textarea><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" type="submit">Send reply <span>→</span></button></form>`);
    const conversationList=content.querySelector('.conversation-list');
    if(conversationList)conversationList.dataset.conversationId=String(id);
    void refreshMessageBadge();
    content.querySelector('#replyMessageForm').addEventListener('submit',async event=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('[type="submit"]');
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson('/api/messages',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({recipientId:Number(recipientId),body:form.elements.body.value.trim()})});
        await openConversation(id,name,recipientId);
      }catch(error){form.querySelector('.form-error').textContent=error.message;button.disabled=false}
    });
  }catch(error){showToast(`Conversation could not be loaded: ${error.message}`,'error')}
}
async function openBookingDetails(id){try{const result=await apiJson(`/api/bookings/${encodeURIComponent(id)}`),booking=result.booking;const appointment=String(booking.appointmentAt||'').replace(' ','T');const appointmentDate=appointment?new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(appointment)?appointment:`${appointment}Z`):null;const appointmentLabel=appointmentDate&&Number.isFinite(appointmentDate.getTime())?appointmentDate.toLocaleString():'time not provided';const venueTime=[booking.startTime,booking.endTime].filter(Boolean).map(value=>String(value).slice(0,5)).join('–');const schedule=booking.bookingKind==='viewing'?`Viewing requested for ${appointmentLabel}`:booking.bookingKind==='venue'?`Venue ${booking.checkIn}${venueTime?` · ${venueTime}`:''}${booking.eventType?` · ${booking.eventType}`:''} · ${booking.guests} guest(s)`:`Stay ${booking.checkIn} to ${booking.checkOut} · ${booking.guests} guest(s)`;const kindLabel=booking.bookingKind==='viewing'?'Property viewing':booking.bookingKind==='venue'?'Venue booking':'Stay booking';openModal(`<p class="eyebrow">${kindLabel}</p><h2>${escapeHtml(booking.title)}</h2><div class="feature-list"><div><b>${escapeHtml(booking.status)}</b><span><strong>${escapeHtml(booking.bookingCode)}</strong><small>${escapeHtml(schedule)}<br>${escapeHtml(booking.city||'')} · ${escapeHtml(booking.addressLine1||'')}</small></span></div><div><b>Guest</b><span><strong>${escapeHtml(`${booking.firstName||''} ${booking.lastName||''}`.trim()||'Makazi Go member')}</strong><small>${escapeHtml(booking.email||booking.phone||'Contact through messages')}</small></span></div></div>${currentUser?.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role))&&booking.status==='pending'?'<div class="booking-actions"><button class="primary" id="approveBooking">Approve</button><button class="outline-btn" id="declineBooking">Decline</button></div>':''}`);content.querySelector('#approveBooking')?.addEventListener('click',()=>decideBooking(booking.id,'confirmed'));content.querySelector('#declineBooking')?.addEventListener('click',()=>decideBooking(booking.id,'declined'))}catch(error){showToast(error.message)}}
async function decideBooking(id,status){try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson(`/api/agent/bookings/${id}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status})});closeModal();showToast(status==='confirmed'?'Booking approved. The guest must pay to confirm the stay.':'Booking declined and tenant notified');await loadAgentBookings()}catch(error){showToast(error.message)}}
async function openNotifications(){
  try{
    dismissNotificationPrompt();
    const pageLimit=40;
    const result=await apiJson(`/api/notifications?page=1&limit=${pageLimit}`);
    openModal(`<section class="notification-center"><header class="notification-center-header"><p class="eyebrow">Your Makazi Go updates</p><h2>Notifications</h2><p class="modal-intro">Booking, account, organization, and property activity in one place. Messages stay in your separate inbox.</p><span class="notification-center-count">${Number(result.unread)||0} unread</span></header><div class="notification-center-list">${result.notifications.length?result.notifications.map(liveNotificationMarkup).join(''):'<p class="empty-copy">You are all caught up. New updates will appear here.</p>'}</div><button class="outline-btn notification-load-more" id="loadOlderNotifications" type="button" ${result.notifications.length<pageLimit?'hidden':''}>Load older notifications</button></section>`);
    const notificationList=content.querySelector('.notification-center-list');
    wireLiveNotificationActions(content);
    const loadOlderButton=content.querySelector('#loadOlderNotifications');
    let page=1;
    loadOlderButton?.addEventListener('click',async()=>{
      if(loadOlderButton.disabled)return;
      loadOlderButton.disabled=true;
      loadOlderButton.textContent='Loading…';
      try{
        const nextPage=page+1;
        const older=await apiJson(`/api/notifications?page=${nextPage}&limit=${pageLimit}`);
        const existingIds=new Set([...notificationList.querySelectorAll('.notification-item')].map(item=>Number(item.dataset.notificationId)));
        const unseen=older.notifications.filter(item=>!existingIds.has(Number(item.id)));
        notificationList.insertAdjacentHTML('beforeend',unseen.map(liveNotificationMarkup).join(''));
        page=nextPage;
        wireLiveNotificationActions(notificationList);
        loadOlderButton.hidden=older.notifications.length<pageLimit;
        loadOlderButton.textContent='Load older notifications';
        if(!unseen.length&&older.notifications.length)showToast('No additional notifications on this page.','info');
      }catch(error){
        showToast(`Older notifications could not be loaded: ${error.message}`,'error');
        loadOlderButton.textContent='Try loading older notifications again';
      }finally{
        loadOlderButton.disabled=false;
      }
    });
    if(result.unread){
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/notifications/read',{method:'POST',headers:{'X-CSRF-Token':csrf}});
      const badge=document.querySelector('#notificationBadge');
      if(badge){badge.hidden=true;badge.textContent='0'}
      notificationList.querySelectorAll('.notification-item.unread').forEach(item=>item.classList.remove('unread'));
      const unreadIndicator=content.querySelector('.notification-center-count');
      if(unreadIndicator)unreadIndicator.textContent='0 unread';
    }
  }catch(error){showToast(`Notifications could not be loaded: ${error.message}`,'error')}
}
async function respondToOrganizationInvitation(id,status){
  if(!Number.isSafeInteger(id)||id<1||!['accepted','declined'].includes(status))return;
  try{
    const csrf=(await apiJson('/api/auth/csrf')).token;
    await apiJson(`/api/agent/organization-invitations/${id}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status})});
    showToast(status==='accepted'?'Organization invitation accepted.':'Organization invitation declined.');
    await openNotifications();
  }catch(error){showToast(`Invitation response could not be saved: ${error.message}`,'error')}
}
async function openAgentOrganizationInvitationsScreen(){
  try{
    const result=await apiJson('/api/agent/organization-invitations');
    const invitations=result.invitations||[];
    const cards=(items,history=false)=>items.map(invitation=>{
      const ownerName=invitation.ownerName||'Organization owner';
      const access=`${invitation.organizationRole==='manager'||invitation.canManageOrganization?'Organization manager':'Agent'}${invitation.canManageProperties?' · Manage linked properties':' · Assigned properties only'}`;
      const request=invitation.accessRequestStatus?`<small>Additional access request: ${escapeHtml(invitation.accessRequestStatus)}${invitation.requestedOrganizationRole==='manager'?' · manager':''}${invitation.requestedCanManageProperties?' · property management':''}</small>`:'';
      const actions=invitation.status==='pending'
        ?`<div class="booking-actions"><button type="button" class="primary" data-agent-organization-invitation="${escapeHtml(invitation.id)}" data-decision="accepted">Accept invitation</button><button type="button" class="outline-btn" data-agent-organization-invitation="${escapeHtml(invitation.id)}" data-decision="declined">Decline</button></div>`
        :invitation.status==='accepted'
          ?`<button type="button" class="primary" data-agent-organization="${escapeHtml(invitation.organizationId)}">Open organization workspace</button>`
          :`<span class="status-pill">${escapeHtml(invitation.status.replaceAll('_',' '))}</span>`;
      return `<article class="owner-management-card">
        <div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(invitation.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(invitation.organizationName)} profile photo"><div><p class="eyebrow">${history?'Invitation history':escapeHtml(invitation.organizationStatus||'Organization')}</p><h3>${escapeHtml(invitation.organizationName)}</h3><p>${escapeHtml(ownerName)}${invitation.status==='pending'?` · invited by ${escapeHtml(invitation.inviterName||ownerName)}`:''}</p></div></div>
        <p>${escapeHtml(access)}</p>${request}${actions}
      </article>`;
    }).join('');
    const pending=invitations.filter(invitation=>invitation.status==='pending');
    const accepted=invitations.filter(invitation=>invitation.status==='accepted');
    const history=invitations.filter(invitation=>!['pending','accepted'].includes(invitation.status));
    openOwnerPage(`<p class="eyebrow">Agent workspace</p><h2>Organizations &amp; invitations</h2><p class="professional-help">Review every invitation, see its current status, and open a separate workspace for each accepted organization.</p>
      <section class="professional-workspace-section"><h3>Invitations to review</h3>${cards(pending)||'<p class="professional-empty">No invitations are waiting for your response.</p>'}</section>
      <section class="professional-workspace-section"><h3>Accepted organizations</h3>${cards(accepted)||'<p class="professional-empty">Accepted organizations will appear here with your current access.</p>'}</section>
      ${history.length?`<section class="professional-workspace-section"><h3>Invitation history</h3>${cards(history,true)}</section>`:''}
      <button type="button" class="outline-btn" id="refreshAgentOrganizationInvitations">Refresh invitations</button>`,
      ()=>closeModal(),'agent settings');
    content.querySelectorAll('[data-agent-organization-invitation]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/agent/organization-invitations/${encodeURIComponent(button.dataset.agentOrganizationInvitation)}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status:button.dataset.decision})});
        showToast(button.dataset.decision==='accepted'?'Organization invitation accepted.':'Organization invitation declined.');
        await openAgentOrganizationInvitationsScreen();
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-agent-organization]').forEach(button=>button.addEventListener('click',()=>void openAgentOrganizationScreen(Number(button.dataset.agentOrganization))));
    content.querySelector('#refreshAgentOrganizationInvitations')?.addEventListener('click',()=>void openAgentOrganizationInvitationsScreen());
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Agent workspace</p><h2>Organization access unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message||'Organization invitations could not be loaded.')}</p><button type="button" class="primary" id="retryAgentOrganizationInvitations">Try again</button>`,()=>closeModal(),'agent settings');
    content.querySelector('#retryAgentOrganizationInvitations')?.addEventListener('click',()=>void openAgentOrganizationInvitationsScreen());
  }
}
async function openAgentOrganizationScreen(businessId){
  if(!Number.isSafeInteger(businessId)||businessId<1)return;
  try{
    const details=await apiJson(`/api/agent/organizations/${businessId}`);
    const organization=details.organization,access=details.access;
    if(!organization||!access)throw new Error('The organization workspace response is incomplete.');
    const members=details.members||[],activeMembers=members.filter(member=>member.status==='accepted');
    const manager=access.canManageOrganization===true;
    const directoryResult=manager?await apiJson('/api/agents?page=1'):{agents:[]};
    const directory=(directoryResult.agents||[]).filter(agent=>
      Number(agent.id)!==Number(currentUser?.id)
      && !members.some(member=>Number(member.userId)===Number(agent.id)&&['pending','accepted','suspended'].includes(member.status)));
    const propertyMarkup=(details.properties||[]).map(property=>{
      const options=activeMembers.map(member=>`<option value="${escapeHtml(member.userId)}" ${Number(property.assignedAgentId)===Number(member.userId)?'selected':''}>${escapeHtml(member.name)}</option>`).join('');
      return `<article class="owner-organization-property"><span><strong>${escapeHtml(property.title)}</strong><small>${escapeHtml([property.city,property.propertyType,property.status].filter(Boolean).join(' · '))}</small></span>
        ${property.canManage?`<a class="outline-btn" href="/listing-detail.html?listing=${encodeURIComponent(property.id)}">Open property</a>`:'<small>Assigned property access</small>'}
        ${manager?`<label>Assigned agent<select data-agent-organization-property="${escapeHtml(property.id)}"><option value="">Unassigned</option>${options}</select></label>`:''}
      </article>`;
    }).join('')||'<p class="professional-empty">No properties are linked to this organization.</p>';
    const memberMarkup=members.map(member=>{
      const role=member.organizationRole==='manager'?'manager':'agent';
      const request=member.accessRequestStatus==='pending'?`<div class="access-request-card"><strong>Additional access requested</strong><small>${escapeHtml(member.requestedOrganizationRole||role)}${member.requestedCanManageProperties?' · property management':''}</small><div class="booking-actions"><button type="button" class="primary" data-agent-access-request="${escapeHtml(member.id)}" data-decision="approved">Approve</button><button type="button" class="outline-btn" data-agent-access-request="${escapeHtml(member.id)}" data-decision="declined">Decline</button></div></div>`:'';
      const management=manager&&member.status==='accepted'?`<form class="owner-agent-access-form" data-agent-member-access="${escapeHtml(member.id)}">
        <label>Organization role<select name="organizationRole"><option value="agent" ${role==='agent'?'selected':''}>Agent</option><option value="manager" ${role==='manager'?'selected':''}>Manager</option></select></label>
        <label class="check-row"><input type="checkbox" name="canManageProperties" ${member.canManageProperties?'checked':''} ${role==='manager'?'disabled':''}> May manage linked properties</label>
        <button type="submit" class="outline-btn">Save permissions</button>
      </form>`:'';
      const statusActions=manager&&['accepted','suspended','pending'].includes(member.status)?`<div class="booking-actions">
        ${member.status==='accepted'?`<button type="button" class="outline-btn" data-agent-member-status="suspended" data-agent-member="${escapeHtml(member.id)}">Suspend</button>`:''}
        ${member.status==='suspended'?`<button type="button" class="outline-btn" data-agent-member-status="accepted" data-agent-member="${escapeHtml(member.id)}">Reactivate</button>`:''}
        <button type="button" class="outline-btn danger" data-agent-member-status="revoked" data-agent-member="${escapeHtml(member.id)}">Remove</button>
      </div>`:'';
      return `<article class="professional-workspace-section owner-agent-card">
        <div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(member.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(member.name)} profile photo"><div><h3>${escapeHtml(member.name)}</h3><p>${escapeHtml(`${member.status} · ${role}${member.canManageProperties?' · property management':''}`)}</p></div></div>
        ${request}${management}${statusActions}
      </article>`;
    }).join('')||'<p class="professional-empty">No members are currently listed.</p>';
    const accessRequest=access.accessRequestStatus==='pending'
      ?`<div class="access-request-card"><strong>Your access request is pending</strong><small>${escapeHtml(access.requestedOrganizationRole||access.organizationRole)}${access.requestedCanManageProperties?' · property management':''}</small></div>`
      :(!access.canManageOrganization||!access.canManageProperties?`<form id="agentOrganizationAccessRequest" class="professional-workspace-section">
        <h3>Request additional access</h3>
        ${!access.canManageOrganization?'<label class="check-row"><input type="checkbox" name="organizationManager" checked> Organization manager access</label>':''}
        ${!access.canManageProperties?'<label class="check-row"><input type="checkbox" name="canManageProperties" checked> Manage linked properties</label>':''}
        <p class="form-error" role="alert"></p><button type="submit" class="primary">Send access request</button>
      </form>`:'<p class="professional-help">You have the highest organization access currently available.</p>');
    const inviteForm=manager?`<section class="professional-workspace-section"><h3>Invite an agent</h3><form id="agentOrganizationInvite">
      <label>Agent<select name="agentId" required><option value="">Select an agent</option>${directory.map(agent=>`<option value="${escapeHtml(agent.id)}">${escapeHtml([agent.firstName,agent.lastName].filter(Boolean).join(' ')||agent.email)}${agent.city?` · ${escapeHtml(agent.city)}`:''}</option>`).join('')}</select></label>
      <label>Organization role<select name="organizationRole"><option value="agent">Agent</option><option value="manager">Manager</option></select></label>
      <label class="check-row"><input type="checkbox" name="canManageProperties" checked> Allow access to linked properties</label>
      <p class="form-error" role="alert"></p><button type="submit" class="primary">Send invitation</button>
    </form></section>`:'';
    openOwnerPage(`<div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(organization.legalName)} profile photo"><div><p class="eyebrow">Accepted organization</p><h2>${escapeHtml(organization.legalName)}</h2><p>Owner: ${escapeHtml(organization.ownerName)} · ${escapeHtml(organization.status)}</p></div></div>
      <section class="professional-workspace-section"><h3>Your current access</h3><p>${escapeHtml(access.organizationRole==='manager'||access.canManageOrganization?'Organization manager':'Agent')}${access.canManageProperties?' · Manage linked properties':' · Assigned properties only'}</p><p class="professional-help">Your organization owner controls these permissions. You can review or request access here.</p>${accessRequest}</section>
      <section class="professional-workspace-section"><h3>Properties</h3>${propertyMarkup}</section>
      ${manager?`<section class="professional-workspace-section"><h3>Members, invitations &amp; requests</h3>${memberMarkup}</section>${inviteForm}`:''}
      <button type="button" class="outline-btn" id="agentOrganizationBack">Back to organizations &amp; invitations</button>`,
      ()=>void openAgentOrganizationInvitationsScreen(),'organizations & invitations');
    content.querySelector('#agentOrganizationBack')?.addEventListener('click',()=>void openAgentOrganizationInvitationsScreen());
    content.querySelector('#agentOrganizationAccessRequest')?.addEventListener('submit',async event=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('.form-error');
      button.disabled=true;errorBox.textContent='';
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/agent/organizations/${businessId}/access-requests`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({
          organizationRole:form.elements.organizationManager?.checked?'manager':access.organizationRole,
          canManageProperties:Boolean(form.elements.canManageProperties?.checked||access.canManageProperties)
        })});
        showToast('Additional access request sent.');
        await openAgentOrganizationScreen(businessId);
      }catch(error){errorBox.textContent=error.message;button.disabled=false}
    });
    content.querySelectorAll('[data-agent-organization-property]').forEach(select=>select.addEventListener('change',async()=>{
      select.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/properties/${encodeURIComponent(select.dataset.agentOrganizationProperty)}/agent`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({agentId:select.value?Number(select.value):null})});
        showToast('Property assignment updated.');
      }catch(error){showToast(error.message,'error');await openAgentOrganizationScreen(businessId)}
    }));
    content.querySelectorAll('[data-agent-access-request]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(button.dataset.agentAccessRequest)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({accessRequestDecision:button.dataset.decision})});
        showToast(button.dataset.decision==='approved'?'Additional access approved.':'Access request declined.');
        await openAgentOrganizationScreen(businessId);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-agent-member-access]').forEach(form=>form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=form.querySelector('button[type="submit"]');button.disabled=true;
      try{
        const role=form.elements.organizationRole.value,csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(form.dataset.agentMemberAccess)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({organizationRole:role,canManageOrganization:role==='manager',canManageProperties:role==='manager'||form.elements.canManageProperties.checked})});
        showToast('Member permissions updated.');
        await openAgentOrganizationScreen(businessId);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-agent-member-status]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(button.dataset.agentMember)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status:button.dataset.agentMemberStatus})});
        showToast('Member status updated.');
        await openAgentOrganizationScreen(businessId);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelector('#agentOrganizationInvite')?.addEventListener('submit',async event=>{
      event.preventDefault();
      const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('.form-error');
      button.disabled=true;errorBox.textContent='';
      try{
        const role=form.elements.organizationRole.value,csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({agentId:Number(form.elements.agentId.value),organizationRole:role,canManageOrganization:role==='manager',canManageProperties:role==='manager'||form.elements.canManageProperties.checked})});
        showToast('Organization invitation sent.');
        await openAgentOrganizationScreen(businessId);
      }catch(error){errorBox.textContent=error.message;button.disabled=false}
    });
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Agent workspace</p><h2>Organization unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message||'Organization details could not be loaded.')}</p><button type="button" class="primary" id="retryAgentOrganization">Try again</button>`,()=>void openAgentOrganizationInvitationsScreen(),'organizations & invitations');
    content.querySelector('#retryAgentOrganization')?.addEventListener('click',()=>void openAgentOrganizationScreen(businessId));
  }
}
async function respondToListingInvitation(id,status){
  if(!Number.isSafeInteger(id)||id<1||!['accepted','declined'].includes(status))return;
  try{
    const csrf=(await apiJson('/api/auth/csrf')).token;
    await apiJson(`/api/agent/invitations/${id}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status})});
    showToast(status==='accepted'?'Property invitation accepted.':'Property invitation declined.');
    await openNotifications();
  }catch(error){showToast(`Invitation response could not be saved: ${error.message}`,'error')}
}
async function openTenantSavedSearches(){try{const result=await apiJson('/api/account/search-alerts');openModal(`<p class="eyebrow">Saved searches</p><h2>Search alerts</h2>${result.alerts.length?result.alerts.map(alert=>`<div class="feature-list"><div><span><strong>${escapeHtml(alert.name)}</strong><small>${escapeHtml(alert.frequency)} alerts · ${alert.active?'Active':'Paused'}</small></span><button class="outline-btn" data-delete-alert="${alert.id}">Remove</button></div></div>`).join(''):'<p class="empty-copy">No saved searches yet. Run a home search and save it to receive matching-listing notifications.</p>'}`);content.querySelectorAll('[data-delete-alert]').forEach(button=>button.onclick=async()=>{try{await apiJson(`/api/search-alerts/${button.dataset.deleteAlert}`,{method:'DELETE'});await openTenantSavedSearches()}catch(error){showToast(error.message)}})}catch(error){showToast(error.message)}}
async function openTenantSecurity(){openModal(`<p class="eyebrow">Account security</p><h2>Change password</h2><form id="changePasswordForm"><label>Current password<input name="currentPassword" type="password" required></label><label>New password<input name="password" type="password" minlength="12" required></label><label>Confirm new password<input name="confirmPassword" type="password" minlength="12" required></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Update password</button></form>`);content.querySelector('#changePasswordForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget;try{if(form.elements.password.value!==form.elements.confirmPassword.value)throw new Error('Passwords do not match');const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson('/api/account/change-password',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({currentPassword:form.elements.currentPassword.value,password:form.elements.password.value})});closeModal();showToast('Password changed successfully')}catch(error){form.querySelector('.form-error').textContent=error.message}}}
async function openTenantNotificationPreferences(){
  try{
    const {preferences}=await apiJson('/api/account/notification-preferences');
    const options=[
      ['saved_searches','New listings matching saved searches'],
      ['price_drops','Price drops on favorites'],
      ['booking_updates','Booking status updates'],
      ['messages','New messages and enquiries'],
      ['followed_agents','New listings from followed agents'],
      ['listing_updates','Listing review and publishing updates'],
      ['organization_updates','Organization and agent updates'],
      ['subscription_updates','Plan and subscription updates'],
      ['marketing','Makazi Go recommendations']
    ];
    openModal(`<p class="eyebrow">Notifications</p><h2>Notification preferences</h2><p class="search-note">Security and payment emails are always sent. Marketing is optional and includes an unsubscribe link.</p><form id="notificationPreferencesForm">${options.map(([key,label])=>`<label class="preference-row"><input type="checkbox" name="${key}" ${preferences[key]?'checked':''}> ${label}</label>`).join('')}<p class="form-error" role="alert"></p><button class="primary" type="submit">Save preferences</button></form>`);
    content.querySelector('#notificationPreferencesForm').onsubmit=async event=>{
      event.preventDefault();
      const form=event.currentTarget;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        const body=Object.fromEntries([...form.querySelectorAll('input[type=checkbox]')].map(input=>[input.name,input.checked]));
        await apiJson('/api/account/notification-preferences',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(body)});
        closeModal();
        showToast('Notification preferences saved');
      }catch(error){form.querySelector('.form-error').textContent=error.message}
    };
  }catch(error){showToast(error.message)}
}
function openAccountDeletionRequest(){openModal(`<p class="eyebrow">Account access</p><h2>Request account deletion</h2><p>We will close your active session and send this request to the Makazi Go administration team for review.</p><form id="deleteAccountForm"><label>Confirm with your password<input name="password" type="password" autocomplete="current-password" required></label><label>Reason (optional)<textarea name="reason" maxlength="500"></textarea></label><p class="form-error" role="alert"></p><button class="primary danger" type="submit">Submit deletion request</button></form>`);content.querySelector('#deleteAccountForm').onsubmit=async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type="submit"]');button.disabled=true;try{const csrf=(await apiJson('/api/auth/csrf')).token;await apiJson('/api/account',{method:'DELETE',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({password:form.elements.password.value,reason:form.elements.reason.value})});currentUser=null;sessionStorage.removeItem('stayNest.tabUser');closeModal();showToast('Deletion request submitted. You have been signed out.');setTimeout(()=>location.assign('/'),500)}catch(error){form.querySelector('.form-error').textContent=error.message;button.disabled=false}}}
async function openRecommendationSettings(){
  let enabled=true;
  try{
    const preference=await apiJson('/api/me/recommendation-preferences');
    if(typeof preference.enabled!=='boolean')throw new Error('The server returned invalid recommendation preferences.');
    enabled=preference.enabled;
  }catch(error){
    showToast(`Recommendation preferences could not be loaded: ${error.message}`,'error');
    return;
  }
  openModal(`<p class="eyebrow">Privacy and discovery</p><h2>Recommendation preferences</h2><p>When enabled, your saved homes, viewed homes, and search intent can personalize recommendations. When off, your home feed uses general signals and filters you choose.</p><label class="recommendation-setting-toggle"><input id="recommendationPersonalizationToggle" type="checkbox" ${enabled?'checked':''}><span>Use my activity for personalization</span></label><p class="professional-help">Clearing history removes viewed homes, search intent, and “Not for me” feedback. Your saved homes and bookings are not deleted.</p><button class="outline-btn" id="clearRecommendationHistory">Clear recommendation history</button><p class="form-error" id="recommendationSettingsError" role="alert"></p><p class="success-message" id="recommendationSettingsStatus" role="status"></p>`);
  const toggle=content.querySelector('#recommendationPersonalizationToggle');
  const errorNode=content.querySelector('#recommendationSettingsError');
  const statusNode=content.querySelector('#recommendationSettingsStatus');
  toggle.addEventListener('change',async()=>{
    toggle.disabled=true;errorNode.textContent='';statusNode.textContent='';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const result=await apiJson('/api/me/recommendation-preferences',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({enabled:toggle.checked})});
      if(result.enabled!==toggle.checked)throw new Error('The server did not confirm the selected preference.');
      statusNode.textContent=toggle.checked?'Personalized recommendations are on.':'Personalized recommendations are off.';
      void loadListings(activeHomeFilters,{silent:true});
      void loadRecommendedProfessionals();
    }catch(error){toggle.checked=!toggle.checked;errorNode.textContent=error.message}
    finally{toggle.disabled=false}
  });
  content.querySelector('#clearRecommendationHistory').addEventListener('click',async(event)=>{
    if(!window.confirm('Clear your recommendation search, viewed-home history, and “Not for me” feedback? Saved homes and bookings will not be deleted.'))return;
    const button=event.currentTarget;button.disabled=true;errorNode.textContent='';statusNode.textContent='';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/me/recommendation-history',{method:'DELETE',headers:{'X-CSRF-Token':csrf}});
      statusNode.textContent='Recommendation search and browsing history cleared.';
      void loadListings(activeHomeFilters,{silent:true});
      void loadRecommendedProfessionals();
    }catch(error){errorNode.textContent=error.message}
    finally{button.disabled=false}
  });
}
async function openSettings(){
  const me=(await apiJson('/api/auth/me')).user;
  if(me?.roles?.includes('agent')&&(me.activeRole==='agent'||!me.roles.includes('property_owner'))){
    try{return await openAgentSettings()}
    catch(error){showToast(`Agent settings could not be loaded: ${error.message}`);return}
  }
  const isOwner=me?.roles?.includes('property_owner');
  const canSwitchRoles=!me?.isSubAgent&&me?.roles?.includes('agent')&&me?.roles?.includes('property_owner');
  const nextRole=me?.activeRole==='agent'?'property_owner':'agent';
  const switchRoleButton=canSwitchRoles
    ?`<button class="outline-btn" id="switchRoleAction" data-next-role="${nextRole}">Switch to ${nextRole==='agent'?'agent':'owner'}</button>`
    :'';
  openModal(`<p class="eyebrow">Account settings</p><h2>Your Makazi Go settings</h2><p>Manage your ${isOwner?'owner':'tenant'} profile, notifications, and account access.</p><div class="settings-list">${switchRoleButton}<button class="outline-btn" id="languageSetting">Language: English</button><button class="outline-btn" id="tenantProfileSetting">Edit profile and photo</button>${isOwner?'<button class="outline-btn" id="ownerWorkspaceSetting">Owner workspace</button>':''}<button class="outline-btn" id="tenantNotificationsSetting">Notification center</button><button class="outline-btn" id="tenantNotificationPreferences">Notification preferences</button><button class="outline-btn" id="recommendationSettings">Recommendation privacy</button><button class="outline-btn" id="tenantBookingsSetting">Booking history and status</button><button class="outline-btn" id="tenantSearchesSetting">Saved searches</button><button class="outline-btn" id="tenantSecuritySetting">Change password</button><button class="outline-btn danger" id="tenantDeleteSetting">Delete account</button></div>`);
  content.querySelector('#switchRoleAction')?.addEventListener('click',async(event)=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{await switchActiveWebRole(button.dataset.nextRole)}
    catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelector('#languageSetting').onclick=null;
  content.querySelector('#tenantProfileSetting').onclick=async()=>{
    try{
      const result=await apiJson(isOwner?'/api/owner/profile':'/api/tenant/profile');
      if(isOwner)openOwnerProfileEditor(result.profile);
      else openTenantProfileEditor(result.profile);
    }catch(error){showToast(`Profile editor could not be loaded: ${error.message}`)}
  };
  content.querySelector('#ownerWorkspaceSetting')?.addEventListener('click',()=>void openOwnerWorkspace());
  content.querySelector('#tenantNotificationsSetting').onclick=openNotifications;
  content.querySelector('#tenantNotificationPreferences').onclick=openTenantNotificationPreferences;
  content.querySelector('#recommendationSettings').onclick=()=>void openRecommendationSettings();
  content.querySelector('#tenantBookingsSetting').onclick=loadTenantBookings;
  content.querySelector('#tenantSearchesSetting').onclick=openTenantSavedSearches;
  content.querySelector('#tenantSecuritySetting').onclick=openTenantSecurity;
  content.querySelector('#tenantDeleteSetting').onclick=openTenantDeleteAccount;
}
async function switchActiveWebRole(role){
  const roles=Array.isArray(currentUser?.roles)?currentUser.roles:[];
  if(currentUser?.isSubAgent||!roles.includes('agent')||!roles.includes('property_owner')
    ||!['agent','property_owner'].includes(role))throw new Error('This account is not allowed to switch to that role.');
  const csrf=(await apiJson('/api/auth/csrf')).token;
  await apiJson('/api/auth/active-role',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({role})});
  const user=(await apiJson('/api/auth/me')).user;
  if(!user||user.activeRole!==role)throw new Error('The server did not confirm the selected role.');
  closeModal();
  await updateAuthControls(user);
  if(role==='property_owner')await openOwnerWorkspace();
  else await showRoleDashboard(user.roles);
}
async function openAgentSettings(){
  let result;
  try{
    result=await apiJson('/api/agent/settings');
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Agent workspace</p><h2>Workspace unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message||'Agent settings could not be loaded.')}</p><button class="primary" id="retryAgentWorkspace">Try again</button>`,()=>closeModal(),'agent workspace');
    content.querySelector('#retryAgentWorkspace')?.addEventListener('click',()=>void openAgentSettings());
    return;
  }
  const isMain=!result.currentUser.isSubAgent;
  const accountDeletionButton='<button class="outline-btn danger" id="agentDeleteSetting">Delete account</button>';
  const organizationAccessButton=isMain?'<button class="outline-btn" id="agentOrganizationAccess">Organizations &amp; invitations</button>':'';
  const canViewProfessionalWorkspace=isMain||result.currentUser.permissions.some(permission=>['profile.manage','listings.manage'].includes(permission));
  const professionalWorkspaceButton=canViewProfessionalWorkspace?'<button class="primary" id="agentProfessionalWorkspace">Professional dashboard &amp; analytics</button>':'';
  const canSwitchRoles=isMain&&!currentUser?.impersonating
    &&currentUser?.roles?.includes('agent')&&currentUser?.roles?.includes('property_owner');
  const nextRole=currentUser?.activeRole==='agent'?'property_owner':'agent';
  const switchRoleButton=canSwitchRoles
    ?`<button class="outline-btn" id="switchRoleAction" data-next-role="${nextRole}">Switch to ${nextRole==='agent'?'agent':'owner'}</button>`
    :'';
  const settings=isMain
    ? `<div class="settings-list">${switchRoleButton}${professionalWorkspaceButton}${organizationAccessButton}<button class="outline-btn" id="languageSetting">Language: English</button><button class="outline-btn" id="agentProfileSetting">Edit public profile</button><button class="outline-btn" id="agentBookingsSetting">Booking requests</button><button class="outline-btn" id="agentPlanSetting">Professional plans &amp; subscriptions</button><button class="primary" id="agentSubagentSetting">Add and manage sub-agents</button>${accountDeletionButton}</div><div class="subagent-list">${result.subagents.length?result.subagents.map(agent=>`<div class="subagent-row"><span><strong>${escapeHtml(agent.label)}</strong><small>${escapeHtml(`${agent.firstName} ${agent.lastName} · ${agent.email} · ${agent.status}`)}</small></span><button class="outline-btn" data-edit-subagent="${agent.id}">Access</button></div>`).join(''):'<p class="empty-copy">No sub-agents have been created yet.</p>'}</div>`
    : `<div class="access-summary"><strong>${escapeHtml(result.currentUser.accountLabel||'Sub-agent')}</strong><small>Allowed actions: ${escapeHtml(result.currentUser.permissions.join(', ')||'None')}</small></div><div class="settings-list">${professionalWorkspaceButton}${accountDeletionButton}</div>`;
  openOwnerPage(`<p class="eyebrow">Agent settings</p><h2>${isMain?'Manage your agent account':'Your delegated access'}</h2><p>${isMain?'Control your profile, security, notifications, and remote sub-agent access.':'This account is labeled as a sub-agent. You can only use the permissions assigned by the main agent.'}</p>${settings}`,()=>closeModal(),'agent workspace');
  const notificationButton=document.createElement('button');
  notificationButton.type='button';
  notificationButton.className='outline-btn';
  notificationButton.textContent='Notification preferences';
  notificationButton.addEventListener('click',()=>void openTenantNotificationPreferences());
  content.querySelector('.settings-list')?.prepend(notificationButton);
  const recommendationButton=document.createElement('button');
  recommendationButton.type='button';
  recommendationButton.className='outline-btn';
  recommendationButton.textContent='Recommendation privacy';
  recommendationButton.addEventListener('click',()=>void openRecommendationSettings());
  content.querySelector('.settings-list')?.append(recommendationButton);
  content.querySelector('#switchRoleAction')?.addEventListener('click',async(event)=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{await switchActiveWebRole(button.dataset.nextRole)}
    catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelector('#agentProfessionalWorkspace')?.addEventListener('click',()=>openProfessionalProfileTools().catch(error=>showToast(`Professional workspace could not be opened: ${error.message}`)));
  content.querySelector('#agentOrganizationAccess')?.addEventListener('click',()=>void openAgentOrganizationInvitationsScreen());
  content.querySelector('#agentDeleteSetting').onclick=openAccountDeletionRequest;
  content.querySelector('#agentProfileSetting')?.addEventListener('click',async()=>{
    try{
      const profile=(await apiJson(`/api/agents/${result.currentUser.mainAgentId||result.currentUser.id}/profile`)).profile;
      openAgentProfileEditor(profile);
    }catch(error){showToast(`Profile editor could not be loaded: ${error.message}`)}
  });
  content.querySelector('#agentBookingsSetting')?.addEventListener('click',loadAgentBookings);
  content.querySelector('#agentPlanSetting')?.addEventListener('click',()=>openAgentPlans().catch(error=>showToast(`Professional plans could not be opened: ${error.message}`)));
  content.querySelector('#agentSubagentSetting')?.addEventListener('click',()=>openSubagentEditor(result));
  content.querySelectorAll('[data-edit-subagent]').forEach(button=>button.onclick=()=>openSubagentAccessEditor(result,Number(button.dataset.editSubagent)));
}
function openSubagentEditor(settings){
  openOwnerPage(`<p class="eyebrow">Agent actions</p><h2>Add a sub-agent</h2><p>Sub-agents use their own secure login and can work remotely on this main account. Select at least one allowed action.</p><form id="subagentForm" enctype="multipart/form-data"><label>Account label</label><input name="label" placeholder="Nairobi bookings assistant" required><label>First name</label><input name="firstName" required><label>Last name</label><input name="lastName" required><label>Email</label><input name="email" type="email" required><label>Phone</label><input name="phone" type="tel"><label>Location</label><input name="location" placeholder="City or region"><label>Profile picture</label><input name="profilePic" type="file" accept="image/jpeg,image/png,image/webp,image/avif"><label>Password</label><input name="password" type="password" minlength="12" required><fieldset class="permission-grid"><legend>Allowed roles and actions</legend>${settings.permissions.map(permission=>`<label><input type="checkbox" name="permission" value="${permission.key}"> ${permission.label}</label>`).join('')}</fieldset><p class="form-error" role="alert"></p><button class="primary" type="submit">Create sub-agent</button></form>`,()=>void openAgentSettings(),'agent workspace');
  content.querySelector('#subagentForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget,selected=[...form.querySelectorAll('[name="permission"]:checked')].map(input=>input.value),errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
    if(!selected.length){errorNode.textContent='Choose at least one action before creating this sub-agent';return}
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token,data=new FormData(form);
      data.set('permissions',JSON.stringify(selected));
      const result=await apiJson('/api/agent/subagents',{method:'POST',headers:{'X-CSRF-Token':csrf},body:data});
      openOwnerPage(`<p class="eyebrow">Sub-agent created</p><h2>${escapeHtml(result.label)} is ready</h2><p>${escapeHtml(result.message)}</p><div class="feature-list"><div><b>Login email</b><span>${escapeHtml(result.email)}<small>The password is known only to the sub-agent and is not shown here.</small></span></div><div><b>Access granted</b><span>${escapeHtml(result.permissionLabels.join(' · '))}</span></div></div><p class="search-note">The new sub-agent has received a Makazi Go notification with their sign-in email and assigned actions. Share the password securely; it is never displayed here.</p><button class="primary" id="viewSubagents">View sub-agents <span>→</span></button>`,()=>void openAgentSettings(),'agent workspace');
      content.querySelector('#viewSubagents').onclick=()=>void openAgentSettings();
    }catch(error){errorNode.textContent=error.message;button.disabled=false}
  };
}
function openSubagentAccessEditor(settings,id){
  const agent=settings.subagents.find(item=>item.id===id);
  if(!agent)return;
  openOwnerPage(`<p class="eyebrow">Agent actions</p><h2>${escapeHtml(agent.label)}</h2><p>Check or uncheck the actions this sub-agent may perform. At least one action is required.</p><form id="accessForm"><fieldset class="permission-grid">${settings.permissions.map(permission=>`<label><input type="checkbox" name="permission" value="${permission.key}" ${agent.permissions.includes(permission.key)?'checked':''}> ${escapeHtml(permission.label)}</label>`).join('')}</fieldset><label>Status</label><select name="status"><option value="active" ${agent.status==='active'?'selected':''}>Active</option><option value="suspended" ${agent.status==='suspended'?'selected':''}>Suspended</option><option value="revoked" ${agent.status==='revoked'?'selected':''}>Revoked</option></select><p class="form-error" role="alert"></p><button class="primary" type="submit">Save access</button></form>`,()=>void openAgentSettings(),'agent workspace');
  content.querySelector('#accessForm').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget,permissions=[...form.querySelectorAll('[name="permission"]:checked')].map(input=>input.value),errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
    if(!permissions.length){errorNode.textContent='A sub-agent must retain at least one permission';return}
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson(`/api/agent/subagents/${id}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({permissions,status:form.elements.status.value})});
      showToast('Sub-agent access updated');
      await openAgentSettings();
    }catch(error){errorNode.textContent=error.message;button.disabled=false}
  };
}
function agentDirectoryMarkup(agents){
  return agents.length?agents.map((agent,index)=>`<button type="button" class="search-result agent-directory-item" data-agent-id="${escapeHtml(agent.id)}">
    ${agentAvatar(agent.profileImageUrl,agent.badgeLabel,`${agent.firstName} ${agent.lastName}`)}
    <span><strong>${escapeHtml(`${agent.firstName} ${agent.lastName}`)}${agent.badgeLabel?` ${agentBadge(agent.badgeLabel)}`:''} ${agent.online?'<i class="presence-dot" title="Recently active"></i>':''}</strong>
      <small>${escapeHtml([agent.city,agent.organizationNames?`Organizations: ${agent.organizationNames}`:'',agent.bio||'Makazi Go property professional',`${agent.listings} homes`,`★ ${Number(agent.rating).toFixed(1)}`,`${agent.followers||0} followers`].filter(Boolean).join(' · '))}</small></span>
    <em>#${index+1}</em>
  </button>`).join(''):'<p class="empty-copy">No agents matched. Try a name, location, or public organization.</p>';
}
function wireAgentDirectoryCards(){
  content.querySelectorAll('[data-agent-id]').forEach(button=>button.onclick=()=>{closeModal();openAgentProfile(button.dataset.agentId,false)});
}
async function openDiscover(){
  history.replaceState({},'','/index.html?discover=1');
  try{
    const [result,live]=await Promise.all([
      apiJson('/api/agents?limit=100&sort=popular'),
      apiJson('/api/marketplace/live')
    ]);
    const sortOptions=[['popular','Recommended'],['name','Name'],['newest','Recently joined'],['organizations','Organizations']];
    const trending=live.listings.length?`<div class="live-activity"><div class="agent-page-toolbar"><h3>Trending homes</h3><span>Updated just now</span></div>${live.listings.slice(0,5).map(listing=>`<div class="live-activity-item">${avatarMarkup(listing.profileImageUrl,listing.firstName)}<span><strong>${escapeHtml(listing.title)}</strong><small>${escapeHtml(listing.city)} · ${listing.online?'Agent recently active':'New activity'} · ${escapeHtml(listing.currency)} ${Number(listing.nightlyPrice||listing.monthlyPrice||0).toLocaleString()||'Contact agent'}</small></span></div>`).join('')}</div>`:'';
    openOwnerPage(`<div class="agent-marketplace">
      <div class="agent-marketplace-head"><div><p class="eyebrow">Makazi Go agent marketplace</p><h2>Find a trusted agent</h2><p class="search-note">Search by agent, location, or public organization. Sort the directory by popularity, name, or organization.</p></div><span class="status-pill">${result.agents.length} available</span></div>
      <div class="agent-directory-controls"><input id="agentDirectoryQuery" type="search" maxlength="100" placeholder="Search name, city, or organization" aria-label="Search agents by name, location, or organization"><select id="agentDirectorySort" aria-label="Sort agents">${sortOptions.map(([value,label])=>`<option value="${value}" ${value==='popular'?'selected':''}>${label}</option>`).join('')}</select><button type="button" class="outline-btn" id="browsePublicOwners">Browse public owners</button></div>
      <div class="agent-directory" id="agentDirectoryResults">${agentDirectoryMarkup(result.agents)}</div>
      ${trending}
    </div>`,()=>closeModal(),'explore Makazi Go');
    wireAgentDirectoryCards();
    let timer;
    const search=content.querySelector('#agentDirectoryQuery');
    const sort=content.querySelector('#agentDirectorySort');
    const refresh=async()=>{
      const results=content.querySelector('#agentDirectoryResults');
      if(!results)return;
      results.innerHTML='<p class="empty-copy">Searching agents and public organizations…</p>';
      try{
        const params=new URLSearchParams({page:'1',limit:'100',sort:sort.value});
        if(search.value.trim())params.set('q',search.value.trim());
        const response=await apiJson(`/api/agents?${params}`);
        if(content.querySelector('#agentDirectoryResults')!==results)return;
        results.innerHTML=agentDirectoryMarkup(response.agents);
        wireAgentDirectoryCards();
      }catch(error){results.innerHTML=`<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`}
    };
    search.addEventListener('input',()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>void refresh(),250);
    });
    sort.addEventListener('change',()=>void refresh());
    content.querySelector('#browsePublicOwners')?.addEventListener('click',()=>void openPublicOwnerDirectory());
  }catch(error){
    if(error.message.includes('401'))auth('login');
    else showToast(error.message);
  }
}
function ownerDirectoryMarkup(owners){
  return owners.length?owners.map(owner=>`<button type="button" class="search-result owner-directory-item" data-public-owner="${escapeHtml(owner.id)}">
    <img data-avatar-role="property_owner" src="${escapeHtml(safeMediaUrl(owner.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(`${owner.firstName} ${owner.lastName}`)} profile photo">
    <span><strong>${escapeHtml(`${owner.firstName} ${owner.lastName}`)}</strong><small>${escapeHtml([owner.city,owner.organizationNames?`Organizations: ${owner.organizationNames}`:'',owner.bio||'',`${Number(owner.propertyCount)||0} properties`,`${Number(owner.organizationCount)||0} public organizations`].filter(Boolean).join(' · '))}</small></span>
  </button>`).join(''):'<p class="empty-copy">No public owners matched. Try another name, city, or public organization.</p>';
}
async function openPublicOwnerDirectory(){
  history.replaceState({},'','/index.html?owners=1');
  try{
    const result=await apiJson('/api/owners?limit=100&sort=popular');
    const sortOptions=[['popular','Recommended'],['name','Name'],['newest','Recently joined'],['organizations','Organizations']];
    openOwnerPage(`<div class="agent-marketplace">
      <div class="agent-marketplace-head"><div><p class="eyebrow">Makazi Go owner directory</p><h2>Find a property owner</h2><p class="search-note">Only owners who enabled their public profile appear. Search their name, location, or public organization.</p></div><span class="status-pill">${result.owners.length} public owners</span></div>
      <div class="agent-directory-controls"><input id="ownerDirectoryQuery" type="search" maxlength="100" placeholder="Search name, city, or organization" aria-label="Search public owners"><select id="ownerDirectorySort" aria-label="Sort owners">${sortOptions.map(([value,label])=>`<option value="${value}" ${value==='popular'?'selected':''}>${label}</option>`).join('')}</select><button type="button" class="outline-btn" id="browseAgents">Browse agents</button></div>
      <div class="agent-directory" id="ownerDirectoryResults">${ownerDirectoryMarkup(result.owners)}</div>
    </div>`,()=>void openDiscover(),'agent marketplace');
    const wireOwnerCards=()=>content.querySelectorAll('[data-public-owner]').forEach(button=>button.onclick=()=>openAgentProfile(button.dataset.publicOwner,false,'property_owner'));
    wireOwnerCards();
    let timer;
    const search=content.querySelector('#ownerDirectoryQuery');
    const sort=content.querySelector('#ownerDirectorySort');
    const refresh=async()=>{
      const results=content.querySelector('#ownerDirectoryResults');
      if(!results)return;
      results.innerHTML='<p class="empty-copy">Searching public owners and organizations…</p>';
      try{
        const params=new URLSearchParams({page:'1',limit:'100',sort:sort.value});
        if(search.value.trim())params.set('q',search.value.trim());
        const response=await apiJson(`/api/owners?${params}`);
        if(content.querySelector('#ownerDirectoryResults')!==results)return;
        results.innerHTML=ownerDirectoryMarkup(response.owners);
        wireOwnerCards();
      }catch(error){results.innerHTML=`<p class="form-error" role="alert">${escapeHtml(error.message)}</p>`}
    };
    search.addEventListener('input',()=>{
      clearTimeout(timer);
      timer=setTimeout(()=>void refresh(),250);
    });
    sort.addEventListener('change',()=>void refresh());
    content.querySelector('#browseAgents')?.addEventListener('click',()=>void openDiscover());
  }catch(error){
    if(error.message.includes('401'))auth('login');
    else showToast(error.message);
  }
}
async function legacyUpdateAuthControls(user){currentUser=user||null;document.body.classList.toggle('agent-marketplace-view',Boolean(user?.roles?.includes('agent')));document.querySelector('.impersonation-banner')?.remove();if(user?.impersonating){const banner=document.createElement('div');banner.className='impersonation-banner';banner.innerHTML='<span>You are viewing Makazi Go as another user.</span><button type="button">Return to admin</button>';banner.querySelector('button').onclick=async()=>{try{await apiJson('/api/admin/impersonation/stop',{method:'POST',headers:{'X-CSRF-Token':(await apiJson('/api/auth/csrf')).token}});location.href='/admin.html'}catch(error){showToast(error.message)}};document.body.prepend(banner)}const login=document.querySelector('[data-auth-control="login"]'),signup=document.querySelector('[data-auth-control="signup"]'),agentButton=document.querySelector('#agentProfileControl'),agentAvatar=document.querySelector('#agentProfileAvatar'),agentName=document.querySelector('#agentProfileName'),tenantButton=document.querySelector('#tenantProfileControl'),tenantAvatar=document.querySelector('#tenantProfileAvatar'),tenantName=document.querySelector('#tenantProfileName'),notificationButton=document.querySelector('#notificationControl'),notificationBadge=document.querySelector('#notificationBadge'),settingsButton=document.querySelector('#settingsControl');if(!login||!signup)return;if(user){login.textContent='Sign out';login.setAttribute('aria-label','Sign out of Makazi Go');login.dataset.authAction='logout';signup.hidden=true;notificationButton.hidden=false;notificationButton.onclick=openNotifications;settingsButton.hidden=false;settingsButton.onclick=openSettings;const refreshNotifications=async()=>{try{const notifications=await apiJson('/api/notifications');notificationBadge.textContent=notifications.unread>99?'99+':notifications.unread;notificationBadge.hidden=!notifications.unread}catch(error){console.warn('Notifications unavailable:',error.message)}};await refreshNotifications();clearInterval(window.stayNestNotificationTimer);window.stayNestNotificationTimer=setInterval(refreshNotifications,15000);login.onclick=async()=>{try{const csrf=await apiJson('/api/auth/csrf');await apiJson('/api/auth/logout',{method:'POST',headers:{'X-CSRF-Token':csrf.token}});clearInterval(window.stayNestNotificationTimer);location.reload()}catch(error){showToast(error.message)}};if(agentButton)agentButton.hidden=!user.roles?.includes('agent');if(tenantButton)tenantButton.hidden=!user.roles?.includes('tenant');if(user.roles?.includes('agent')&&agentButton){agentName.textContent=user.isSubAgent?`${user.firstName||'Agent'} · ${user.accountLabel||'Sub-agent'}`:user.firstName||'Agent';agentAvatar.src=DEFAULT_AGENT_AVATAR;agentButton.setAttribute('data-profile-role','agent');agentButton.onclick=event=>{event.preventDefault();event.stopPropagation();openOwnProfile('agent')};try{const profile=(await apiJson(`/api/agents/${user.mainAgentId||user.id}/profile`)).profile;agentAvatar.src=profile.profileImageUrl||profile.avatarUrl||DEFAULT_AGENT_AVATAR}catch(error){console.warn('Agent profile details unavailable:',error.message)}}if(user.roles?.includes('tenant')&&tenantButton){tenantName.textContent=user.firstName||'Tenant';tenantAvatar.src=DEFAULT_AGENT_AVATAR;tenantButton.setAttribute('data-profile-role','tenant');tenantButton.onclick=event=>{event.preventDefault();event.stopPropagation();openOwnProfile('tenant')};try{const profile=(await apiJson('/api/tenant/profile')).profile;tenantAvatar.src=profile.avatarUrl||DEFAULT_AGENT_AVATAR;tenantName.textContent=profile.firstName||user.firstName||'Tenant'}catch(error){console.warn('Tenant profile details unavailable:',error.message)}}if(!user.roles?.includes('agent')&&!user.roles?.includes('tenant')&&tenantButton){tenantButton.hidden=false;tenantName.textContent=user.firstName||'Account';tenantAvatar.src=DEFAULT_AGENT_AVATAR;tenantButton.setAttribute('data-profile-role','tenant');tenantButton.onclick=event=>{event.preventDefault();event.stopPropagation();openOwnProfile('tenant')}}else{clearInterval(window.stayNestNotificationTimer);login.textContent='Log in';login.setAttribute('aria-label','Log in to Makazi Go');signup.hidden=false;notificationButton.hidden=true;settingsButton.hidden=true;login.dataset.authAction='login';login.onclick=()=>auth('login');signup.onclick=()=>auth('signup');if(agentButton)agentButton.hidden=true;if(tenantButton)tenantButton.hidden=true}}}
document.addEventListener('click',event=>{const button=event.target.closest('[data-profile-role]');if(button){event.preventDefault();event.stopImmediatePropagation();openOwnProfile(button.dataset.profileRole).catch(error=>showToast(`Profile could not be opened: ${error.message}`));return}if(event.target.closest('#languageSetting'))openModal('<p class="eyebrow">Language</p><h2>Choose your language</h2><p>Makazi Go currently supports English. More languages can be added from this setting as the service grows.</p><button class="primary" id="closeLanguageSetting">Continue in English</button>')},true);
apiJson('/api/auth/me').then(({user})=>{if(user?.roles?.includes('administrator')){document.querySelector('#agentProfileControl')?.setAttribute('hidden','');document.querySelector('#tenantProfileControl')?.setAttribute('hidden','')}}).catch(error=>console.warn('Makazi Go header role check unavailable:',error.message));
async function updateAuthControls(user){
  const renderVersion=(window.stayNestAuthRenderVersion||0)+1;
  window.stayNestAuthRenderVersion=renderVersion;
  currentUser=user||null;
  document.body.classList.toggle('guest-view',!user);
  document.body.classList.toggle('agent-marketplace-view',Boolean(user?.roles?.includes(user.activeRole)&&['agent','property_owner','agency','developer'].includes(user.activeRole)));
  const login=document.querySelector('[data-auth-control="login"]');
  const signup=document.querySelector('[data-auth-control="signup"]');
  const agentButton=document.querySelector('#agentProfileControl');
  const agentAvatar=document.querySelector('#agentProfileAvatar');
  const agentName=document.querySelector('#agentProfileName');
  const tenantButton=document.querySelector('#tenantProfileControl');
  const tenantAvatar=document.querySelector('#tenantProfileAvatar');
  const tenantName=document.querySelector('#tenantProfileName');
  const notificationButton=document.querySelector('#notificationControl');
  const notificationBadge=document.querySelector('#notificationBadge');
  const messageButton=document.querySelector('#messageControl');
  const messageBadge=document.querySelector('#messageBadge');
  const settingsButton=document.querySelector('#settingsControl');
  const postsNav=document.querySelector('#postsNav');
  const searchType=document.querySelector('#searchType');
  const tenantSearchOption=document.querySelector('#searchType option[value="tenant"]');
  if(!login||!signup)return;
  const resetProfileControl=(button)=>{
    if(!button)return;
    button.hidden=true;
    button.removeAttribute('data-profile-role');
    button.removeAttribute('data-avatar-role');
    button.onclick=null;
  };
  if(!user){
    if(postsNav)postsNav.hidden=true;
    if(tenantSearchOption){tenantSearchOption.hidden=true;if(searchType.value==='tenant'){searchType.value='estate';searchType.dispatchEvent(new Event('change'))}}
    clearInterval(window.stayNestNotificationTimer);
    clearInterval(window.stayNestPresenceTimer);
    clearInterval(window.stayNestAttentionTimer);
    login.hidden=false;login.textContent='Log in';login.setAttribute('aria-label','Log in to Makazi Go');login.dataset.authAction='login';login.onclick=()=>auth('login');
    signup.hidden=false;signup.onclick=()=>auth('signup');
    notificationButton.hidden=true;settingsButton.hidden=true;
    if(messageButton)messageButton.hidden=true;
    notificationButton.onclick=null;settingsButton.onclick=null;
    notificationBadge.hidden=true;notificationBadge.textContent='0';
    dismissNotificationPrompt();
    resetProfileControl(agentButton);resetProfileControl(tenantButton);
    return;
  }
  login.hidden=false;login.textContent='Sign out';login.setAttribute('aria-label','Sign out of Makazi Go');login.dataset.authAction='logout';signup.hidden=true;
  if(postsNav)postsNav.hidden=false;login.setAttribute('aria-label','Sign out of Makazi Go');login.dataset.authAction='logout';signup.hidden=true;
  const roles=Array.isArray(user.roles)?user.roles:[];
  const activeRole=roles.includes(user.activeRole)?user.activeRole:roles.includes('property_owner')?'property_owner':roles.includes('agent')?'agent':roles.some(role=>['agency','developer'].includes(role))?'professional':roles.includes('tenant')?'tenant':'';
  const professionalProfileRole=activeRole==='agent'?'agent':activeRole==='property_owner'?'property_owner':roles.includes('property_owner')?'property_owner':roles.includes('agent')?'agent':'professional';
  const professionalLabel=activeRole==='agent'?'Agent':activeRole==='property_owner'?'Property owner':roles.includes('agency')?'Agency':roles.includes('developer')?'Developer':'Professional';
  resetProfileControl(agentButton);resetProfileControl(tenantButton);
  setAccountAvatarRole(roles,agentButton,agentAvatar,tenantButton,tenantAvatar,activeRole);
  if(agentButton)agentButton.hidden=!roles.some(role=>['agent','property_owner','agency','developer'].includes(role));
  if(tenantButton)tenantButton.hidden=!roles.includes('tenant');
  if(roles.some(role=>['agent','property_owner','agency','developer'].includes(role))&&agentButton){
    agentButton.dataset.profileRole=professionalProfileRole;
    agentButton.onclick=()=>openOwnProfile(professionalProfileRole).catch(error=>showToast(`Profile could not be opened: ${error.message}`));
    agentName.textContent=[user.firstName,user.lastName].filter(Boolean).join(' ')||professionalLabel;
    agentAvatar.src=cacheBustUrl(user.profileImageUrl||user.avatarUrl)||DEFAULT_AGENT_AVATAR;
  }
  if(roles.includes('tenant')&&tenantButton){
    tenantButton.dataset.profileRole='tenant';
    tenantButton.onclick=()=>openOwnProfile('tenant').catch(error=>showToast(`Profile could not be opened: ${error.message}`));
    tenantName.textContent=[user.firstName,user.lastName].filter(Boolean).join(' ')||'Tenant';
    tenantAvatar.src=cacheBustUrl(user.profileImageUrl||user.avatarUrl)||DEFAULT_AGENT_AVATAR;
  }
  notificationButton.hidden=false;notificationButton.onclick=openNotifications;
  if(messageButton){messageButton.hidden=false;messageButton.onclick=openMessages}
  settingsButton.hidden=false;settingsButton.onclick=()=>openSettings().catch(error=>showToast(`Settings could not be opened: ${error.message}`));
  const refreshNotifications=async()=>{
    try{
      const notifications=await apiJson('/api/notifications');
      if(renderVersion!==window.stayNestAuthRenderVersion)return;
      notificationBadge.textContent=notifications.unread>99?'99+':notifications.unread;
      notificationBadge.hidden=!notifications.unread;
      const notificationState=window.makaziSystemNotificationState||{userId:null,ids:new Set(),initialized:false};
      if(String(notificationState.userId)!==String(user.id)){
        notificationState.userId=user.id;
        notificationState.ids=new Set();
        notificationState.initialized=false;
      }
      const items=Array.isArray(notifications.notifications)?notifications.notifications:[];
      if(notificationState.initialized){
        const newItems=items.filter(item=>!notificationState.ids.has(Number(item.id)));
        if(newItems.length){
          const latest=newItems.reduce((recent,item)=>new Date(item.createdAt)>new Date(recent.createdAt)?item:recent);
          showNotificationPrompt(latest,newItems.length);
        }
      }
      notificationState.ids=new Set(items.map(item=>Number(item.id)).filter(Number.isSafeInteger));
      notificationState.initialized=true;
      window.makaziSystemNotificationState=notificationState;
    }catch(error){if(renderVersion===window.stayNestAuthRenderVersion)console.warn('Notifications unavailable:',error.message)}
  };
  const refreshMessages=async()=>{try{const messages=await apiJson('/api/messages/unread-count');if(renderVersion!==window.stayNestAuthRenderVersion)return;if(messageBadge){messageBadge.textContent=messages.unread>99?'99+':messages.unread;messageBadge.hidden=!messages.unread}}catch(error){if(renderVersion===window.stayNestAuthRenderVersion)console.warn('Messages unavailable:',error.message)}};
  await Promise.all([refreshNotifications(),refreshMessages()]);clearInterval(window.stayNestNotificationTimer);window.stayNestNotificationTimer=setInterval(()=>{refreshNotifications();refreshMessages()},15000);
  clearInterval(window.stayNestPresenceTimer);window.stayNestPresenceTimer=setInterval(()=>apiJson('/api/presence/ping',{method:'POST'}).catch(()=>{}),60000);
  clearInterval(window.stayNestAttentionTimer);
  if(roles.some(role=>['agent','property_owner','agency','developer'].includes(role))){const refreshAttention=async()=>{try{const result=await apiJson('/api/agent/attention');const pending=Number(result.attention?.pendingBookings||0)+Number(result.attention?.listingActions||0)+Number(result.attention?.pendingVerification||0);if(pending>0)document.body.dataset.attentionCount=String(pending);else delete document.body.dataset.attentionCount}catch(error){console.warn('Agent attention refresh unavailable:',error.message)}};await refreshAttention();window.stayNestAttentionTimer=setInterval(refreshAttention,30000)}
  login.onclick=async()=>{try{login.disabled=true;await apiJson('/api/auth/logout',{method:'POST'});sessionStorage.removeItem('stayNest.tabUser');clearInterval(window.stayNestNotificationTimer);currentUser=null;await updateAuthControls(null);showToast('You have been signed out safely.');setTimeout(()=>location.replace('/index.html'),700)}catch(error){login.disabled=false;showToast(error.message,'error')}};
  if(tenantSearchOption){tenantSearchOption.hidden=activeRole==='agent'||!roles.includes('tenant');if(tenantSearchOption.hidden&&searchType.value==='tenant'){searchType.value='estate';searchType.dispatchEvent(new Event('change'))}}
  resetProfileControl(agentButton);resetProfileControl(tenantButton);
  if(agentButton)agentButton.hidden=!roles.some(role=>['agent','property_owner','agency','developer'].includes(role));
  if(tenantButton)tenantButton.hidden=!roles.includes('tenant');
  if(roles.some(role=>['agent','property_owner','agency','developer'].includes(role))&&agentButton){
    agentButton.dataset.profileRole=professionalProfileRole;agentButton.onclick=()=>openOwnProfile(professionalProfileRole).catch(error=>showToast(`Profile could not be opened: ${error.message}`));
    agentName.textContent=[user.firstName,user.lastName].filter(Boolean).join(' ')||professionalLabel;agentAvatar.src=cacheBustUrl(user.profileImageUrl||user.avatarUrl)||DEFAULT_AGENT_AVATAR;
    try{const profile=(await apiJson(`/api/agents/${user.mainAgentId||user.id}/profile`)).profile;if(renderVersion!==window.stayNestAuthRenderVersion)return;agentAvatar.src=mediaUrl(profile.profileImageUrl||profile.avatarUrl||agentAvatar.src);agentName.textContent=[profile.firstName,profile.lastName].filter(Boolean).join(' ')||agentName.textContent}catch(error){if(renderVersion===window.stayNestAuthRenderVersion)console.warn('Agent profile details unavailable:',error.message)}
  }
  if(roles.includes('tenant')&&tenantButton){
    tenantButton.dataset.profileRole='tenant';tenantButton.onclick=()=>openOwnProfile('tenant').catch(error=>showToast(`Profile could not be opened: ${error.message}`));
    tenantName.textContent=[user.firstName,user.lastName].filter(Boolean).join(' ')||'Tenant';tenantAvatar.src=cacheBustUrl(user.profileImageUrl||user.avatarUrl)||DEFAULT_AGENT_AVATAR;
    try{const profile=(await apiJson('/api/tenant/profile')).profile;if(renderVersion!==window.stayNestAuthRenderVersion)return;tenantAvatar.src=mediaUrl(profile.avatarUrl||tenantAvatar.src);tenantName.textContent=[profile.firstName,profile.lastName].filter(Boolean).join(' ')||tenantName.textContent}catch(error){if(renderVersion===window.stayNestAuthRenderVersion)console.warn('Tenant profile details unavailable:',error.message)}
  }
  if(roles.includes('administrator')){if(agentButton)agentButton.hidden=true;if(tenantButton)tenantButton.hidden=true}
}
async function startHosting(){try{const user=currentUser||(await apiJson('/api/auth/me')).user;if(user?.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role)))return openAgentListingForm();if(user?.roles?.includes('tenant'))return showHostApproval();if(user)return showHostApproval();auth('host')}catch(error){if(currentUser?.roles?.some(role=>['agent','property_owner','agency','developer'].includes(role)))return openAgentListingForm();auth('host')}}
document.querySelectorAll('.menu').forEach(mobileMenu=>mobileMenu.addEventListener('click',()=>{
  const isOpen=document.body.classList.toggle('mobile-nav-open');
  document.querySelectorAll('.menu').forEach(menu=>menu.setAttribute('aria-expanded',String(isOpen)));
}));
document.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click',()=>b.dataset.open==='host'?startHosting():auth(b.dataset.open)));document.querySelector('#modalClose').addEventListener('click',closeModal);modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.classList.contains('open'))closeModal()});document.querySelectorAll('.chip').forEach(b=>b.addEventListener('click',()=>{document.querySelector('.chip.active').classList.remove('active');b.classList.add('active');render(b.dataset.filter)}));document.querySelector('#viewAll').addEventListener('click',()=>{document.querySelector('[data-filter="all"]').click()});render();
document.querySelector('#discoverAction').addEventListener('click',openDiscover);
function searchLabel(type){return {estate:'Homes',location:'Homes near',price:'Homes under',agent:'Agents',tenant:'Tenants'}[type]||'Search results'}
async function runSearch(){const input=document.querySelector('#locationInput'),type=document.querySelector('#searchType').value,query=input.value.trim();const valid=type==='price'?/^\$?\s*\d[\d,\s]*(\.\d+)?$/.test(query):query.length>=2;if(!valid){showToast(type==='price'?'Enter a maximum price, such as 1200':'Enter at least two characters to search');input.focus();return}if(['estate','location','price'].includes(type)){const normalized=query.toLowerCase().replace(/[tzs$,\s]/g,'');const matches=currentListings.filter(item=>{const text=[item.title,item.city,item.neighborhood,item.propertyType].join(' ').toLowerCase();return type==='price'?Number(item.nightlyPrice||item.monthlyPrice||item.yearlyPrice)<=Number(normalized):text.includes(query.toLowerCase())});openModal(`<p class="eyebrow">Makazi Go search</p><h2>${matches.length?`${searchLabel(type)} “${escapeHtml(query)}”`:'No homes found'}</h2>${matches.length?matches.map(item=>`<button class="search-result" data-demo-listing="${escapeHtml(item.id)}"><img src="${safeMediaUrl(item.coverUrl)}" alt=""><span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.city)} · ${item.currency} ${Number(item.nightlyPrice||item.monthlyPrice||item.yearlyPrice).toLocaleString()} · ${item.bedrooms} bedrooms</small></span></button>`).join(''):'<p class="empty-copy">Try another neighborhood, city, or price range. Makazi Go will show matching published homes here.</p>'}`);content.querySelectorAll('[data-demo-listing]').forEach(button=>button.onclick=()=>{closeModal();void openListingDetails({id:button.dataset.demoListing})});return}try{const result=await apiJson(`/api/search?type=${encodeURIComponent(type)}&q=${encodeURIComponent(query)}`);if(type==='agent'){openModal(`<p class="eyebrow">People</p><h2>${searchLabel(type)} matching “${query}”</h2><p class="search-note">Sorted by relevance, active listings, ratings, trusted engagement, and delegated account labels.</p>${result.agents.length?result.agents.map(agent=>`<button class="search-result" data-agent-id="${agent.id}"><img src="${safeMediaUrl(agent.profileImageUrl)}" alt=""><span><strong>${agent.firstName} ${agent.lastName}${agent.badgeLabel?` ${agentBadge(agent.badgeLabel)}`:''}</strong><small>${agent.agencyName?`${agent.agencyName} · `:''}${agent.subagentLabel?`Sub-agent · ${agent.subagentLabel}`:(agent.bio||'Makazi Go agent')} · ${agent.followers||0} followers</small></span></button>`).join(''):'<p class="empty-copy">No agents or sub-agents matched that search. Try a full name, account label, or part of their bio.</p>'}`);content.querySelectorAll('[data-agent-id]').forEach(button=>button.onclick=()=>{closeModal();openAgentProfile(button.dataset.agentId,false)})}else if(type==='tenant'){openModal(`<p class="eyebrow">People</p><h2>${searchLabel(type)} matching “${query}”</h2><p class="search-note">Tenant discovery is private to agent accounts.</p>${result.tenants.length?result.tenants.map(tenant=>`<div class="search-result">${avatarMarkup(tenant.avatarUrl,`${tenant.firstName} ${tenant.lastName}`)}<span><strong>${tenant.firstName} ${tenant.lastName}</strong><small>${tenant.city||'Registered Makazi Go tenant'}</small></span></div>`).join(''):'<p class="empty-copy">No tenants matched that name.</p>'}`)}else{openModal(`<p class="eyebrow">Makazi Go search</p><h2>${type==='price'?`${searchLabel(type)} ${query.replace(/[$,\s]/g,'')}`:`${searchLabel(type)} “${query}”`}</h2><p class="search-note">Ranked by relevance, location, freshness, ratings, saves, views, and likes.</p>${result.listings.length?result.listings.map(listing=>`<button class="search-result listing-result" data-listing='${JSON.stringify(listing).replace(/'/g,'&#39;')}'><img src="${listing.coverUrl||DEFAULT_AGENT_AVATAR}" alt=""><span><strong>${listing.title}</strong><small>${listing.city} · ${listing.currency} ${listing.nightlyPrice||listing.monthlyPrice||listing.yearlyPrice||'Contact agent'} · ${listing.rating?`★ ${listing.rating}`:'New listing'}</small></span></button>`).join(''):'<p class="empty-copy">No published homes matched. Try a nearby location, property type, or a higher price.</p>'}`);content.querySelectorAll('[data-listing]').forEach(button=>button.onclick=()=>{const listing=JSON.parse(button.dataset.listing);closeModal();openListing({...listing,title:listing.title,location:listing.city,price:`${listing.currency} ${listing.nightlyPrice||listing.monthlyPrice||listing.yearlyPrice||'Contact agent'}`,rating:listing.rating||'New',reviews:listing.reviewCount||0,image:listing.coverUrl||DEFAULT_AGENT_AVATAR,tag:'Search result'})})}}catch(error){showToast(error.message)}}
let homeSearchTimer;
let homeSearchController;
runSearch=async({focusResults=false}={})=>{
  clearTimeout(homeSearchTimer);
  homeListingController?.abort();
  homeSearchController?.abort();
  const controller=new AbortController();
  homeSearchController=controller;
  const params=new URLSearchParams();
  const searchBy=document.querySelector('#searchType').value;
  const query=document.querySelector('#locationInput').value.trim().replace(/\s+/g,' ');
  const rentalMode=document.querySelector('#dateInput').value;
  if(searchBy==='agent'&&query){
    try{
      const result=await apiJson(`/api/search?type=agent&q=${encodeURIComponent(query)}`,{signal:controller.signal});
      if(controller.signal.aborted)return;
      if(focusResults)void window.trackMakaziEvent?.('search','all');
      openModal(`<p class="eyebrow">People</p><h2>Agents matching “${escapeHtml(query)}”</h2>${result.agents.length?result.agents.map(agent=>`<button class="search-result" data-search-agent="${agent.id}">${agentAvatar(agent.profileImageUrl,agent.badgeLabel,`${agent.firstName} ${agent.lastName}`)}<span><strong>${escapeHtml(`${agent.firstName} ${agent.lastName}`)}</strong><small>${escapeHtml(agent.agencyName||agent.bio||'Makazi Go agent')}</small></span></button>`).join(''):'<p class="empty-copy">No agents match that search. Try another name or agency.</p>'}`);
      content.querySelectorAll('[data-search-agent]').forEach(button=>button.onclick=()=>{closeModal();openAgentProfile(button.dataset.searchAgent,false)});
    }catch(error){if(error.name!=='AbortError')showToast(error.message,'error')}
    return;
  }
  if(searchBy==='price'&&query){
    const price=query.replace(/[^\d.]/g,'');
    try{
      const result=await apiJson(`/api/search?type=price&q=${encodeURIComponent(price)}`,{signal:controller.signal});
      if(controller.signal.aborted)return;
      if(focusResults)void window.trackMakaziEvent?.('search','all');
      currentListings=Array.isArray(result.listings)?result.listings:[];
      document.querySelector('.chip.active')?.classList.remove('active');
      document.querySelector('.chip[data-filter="all"]')?.classList.add('active');
      render('all');
      if(focusResults)grid.scrollIntoView({behavior:'smooth',block:'start'});
    }catch(error){
      if(error.name!=='AbortError')showToast(error.message,'error');
    }
    return;
  }
  if(['house','apartment','land','hotel','commercial','venue'].includes(searchBy))params.set('propertyType',searchBy);
  if(query&&searchBy==='location')params.set('location',query);
  else if(query)params.set('q',query);
  if(['short_term','long_term'].includes(rentalMode))params.set('rentalMode',rentalMode);
  const url=new URL(location.href);
  for(const name of ['q','propertyType','rentalMode'])url.searchParams.delete(name);
  for(const [name,value] of params)url.searchParams.set(name,value);
  history.replaceState(history.state,'',`${url.pathname}${url.search}${url.hash}`);
  grid.setAttribute('aria-live','polite');
  grid.setAttribute('aria-busy','true');
  grid.innerHTML='<div class="feed-empty" role="status">Finding matching homes...</div>';
  try{
    const result=await apiJson(publicListingsApiUrl(`/api/listings/discover?${params}`),publicListingsRequestOptions({signal:controller.signal}));
    if(controller.signal.aborted)return;
    if(focusResults)void window.trackMakaziEvent?.('search',params.get('propertyType')||'all');
    grid.setAttribute('aria-busy','false');
    currentListings=Array.isArray(result.listings)?result.listings:[];
    document.querySelector('.chip.active')?.classList.remove('active');
    document.querySelector('.chip[data-filter="all"]')?.classList.add('active');
    render('all');
    if(focusResults)grid.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(error){
    if(error.name==='AbortError')return;
    currentListings=[];
    grid.setAttribute('aria-busy','false');
    grid.innerHTML=`<div class="feed-empty" role="alert"><p>${escapeHtml(error.message)}</p><button class="outline-btn" type="button" data-retry-home-search>Retry search</button></div>`;
    grid.querySelector('[data-retry-home-search]')?.addEventListener('click',()=>void runSearch({focusResults:true}));
    showToast(error.message,'error');
  }
};
const scheduleHomeSearch=()=>{clearTimeout(homeSearchTimer);homeListingController?.abort();homeSearchTimer=setTimeout(()=>void runSearch(),260)};
document.querySelector('#searchBtn').onclick=()=>void runSearch({focusResults:true});
document.querySelector('#locationInput').addEventListener('input',scheduleHomeSearch);
document.querySelector('#locationInput').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void runSearch({focusResults:true})}});
document.querySelector('#searchType').addEventListener('change',()=>void runSearch());
document.querySelector('#dateInput').addEventListener('change',()=>void runSearch());
document.querySelector('#exploreAgentsNav')?.addEventListener('click',event=>{event.preventDefault();openDiscover()});
document.querySelector('#searchType').addEventListener('change',()=>{document.querySelector('#locationInput').placeholder='City, neighbourhood, or property name'});
updatePersonalGreeting(null);const requestedParams=new URLSearchParams(location.search),requestedAgentId=requestedParams.get('agent'),requestedOwnerId=requestedParams.get('owner'),requestedOwners=requestedParams.get('owners')==='1',requestedView=requestedParams.get('view'),requestedListingId=requestedParams.get('listing'),requestedBookingId=Number(requestedParams.get('bookingId'))||0,requestedConversationId=Number(requestedParams.get('conversationId'))||0,requestedMessages=requestedParams.get('messages')==='1',requestedMessageAgent=requestedParams.get('messageAgent'),requestedBook=requestedParams.get('book')==='1',requestedAuth=requestedParams.get('auth'),requestedManagePlans=requestedParams.get('managePlans'),requestedAudience=requestedParams.get('audience'),requestedDiscover=requestedParams.get('discover')==='1'||location.pathname==='/explore';if(!dailyPlansRedirecting){loadListings();(sharedListingLink?Promise.resolve({user:null,sharedLinkGuest:true}):apiJson("/api/auth/me"))
  .then(async (result) => {
    updatePersonalGreeting(result.user);
    if (result.user) {
      sessionStorage.setItem(
        'stayNest.tabUser',
        JSON.stringify({ id: result.user.id, roles: result.user.roles || [] }),
      );
    } else {
      sessionStorage.removeItem('stayNest.tabUser');
    }
    await updateAuthControls(
      result.user
        ? { ...result.user, impersonating: result.impersonating }
        : null,
    );
    decorateRecommendationCards();
    void loadRecommendedProfessionals();
    if(result.user)void loadListings(activeHomeFilters,{silent:true});
    const pendingListingReturn=Number(sessionStorage.getItem('makazigo.pendingListingReturn'));
    if(result.user&&Number.isSafeInteger(pendingListingReturn)&&pendingListingReturn>0){
      sessionStorage.removeItem('makazigo.pendingListingReturn');
      await openListingDetails({id:pendingListingReturn});
      return;
    }
    if (requestedAuth === "login" || requestedAuth === "signup") {
      auth(requestedAuth);
    } else if (requestedBookingId > 0) {
      if(result.user)await openBookingDetails(requestedBookingId);
      else{sessionStorage.setItem('makazigo.pendingEmailAction',JSON.stringify({type:'booking',id:requestedBookingId}));auth('login','Sign in to view this booking.');}
    } else if (requestedMessages) {
      if(!result.user){
        sessionStorage.setItem('makazigo.pendingEmailAction',JSON.stringify(requestedConversationId>0?{type:'conversation',id:requestedConversationId}:{type:'messages'}));
        auth('login','Sign in to open your messages.');
      }else if (requestedConversationId > 0) {
        const inbox = await apiJson('/api/messages');
        const conversation = inbox.conversations.find(item => Number(item.id || item.conversationId) === requestedConversationId);
        if (conversation) await openConversation(requestedConversationId, conversation.otherDisplayName, conversation.otherUserId);
        else await openMessages();
      } else {
        await openMessages();
      }
    } else if (requestedManagePlans === 'account' && !result.user) {
      sessionStorage.setItem('makazigo.pendingEmailAction',JSON.stringify({type:'plans'}));
      auth('login','Sign in to view your plan and subscription options.');
    } else if (requestedManagePlans === 'account' && result.user?.roles?.includes('tenant')) {
      await openTenantPlans().catch(error => showToast(`Plans could not be opened: ${error.message}`));
    } else if (requestedManagePlans === 'account' && result.user?.roles?.some(role => ['agent', 'property_owner', 'agency', 'developer'].includes(role))) {
      await openAgentPlans().catch(error => showToast(`Professional plans could not be opened: ${error.message}`));
    } else if (requestedManagePlans === 'tenant' && result.user?.roles?.includes('tenant')) {
      await openTenantPlans().catch(error => showToast(`Plans could not be opened: ${error.message}`));
    } else if (requestedManagePlans === 'professional' && result.user?.roles?.some(role => ['agent', 'property_owner', 'agency', 'developer'].includes(role))) {
      await openAgentPlans(requestedAudience).catch(error => showToast(`Plans could not be opened: ${error.message}`));
    } else if (requestedView === 'owner' && !requestedOwnerId && result.user?.roles?.includes('property_owner') && !result.user.roles.includes('administrator')) {
      await openOwnerWorkspace();
    } else if (new URLSearchParams(location.search).get('notifications')==='1' && !result.user) {
      sessionStorage.setItem('makazigo.pendingEmailAction',JSON.stringify({type:'notifications'}));
      auth('login','Sign in to view this notification.');
    } else if (new URLSearchParams(location.search).get('notifications')==='1' && result.user) {
      await openNotifications();
    } else if (requestedOwners) {
      await openPublicOwnerDirectory();
    } else if (requestedDiscover) {
      openDiscover();
    } else if (requestedBook && requestedListingId) {
      try {
        const listingResult=await apiJson(publicListingsApiUrl(`/api/listings/${encodeURIComponent(requestedListingId)}/details`),publicListingsRequestOptions());
        openBookingRequest(listingResult.listing);
      } catch(error) { showToast(error.message,'error'); }
    } else if (requestedMessageAgent) {
      openAgentMessage(requestedMessageAgent,'the agent');
    } else if (requestedListingId) {
      openListingDetails({ id: requestedListingId });
    } else if (requestedOwnerId) {
      const viewer = result.user,
        ownsOwner = Boolean(
          viewer?.roles?.includes('property_owner') &&
          String(viewer.mainAgentId || viewer.id) === String(requestedOwnerId),
        );
      openAgentProfile(requestedOwnerId, ownsOwner).catch((error) =>
        showToast(error.message),
      );
    } else if (requestedAgentId) {
      const viewer = result.user,
        ownsAgent = Boolean(
          viewer?.roles?.includes("agent") &&
          String(viewer.mainAgentId || viewer.id) === String(requestedAgentId),
        );
      openAgentProfile(requestedAgentId, ownsAgent).catch((error) =>
        showToast(error.message),
      );
    } else if (
      requestedView === "tenant" &&
      result.user?.roles?.includes("tenant")
    )
      openOwnTenantProfile().catch((error) => showToast(error.message));
  })
  .catch(() => {
    updateAuthControls(null);
    if (requestedAuth === "login" || requestedAuth === "signup")
      auth(requestedAuth);
    else if (requestedAgentId || requestedView || requestedListingId)
      requireAccount("view your Makazi Go profile");
  });
}

function initLegacyScrollSequence() {
  const section = document.querySelector(".sequence-section"),
    canvas = document.querySelector("#sequenceCanvas"),
    status = document.querySelector("#sequenceStatus"),
    progress = document.querySelector("#sequenceProgress");
  if (!section || !canvas) return;
  const context = canvas.getContext("2d", { alpha: false });
  const count = Number(section.dataset.frameCount) || 240,
    padding = Number(section.dataset.framePadding) || 3,
    path = section.dataset.framePath || "/assets/frame_",
    extension = section.dataset.frameExtension || ".jpg",
    frames = Array.from({ length: count }, (_, index) => {
      const image = new Image();
      image.decoding = "async";
      image.src = window.cloudinaryAssetUrl?.(`${path}${String(index + 1).padStart(padding, "0")}${extension}`) || `${path}${String(index + 1).padStart(padding, "0")}${extension}`;
      return image;
    });
  let loaded = 0,
    lastFrame = -1,
    pendingFrame = null,
    drawQueued = false,
    targetProgress = 0,
    displayProgress = 0,
    animationFrame = 0;
  const drawFrame = (index) => {
    const image = frames[index];
    if (!image || !image.complete || !image.naturalWidth) return;
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      dpr = Math.min(window.devicePixelRatio || 1, 2),
      pixelWidth = Math.round(width * dpr),
      pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const scale = Math.max(
        width / image.naturalWidth,
        height / image.naturalHeight,
      ),
      drawWidth = image.naturalWidth * scale,
      drawHeight = image.naturalHeight * scale;
    context.fillStyle = "#10251f";
    context.fillRect(0, 0, width, height);
    context.drawImage(
      image,
      (width - drawWidth) / 2,
      (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
    lastFrame = index;
  };
  const queueFrame = (index) => {
    pendingFrame = index;
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => {
      drawQueued = false;
      if (pendingFrame !== null) {
        drawFrame(pendingFrame);
        pendingFrame = null;
      }
    });
  };
  const animate = () => {
    const difference = targetProgress - displayProgress;
    displayProgress += difference * 0.18;
    if (Math.abs(difference) < 0.0005) displayProgress = targetProgress;
    const frameIndex = Math.min(
      count - 1,
      Math.round(displayProgress * (count - 1)),
    );
    if (frameIndex !== lastFrame) queueFrame(frameIndex);
    if (progress) progress.style.width = `${displayProgress * 100}%`;
    if (Math.abs(targetProgress - displayProgress) > 0.0005) {
      animationFrame = requestAnimationFrame(animate);
    } else {
      animationFrame = 0;
    }
  };
  const requestAnimation = () => {
    if (!animationFrame) animationFrame = requestAnimationFrame(animate);
  };
  const update = () => {
    const scrollDistance = Math.max(
      1,
      section.offsetHeight - window.innerHeight,
    );
    targetProgress = Math.max(
      0,
      Math.min(1, (window.scrollY - section.offsetTop) / scrollDistance),
    );
    requestAnimation();
  };
  const resize = () => {
    if (lastFrame >= 0) {
      lastFrame = -1;
      update();
    }
  };
  frames.forEach((image) =>
    image.addEventListener(
      "load",
      () => {
        loaded += 1;
        if (loaded === count) {
          status.textContent = "Scroll to explore";
          drawFrame(0);
        } else if (loaded % 24 === 0)
          status.textContent = `Loading visual tour… ${Math.round((loaded / count) * 100)}%`;
      },
      { once: true },
    ),
  );
  frames.forEach((image) =>
    image.addEventListener(
      "error",
      () => {
        status.textContent = "Some frames could not be loaded";
      },
      { once: true },
    ),
  );
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);
  update();
  if (frames[0].complete) drawFrame(0);
}
function initCinematicMotion() {
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const revealItems = document.querySelectorAll(
    ".cinema-section,.cinema-card,.listing-card,.split-image,.split-copy,.host-banner",
  );
  revealItems.forEach((item) => item.classList.add("reveal-on-scroll"));
  if (reduceMotion) {
    revealItems.forEach((item) => item.classList.add("is-visible"));
  } else {
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }),
      { threshold: 0.14, rootMargin: "0px 0px -8%" },
    );
    revealItems.forEach((item) => observer.observe(item));
  }
  document.querySelectorAll("[data-tilt]").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      if (reduceMotion || event.pointerType === "touch") return;
      const rect = card.getBoundingClientRect(),
        x = (event.clientX - rect.left) / rect.width - 0.5,
        y = (event.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(1100px) rotateX(${y * -4}deg) rotateY(${x * 5}deg) translateY(-5px)`;
    });
    card.addEventListener("pointerleave", () => {
      card.style.transform = "";
    });
  });
  const track = document.querySelector("[data-smooth-track]");
  if (track && !reduceMotion)
    track.addEventListener(
      "wheel",
      (event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          event.preventDefault();
          track.scrollBy({ left: event.deltaY * 0.85, behavior: "smooth" });
        }
      },
      { passive: false },
    );
  const heroImage = document.querySelector(".hero-image");
  if (heroImage && !reduceMotion) {
    let ticking = false;
    window.addEventListener(
      "scroll",
      () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          const offset = Math.max(-20, Math.min(20, window.scrollY * 0.035));
          heroImage.style.transform = `translate3d(0,${offset}px,0) scale(1.015)`;
          ticking = false;
        });
      },
      { passive: true },
    );
  }
}
async function loadAgentShowcase() {
  const track = document.querySelector("[data-smooth-track]");
  if (!track) return;
  try {
    const result = await apiJson("/api/showcase/posts");
    const presentationPosts = (Array.isArray(result.posts) ? result.posts : []).filter(post => !/kado|burnette|phone store|best in town|estate$/i.test(`${post.firstName || ''} ${post.lastName || ''} ${post.title || ''}`));
    if (!presentationPosts.length) return;
    track.innerHTML = presentationPosts
      .map((post, index) => {
        const creator = post.subagentLabel
          ? `${post.firstName} ${post.lastName} · ${post.subagentLabel}`
          : `${post.firstName} ${post.lastName}`;
        const price = post.nightlyPrice
          ? `${post.currency} ${post.nightlyPrice} / night`
          : post.monthlyPrice
            ? `${post.currency} ${post.monthlyPrice} / month`
            : post.yearlyPrice
              ? `${post.currency} ${post.yearlyPrice} / year`
              : "Contact agent";
        const media = escapeHtml(
          safeMediaUrl(post.coverUrl || "/assets/ezgif-frame-018.jpg"),
        );
        return `<article class="cinema-card ${index % 2 ? "cinema-card-wide" : "cinema-card-tall"}" data-tilt data-showcase-post="${escapeHtml(post.id)}"><img src="${media}" alt="${escapeHtml(post.title)}" loading="lazy"><div class="cinema-card-copy"><a class="cinema-card-author" href="/index.html?view=agent&amp;agent=${encodeURIComponent(post.agentId)}" aria-label="Open ${escapeHtml(creator)} profile">${escapeHtml(creator)}</a><span>${escapeHtml(post.city)}</span><strong>${escapeHtml(post.title)}</strong><small>${escapeHtml(price)} · ${post.rating ? `★ ${escapeHtml(post.rating)}` : "New post"} · ${escapeHtml(post.likes || 0)} likes</small></div></article>`;
      })
      .join("");
    track.querySelectorAll("[data-showcase-post]").forEach((card) =>
      card.addEventListener("click", (event) => {
        if (event.target.closest("a")) return;
        const post = result.posts.find(
          (item) => String(item.id) === card.dataset.showcasePost,
        );
        if (post) void openListingDetails({ id: post.id });
      }),
    );
    initCinematicMotion();
  } catch (error) {
    console.warn("Agent showcase unavailable:", error.message);
  }
}
function initProgressiveScrollSequence() {
  const section = document.querySelector(".sequence-section"),
    canvas = document.querySelector("#sequenceCanvas"),
    status = document.querySelector("#sequenceStatus"),
    progress = document.querySelector("#sequenceProgress");
  if (!section || !canvas) return;
  const context = canvas.getContext("2d", { alpha: false }),
    count = Number(section.dataset.frameCount) || 240,
    padding = Number(section.dataset.framePadding) || 3,
    path = section.dataset.framePath || "/assets/frame_",
    extension = section.dataset.frameExtension || ".jpg",
    frames = Array.from({ length: count }, (_, index) => {
      const image = new Image();
      image.decoding = "async";
      image.dataset.frameSrc = `${path}${String(index + 1).padStart(padding, "0")}${extension}`;
      return image;
    });
  let loaded = 0,
    lastFrame = -1,
    pendingFrame = 0,
    drawQueued = false,
    targetProgress = 0,
    displayProgress = 0,
    animationFrame = 0;
  const loadFrame = (index) => {
    const image = frames[index];
    if (image && !image.src) image.src = window.cloudinaryAssetUrl?.(image.dataset.frameSrc) || image.dataset.frameSrc;
  };
  const drawFrame = (index) => {
    const image = frames[index];
    if (!image?.complete || !image.naturalWidth) return;
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const scale = Math.max(
        width / image.naturalWidth,
        height / image.naturalHeight,
      ),
      drawWidth = image.naturalWidth * scale,
      drawHeight = image.naturalHeight * scale;
    context.fillStyle = "#10251f";
    context.fillRect(0, 0, width, height);
    context.drawImage(
      image,
      (width - drawWidth) / 2,
      (height - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
    lastFrame = index;
  };
  const queueFrame = (index) => {
    loadFrame(index);
    for (let offset = 1; offset <= 3; offset += 1) {
      loadFrame(index - offset);
      loadFrame(index + offset);
    }
    pendingFrame = index;
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => {
      drawQueued = false;
      drawFrame(pendingFrame);
    });
  };
  const animate = () => {
    const difference = targetProgress - displayProgress;
    displayProgress += difference * 0.18;
    if (Math.abs(difference) < 0.0005) displayProgress = targetProgress;
    const frameIndex = Math.min(
      count - 1,
      Math.round(displayProgress * (count - 1)),
    );
    if (frameIndex !== lastFrame) queueFrame(frameIndex);
    if (progress) progress.style.width = `${displayProgress * 100}%`;
    if (Math.abs(targetProgress - displayProgress) > 0.0005)
      animationFrame = requestAnimationFrame(animate);
    else animationFrame = 0;
  };
  const requestAnimation = () => {
    if (!animationFrame) animationFrame = requestAnimationFrame(animate);
  };
  const update = () => {
    const scrollDistance = Math.max(
      1,
      section.offsetHeight - window.innerHeight,
    );
    targetProgress = Math.max(
      0,
      Math.min(1, (window.scrollY - section.offsetTop) / scrollDistance),
    );
    requestAnimation();
  };
  frames.forEach((image) =>
    image.addEventListener(
      "load",
      () => {
        loaded += 1;
        if (loaded === 1) status.textContent = "Scroll to explore";
        if (image === frames[0]) queueFrame(0);
      },
      { once: true },
    ),
  );
  loadFrame(0);
  for (let index = 1; index < 6; index += 1) loadFrame(index);
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", () => {
    lastFrame = -1;
    update();
  });
  update();
}
initProgressiveScrollSequence();
function openGoogleSetupWithPassword() {
  openGoogleSetup();
  const form = content.querySelector("#googleSetupForm");
  if (!form) return;
  const roleSelect = form.elements.role;
  const roleGuidance = document.createElement("p");
  roleGuidance.className = "search-note";
  roleSelect.after(roleGuidance);
  const updateRoleGuidance = () => {
    roleGuidance.textContent = roleSelect.value === "agent"
      ? "Agent accounts require administrator approval. Submit identity documents for review."
      : roleSelect.value === "property_owner"
        ? "Submit identity documents for admin review before publishing properties."
        : "Tenant accounts are ready after creation. Sign in with your email and password to explore and book homes.";
  };
  roleSelect.addEventListener("change", updateRoleGuidance);
  updateRoleGuidance();
  form.previousElementSibling.textContent =
    "Your Google email is verified. Set a Makazi Go password so you can also sign in with this email when Google is unavailable.";
  form.querySelector(".form-error").insertAdjacentHTML(
    "beforebegin",
    '<label>Makazi Go password</label><input name="password" type="password" autocomplete="new-password" minlength="12" placeholder="At least 12 characters" required><label>Confirm password</label><input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" required>',
  );
  form.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const errorNode = form.querySelector(".form-error"),
        button = form.querySelector("button");
      button.disabled = true;
      try {
        if (
          form.elements.password.value !== form.elements.confirmPassword.value
        )
          throw new Error("Passwords do not match.");
        const identity = validateIdentityRegistration(form);
        if (identity.error) throw new Error(identity.error);
        const csrf = (await apiJson("/api/auth/csrf")).token;
        const result = await apiJson("/api/auth/google/complete", {
          method: "POST",
          headers: { "X-CSRF-Token": csrf },
          body: identity.submission,
        });
        if (result.requiresLogin) {
          location.assign("/login/?googleSignup=1");
          return;
        }
        if (result.pendingApproval) {
          showAgentApproval(result);
          return;
        }
        throw new Error("Your account was created. Please sign in to continue.");
      } catch (error) {
        errorNode.textContent = error.message;
        button.disabled = false;
      }
    },
    true,
  );
}
function openEmailVerification(token){
  openModal('<p class="eyebrow">Email verification</p><h2>Confirm your email</h2><p>Confirm your email address to finish setting up your Makazi Go account.</p><p class="form-error" role="alert" aria-live="polite"></p><button class="primary" id="confirmEmailVerification" type="button">Verify email</button><p class="auth-switch"><button id="verificationBackToLogin" type="button">Back to sign in</button></p>');
  const button=content.querySelector('#confirmEmailVerification'),errorNode=content.querySelector('.form-error');
  button.addEventListener('click',async()=>{
    button.disabled=true;
    errorNode.textContent='';
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const result=await apiJson('/api/auth/email-verification/confirm',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({token})});
      auth('login',result.message);
    }catch(error){errorNode.textContent=error.message;button.disabled=false}
  });
  content.querySelector('#verificationBackToLogin').addEventListener('click',()=>auth('login'));
}
const authParams = new URLSearchParams(window.location.search);
if(authParams.get('auth')==='google-setup'){history.replaceState({},'',window.location.pathname);openGoogleSetupWithPassword();}
if(authParams.get('auth')==='google'){history.replaceState({},'',window.location.pathname);showToast('Signed in with Google successfully.');}
if(authParams.get('authError')){showToast(authParams.get('authError'));history.replaceState({},'',window.location.pathname);}
if(authParams.get('verifyEmail')){const token=authParams.get('verifyEmail');history.replaceState({},'',window.location.pathname);openEmailVerification(token);}
if(authParams.get('reset')){history.replaceState({},'',window.location.pathname);openPasswordReset(authParams.get('reset'));}
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!(form instanceof HTMLFormElement)||form.dataset.auth!=='register')return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const errorNode=form.querySelector('.form-error'),button=form.querySelector('[type="submit"]');
  errorNode.textContent='';
  const identity=validateIdentityRegistration(form);
  if(identity.error){errorNode.textContent=identity.error;return}
  button.disabled=true;
  try{
    const csrf=(await apiJson('/api/auth/csrf')).token;
    const result=await apiJson('/api/auth/register',{method:'POST',headers:{'X-CSRF-Token':csrf},body:identity.submission});
    if(result.pendingApproval){showAgentApproval(result);return}
    auth('login',`Your account was created. Sign in using ${result.email} and your password.`);
    const loginForm=content.querySelector('[data-auth="login"]');
    if(loginForm)loginForm.elements.email.value=result.email;
  }catch(error){
    errorNode.textContent=error.message;
    showToast(error.message,'error');
  }finally{button.disabled=false}
},true);
loadAgentShowcase();
initCinematicMotion();
function renderFooterSocialLinks(config){
  const footer=document.querySelector('footer');
  if(!footer||footer.querySelector('.footer-social'))return;
  const networks=[
    ['facebook','Facebook','f'],
    ['instagram','Instagram','ig'],
    ['linkedin','LinkedIn','in'],
    ['tiktok','TikTok','tk'],
    ['whatsapp','WhatsApp','wa'],
    ['youtube','YouTube','yt']
  ];
  const links=networks.flatMap(([network,label,mark])=>{
    const value=config.socialLinks?.[network];
    if(!value)return [];
    try{
      const url=new URL(value);
      if(url.protocol!=='https:')return [];
      return [{network,label,mark,url}];
    }catch{return []}
  });
  if(!links.length)return;
  const section=document.createElement('div');
  section.className='footer-social';
  section.innerHTML='<h4>Follow Makazi Go</h4><p>Local homes, new listings, and updates.</p><div class="footer-social-links" aria-label="Social media"></div>';
  const linkContainer=section.querySelector('.footer-social-links');
  links.forEach(({network,label,mark,url})=>{
    const link=document.createElement('a');
    link.href=url.href;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.title=label;
    link.setAttribute('aria-label',label);
    link.dataset.socialNetwork=network;
    const icon=document.createElement('span');
    icon.setAttribute('aria-hidden','true');
    icon.textContent=mark;
    link.append(icon);
    linkContainer.append(link);
  });
  footer.insertBefore(section,footer.querySelector('.footer-bottom'));
}
async function initStayNestConfig(){try{const config=await (window.cloudinaryConfigReady||apiJson('/api/public-config'));document.title='Makazi Go | Find your place. Make your move.';renderFooterSocialLinks(config);if(config.maintenanceMode&&!document.querySelector('.maintenance-banner')){const banner=document.createElement('div');banner.className='maintenance-banner';banner.textContent=config.maintenanceMessage;document.body.prepend(banner)}}catch(error){console.warn('Makazi Go public configuration unavailable:',error.message)}}
function initCookieConsent(force=false){let choice=null;try{choice=localStorage.getItem('staynest_cookie_consent')}catch{}if(!force&&choice)return;document.querySelector('.cookie-consent')?.remove();const banner=document.createElement('aside');banner.className='cookie-consent';banner.setAttribute('role','dialog');banner.setAttribute('aria-label','Cookie preferences');banner.innerHTML='<div><strong>Your privacy matters</strong><p>Optional analytics are off until you opt in. Google Analytics may use cookies and device identifiers; Makazi Go’s booking funnel stores daily totals without account or listing identifiers.</p></div><div class="cookie-consent-actions"><button type="button" data-cookie-choice="essential">Essential only</button><button type="button" class="primary" data-cookie-choice="all">Allow analytics</button></div>';banner.querySelectorAll('[data-cookie-choice]').forEach(button=>button.addEventListener('click',()=>{const saved=window.setMakaziAnalyticsConsent(button.dataset.cookieChoice);if(saved===false){showToast('Your analytics choice could not be saved. No analytics were enabled.','error');return}banner.remove()}));document.body.append(banner)}
initStayNestConfig();
document.addEventListener('click',event=>{if(event.target.closest('#detailSave,#detailReport')&&!requireAccount('save or report listings')){event.preventDefault();event.stopImmediatePropagation();return}},true);
initCookieConsent();
document.addEventListener('submit',event=>{const form=event.target;if(form?.dataset?.auth!=='login')return;let field=form.elements.namedItem('deviceId');if(!field){field=document.createElement('input');field.type='hidden';field.name='deviceId';form.append(field)}field.value=getWebSecurityDeviceId()},true);
document.addEventListener('click',event=>{const link=event.target.closest?.('a.google-auth-btn');if(!link)return;const deviceId=getWebSecurityDeviceId();if(deviceId)document.cookie=`makazigo_device_id=${encodeURIComponent(deviceId)}; Path=/api/auth/google; Max-Age=31536000; SameSite=Lax${location.protocol==='https:'?'; Secure':''}`},true);
const cookieSettings=document.createElement('button');cookieSettings.type='button';cookieSettings.className='cookie-settings-link';cookieSettings.textContent='Cookie settings';cookieSettings.addEventListener('click',()=>initCookieConsent(true));document.querySelector('.footer-bottom')?.append(' · ',cookieSettings);

document.querySelectorAll('#postsNav, .main-nav a[href="/posts.html"]').forEach(link=>link.remove());
const marketplaceNav=document.querySelector('.topbar .main-nav');
if(marketplaceNav){
  const agentsLink=marketplaceNav.querySelector('#exploreAgentsNav');
  const homeLink=document.createElement('a');homeLink.href='/index.html#top';homeLink.textContent='Home';
  const listingsLink=document.createElement('a');listingsLink.href='/listings.html';listingsLink.textContent='Properties';
  const ownersLink=document.createElement('a');ownersLink.href='/index.html?owners=1';ownersLink.textContent='Browse owners';ownersLink.setAttribute('aria-label','Browse public property owners');
  ownersLink.addEventListener('click',event=>{event.preventDefault();void openPublicOwnerDirectory()});
  const howLink=document.createElement('a');howLink.href='/index.html#how';howLink.textContent='How it works';
  if(agentsLink){agentsLink.href='#agent-marketplace';agentsLink.textContent='Agents';agentsLink.setAttribute('aria-label','Browse Makazi Go agents')}
  marketplaceNav.replaceChildren(homeLink,listingsLink,...(agentsLink?[agentsLink]:[]),ownersLink,howLink);
}
const listPropertyLink=document.querySelector('.host-nav-cta');
if(listPropertyLink){listPropertyLink.textContent='List a property';listPropertyLink.setAttribute('aria-label','List a property on Makazi Go')}
document.querySelector('#viewAll')?.addEventListener('click',event=>{event.preventDefault();location.href='/listings.html'} ,true);
document.addEventListener('click',event=>{const card=event.target.closest('.listing-card');if(!card||event.target.closest('.heart,.listing-not-interested'))return;event.preventDefault();event.stopImmediatePropagation();location.href=`/listing-detail.html?listing=${encodeURIComponent(card.dataset.listingId)}&returnTo=${encodeURIComponent('/listings.html')}`},true);

openAgentProfile=async function(id,owner=false){
  if(owner&&!currentUser)return requireAccount('manage your agent profile');
  const propertyOwner=owner&&currentUser?.roles?.includes('property_owner');
  if(owner)document.body.classList.add('role-view');
  history.replaceState({},'',`/index.html?view=${propertyOwner?'owner':'agent'}&${propertyOwner?'owner':'agent'}=${encodeURIComponent(id)}`);
  let result;
  try{
    result=await apiJson(`/api/agents/${id}/profile`);
  }catch(error){
    if(!owner&&/This owner profile is not public/.test(error.message)){
      pageMain.innerHTML='<section class="agent-page"><div class="agent-page-top"><button class="outline-btn" id="backHome">← Explore Makazi Go</button></div><div class="agent-page-hero"><div class="agent-page-copy"><p class="eyebrow">Private owner profile</p><h1>This owner profile is not public</h1><p class="agent-page-bio">The owner has chosen not to share this profile with other members.</p></div></div></section>';
      pageMain.querySelector('#backHome').onclick=()=>{location.href='/index.html#top'};
      return;
    }
    throw error;
  }
  const profile=result.profile,listings=result.listings||result.posts||[];
  if(Number(profile.isOwner)===1){
    history.replaceState({},'',`/index.html?view=owner&owner=${encodeURIComponent(id)}`);
  }
  const reviews=Array.isArray(result.reviews)?result.reviews:[];
  let isFollowing=Boolean(result.following);
  const avatar=cacheBustUrl(safeMediaUrl(profile.profileImageUrl||profile.avatarUrl));
  const reviewMarkup=reviews.length?reviews.map(review=>`<article class="listing-review">
    <div><strong>${escapeHtml(`${review.firstName||''} ${review.lastName||''}`.trim()||'Makazi Go guest')}</strong><span>★ ${Number(review.rating).toFixed(1)} / 5</span></div>
    <small class="review-verified">Verified completed stay · ${escapeHtml(review.listingTitle||'Stay')}${review.createdAt?` · ${new Date(review.createdAt).toLocaleDateString()}`:''}</small>
    <p>${escapeHtml(review.comment||'')}</p>
    ${review.agentReply?`<div class="review-response"><strong>Agent response</strong><p>${escapeHtml(review.agentReply)}</p></div>`:''}
    ${currentUser&&!owner?`<button class="outline-btn" type="button" data-report-agent-review="${Number(review.id)}">Report review</button>`:''}
  </article>`).join(''):'<p class="empty-copy">No published verified guest reviews yet.</p>';
  const ratingMarkup=profile.agentRating==null
    ?'<span class="muted">No published reviews</span>'
    :`<span><strong>★ ${Number(profile.agentRating).toFixed(1)}</strong>rating</span><span><strong>${Number(profile.agentReviewCount||0)}</strong>verified reviews</span>`;
  const propertyOwnerProfile=Boolean(propertyOwner||Number(profile.isOwner)===1);
  const listingMarkup=listings.length?listings.map(listing=>`<article class="agent-listing-card ${listing.status==='pending_review'?'agent-listing-pending':''}" data-agent-listing-id="${escapeHtml(listing.id)}"><button type="button" class="agent-listing-cover"><img src="${escapeHtml(safeMediaUrl(listing.coverUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(listing.title)}" loading="lazy"><span>${listing.status==='pending_review'?'Pending review':'View listing'}</span></button><div><h3>${escapeHtml(listing.title)}</h3><p>${escapeHtml(listing.city||'Tanzania')} · ${escapeHtml(listing.currency||'TZS')} ${Number(listing.nightlyPrice||listing.monthlyPrice||listing.yearlyPrice||0).toLocaleString()}</p></div></article>`).join(''):'<div class="agent-post-empty">No listings available yet.</div>';
  pageMain.innerHTML=`<section class="agent-page"><div class="agent-page-top"><button class="outline-btn" id="backHome">← Explore Makazi Go</button><span class="eyebrow">Makazi Go agent</span></div><div class="agent-page-hero"><img class="agent-page-avatar ${propertyOwnerProfile?'owner-story-avatar':''}" src="${avatar}" alt="${escapeHtml(`${profile.firstName||''} ${profile.lastName||''}`)}"><div class="agent-page-copy"><p class="eyebrow">${propertyOwnerProfile?'Property owner':'Verified property professional'}</p><h1>${escapeHtml(`${profile.firstName||''} ${profile.lastName||''}`)}${propertyOwnerProfile?'<span class="owner-profile-indicator">Property owner</span>':''}${profile.badgeLabel?` ${agentBadge(profile.badgeLabel)}`:''}</h1><p class="agent-page-bio">${profile.agencyName?`${escapeHtml(profile.agencyName)} · `:''}${escapeHtml(profile.bio||'Curating places that feel like home.')}</p><div class="agent-page-stats">${ratingMarkup}<span><strong>${listings.length}</strong>listings</span><button class="profile-stat-link" id="followersStat"><strong>${profile.followers||0}</strong>followers</button><button class="profile-stat-link" id="followingStat"><strong>${profile.following||0}</strong>following</button></div><p class="agent-page-contact">${escapeHtml(profile.phone||'Phone not provided')} ${profile.email?`· ${escapeHtml(profile.email)}`:''}</p><div class="agent-profile-actions">${owner?'<button class="primary" id="createProfileListing">Create listing <span>→</span></button><button class="outline-btn" id="editProfileAction">Edit profile</button>':propertyOwnerProfile?'<button class="primary" id="messageAgentAction">Message owner</button>':`<button class="primary" id="messageAgentAction">Message agent</button><button class="outline-btn" id="followAgentAction">${isFollowing?'Unfollow':'Follow agent'}</button>`}</div></div></div><section class="agent-page-reviews" aria-label="Verified guest reviews"><div class="agent-page-toolbar"><h2>Guest reviews</h2><span>${Number(profile.agentReviewCount||0)} published</span></div>${reviewMarkup}</section><div class="agent-page-toolbar"><h2>Listings</h2><span>${listings.length} ${listings.length===1?'home':'homes'}</span></div><div class="agent-listing-grid">${listingMarkup}</div></section>`;
  if(propertyOwnerProfile){
    const publicOrganizations=Array.isArray(result.organizations)?result.organizations:[];
    if(publicOrganizations.length){
      const section=document.createElement('section');
      section.className='agent-page-reviews';
      section.innerHTML=`<div class="agent-page-toolbar"><h2>Public organizations</h2><span>${publicOrganizations.length}</span></div><div class="owner-organization-list">${publicOrganizations.map(item=>`<article class="owner-organization-card"><div class="professional-section-heading"><img class="owner-agent-avatar" src="${escapeHtml(safeMediaUrl(item.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(item.legalName)} profile photo"><h3>${escapeHtml(item.legalName)}</h3></div>${item.publicDescription?`<p>${escapeHtml(item.publicDescription)}</p>`:''}</article>`).join('')}</div>`;
      pageMain.querySelector('.agent-page-reviews')?.before(section);
    }
    if(currentUser?.roles?.includes('agent')&&Number(currentUser.id)!==Number(id)){
      pageMain.querySelectorAll('[data-agent-listing-id]').forEach(card=>{
        const button=document.createElement('button');
        button.type='button';
        button.className='outline-btn';
        button.textContent='Request to manage this property';
        button.addEventListener('click',async event=>{
          event.stopPropagation();
          button.disabled=true;
          try{
            const csrf=(await apiJson('/api/auth/csrf')).token;
            await apiJson(`/api/agent/listings/${encodeURIComponent(card.dataset.agentListingId)}/request-management`,{method:'POST',headers:{'X-CSRF-Token':csrf}});
            button.textContent='Request sent';
            showToast('Access request sent to the property owner.');
          }catch(error){showToast(error.message,'error');button.disabled=false}
        });
        card.append(button);
      });
    }
    const labels=pageMain.querySelectorAll('.agent-page-top .eyebrow,.agent-page-copy .eyebrow');
    if(labels[0])labels[0].textContent='Property owner profile';
    if(labels[1])labels[1].textContent='Property owner';
    if(propertyOwner&&!profile.ownerProfileEnabled){
      const notice=document.createElement('p');
      notice.className='search-note';
      notice.textContent='Your profile is private. Other members cannot view it; change this in your owner workspace when you are ready.';
      pageMain.querySelector('.agent-page-hero')?.after(notice);
    }
    const bio=pageMain.querySelector('.agent-page-bio');
    if(bio&&!profile.bio)bio.textContent='Properties and spaces managed by this owner.';
    const listingStat=[...pageMain.querySelectorAll('.agent-page-stats span')].find(item=>item.querySelector('strong')?.textContent===String(listings.length));
    if(listingStat)listingStat.lastChild.textContent='properties';
    pageMain.querySelectorAll('#followersStat,#followingStat').forEach(item=>item.remove());
    const listingsHeading=pageMain.querySelector('.agent-listing-grid')?.previousElementSibling?.querySelector('h2');
    if(listingsHeading)listingsHeading.textContent='Properties';
    const createButton=pageMain.querySelector('#createProfileListing');
    if(createButton){createButton.id='ownerWorkspaceAction';createButton.textContent='Owner workspace →'}
    const messageButton=pageMain.querySelector('#messageAgentAction');
    if(messageButton)messageButton.textContent='Message owner';
  }
  document.querySelector('#backHome').onclick=()=>{location.href='/index.html#top'};
  document.querySelector('#followersStat')?.addEventListener('click',()=>openAgentFollowList(id,'followers'));
  document.querySelector('#followingStat')?.addEventListener('click',()=>openAgentFollowList(id,'following'));
  document.querySelector('#messageAgentAction')?.addEventListener('click',()=>openAgentMessage(id,`${profile.firstName||''} ${profile.lastName||''}`));
  document.querySelectorAll('[data-report-agent-review]').forEach(button=>button.addEventListener('click',async()=>{
    if(!requireAccount('report a review'))return;
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      await apiJson('/api/reports',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({entityType:'agent_review',entityId:Number(button.dataset.reportAgentReview),reason:'Potentially inappropriate review'})});
      button.textContent='Review reported';
      showToast('Review report submitted');
    }catch(error){button.disabled=false;showToast(error.message)}
  }));
  document.querySelector('#createProfileListing')?.addEventListener('click',openAgentListingForm);
  document.querySelector('#ownerWorkspaceAction')?.addEventListener('click',()=>openOwnerWorkspace());
  document.querySelector('#editProfileAction')?.addEventListener('click',()=>propertyOwner?openOwnerProfileEditor(profile):openAgentProfileEditor(profile));
  document.querySelector('#followAgentAction')?.addEventListener('click',async()=>{if(!requireAccount('follow agents'))return;const button=document.querySelector('#followAgentAction');try{button.disabled=true;const csrf=(await apiJson('/api/auth/csrf')).token;const follow=await apiJson(`/api/agents/${id}/follow`,{method:isFollowing?'DELETE':'POST',headers:{'X-CSRF-Token':csrf}});isFollowing=Boolean(follow.following);button.textContent=isFollowing?'Unfollow':'Follow agent';button.disabled=false;showToast(isFollowing?'Agent followed':'Agent unfollowed')}catch(error){button.disabled=false;showToast(error.message)}});
  document.querySelectorAll('[data-agent-listing-id]').forEach(card=>card.addEventListener('click',()=>{if(card.classList.contains('agent-listing-pending'))return;location.href=`/listings.html?listing=${encodeURIComponent(card.dataset.agentListingId)}`}));
  window.scrollTo({top:0,behavior:'smooth'});
};

function openAgentListingWizard(groupOptions={}){
  const {propertyGroupId=null,propertyType:groupPropertyType=null,propertyName=''}=groupOptions;
  const draftKey=`staynest_listing_draft_${currentUser?.id||'agent'}_${propertyGroupId||'new'}`;
  let draft={};
  try{draft=JSON.parse(localStorage.getItem(draftKey)||'{}')}catch{}
  const amenityGroups=[
    ['Guest favorites',[['Wifi','Wifi'],['TV','TV'],['Kitchen','Kitchen'],['Parking','Parking'],['AC','AC']]],
    ['Standout',[['Pool','Pool'],['Generator','Generator'],['Borehole water','Borehole water'],['BBQ','BBQ']]],
    ['Safety',[['Smoke alarm','Smoke alarm'],['Fire extinguisher','Fire extinguisher'],['First aid kit','First aid kit']]]
  ];
  const steps=['Location','Journey and property category','Privacy','Property details','Amenities','Photos','Listing description','Pricing','Booking','Review & submit'];
  const structureOptions=[['house','House'],['apartment','Apartment'],['room','Room'],['land_plot','Land/Plot'],['guesthouse','Guesthouse'],['serviced_apartment','Serviced apartment'],['hotel','Hotel'],['commercial','Commercial space'],['venue','Venue']];
  const structuresByCategory={house:['house'],apartment:['apartment','serviced_apartment'],room:['room'],land:['land_plot'],hotel:['guesthouse','hotel'],commercial:['commercial'],venue:['venue']};
  const availableStructureOptions=groupPropertyType?structureOptions.filter(([value])=>(structuresByCategory[groupPropertyType]||[]).includes(value)):structureOptions;
  const privacyOptions=[['entire_place','Entire place'],['private_room','Private room'],['shared_room','Shared room']];
  const categoryQuestions={
    house:{title:'House details',intro:'Tell renters about the home layout and outdoor space.',fields:[{name:'homeStyle',label:'Home style',options:['Detached house','Bungalow','Villa','Townhouse','Other']},{name:'outdoorSpace',label:'Outdoor space',options:['Private garden','Private yard','Balcony or patio','No private outdoor space']},{name:'parking',label:'Parking',options:['No parking','Street parking','One space','Two or more spaces']}]},
    apartment:{title:'Apartment details',intro:'Help renters understand the unit and building.',fields:[{name:'apartmentStyle',label:'Apartment style',options:['Studio','One bedroom','Two bedrooms','Three or more bedrooms','Penthouse']},{name:'floorLevel',label:'Floor level',type:'number',min:0,max:150,placeholder:'Ground floor is 0'},{name:'buildingAccess',label:'Building access',options:['Elevator','Stairs','Elevator and stairs']},{name:'balcony',label:'Private balcony',options:['Yes','No']}]},
    room:{title:'Room details',intro:'Clarify what is private and which spaces are shared.',fields:[{name:'roomFurnishing',label:'Furnishing',options:['Furnished','Partly furnished','Unfurnished']},{name:'sharedSpaces',label:'Shared spaces',type:'text',placeholder:'Kitchen, bathroom, living room'},{name:'roomAccess',label:'Room access',options:['Private entrance','Shared entrance']}]},
    land_plot:{title:'Plot details',intro:'Describe plot size, intended use, and access.',fields:[{name:'plotSize',label:'Plot size',type:'number',min:1,step:0.01,placeholder:'e.g. 600'},{name:'plotSizeUnit',label:'Size unit',options:['sqm','acres','hectares']},{name:'landUse',label:'Intended land use',options:['Residential','Agricultural','Commercial','Mixed use','Other']},{name:'titleStatus',label:'Advertiser-reported title status',options:['unknown','title_deed','offer','customary','other']}]},
    guesthouse:{title:'Guesthouse details',intro:'Share the guest services and room setup.',fields:[{name:'guestRooms',label:'Guest rooms',type:'number',min:1,max:999},{name:'mealService',label:'Meals',options:['No meals','Breakfast','Breakfast and dinner','Restaurant on site']},{name:'receptionHours',label:'Reception',options:['24-hour reception','Daytime reception','Self check-in']}]},
    serviced_apartment:{title:'Serviced apartment details',intro:'Describe what is included during a serviced stay.',fields:[{name:'housekeeping',label:'Housekeeping',options:['Daily','Weekly','On request','Not included']},{name:'utilitiesIncluded',label:'Utilities included',options:['All utilities','Some utilities','Not included']},{name:'kitchenSetup',label:'Kitchen',options:['Full kitchen','Kitchenette','Shared kitchen']}]},
    hotel:{title:'Hotel details',intro:'Add the accommodation and guest services visitors expect.',fields:[{name:'hotelRooms',label:'Guest rooms',type:'number',min:1,max:999},{name:'mealService',label:'Meals',options:['No meals','Breakfast','Breakfast and dinner','Restaurant on site']},{name:'receptionHours',label:'Reception',options:['24-hour reception','Daytime reception','Self check-in']}]},
    commercial:{title:'Commercial property details',intro:'Describe the usable area, business use, and customer access.',fields:[{name:'floorArea',label:'Floor area (m²)',type:'number',min:1,step:0.01,placeholder:'e.g. 120'},{name:'businessUse',label:'Suitable business use',options:['office','retail','hospitality','warehouse','mixed_use','other']},{name:'customerAccess',label:'Customer access',options:['Street frontage','Inside a complex','Appointment only']},{name:'loadingAccess',label:'Loading access',options:['Loading bay','Vehicle access','No loading access']}]}
  };
  categoryQuestions.venue={title:'Venue details',intro:'Describe the venue, capacity, and event terms.',fields:[{name:'venueType',label:'Venue type',type:'text',placeholder:'Garden, conference hall, rooftop…'},{name:'seatedCapacity',label:'Seated capacity',type:'number',min:0,max:10000},{name:'standingCapacity',label:'Standing capacity',type:'number',min:0,max:10000},{name:'venueRoomCount',label:'Venue room count',type:'number',min:0,max:1000},{name:'pricingModel',label:'Pricing model',options:['hourly','daily']},{name:'basePrice',label:'Base venue price (TZS)',type:'number',min:1,step:0.01},{name:'minimumHours',label:'Minimum booking hours',type:'number',min:1,max:168},{name:'bufferHours',label:'Buffer hours between events',type:'number',min:0,max:24},{name:'allowedEventTypes',label:'Allowed event types',type:'text',placeholder:'Weddings, meetings, celebrations'},{name:'noiseCutoff',label:'Noise restrictions',type:'text'},{name:'alcoholAllowed',label:'Alcohol allowed',options:['yes','no']},{name:'outsideCateringAllowed',label:'Outside catering allowed',options:['yes','no']},{name:'openingHours',label:'Opening hours (optional JSON)',type:'textarea'}]};
  const categoryAmenities={
    house:['Private garden','Fenced yard','Family kitchen','Parking','Storage','Backup water','Security gate','Outdoor dining'],
    apartment:['Balcony','Elevator','Secure entry','Backup generator','Swimming pool','Gym','Parking','Air conditioning','Laundry'],
    room:['Shared kitchen','Shared bathroom','Secure entry','Wi-Fi','Laundry','Furnished','Parking'],
    land_plot:['Road access','Water connection','Electricity nearby','Fenced plot','Surveyed title','Drainage'],
    guesthouse:['Breakfast','Restaurant','Swimming pool','24-hour reception','Housekeeping','Parking','Generator','Wi-Fi'],
    serviced_apartment:['Full kitchen','Housekeeping','Wi-Fi','Laundry','Linen included','Backup generator','Secure entry','Parking'],
    hotel:['Restaurant','Swimming pool','Conference room','24-hour reception','Housekeeping','Parking','Generator','Wi-Fi'],
    commercial:['Street frontage','Customer parking','Loading access','Power backup','Fiber internet','Security','Air conditioning','Public transport'],
    venue:['Sound system','Indoor space','Outdoor space','Event lighting','Catering area','Parking','Backup power','Accessible entrance']
  };
  const requiredCategoryAnswers={house:['homeStyle'],apartment:['apartmentStyle'],room:['roomFurnishing'],land_plot:['plotSize','plotSizeUnit','landUse','titleStatus'],guesthouse:['guestRooms'],serviced_apartment:['housekeeping'],hotel:['hotelRooms'],commercial:['floorArea','businessUse'],venue:['venueType','basePrice']};
  const stepper=(name,label,min,max,step,value)=>`<div class="wizard-stepper"><span>${label}</span><button type="button" data-stepper="${name}" data-direction="down" aria-label="Decrease ${label}">−</button><input name="${name}" type="number" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${label}"><button type="button" data-stepper="${name}" data-direction="up" aria-label="Increase ${label}">+</button></div>`;
  const optionCards=(name,options)=>`<div class="wizard-option-grid">${options.map(([value,label])=>`<label class="wizard-option"><input type="radio" name="${name}" value="${value}"><span>${label}</span></label>`).join('')}</div>`;
  const amenityMarkup=amenityGroups.map(([group,items])=>`<fieldset class="wizard-amenity-group"><legend>${group}</legend><div class="wizard-amenity-grid">${items.map(([value,label])=>`<label class="wizard-amenity"><input type="checkbox" value="${value}" data-amenity><span class="wizard-amenity-icon" aria-hidden="true">✦</span><span>${label}</span></label>`).join('')}</div></fieldset>`).join('');
  openModal(`<div class="listing-wizard"><div class="wizard-heading"><div><p class="eyebrow">Agent workspace</p><h2>${propertyGroupId?'Add a property unit':'Create a listing'}</h2></div><span class="wizard-step-label" id="wizardStepLabel"></span></div><div class="wizard-progress" role="progressbar" aria-valuemin="1" aria-valuemax="${steps.length}" aria-valuenow="1"><span id="wizardProgress"></span></div><form id="agentListingWizard" enctype="multipart/form-data"><section class="wizard-panel" data-step="0"><h3>Where is the place?</h3><p class="search-note">Your exact address stays private until booking. Adding a map pin is optional and helps guests understand the area.</p><label>Street address<input name="addressLine1" id="listingAddress" required placeholder="Street address"></label><label>City<input name="city" required></label><div class="location-search-row"><button class="outline-btn" type="button" id="findListingLocation">Find on map</button></div><input type="hidden" name="latitude"><input type="hidden" name="longitude"><div class="listing-map-wrap"><div id="listingMap" aria-label="Optional OpenStreetMap listing location"></div><p id="listingMapStatus" class="map-status">Optional: add a map pin to show the approximate location.</p></div></section><section class="wizard-panel" data-step="1" hidden><h3>${propertyGroupId?'Add a unit to '+escapeHtml(propertyName):'What kind of place is it?'}</h3><p class="search-note">${propertyGroupId?'The category is fixed to match this named property.':'Choose the structure that best describes the listing.'}</p><label>Property journey<select name="transactionType" required><option value="stay">Stay - short-term booking</option><option value="rent">Rent - long-term lease</option><option value="sale">Buy - property for sale</option></select></label>${optionCards('structureType',availableStructureOptions)}</section><section class="wizard-panel" data-step="2" hidden><h3>How will guests use it?</h3><p class="search-note">This describes the privacy arrangement for a stay.</p>${optionCards('privacyType',privacyOptions)}</section><section class="wizard-panel" data-step="3" hidden><h3>Make room for the right stay</h3><p class="search-note">Use the steppers to set the capacity and layout.</p>${stepper('maxGuests','Maximum guests',1,999,1,2)}${stepper('bedrooms','Bedrooms',0,99,1,1)}${stepper('bathrooms','Bathrooms',0.5,99,0.5,1)}</section><section class="wizard-panel" data-step="4" hidden><h3>What makes it special?</h3><p class="search-note">Select the amenities guests will find at the place.</p>${amenityMarkup}<input type="hidden" name="amenities"></section><section class="wizard-panel" data-step="5" hidden><h3>Show the place</h3><p class="search-note">Add at least five photos. Drag cards to reorder them; the first one becomes the cover.</p><label class="wizard-file-drop" id="mediaDrop"><input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple required><strong>Drop photos here or browse</strong><small>Minimum 5 photos</small></label><div class="wizard-media-grid" id="mediaGrid"></div><div id="mediaCaptions"></div></section><section class="wizard-panel" data-step="6" hidden><h3>Give it a name</h3><label>Title<input name="title" maxlength="180" required placeholder="A memorable name for this place"></label><label>Description / caption<textarea name="description" maxlength="5000" required placeholder="Tell guests what makes the place feel like home."></textarea></label></section><section class="wizard-panel" data-step="7" hidden><h3>Set your pricing</h3><label>Sale price (TZS)<input name="salePrice" type="number" min="1" step="0.01"></label><label>Rental duration<select name="rentalMode"><option value="short_term">Short-term — nightly</option><option value="long_term">Long-term — monthly/yearly</option><option value="both">Both short-term and long-term</option></select></label><div class="wizard-price-grid"><label>Nightly price<input name="nightlyPrice" type="number" min="1" step="0.01"></label><label>Monthly price<input name="monthlyPrice" type="number" min="1" step="0.01"></label><label>Yearly price<input name="yearlyPrice" type="number" min="1" step="0.01"></label></div></section><section class="wizard-panel" data-step="8" hidden><h3>Choose a booking mode</h3><p class="search-note">Decide whether guests can confirm instantly or need your approval.</p>${optionCards('bookingMode',[['request','Request to book'],['instant','Instant book']])}</section><section class="wizard-panel" data-step="9" hidden><h3>Review and submit</h3><div class="wizard-summary" id="wizardSummary"></div><label>Ownership or advertising authority<select name="advertisingAuthorization" required><option value="">Choose your authority</option><option value="owner">I am the property owner</option><option value="authorized_agent">I am authorized by the owner</option><option value="agency">I am advertising for an agency</option><option value="other">Other documented authority</option></select></label><label>Authorization notes (optional)<textarea name="authorizationNotes" maxlength="500" placeholder="Briefly describe your authority to advertise this property"></textarea></label><label class="check-row"><input type="checkbox" name="authorizationAttested" value="true" required> I confirm I own or am authorized to advertise this property.</label><label>Registration document<input name="document" type="file" accept=".pdf,image/jpeg,image/png" required></label><p class="search-note">Your registration document is required for review and stays private.</p></section><p class="form-error" role="alert"></p><div class="wizard-actions"><button class="outline-btn" type="button" id="wizardBack">Back</button><button class="primary" type="button" id="wizardNext">Continue <span>→</span></button></div></form></div>`);
  const form=content.querySelector('#agentListingWizard'),panels=[...form.querySelectorAll('.wizard-panel')],errorBox=form.querySelector('.form-error'),progress=content.querySelector('#wizardProgress'),stepLabel=content.querySelector('#wizardStepLabel'),back=form.querySelector('#wizardBack'),next=form.querySelector('#wizardNext');
  form.querySelector('[data-step="8"]').innerHTML='<h3>Request approval</h3><p class="search-note">Every request is sent to the responsible owner or agent for approval.</p><input type="hidden" name="bookingMode" value="request">';
  if(![...form.elements.transactionType.options].some(option=>option.value==='both'))form.elements.transactionType.add(new Option('Short and long stay','both'));
  let currentStep=0,marker=null,mediaFiles=[];
  const maxPhotoBytes=20*1024*1024,maxPhotoCount=10,maxOptimizedPhotoBytes=3*1024*1024;
  const categoryInput=document.createElement('input');categoryInput.type='hidden';categoryInput.name='propertyType';form.append(categoryInput);const categoryByStructure={house:'house',apartment:'apartment',room:'room',land_plot:'land',guesthouse:'hotel',serviced_apartment:'apartment',hotel:'hotel',commercial:'commercial',venue:'venue'};const syncPropertyCategory=()=>{const structure=form.querySelector('[name="structureType"]:checked')?.value;categoryInput.value=categoryByStructure[structure]||'apartment'};
  if(propertyGroupId){const structureValue=(structuresByCategory[groupPropertyType]||[])[0];const structureInput=form.querySelector(`[name="structureType"][value="${structureValue}"]`);if(!structureInput){openModal('<p class="eyebrow">Property group</p><h2>Category not available</h2><p class="search-note">This property category is not supported by the web listing form.</p>');return}structureInput.checked=true;form.querySelectorAll('[name="structureType"]').forEach(input=>{if(input!==structureInput)input.closest('.wizard-option').hidden=true});const groupInput=document.createElement('input');groupInput.type='hidden';groupInput.name='propertyGroupId';groupInput.value=String(propertyGroupId);form.append(groupInput)}
  const bathroomStepper=form.elements.bathrooms.closest('.wizard-stepper');
  const bedsStepper=document.createElement('div');
  bedsStepper.className='wizard-stepper';
  bedsStepper.innerHTML='<span>Beds</span><button type="button" data-stepper="beds" data-direction="down" aria-label="Decrease beds">−</button><input name="beds" type="number" min="0" max="99" step="1" value="1" aria-label="Beds"><button type="button" data-stepper="beds" data-direction="up" aria-label="Increase beds">+</button>';
  bathroomStepper.before(bedsStepper);
  const detailsPanel=form.querySelector('[data-step="3"]');
  const capacityGroup=document.createElement('div');
  capacityGroup.className='wizard-basics-group';
  const firstStepper=detailsPanel.querySelector('.wizard-stepper');
  detailsPanel.insertBefore(capacityGroup,firstStepper);
  [...detailsPanel.querySelectorAll('.wizard-stepper')].forEach(stepper=>capacityGroup.append(stepper));
  const categoryDetailsHost=document.createElement('div');
  categoryDetailsHost.className='wizard-category-details';
  detailsPanel.append(categoryDetailsHost);
  const amenitiesPanel=form.querySelector('[data-step="4"]');
  const categoryAmenitiesHost=document.createElement('div');
  categoryAmenitiesHost.className='wizard-category-amenities';
  amenitiesPanel.querySelectorAll('.wizard-amenity-group').forEach(group=>group.remove());
  amenitiesPanel.insertBefore(categoryAmenitiesHost,form.elements.amenities);
  const categoryDetailsDraft={...(draft.categoryDetails||{})};
  const categoryAmenitiesDraft={...(draft.categoryAmenities||{})};
  let currentStructure='',previousLeaseCategory=false;
  const readCategoryAnswers=()=>Object.fromEntries([...categoryDetailsHost.querySelectorAll('[data-category-question]')].map(input=>[input.name,input.value]).filter(([,value])=>String(value).trim()));
  const renderCategoryQuestions=structure=>{
    const definition=categoryQuestions[structure]||categoryQuestions.house;
    categoryDetailsHost.replaceChildren();
    const intro=document.createElement('p');intro.className='search-note';intro.textContent=definition.intro;categoryDetailsHost.append(intro);
    for(const question of definition.fields){
      const label=document.createElement('label');label.textContent=question.label;
      const control=document.createElement(question.options?'select':question.type==='textarea'?'textarea':'input');
      control.name=question.name;control.dataset.categoryQuestion='';
      if(question.options){const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose an answer';control.append(placeholder);question.options.forEach(value=>{const option=document.createElement('option');option.value=value;option.textContent=value;control.append(option)})}
      else{control.type=question.type||'text';if(question.min!==undefined)control.min=question.min;if(question.max!==undefined)control.max=question.max;if(question.step!==undefined)control.step=question.step;if(question.placeholder)control.placeholder=question.placeholder}
      control.addEventListener('input',saveDraft);control.addEventListener('change',saveDraft);label.append(control);categoryDetailsHost.append(label);
    }
    const saved=categoryDetailsDraft[structure]||{};
    Object.entries(saved).forEach(([name,value])=>{const control=categoryDetailsHost.querySelector(`[name="${CSS.escape(name)}"]`);if(control)control.value=value});
  };
  const renderCategoryAmenities=structure=>{
    const selected=new Set(categoryAmenitiesDraft[structure]||[]);
    categoryAmenitiesHost.replaceChildren();
    for(const amenity of categoryAmenities[structure]||categoryAmenities.house){
      const label=document.createElement('label');label.className='wizard-amenity';
      const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=amenity;checkbox.dataset.amenity='';checkbox.checked=selected.has(amenity);
      const icon=document.createElement('span');icon.className='wizard-amenity-icon';icon.setAttribute('aria-hidden','true');icon.textContent='+';
      const text=document.createElement('span');text.textContent=amenity;
      checkbox.addEventListener('change',()=>{categoryAmenitiesDraft[structure]=[...categoryAmenitiesHost.querySelectorAll('[data-amenity]:checked')].map(input=>input.value);form.elements.amenities.value=categoryAmenitiesDraft[structure].join(',');saveDraft()});
      label.append(checkbox,icon,text);categoryAmenitiesHost.append(label);
    }
    form.elements.amenities.value=(categoryAmenitiesDraft[structure]||[]).join(',');
  };
  const updateJourneyFlow=()=>{
    const transaction=form.elements.transactionType.value;
    const category=({land_plot:'land',guesthouse:'hotel',serviced_apartment:'apartment'})[currentStructure]||currentStructure;
    const allowedTransactions=({
      land:['sale'],commercial:['sale','rent'],house:['sale','rent','stay','both'],apartment:['rent','stay','both'],
      room:['rent','stay','both'],hotel:['stay'],venue:['stay']
    })[category]||['sale','rent','stay'];
    [...form.elements.transactionType.options].forEach(option=>{option.disabled=!allowedTransactions.includes(option.value)});
    if(!allowedTransactions.includes(transaction))form.elements.transactionType.value=allowedTransactions[0];
    const selectedTransaction=form.elements.transactionType.value;
    form.elements.rentalMode.closest('label').hidden=true;
    form.elements.rentalMode.value=selectedTransaction==='stay'?'short_term':selectedTransaction==='both'?'both':'long_term';
    form.elements.salePrice.closest('label').hidden=selectedTransaction!=='sale';
    form.elements.nightlyPrice.closest('label').hidden=!['stay','both'].includes(selectedTransaction);
    form.elements.monthlyPrice.closest('label').hidden=!['rent','both'].includes(selectedTransaction);
    form.elements.yearlyPrice.closest('label').hidden=!['rent','both'].includes(selectedTransaction);
    if(selectedTransaction==='sale'){form.elements.nightlyPrice.value='';form.elements.monthlyPrice.value='';form.elements.yearlyPrice.value=''}
    else if(selectedTransaction==='rent'){form.elements.salePrice.value='';form.elements.nightlyPrice.value=''}
    else if(selectedTransaction==='stay'){form.elements.salePrice.value='';form.elements.monthlyPrice.value='';form.elements.yearlyPrice.value=''}
    else form.elements.salePrice.value='';
    if(!['stay','both'].includes(selectedTransaction))form.elements.bookingMode.value='request';
  };
  const updateCategoryFlow=()=>{
    const structure=form.querySelector('[name="structureType"]:checked')?.value||'house';
    if(currentStructure&&currentStructure!==structure){categoryDetailsDraft[currentStructure]=readCategoryAnswers();categoryAmenitiesDraft[currentStructure]=[...categoryAmenitiesHost.querySelectorAll('[data-amenity]:checked')].map(input=>input.value)}
    currentStructure=structure;syncPropertyCategory();
    const lease=['land_plot','commercial'].includes(structure);
    capacityGroup.hidden=lease;
    form.querySelector('[data-step="3"] h3').textContent=lease?'Property details':'Capacity and category details';
    form.querySelector('[data-step="3"] .search-note').textContent=lease?'Add the specific details renters and buyers need to compare this property.':'Add the capacity, layout, and category details guests need to choose this place.';
    form.querySelector('[data-step="4"] h3').textContent=`Features for ${structure.replaceAll('_',' ')}`;
    form.querySelector('[data-step="4"] .search-note').textContent='Select the features that are actually available at this property.';
    const privacyPanel=form.querySelector('[data-step="2"]');
    privacyPanel.querySelector('.search-note').textContent=structure==='room'?'Describe whether this is a private or shared room.':'Choose how guests will use the accommodation.';
    const privacyHeading=privacyPanel.querySelector('h3');
    privacyHeading.textContent=structure==='room'?'Is this room private or shared?':'What privacy arrangement do you offer?';
    const privacyRadios=[...privacyPanel.querySelectorAll('[name="privacyType"]')];
    if(lease)privacyRadios.forEach(input=>{input.checked=false});
    else if(!privacyRadios.some(input=>input.checked)){const defaultPrivacy=structure==='room'?'private_room':'entire_place';const option=privacyRadios.find(input=>input.value===defaultPrivacy);if(option)option.checked=true}
    const nightlyLabel=form.elements.nightlyPrice.closest('label');
    const nightlyOption=[...form.elements.rentalMode.options].find(option=>option.value==='short_term');
    const bothOption=[...form.elements.rentalMode.options].find(option=>option.value==='both');
    if(lease){if(!previousLeaseCategory||form.elements.rentalMode.value!=='long_term')form.elements.rentalMode.value='long_term';form.elements.nightlyPrice.value='';nightlyLabel.hidden=true;nightlyOption.hidden=true;bothOption.hidden=true;form.elements.bookingMode.value='request'}
    else{if(previousLeaseCategory)form.elements.rentalMode.value='short_term';nightlyLabel.hidden=false;nightlyOption.hidden=false;bothOption.hidden=false}
    previousLeaseCategory=lease;
    updateJourneyFlow();
    renderCategoryQuestions(structure);renderCategoryAmenities(structure);saveDraft();
  };
  const visibleSteps=()=>{const sequence=[0,1,2,3,4,5,6,7,8,9];if(['land_plot','commercial'].includes(currentStructure)){sequence.splice(sequence.indexOf(2),1)}return sequence};
  const saveDraft=()=>{const values={};['addressLine1','city','latitude','longitude','structureType','transactionType','privacyType','maxGuests','bedrooms','beds','bathrooms','amenities','title','description','rentalMode','salePrice','nightlyPrice','monthlyPrice','yearlyPrice','bookingMode','advertisingAuthorization','authorizationNotes','authorizationAttested'].forEach(name=>{const field=form.elements[name];if(field)values[name]=field.type==='checkbox'?field.checked:field.value});if(currentStructure){categoryDetailsDraft[currentStructure]=readCategoryAnswers();categoryAmenitiesDraft[currentStructure]=[...categoryAmenitiesHost.querySelectorAll('[data-amenity]:checked')].map(input=>input.value)}values.categoryDetails=categoryDetailsDraft;values.categoryAmenities=categoryAmenitiesDraft;localStorage.setItem(draftKey,JSON.stringify(values))};
  const restoreDraft=()=>{Object.entries(draft).forEach(([name,value])=>{if(['amenities','categoryDetails','categoryAmenities'].includes(name))return;const field=form.elements[name];if(!field)return;if(field.type==='checkbox'){field.checked=Boolean(value);return}if(field instanceof RadioNodeList){const radio=[...field].find(input=>input.value===value);if(radio)radio.checked=true}else field.value=value});updateCategoryFlow();const amenities=Array.isArray(draft.amenities)?draft.amenities:String(draft.amenities||'').split(',').filter(Boolean);if(!draft.categoryAmenities)categoryAmenitiesDraft[currentStructure]=amenities;renderCategoryAmenities(currentStructure);form.elements.amenities.value=(categoryAmenitiesDraft[currentStructure]||[]).join(',');};
  form.addEventListener('change',event=>{if(event.target.name==='structureType')updateCategoryFlow();if(event.target.name==='transactionType'){const transaction=form.elements.transactionType.value;if(transaction==='sale'){form.elements.nightlyPrice.value='';form.elements.monthlyPrice.value='';form.elements.yearlyPrice.value=''}else if(transaction==='rent'){form.elements.salePrice.value='';form.elements.nightlyPrice.value=''}else if(transaction==='stay'){form.elements.salePrice.value='';form.elements.monthlyPrice.value='';form.elements.yearlyPrice.value=''}else form.elements.salePrice.value='';updateJourneyFlow();saveDraft()}});
  const setLocation=(latitude,longitude,label='Exact estate location selected')=>{form.elements.latitude.value=latitude;form.elements.longitude.value=longitude;if(marker)marker.setLatLng([latitude,longitude]);else{marker=L.marker([latitude,longitude],{draggable:true}).addTo(map);marker.on('dragend',()=>{const point=marker.getLatLng();setLocation(point.lat,point.lng)})}const status=form.querySelector('#listingMapStatus');status.textContent=`${label} (${Number(latitude).toFixed(6)}, ${Number(longitude).toFixed(6)})`;status.classList.add('map-status-success');saveDraft()};
  const map=L.map(form.querySelector('#listingMap')).setView([-6.8,39.25],12);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap contributors',maxZoom:19}).addTo(map);map.on('click',event=>setLocation(event.latlng.lat,event.latlng.lng));setTimeout(()=>map.invalidateSize(),0);
  const updateAmenities=()=>{form.elements.amenities.value=[...form.querySelectorAll('[data-amenity]:checked')].map(input=>input.value).join(',');saveDraft()};
  const renderMedia=()=>{const grid=form.querySelector('#mediaGrid'),captions=form.querySelector('#mediaCaptions');grid.innerHTML=mediaFiles.map((file,index)=>`<div class="wizard-media-card" draggable="true" data-media-index="${index}"><span class="wizard-media-order">${index===0?'Cover':index+1}</span><img src="${URL.createObjectURL(file)}" alt="Photo ${index+1}"><button type="button" data-remove-media="${index}" aria-label="Remove photo">×</button></div>`).join('');captions.innerHTML=mediaFiles.map((file,index)=>`<label class="wizard-caption">${index===0?'Cover ':''}caption<input name="caption${index}" maxlength="255" placeholder="Describe photo ${index+1}"></label>`).join('');grid.querySelectorAll('[data-remove-media]').forEach(button=>button.onclick=()=>{mediaFiles.splice(Number(button.dataset.removeMedia),1);syncFiles();renderMedia()});grid.querySelectorAll('.wizard-media-card').forEach(card=>{card.ondragstart=event=>event.dataTransfer.setData('text/plain',card.dataset.mediaIndex);card.ondragover=event=>event.preventDefault();card.ondrop=event=>{event.preventDefault();const from=Number(event.dataTransfer.getData('text/plain')),to=Number(card.dataset.mediaIndex);if(from===to)return;const [file]=mediaFiles.splice(from,1);mediaFiles.splice(to,0,file);syncFiles();renderMedia()}})};
  const syncFiles=()=>{if(typeof DataTransfer==='undefined')return;try{const input=form.elements.media,dataTransfer=new DataTransfer();mediaFiles.forEach(file=>dataTransfer.items.add(file));input.files=dataTransfer.files}catch(error){console.warn('Listing photo selection remains in wizard state:',error.message)}};
  const validate=()=>{
    const values={address:form.elements.addressLine1.value.trim(),city:form.elements.city.value.trim(),lat:form.elements.latitude.value,lng:form.elements.longitude.value,title:form.elements.title.value.trim(),description:form.elements.description.value.trim()};
    if(currentStep===0&&!values.address)return 'Enter the street address';
    if(currentStep===0&&!values.city)return 'Enter the city';
    if(currentStep===1&&!form.querySelector('[name="structureType"]:checked'))return 'Choose a structure type';
    if(currentStep===2&&!form.querySelector('[name="privacyType"]:checked'))return 'Choose a privacy type';
    if(currentStep===3){
      const structure=form.querySelector('[name="structureType"]:checked')?.value;
      for(const name of requiredCategoryAnswers[structure]||[]){
        const question=categoryQuestions[structure]?.fields.find(item=>item.name===name);
        if(!form.elements[name]?.value)return `Provide ${question?.label?.toLowerCase()||'the category details'}`;
      }
      if(structure==='venue'){
        const capacity=Math.max(Number(form.elements.seatedCapacity.value||0),Number(form.elements.standingCapacity.value||0));
        if(capacity<=0)return 'Enter a seated or standing capacity for the venue';
        if(capacity>Number(form.elements.maxGuests.value||0))return 'Set maximum guests to at least the venue capacity';
      }
    }
    if(currentStep===5&&mediaFiles.length<5)return 'Add at least five photos';
    if(currentStep===6&&(!values.title||!values.description))return 'Add a title and description';
    if(currentStep===7){const transaction=form.elements.transactionType.value;if(transaction==='sale'&&Number(form.elements.salePrice.value)<=0)return 'Enter a valid sale price';if(transaction==='rent'&&!['monthlyPrice','yearlyPrice'].some(name=>Number(form.elements[name].value)>0))return 'Enter a monthly or yearly rent price';if(transaction==='stay'&&Number(form.elements.nightlyPrice.value)<=0)return 'Enter a valid nightly price';if(transaction==='both'&&(Number(form.elements.nightlyPrice.value)<=0||!['monthlyPrice','yearlyPrice'].some(name=>Number(form.elements[name].value)>0)))return 'Enter a nightly price and a monthly or yearly rent price'}
    if(currentStep===9&&!form.elements.advertisingAuthorization.value)return 'Choose your ownership or advertising authority';
    if(currentStep===9&&!form.elements.authorizationAttested.checked)return 'Confirm that you own or are authorized to advertise this property';
    return '';
  };
  const updateSummary=()=>{const selected=name=>form.querySelector(`[name="${name}"]:checked`)?.parentElement?.textContent?.trim()||'Not selected';form.querySelector('#wizardSummary').innerHTML=`<dl><div><dt>Location</dt><dd>${escapeHtml([form.elements.addressLine1.value,form.elements.city.value].filter(Boolean).join(', ')||'Not added')}</dd></div><div><dt>Structure</dt><dd>${escapeHtml(selected('structureType'))}</dd></div><div><dt>Privacy</dt><dd>${escapeHtml(selected('privacyType'))}</dd></div><div><dt>Basics</dt><dd>${form.elements.maxGuests.value} guests · ${form.elements.bedrooms.value} bedrooms · ${form.elements.bathrooms.value} bathrooms</dd></div><div><dt>Amenities</dt><dd>${escapeHtml(form.elements.amenities.value||'None selected')}</dd></div><div><dt>Photos</dt><dd>${mediaFiles.length} added</dd></div><div><dt>Title</dt><dd>${escapeHtml(form.elements.title.value||'Not added')}</dd></div><div><dt>Pricing</dt><dd>${escapeHtml(form.elements.transactionType.selectedOptions[0].textContent)} · ${escapeHtml([form.elements.salePrice.value&&'Sale',form.elements.nightlyPrice.value&&'Nightly',form.elements.monthlyPrice.value&&'Monthly',form.elements.yearlyPrice.value&&'Yearly'].filter(Boolean).join(', ')||'No price added')}</dd></div><div><dt>Booking</dt><dd>Responsible owner or agent approval required</dd></div></dl>`};
  const appendCategoryReview=()=>{
    const structure=currentStructure,summary=form.querySelector('#wizardSummary dl');
    if(['land_plot','commercial'].includes(structure))summary.querySelectorAll('dt').forEach(term=>{if(['Privacy','Basics','Booking'].includes(term.textContent))term.parentElement.remove()});
    const answers=readCategoryAnswers(),definition=categoryQuestions[structure];
    const rows=Object.entries(answers).map(([name,value])=>({label:definition.fields.find(question=>question.name===name)?.label||name,value}));
    if(!rows.length)return;
    const row=document.createElement('div'),term=document.createElement('dt'),description=document.createElement('dd');
    term.textContent=definition.title;description.textContent=rows.map(item=>`${item.label}: ${item.value}`).join(' · ');
    row.append(term,description);summary.append(row);
  };
  const showStep=step=>{
    currentStep=step;
    const sequence=visibleSteps(),position=sequence.indexOf(step);
    panels.forEach((panel,index)=>{panel.hidden=index!==step||!sequence.includes(index)});
    back.disabled=position===0;
    next.innerHTML=position===sequence.length-1?'Submit for review <span>→</span>':'Continue <span>→</span>';
    stepLabel.textContent=`Step ${position+1} of ${sequence.length} · ${steps[step]}`;
    progress.setAttribute('aria-valuemax',String(sequence.length));
    progress.style.width=`${((position+1)/sequence.length)*100}%`;
    form.closest('.modal')?.scrollTo({top:0,behavior:'smooth'});
    if(step===9){updateSummary();appendCategoryReview()}
  };
  form.querySelector('#findListingLocation').onclick=async()=>{const address=[form.elements.addressLine1.value,form.elements.city.value].filter(Boolean).join(', '),button=form.querySelector('#findListingLocation'),status=form.querySelector('#listingMapStatus');if(address.length<4){status.textContent='Enter an address and city first.';return}button.disabled=true;status.textContent='Searching OpenStreetMap…';try{const result=await apiJson(`/api/agent/geocode?address=${encodeURIComponent(address)}`),location=result.location;map.setView([location.latitude,location.longitude],17);setLocation(location.latitude,location.longitude,'Search result - click the map or drag the marker to pinpoint the estate')}catch(error){status.textContent=error.message;status.classList.remove('map-status-success')}finally{button.disabled=false}};
  form.querySelectorAll('[data-stepper]').forEach(button=>button.onclick=()=>{const input=form.elements[button.dataset.stepper],direction=button.dataset.direction==='up'?1:-1,value=Number(input.value||0)+direction*Number(input.step||1);input.value=Math.max(Number(input.min),Math.min(Number(input.max),value));saveDraft()});
  form.querySelectorAll('[data-amenity]').forEach(input=>input.onchange=updateAmenities);form.querySelectorAll('input:not([type=file]),select,textarea').forEach(input=>input.addEventListener('input',saveDraft));
  const appendMediaFiles=files=>{const existingKeys=new Set(mediaFiles.map(file=>`${file.name}:${file.size}:${file.lastModified}`));let rejection='';for(const file of files){const key=`${file.name}:${file.size}:${file.lastModified}`;if(!file.type.startsWith('image/')){rejection='Choose JPG, PNG, WebP, or AVIF photos';continue}if(file.size>maxPhotoBytes){rejection='Each photo must be 20 MB or smaller';continue}if(existingKeys.has(key))continue;if(mediaFiles.length>=maxPhotoCount){rejection='A listing can include up to 10 photos';continue}mediaFiles.push(file);existingKeys.add(key)}syncFiles();renderMedia();errorBox.textContent=rejection};
  const mediaHint=form.querySelector('#mediaDrop small');if(mediaHint)mediaHint.textContent='5-10 photos, up to 20 MB each';
  const mediaInput=form.elements.media;mediaInput.onchange=()=>{const selectedFiles=[...mediaInput.files];mediaInput.value='';appendMediaFiles(selectedFiles)};const drop=form.querySelector('#mediaDrop');drop.ondragover=event=>{event.preventDefault();drop.classList.add('is-dragging')};drop.ondragleave=()=>drop.classList.remove('is-dragging');drop.ondrop=event=>{event.preventDefault();drop.classList.remove('is-dragging');appendMediaFiles([...event.dataTransfer.files])};
  back.onclick=()=>{const sequence=visibleSteps(),position=sequence.indexOf(currentStep);if(position>0)showStep(sequence[position-1])};
  next.onclick=async()=>{
    errorBox.textContent='';
    const validation=validate();
    if(validation){errorBox.textContent=validation;return}
    const sequence=visibleSteps(),position=sequence.indexOf(currentStep);
    if(position<sequence.length-1){saveDraft();showStep(sequence[position+1]);return}
    if(!form.elements.document.files.length){errorBox.textContent='Upload the required registration document';return}
    if(form.elements.document.files[0].size>8*1024*1024){errorBox.textContent='Registration documents must be 8 MB or smaller';return}
    if(mediaFiles.length<5){errorBox.textContent='Add at least five photos';return}
    next.disabled=true;back.disabled=true;next.textContent='Uploading…';errorBox.textContent=`Uploading ${mediaFiles.length} photos and submitting your listing…`;
    try{
      const answers=readCategoryAnswers();
      const submission=new FormData(form);
      submission.delete('media');
      for(const [index,file] of mediaFiles.entries()){
        errorBox.textContent=`Preparing photo ${index+1} of ${mediaFiles.length}…`;
        submission.append('media',await prepareListingPhoto(file));
      }
      errorBox.textContent=`Uploading ${mediaFiles.length} photos and submitting your listing…`;
      submission.set('transactionType',form.elements.transactionType.value);
      submission.set('rentalMode',form.elements.transactionType.value==='stay'?'short_term':form.elements.transactionType.value==='both'?'both':'long_term');
      submission.set('categoryDetails',JSON.stringify(answers));
      if(currentStructure==='commercial'&&answers.businessUse)submission.set('commercialUse',answers.businessUse);
      if(currentStructure==='land_plot'){submission.set('landUse',answers.landUse||'');submission.set('titleStatus',answers.titleStatus||'');submission.set('plotSizeUnit',answers.plotSizeUnit||'')}
      if(form.elements.transactionType.value==='sale'){submission.set('nightlyPrice','');submission.set('monthlyPrice','');submission.set('yearlyPrice','')}
      else if(form.elements.transactionType.value==='rent'){submission.set('salePrice','');submission.set('nightlyPrice','')}
      else if(form.elements.transactionType.value==='stay'){submission.set('salePrice','');submission.set('monthlyPrice','');submission.set('yearlyPrice','')}
      else submission.set('salePrice','');
      submission.set('bookingMode','request');
      errorBox.textContent='Connecting to the listing service…';
      await apiJson('/api/ready');
      const csrf=await apiJson('/api/auth/csrf');
      await apiJson('/api/agent/listings',{method:'POST',headers:{'X-CSRF-Token':csrf.token},body:submission});
      localStorage.removeItem(draftKey);closeModal();showToast('Listing submitted for moderation.');
      if(propertyGroupId){
        try{await openOwnerWorkspace()}
        catch(error){showToast(`Listing submitted, but owner workspace could not refresh: ${error instanceof Error ? error.message : 'refresh it to check the review status.'}`)}
      }
      else try{await openOwnAgentProfile()}catch{showToast('Listing submitted. Refresh your profile to see its review status.')}
    }catch(error){errorBox.textContent=error.message;next.disabled=false;back.disabled=false;next.innerHTML='Submit for review <span>→</span>'}
  };
  restoreDraft();if(propertyGroupId){const allowed=structuresByCategory[groupPropertyType]||[],checked=form.querySelector('[name="structureType"]:checked');if(!checked||!allowed.includes(checked.value)){const structureInput=form.querySelector(`[name="structureType"][value="${allowed[0]}"]`);if(structureInput)structureInput.checked=true}if(groupPropertyType==='venue'&&draft.maxGuests===undefined)form.elements.maxGuests.value='100';updateCategoryFlow()}if(draft.latitude&&draft.longitude)setLocation(draft.latitude,draft.longitude,'Saved listing location');showStep(0);
}
openAgentListingForm=openAgentListingWizard;
document.addEventListener('submit',event=>{if(event.target.id==='agentListingWizard'){event.preventDefault();event.target.querySelector('#wizardNext')?.click()}});

async function openAgentPostForm(){
  try{
    const result=await apiJson('/api/agent/posts/listings');
    const listings=result.listings||[];
    if(!listings.length){openModal('<p class="eyebrow">Agent workspace</p><h2>Create post</h2><p class="empty-copy">Posts can be created after one of your listings is published.</p>');return}
    const types=[['new_listing','New listing'],['price_drop','Price drop'],['fresh_photos','Fresh photos'],['now_available','Now available']];
    const tags=[['Reliable power','Umeme wa uhakika'],['Clean water','Maji safi'],['Fast Wi-Fi','Wi-Fi ya haraka'],['Secure home','Nyumba salama']];
    openModal(`<p class="eyebrow">Agent workspace</p><h2>Create post</h2><p class="search-note">Share a focused update about one of your published listings. Posts go to review before appearing publicly.</p><form id="agentPostForm"><label>Published listing<select name="listingId" required>${listings.map(listing=>`<option value="${listing.id}">${escapeHtml(listing.title)} · ${escapeHtml(listing.city)}</option>`).join('')}</select></label><label>Post type<select name="postType" required>${types.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label><label>Caption<textarea name="caption" maxlength="5000" required></textarea></label><fieldset class="post-tag-picker"><legend>Amenity tags (optional)</legend><div>${tags.map(([en,sw])=>`<label><input type="checkbox" data-tag-en="${escapeHtml(en)}" data-tag-sw="${escapeHtml(sw)}"> ${en} · ${sw}</label>`).join('')}</div></fieldset><p class="form-error" role="alert"></p><button class="primary" type="submit">Submit for review <span>→</span></button></form>`);
    const form=content.querySelector('#agentPostForm'),caption=form.elements.caption,listingSelect=form.elements.listingId,typeSelect=form.elements.postType;
    const selectedListing=()=>listings.find(listing=>Number(listing.id)===Number(listingSelect.value))||listings[0];
    const fillCaption=()=>{const listing=selectedListing(),title=listing.title,city=listing.city;const templates={new_listing:`Meet ${title} in ${city}. A new place to feel at home.`,price_drop:`A better rate is now available for ${title} in ${city}.`,fresh_photos:`Take a fresh look at ${title} in ${city}.`,now_available:`${title} in ${city} is now available to book.`};caption.value=templates[typeSelect.value]||''};
    listingSelect.onchange=fillCaption;typeSelect.onchange=fillCaption;fillCaption();
    form.onsubmit=async event=>{event.preventDefault();const errorBox=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');button.disabled=true;errorBox.textContent='';try{const csrf=(await apiJson('/api/auth/csrf')).token;const amenityTags=[...form.querySelectorAll('[data-tag-en]:checked')].map(input=>({en:input.dataset.tagEn,sw:input.dataset.tagSw}));await apiJson('/api/agent/posts',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({listingId:Number(listingSelect.value),postType:typeSelect.value,caption:caption.value.trim(),amenityTags})});closeModal();showToast('Post submitted for moderation.')}catch(error){errorBox.textContent=error.message;button.disabled=false}};
  }catch(error){showToast(error.message)}
}
document.addEventListener('click',event=>{const button=event.target.closest('#createProfilePost');if(button){event.preventDefault();event.stopImmediatePropagation();openAgentPostForm()}},true);
document.addEventListener('click',event=>{const button=event.target.closest('.host-nav-cta');if(button){event.preventDefault();startHosting()}},true);
document.querySelectorAll('#postsNav').forEach(link=>{link.href='/index.html#explore';link.textContent='Explore stays';link.removeAttribute('id')});
document.querySelectorAll('#createProfilePost').forEach(button=>button.remove());

const ownerDocumentFields=[
  ['registration_certificate','Organization registration / BRELA certificate'],
  ['tax_certificate','TRA / tax certificate'],
  ['business_license','Business license']
];
let lastOwnerListingStatus=null;
const existingApiJson=apiJson;
apiJson=async(url,options={},retryInvalidCsrf=true)=>{
  const result=await existingApiJson(url,options,retryInvalidCsrf);
  if(url==='/api/agent/listings'&&options.method==='POST')lastOwnerListingStatus=result.status||null;
  return result;
};
const existingShowToast=showToast;
showToast=(message,type='success')=>{
  if(message==='Listing submitted for moderation.'&&lastOwnerListingStatus){
    message=lastOwnerListingStatus==='published'
      ? 'Property published. Ownership-document verification remains pending.'
      : 'Property submitted for administrator review.';
    lastOwnerListingStatus=null;
  }
  return existingShowToast(message,type);
};

function openOwnerPropertyGroupCreator(organizations=[]){
  const categories=[['house','House'],['apartment','Apartment'],['room','Room'],['hotel','Hotel'],['land','Land'],['commercial','Commercial'],['venue','Venue']];
  openModal(`<p class="eyebrow">Property owner workspace</p><h2>Create a named property</h2><p class="search-note">Create one public property name, then add separately bookable or purchasable units beneath it.</p><form id="ownerPropertyGroupForm"><label>Public property name<input name="name" maxlength="180" required placeholder="e.g. Palm Court"></label><label>Category<select name="propertyType" required>${categories.map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select></label><label>Description<textarea name="description" maxlength="5000" placeholder="Overview of this property"></textarea></label><label>City<input name="city" maxlength="100"></label><label>Region<input name="region" maxlength="100"></label><label>Organization (optional)<select name="businessId"><option value="">Personal property</option>${organizations.map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.legalName)}</option>`).join('')}</select></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Create group and add first unit <span>→</span></button></form>`);
  const form=content.querySelector('#ownerPropertyGroupForm'),button=form.querySelector('button[type="submit"]'),errorBox=form.querySelector('.form-error');
  form.addEventListener('submit',async event=>{
    event.preventDefault();button.disabled=true;errorBox.textContent='';
    try{
      const values=Object.fromEntries(new FormData(form).entries()),csrf=(await apiJson('/api/auth/csrf')).token;
      const result=await apiJson('/api/owner/property-groups',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({...values,businessId:values.businessId||undefined})});
      closeModal();
      openAgentListingForm({propertyGroupId:Number(result.group.id),propertyType:result.group.propertyType,propertyName:result.group.name});
    }catch(error){errorBox.textContent=error.message;button.disabled=false}
  });
}

async function openOwnerWorkspace(){
  openOwnerPage('<section class="professional-workspace" role="status"><p class="eyebrow">Property owner workspace</p><h2>Loading your workspace…</h2><p class="professional-workspace-intro">Loading your properties, organizations, and owner plan.</p></section>',()=>closeModal());
  try{
    const [dashboard,catalog,propertyGroupResult,entitlementResponse,accessRequestResponse]=await Promise.all([
      apiJson('/api/owner/dashboard'),
      apiJson('/api/owner/organizations'),
      apiJson('/api/owner/property-groups'),
      apiJson('/api/me/entitlements'),
      apiJson('/api/owner/access-requests')
    ]);
    const entitlements=entitlementResponse.entitlements?.audiences?.owners||null;
    const organization=dashboard.organization||null;
    const identityStatus=String(dashboard.identity?.status||'not submitted').replaceAll('_',' ');
    const organizationStatus=String(organization?.status||'not submitted').replaceAll('_',' ');
    const summary=dashboard.summary||{};
    const count=value=>Number(value||0).toLocaleString();
    const organizations=catalog.organizations||[];
    const propertyGroups=propertyGroupResult.groups||[];
    const accessRequests=accessRequestResponse.requests||[];
    const accessRequestMarkup=accessRequests.map(request=>`<article class="professional-workspace-section owner-listing">
      <div class="professional-section-heading"><div><h3>${escapeHtml([request.firstName,request.lastName].filter(Boolean).join(' ')||request.email||'Agent')}</h3><p class="professional-help">${escapeHtml([request.email,request.city,request.title].filter(Boolean).join(' · '))}</p></div><img class="owner-agent-avatar" src="${escapeHtml(request.profileImageUrl||'/assets/ezgif-frame-018.jpg')}" alt="Agent profile photo"></div>
      <button type="button" class="outline-btn" data-owner-access-decision="${escapeHtml(request.id)}" data-access-status="declined">Decline</button>
      <button type="button" class="outline-btn" data-owner-access-decision="${escapeHtml(request.id)}" data-access-status="accepted" data-permissions="limited">Approve property and media access</button>
      <button type="button" class="outline-btn" data-owner-access-decision="${escapeHtml(request.id)}" data-access-status="accepted" data-permissions="full">Approve full access</button>
    </article>`).join('')||'<p class="professional-empty">No agent access requests are waiting for your decision.</p>';
    const organizationCards=organizations.map(item=>`<article class="professional-workspace-section owner-organization-card">
      <div class="professional-section-heading"><div><h3>${escapeHtml(item.legalName)}</h3><p class="professional-help">${escapeHtml(item.status.replaceAll('_',' '))} · ${item.properties.length} properties · ${item.agents.length} agents</p></div><span class="professional-plan-state">${item.publicProfileEnabled?'Public':'Private'}</span></div>
      <button type="button" class="outline-btn" data-owner-organization="${escapeHtml(item.id)}">Manage organization</button>
      ${item.publicProfileEnabled?`<a class="outline-btn" href="/organization.html?id=${encodeURIComponent(item.id)}">View public profile</a>`:''}
    </article>`).join('')||'<p class="professional-empty">No organizations registered yet. Create one to link properties and agents.</p>';
    const listings=(dashboard.listings||[]).map(listing=>`<article class="professional-workspace-section owner-listing">
      <div class="professional-section-heading"><div><h3>${escapeHtml(listing.title||'Untitled property')}</h3><p class="professional-help">${escapeHtml([listing.propertyGroupName,listing.city,listing.status?.replaceAll('_',' ')].filter(Boolean).join(' · '))}</p></div><span class="professional-plan-state">${escapeHtml(listing.status||'unknown')}</span></div>
      <p class="professional-help">Property checks: ${escapeHtml(String(listing.propertyVerificationStatus||'unverified').replaceAll('_',' '))}. Direct publishing does not mark ownership documents as verified.</p>
      ${listing.agentInvitationStatus?`<p class="professional-help">Agent invitation: ${escapeHtml(listing.agentInvitationStatus)}</p>`:''}
      ${listing.agentInvitationStatus==='accepted'?`<button type="button" class="outline-btn" data-owner-revoke="${escapeHtml(listing.id)}">Remove agent access</button>`:''}
      <button type="button" class="outline-btn" data-owner-invite="${escapeHtml(listing.id)}">Assign existing agent</button>
    </article>`).join('')||'<p class="professional-empty">No properties yet. Create a listing to get started.</p>';
    setSafeMarkup(content,`<section class="professional-workspace owner-workspace">
      <p class="eyebrow">Property owner workspace</p><h2>Your properties, company, and team</h2>
      <p class="professional-workspace-intro">Identity approval stays mandatory. Once an administrator verifies your identity and organization documents, they may grant direct publishing for eligible listings.</p>
      <div class="professional-verification-status">
        <span class="${identityStatus==='approved'?'is-verified':''}">Identity ${escapeHtml(identityStatus)}</span>
        <span class="${organization?.status==='verified'?'is-verified':''}">Organization ${escapeHtml(organizationStatus)}</span>
        <span class="${dashboard.canPublishDirectly?'is-verified':''}">Direct publishing ${dashboard.canPublishDirectly?'enabled':'disabled'}</span>
      </div>
      <section class="professional-workspace-section">
        <p class="eyebrow">Public profile</p><h3>Your owner profile</h3>
        <p class="professional-help">A public profile shows your published properties and verified organizations you have made public. Other members can message you through the app.</p>
        <p class="professional-help">Visibility: ${dashboard.publicProfileEnabled?'Public':'Private'}</p>
        <button type="button" class="outline-btn" id="toggleOwnerPublicProfile">${dashboard.publicProfileEnabled?'Make profile private':'Make profile public'}</button>
        ${dashboard.publicProfileEnabled?`<a class="outline-btn" href="/index.html?view=agent&agent=${encodeURIComponent(currentUser?.id||'')}">View public profile</a>`:''}
      </section>
      <section class="professional-workspace-section"><p class="eyebrow">Agent access</p><h3>Requests to manage your properties</h3><div class="owner-organization-list">${accessRequestMarkup}</div></section>
      <div class="professional-kpi-grid">
        <article class="professional-kpi"><span>Total properties</span><strong>${count(summary.totalListings)}</strong></article>
        <article class="professional-kpi"><span>Published</span><strong>${count(summary.publishedListings)}</strong></article>
        <article class="professional-kpi"><span>Awaiting review</span><strong>${count(summary.pendingListings)}</strong></article>
        <article class="professional-kpi"><span>Team members</span><strong>${count(summary.teamMembers)}</strong></article>
        <article class="professional-kpi"><span>Booking requests</span><strong>${count(summary.pendingBookings)}</strong></article>
      </div>
      <div class="professional-section-heading owner-workspace-actions">
        <button type="button" class="primary" id="ownerCreateListing">Create a named property</button>
        <button type="button" class="outline-btn" id="ownerManageListings">Manage properties</button>
        <button type="button" class="outline-btn" id="ownerManageTeam">Manage agents</button>
        <button type="button" class="outline-btn" id="ownerNotifications">Notification settings</button>
      </div>
      <section class="professional-workspace-section">
        <p class="eyebrow">Organizations</p><h3>Companies and property teams</h3>
        <p class="professional-help">${organizations.length} of ${catalog.organizationLimit} organization(s) used on ${escapeHtml(catalog.subscription?.planName||'your current owner plan')}.</p>
        ${entitlements?`<p class="professional-help">Plan status: ${escapeHtml(entitlements.plan.status)}${entitlements.plan.status==='grace'&&entitlements.plan.graceEndsAt?` · grace ends ${escapeHtml(String(entitlements.plan.graceEndsAt).slice(0,10))}`:''}</p><div class="professional-kpi-grid"><article class="professional-kpi"><span>Listings</span><strong>${Number(entitlements.usage.activeListings||0)} / ${entitlements.limits.max_active_listings??'∞'}</strong></article><article class="professional-kpi"><span>Organizations</span><strong>${Number(entitlements.usage.organizations||0)} / ${entitlements.limits.max_organizations??'∞'}</strong></article><article class="professional-kpi"><span>Agents</span><strong>${Number(entitlements.usage.agents||0)} / ${entitlements.limits.max_agents_across_organizations??'∞'}</strong></article><article class="professional-kpi"><span>Requests this month</span><strong>${Number(entitlements.usage.requestsThisMonth||0)} / ${entitlements.limits.max_booking_requests_per_month??'∞'}</strong></article></div>`:''}
        <p class="professional-help">Register each company with its required documents, then link properties and independent or owner-created agents.</p>
        <div class="owner-organization-list">${organizationCards}</div>
        <button type="button" class="primary" id="ownerCreateOrganization" ${organizations.length>=catalog.organizationLimit?'disabled':''}>Register an organization</button>
        <a class="outline-btn" href="/subscription-plans.html?audience=owners">View owner plans and limits</a>
      </section>
      <section class="professional-workspace-section"><p class="eyebrow">Your inventory</p><h3>Named properties and units</h3><p class="professional-help">Each named property groups individual homes, rooms, venues, or other units. Every unit keeps its own price, photos, details, and booking or purchase flow.</p><div class="owner-organization-list">${propertyGroups.length?propertyGroups.map(group=>`<article class="professional-workspace-section owner-organization-card"><div class="professional-section-heading"><div><h3>${escapeHtml(group.name)}</h3><p class="professional-help">${escapeHtml(group.propertyType)} · ${Number(group.unitCount)||0} units · ${Number(group.publishedUnitCount)||0} published${group.businessName?` · ${escapeHtml(group.businessName)}`:''}</p></div></div><button type="button" class="outline-btn" data-owner-add-unit="${escapeHtml(group.id)}" data-owner-group-type="${escapeHtml(group.propertyType)}" data-owner-group-name="${escapeHtml(group.name)}">Add a unit</button></article>`).join(''):'<p class="professional-empty">No named properties yet. Create one, then add its first unit.</p>'}</div><h3>Property units and agent assignments</h3>${listings}</section>
    </section>`);
    content.querySelector('#ownerCreateListing')?.addEventListener('click',()=>openOwnerPropertyGroupCreator(organizations));
    content.querySelectorAll('[data-owner-add-unit]').forEach(button=>button.addEventListener('click',()=>openAgentListingForm({propertyGroupId:Number(button.dataset.ownerAddUnit),propertyType:button.dataset.ownerGroupType,propertyName:button.dataset.ownerGroupName})));
    content.querySelector('#ownerManageListings')?.addEventListener('click',openAgentListings);
    content.querySelector('#ownerManageTeam')?.addEventListener('click',()=>void openOwnerOrganizationAgentsScreen(null));
    content.querySelector('#ownerNotifications')?.addEventListener('click',()=>void openTenantNotificationPreferences());
    content.querySelector('#ownerCreateOrganization')?.addEventListener('click',()=>void openOwnerOrganizationManager(null));
    content.querySelector('#toggleOwnerPublicProfile')?.addEventListener('click',async event=>{
      const button=event.currentTarget;
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson('/api/owner/profile',{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({publicProfileEnabled:!dashboard.publicProfileEnabled})});
        showToast(dashboard.publicProfileEnabled?'Owner profile made private.':'Owner profile is now public.');
        await openOwnerWorkspace();
      }catch(error){showToast(error.message,'error');button.disabled=false}
    });
    content.querySelectorAll('[data-owner-access-decision]').forEach(button=>button.addEventListener('click',async()=>{
      const status=button.dataset.accessStatus;
      const permissionSet=button.dataset.permissions==='full'
        ? ['listings.manage','media.manage','bookings.view','bookings.manage','messages.send']
        : button.dataset.permissions==='limited' ? ['listings.manage','media.manage'] : [];
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/access-requests/${encodeURIComponent(button.dataset.ownerAccessDecision)}/decision`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status,permissions:permissionSet})});
        showToast(status==='accepted'?'Agent access approved.':'Agent access declined.');
        await openOwnerWorkspace();
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-owner-organization]').forEach(button=>button.addEventListener('click',()=>void openOwnerOrganizationManager(Number(button.dataset.ownerOrganization))));
    content.querySelectorAll('[data-owner-invite]').forEach(button=>button.addEventListener('click',()=>openOwnerAgentAssignment(Number(button.dataset.ownerInvite))));
    content.querySelectorAll('[data-owner-revoke]').forEach(button=>button.addEventListener('click',async()=>{
      if(!window.confirm('Remove this agent’s access to the property?'))return;
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/listings/${encodeURIComponent(button.dataset.ownerRevoke)}/revoke-agent`,{method:'POST',headers:{'X-CSRF-Token':csrf}});
        showToast('Agent access removed.');
        await openOwnerWorkspace();
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Property owner workspace</p><h2>Workspace unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message)}</p><button class="primary" id="retryOwnerWorkspace">Try again</button>`,()=>closeModal());
    content.querySelector('#retryOwnerWorkspace')?.addEventListener('click',()=>void openOwnerWorkspace());
  }
}

async function openOwnerOrganizationManager(businessId,registerNew=false){
  try{
    const [dashboard,catalog]=await Promise.all([
      apiJson('/api/owner/dashboard'),
      apiJson('/api/owner/organizations')
    ]);
    const organization=businessId?catalog.organizations.find(item=>Number(item.id)===businessId):null;
    if(businessId&&!organization)throw new Error('This organization is not available in your owner workspace.');
    if(!businessId&&!registerNew){
      const organizationCards=(catalog.organizations||[]).map(item=>`<button type="button" class="owner-management-card-action" data-owner-select-organization="${escapeHtml(item.id)}">
        <img src="${escapeHtml(safeMediaUrl(item.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(item.legalName)} profile photo">
        <span><strong>${escapeHtml(item.legalName)}</strong><small>${escapeHtml(item.status.replaceAll('_',' '))} · ${item.properties.length} properties · ${item.agents.length} agents</small></span>
        <span class="professional-plan-state">Manage →</span>
      </button>`).join('')||'<p class="professional-empty">No organizations registered yet. Add one to manage its profile, properties, and team.</p>';
      openOwnerPage(`<p class="eyebrow">Owner workspace</p><h2>Manage organizations</h2><p class="professional-help">Select an organization to manage its registration, public profile, property links, and agents.</p><div class="owner-organization-list">${organizationCards}</div><button type="button" class="primary" id="ownerAddOrganization">Add organization</button>`,
        ()=>void openOwnerWorkspace());
      content.querySelectorAll('[data-owner-select-organization]').forEach(button=>button.addEventListener('click',()=>void openOwnerOrganizationManager(Number(button.dataset.ownerSelectOrganization))));
      content.querySelector('#ownerAddOrganization')?.addEventListener('click',()=>void openOwnerOrganizationManager(null,true));
      return;
    }
    const properties=dashboard.listings||[];
    const propertyMarkup=organization?properties.map(property=>{
      const linkedProperty=organization.properties.find(item=>Number(item.id)===Number(property.id));
      const linked=Boolean(linkedProperty);
      const acceptedAgents=organization.agents.filter(agent=>agent.source==='independent'&&agent.status==='accepted');
      const agentOptions=acceptedAgents.map(agent=>`<option value="${escapeHtml(agent.userId)}" ${Number(linkedProperty?.agentUserId)===Number(agent.userId)?'selected':''}>${escapeHtml([agent.firstName,agent.lastName].filter(Boolean).join(' ')||agent.email)}</option>`).join('');
      return `<label class="owner-organization-property"><input type="checkbox" data-org-property="${escapeHtml(property.id)}" ${linked?'checked':''}><span><strong>${escapeHtml(property.title)}</strong><small>${escapeHtml([property.city,property.status?.replaceAll('_',' ')].filter(Boolean).join(' · '))}</small></span>${linked?`<select aria-label="Assign ${escapeHtml(property.title)} to an agent" data-org-property-agent="${escapeHtml(property.id)}"><option value="">Unassigned</option>${agentOptions}</select>`:''}</label>`;
    }).join('')||'<p class="professional-empty">Create a property listing first.</p>':'';
    const agentPreview=organization?organization.agents.slice(0,4).map(agent=>`<img class="owner-agent-avatar" src="${escapeHtml(safeMediaUrl(agent.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml([agent.firstName,agent.lastName].filter(Boolean).join(' ')||agent.label)} profile photo">`).join(''):'';
    const organizationProfileHeader=organization?`<div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(organization.legalName)} profile photo"><div><p class="eyebrow">Organization profile</p><h2>${escapeHtml(organization.legalName)}</h2><p>${escapeHtml(organization.status.replaceAll('_',' '))} · ${organization.properties.length} properties · ${organization.agents.length} agents</p></div></div>`:'';
    openOwnerPage(`${organizationProfileHeader}<p class="eyebrow">Owner workspace</p><h2>${organization?'Manage organization':'Add organization'}</h2>
      <p class="modal-intro">${organization?`${escapeHtml(organization.legalName)} · ${escapeHtml(organization.status.replaceAll('_',' '))}`:`${catalog.organizations.length} of ${catalog.organizationLimit} organizations used on ${escapeHtml(catalog.subscription?.planName||'your current owner plan')}.`}</p>
      ${organization?`<section class="professional-workspace-section" aria-label="Submitted registration details">
        <h3>Submitted registration · view only</h3>
        <p><strong>Registered name:</strong> ${escapeHtml(organization.legalName)}</p>
        <p><strong>Registration number:</strong> ${escapeHtml(organization.registrationNumber||'Not provided')}</p>
        <p><strong>Business license:</strong> ${escapeHtml(organization.licenseNumber||'Not provided')}</p>
        <p><strong>TRA / tax identifier:</strong> ${escapeHtml(organization.taxIdentifier||'Not provided')}</p>
        <p><strong>Country:</strong> ${escapeHtml(organization.countryCode||'Not provided')}</p>
        <p class="professional-help">Submitted registration details and documents are locked while this application is under review.</p>
        <ul class="owner-submitted-documents">${(organization.documents||[]).map(document=>`<li>${escapeHtml(document.documentType.replaceAll('_',' '))} · ${escapeHtml(document.filename)}</li>`).join('')||'<li>Submitted documents are being processed.</li>'}</ul>
      </section>`:`<form id="ownerOrganizationForm" enctype="multipart/form-data">
        <label>Registered organization name<input name="legalName" maxlength="190" required></label>
        <label>Registration number<input name="registrationNumber" maxlength="100" required></label>
        <label>Business license number<input name="licenseNumber" maxlength="100" required></label>
        <label>TRA / tax identifier<input name="taxIdentifier" maxlength="100" required></label>
        <label>Country code<input name="countryCode" maxlength="2" required value="TZ"></label>
        ${ownerDocumentFields.map(([key,label])=>`<label>${escapeHtml(label)}<input name="${key}" type="file" accept="application/pdf,image/jpeg,image/png" required></label>`).join('')}
        <p class="professional-help">Registration documents are stored privately and reviewed by authorized administrators. Submitted details cannot be edited.</p>
        <p class="form-error" role="alert"></p>
        <button type="submit" class="primary">Submit organization for review</button>
      </form>`}
      ${organization?`<section class="professional-workspace-section">
        <h3>Public profile</h3>
        ${organization.status!=='verified'?'<p class="professional-help">Public sharing unlocks after Makazi Go administrators verify the submitted organization documents.</p>':''}
        <div class="owner-organization-profile-photo"><img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl))}" alt="${escapeHtml(organization.legalName)} profile"><label>Organization profile photo<input id="ownerOrganizationProfileImage" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label><button type="button" class="outline-btn" id="ownerOrganizationProfileImageSave">Save profile photo</button></div>
        <label>Public description<textarea id="ownerOrganizationDescription" maxlength="500">${escapeHtml(organization.publicDescription||'')}</textarea></label>
        <button type="button" class="outline-btn" id="ownerOrganizationDescriptionSave">Save public description</button>
        <button type="button" class="outline-btn" id="ownerOrganizationVisibility" ${organization.status!=='verified'&&!organization.publicProfileEnabled?'disabled':''}>${organization.publicProfileEnabled?'Turn off public profile':'Make organization public'}</button>
        ${organization.publicProfileEnabled?`<a class="outline-btn" href="/organization.html?id=${encodeURIComponent(organization.id)}">Preview public profile</a>`:''}
      </section>
      <section class="professional-workspace-section"><h3>Properties under this organization</h3><p class="professional-help">Property booking behavior remains controlled by its category and booking mode.</p><div class="owner-organization-properties">${propertyMarkup}</div></section>
      <section class="professional-workspace-section"><h3>Organization agents</h3>
        <p class="professional-help">${organization.agents.length?`${organization.agents.length} agent${organization.agents.length===1?'':'s'} linked to this organization.`:'No agents are assigned yet.'} Manage invitations, roles, and access on the dedicated agent page.</p>
        <div class="owner-organization-agent-preview">${agentPreview}</div>
        <button type="button" class="primary" id="ownerOrganizationManageAgents">Manage organization agents</button>
      </section>`:''}`,
      ()=>void openOwnerOrganizationManager(null));
    content.querySelector('#ownerOrganizationManageAgents')?.addEventListener('click',()=>void openOwnerOrganizationAgentsScreen(organization.id));
    content.querySelector('#ownerOrganizationProfileImageSave')?.addEventListener('click',async buttonEvent=>{
      const button=buttonEvent.currentTarget,input=content.querySelector('#ownerOrganizationProfileImage'),file=input.files?.[0];
      if(!file){showToast('Choose an organization profile photo first.','error');return}
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token,submission=new FormData();
        submission.append('profilePic',file,file.name);
        await apiJson(`/api/owner/organizations/${organization.id}/profile-image`,{method:'POST',headers:{'X-CSRF-Token':csrf},body:submission});
        showToast('Organization profile photo updated.');
        await openOwnerOrganizationManager(organization.id);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    });
    const form=content.querySelector('#ownerOrganizationForm');
    form?.addEventListener('submit',async event=>{
      event.preventDefault();
      const errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
      errorNode.textContent='';button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        const submission=new FormData(form);
        submission.set('countryCode',String(form.elements.countryCode.value||'').trim().toUpperCase());
        if(organization)submission.set('businessId',String(organization.id));
        const result=await apiJson('/api/owner/organizations',{method:'POST',headers:{'X-CSRF-Token':csrf},body:submission});
        showToast(`Organization submitted for ${result.organization?.status||'review'}. Direct publishing remains disabled until approval.`);
        await openOwnerOrganizationManager(Number(result.organization?.id||organization?.id));
      }catch(error){errorNode.textContent=error.message;button.disabled=false}
    });
    content.querySelector('#ownerOrganizationDescriptionSave')?.addEventListener('click',async buttonEvent=>{
      const button=buttonEvent.currentTarget;button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${organization.id}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({publicProfileEnabled:organization.publicProfileEnabled,publicDescription:content.querySelector('#ownerOrganizationDescription').value})});
        showToast('Public organization description saved.');
        await openOwnerOrganizationManager(organization.id);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    });
    content.querySelector('#ownerOrganizationVisibility')?.addEventListener('click',async buttonEvent=>{
      const button=buttonEvent.currentTarget;button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${organization.id}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({publicProfileEnabled:!organization.publicProfileEnabled,publicDescription:content.querySelector('#ownerOrganizationDescription').value})});
        showToast(organization.publicProfileEnabled?'Organization is now private.':'Public organization profile enabled.');
        await openOwnerOrganizationManager(organization.id);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    });
    content.querySelectorAll('[data-org-property]').forEach(input=>input.addEventListener('change',async()=>{
      input.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${organization.id}/properties/${input.dataset.orgProperty}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({linked:input.checked})});
        showToast(input.checked?'Property linked.':'Property removed from organization.');
      }catch(error){input.checked=!input.checked;showToast(error.message,'error')}finally{input.disabled=false}
    }));
    content.querySelectorAll('[data-org-property-agent]').forEach(select=>select.addEventListener('change',async()=>{
      select.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${organization.id}/properties/${select.dataset.orgPropertyAgent}/agent`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({agentId:select.value?Number(select.value):null})});
        showToast('Listing agent assignment updated.');
      }catch(error){showToast(error.message,'error');await openOwnerOrganizationManager(organization.id)}finally{select.disabled=false}
    }));
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Owner workspace</p><h2>Organization management unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message)}</p><button class="primary" id="retryOwnerOrganization">Try again</button>`,
      ()=>void openOwnerWorkspace());
    content.querySelector('#retryOwnerOrganization')?.addEventListener('click',()=>void openOwnerOrganizationManager(businessId,registerNew));
  }
}

async function openOwnerOrganizationAgentsScreen(businessId=null,agentUserId=null){
  try{
    const [catalog,directory]=await Promise.all([
      apiJson('/api/owner/organizations'),
      apiJson('/api/agents?page=1')
    ]);
    if(!businessId){
      const cards=(catalog.organizations||[]).map(organization=>`<button type="button" class="owner-management-card-action" data-owner-organization-agent="${escapeHtml(organization.id)}">
        <img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(organization.legalName)} profile photo">
        <span><strong>${escapeHtml(organization.legalName)}</strong><small>${escapeHtml(organization.status.replaceAll('_',' '))} · ${organization.agents.length} agents</small></span>
        <span class="professional-plan-state">Manage agents →</span>
      </button>`).join('')||'<p class="professional-empty">Create an organization before assigning organization agents.</p>';
      openOwnerPage(`<p class="eyebrow">Owner workspace</p><h2>Manage agents</h2><p class="professional-help">Select an organization to review its agent profiles, roles, and property access.</p><div class="owner-organization-list">${cards}</div><button type="button" class="primary" id="ownerAddOrganizationFromAgents">Add organization</button>`,
        ()=>void openOwnerWorkspace());
      content.querySelectorAll('[data-owner-organization-agent]').forEach(button=>button.addEventListener('click',()=>void openOwnerOrganizationAgentsScreen(Number(button.dataset.ownerOrganizationAgent))));
      content.querySelector('#ownerAddOrganizationFromAgents')?.addEventListener('click',()=>void openOwnerOrganizationManager(null,true));
      return;
    }

    const organization=(catalog.organizations||[]).find(item=>Number(item.id)===businessId);
    if(!organization)throw new Error('This organization is not available in your owner workspace.');
    const selectedAgent=agentUserId
      ?organization.agents.find(agent=>Number(agent.userId)===agentUserId)
      :null;
    if(agentUserId&&!selectedAgent)throw new Error('This agent is not assigned to the selected organization.');
    const organizationHeader=`<div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(organization.legalName)} profile photo"><div><p class="eyebrow">Organization</p><h2>${escapeHtml(organization.legalName)}</h2><p>${organization.agents.length} assigned agents · ${escapeHtml(organization.status.replaceAll('_',' '))}</p></div></div>`;
    const agentCard=(agent,detail=false)=>{
      const name=[agent.firstName,agent.lastName].filter(Boolean).join(' ')||agent.label||agent.email||'Organization agent';
      const requestPending=agent.accessRequestStatus==='pending';
      const requestSummary=agent.accessRequestStatus?` · extra access ${escapeHtml(agent.accessRequestStatus)}`:'';
      const profile=`<div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(agent.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(name)} profile photo"><div><p class="eyebrow">${agent.source==='owner_created'?'Owner-created agent':'Organization agent'}</p><h2>${escapeHtml(name)}</h2><p>${escapeHtml([agent.city,agent.email,agent.status.replaceAll('_',' '),agent.organizationRole].filter(Boolean).join(' · '))}${requestSummary}</p></div></div>`;
      const accessRequestControls=requestPending?`<div class="access-request-card">
        <strong>Additional access requested</strong>
        <small>${escapeHtml(agent.requestedOrganizationRole||agent.organizationRole)}${agent.requestedCanManageProperties?' · manage linked properties':''}</small>
        <div class="booking-actions"><button type="button" class="primary" data-org-access-request="${escapeHtml(agent.assignmentId)}" data-decision="approved">Approve request</button><button type="button" class="outline-btn" data-org-access-request="${escapeHtml(agent.assignmentId)}" data-decision="declined">Decline request</button></div>
      </div>`:'';
      const access=agent.source==='independent'?`<form class="owner-agent-access-form" data-owner-agent-access="${escapeHtml(agent.assignmentId)}">
        <label>Organization role<select name="organizationRole"><option value="agent" ${agent.organizationRole==='agent'?'selected':''}>Agent · assigned properties only</option><option value="manager" ${agent.organizationRole==='manager'?'selected':''}>Manager · organization and property access</option></select></label>
        <label class="check-row"><input type="checkbox" name="canManageProperties" ${agent.canManageProperties?'checked':''} ${agent.organizationRole==='manager'?'disabled':''}> May manage linked properties</label>
        <p class="professional-help">Managers can manage the organization and its linked properties. Agents receive property access only when enabled.</p>
        <button type="submit" class="primary">Save role and access</button>
      </form>`:`<p class="professional-help">Manage this owner-created agent’s detailed permissions from the owner team access page.</p><button type="button" class="outline-btn" data-owner-created-agent-manage>Manage agent access</button>`;
      const actions=agent.source==='independent'&&agent.status!=='revoked'?`<div class="booking-actions">
        ${agent.status==='accepted'?`<button type="button" class="outline-btn" data-org-agent-status="suspended" data-org-agent-assignment="${escapeHtml(agent.assignmentId)}">Suspend access</button>`:''}
        ${agent.status==='suspended'?`<button type="button" class="outline-btn" data-org-agent-status="accepted" data-org-agent-assignment="${escapeHtml(agent.assignmentId)}">Reactivate access</button>`:''}
        <button type="button" class="outline-btn danger" data-org-agent-status="revoked" data-org-agent-assignment="${escapeHtml(agent.assignmentId)}">Remove from organization</button>
      </div>`:'';
      return `${detail?profile:`<button type="button" class="owner-management-card-action" data-owner-agent-profile="${escapeHtml(agent.userId)}">
        <img src="${escapeHtml(safeMediaUrl(agent.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(name)} profile photo">
        <span><strong>${escapeHtml(name)}</strong><small>${escapeHtml([agent.city,agent.organizationRole,agent.status.replaceAll('_',' '),agent.accessRequestStatus?`access request ${agent.accessRequestStatus}`:''].filter(Boolean).join(' · '))}</small></span>
        <span class="professional-plan-state">Manage →</span>
      </button>`}
      ${detail?`<section class="professional-workspace-section">${accessRequestControls}${access}${actions}<button type="button" class="outline-btn" data-org-agent-message="${escapeHtml(agent.userId)}" data-org-agent-name="${escapeHtml(name)}">Message agent</button></section>`:''}`;
    };
    const members=organization.agents.map(agent=>agentCard(agent)).join('')||'<p class="professional-empty">No agents are currently assigned. Add an agent below.</p>';
    const directoryAgents=(directory.agents||[]).filter(agent=>
      Number(agent.id)!==Number(currentUser?.id)
      && !organization.agents.some(member=>Number(member.userId)===Number(agent.id)));
    const choices=directoryAgents.map(agent=>{
      const name=[agent.firstName,agent.lastName].filter(Boolean).join(' ')||'Makazi Go agent';
      return `<button type="button" class="owner-agent-choice" data-owner-org-agent-choice="${escapeHtml(agent.id)}">
        <img src="${escapeHtml(safeMediaUrl(agent.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(name)} profile photo">
        <span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(agent.city||agent.agencyName||'Independent agent')}</small></span>
      </button>`;
    }).join('')||'<p class="professional-empty">No other active agents are available right now.</p>';
    if(selectedAgent){
      openOwnerPage(`${organizationHeader}<p class="eyebrow">Agent access</p><h2>Manage selected agent</h2>${agentCard(selectedAgent,true)}`,
        ()=>void openOwnerOrganizationAgentsScreen(businessId));
    }else{
      openOwnerPage(`${organizationHeader}<p class="eyebrow">Organization team</p><h2>Manage agents</h2><p class="professional-help">Open an agent profile to adjust their organization role and access. Agent profile photos and locations help you choose the correct account.</p><div class="owner-organization-list">${members}</div>
        <section class="professional-workspace-section"><p class="eyebrow">Add an agent</p><h3>Invite an existing Makazi Go agent</h3><form id="ownerOrganizationAgentInviteForm">
          <input type="hidden" name="agentId" value="">
          <div class="owner-agent-picker">${choices}</div>
          <label>Or invite by registered email or phone<input name="contact" maxlength="254" placeholder="name@example.com or +255..."></label>
          <label>Organization role<select name="organizationRole"><option value="agent">Agent · property access only</option><option value="manager">Manager · organization and property access</option></select></label>
          <label class="check-row"><input name="canManageProperties" type="checkbox" checked> Allow access to linked properties</label>
          <p class="professional-help">The agent must accept the invitation before access becomes active.</p>
          <p class="form-error" role="alert"></p><button type="submit" class="primary">Invite selected agent</button>
        </form></section>
        <button type="button" class="outline-btn" id="manageOwnerCreatedAgents">Manage owner-created agent accounts</button>
        <button type="button" class="outline-btn" id="addOrganizationFromAgentPage">Add organization</button>`,
        ()=>void openOwnerOrganizationManager(businessId));
    }

    content.querySelectorAll('[data-owner-agent-profile]').forEach(button=>button.addEventListener('click',()=>void openOwnerOrganizationAgentsScreen(businessId,Number(button.dataset.ownerAgentProfile))));
    content.querySelectorAll('[data-owner-agent-access]').forEach(form=>form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=form.querySelector('button[type="submit"]');
      button.disabled=true;
      try{
        const role=form.elements.organizationRole.value;
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(form.dataset.ownerAgentAccess)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({
          organizationRole:role,
          canManageOrganization:role==='manager',
          canManageProperties:role==='manager'||form.elements.canManageProperties.checked
        })});
        showToast('Agent role and access updated.');
        await openOwnerOrganizationAgentsScreen(businessId,agentUserId);
      }catch(error){form.querySelector('.form-error')?.remove();showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-org-agent-status]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(button.dataset.orgAgentAssignment)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({status:button.dataset.orgAgentStatus})});
        showToast(button.dataset.orgAgentStatus==='revoked'?'Agent removed from organization.':button.dataset.orgAgentStatus==='accepted'?'Agent access reactivated.':'Agent access suspended.');
        await openOwnerOrganizationAgentsScreen(businessId,agentUserId);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-org-access-request]').forEach(button=>button.addEventListener('click',async()=>{
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents/${encodeURIComponent(button.dataset.orgAccessRequest)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({accessRequestDecision:button.dataset.decision})});
        showToast(button.dataset.decision==='approved'?'Additional organization access approved.':'Access request declined.');
        await openOwnerOrganizationAgentsScreen(businessId,agentUserId);
      }catch(error){showToast(error.message,'error');button.disabled=false}
    }));
    content.querySelectorAll('[data-org-agent-message]').forEach(button=>button.addEventListener('click',()=>openAgentMessage(button.dataset.orgAgentMessage,button.dataset.orgAgentName||'agent')));
    content.querySelector('[data-owner-created-agent-manage]')?.addEventListener('click',()=>openOwnerTeamWorkspace(businessId));
    content.querySelector('#manageOwnerCreatedAgents')?.addEventListener('click',()=>openOwnerTeamWorkspace(businessId));
    content.querySelector('#addOrganizationFromAgentPage')?.addEventListener('click',()=>void openOwnerOrganizationManager(null,true));
    content.querySelectorAll('[data-owner-org-agent-choice]').forEach(button=>button.addEventListener('click',()=>{
      const form=content.querySelector('#ownerOrganizationAgentInviteForm');
      form.elements.agentId.value=button.dataset.ownerOrgAgentChoice;
      form.querySelectorAll('[data-owner-org-agent-choice]').forEach(choice=>choice.classList.toggle('is-selected',choice===button));
      form.elements.contact.value='';
    }));
    const inviteForm=content.querySelector('#ownerOrganizationAgentInviteForm');
    inviteForm?.elements.contact.addEventListener('input',()=>{
      if(inviteForm.elements.contact.value.trim()){
        inviteForm.elements.agentId.value='';
        inviteForm.querySelectorAll('[data-owner-org-agent-choice]').forEach(choice=>choice.classList.remove('is-selected'));
      }
    });
    inviteForm?.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=inviteForm.querySelector('button[type="submit"]'),errorBox=inviteForm.querySelector('.form-error');
      const agentId=Number(inviteForm.elements.agentId.value)||null,contact=String(inviteForm.elements.contact.value||'').trim();
      if(!agentId&&!contact){errorBox.textContent='Select an agent profile or enter the agent’s registered email or phone.';return}
      button.disabled=true;errorBox.textContent='';
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/organizations/${businessId}/agents`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({
          agentId,contact,organizationRole:inviteForm.elements.organizationRole.value,
          canManageOrganization:inviteForm.elements.organizationRole.value==='manager',
          canManageProperties:inviteForm.elements.organizationRole.value==='manager'||inviteForm.elements.canManageProperties.checked
        })});
        showToast('Organization agent invitation sent.');
        await openOwnerOrganizationAgentsScreen(businessId);
      }catch(error){errorBox.textContent=error.message;button.disabled=false}
    });
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Owner workspace</p><h2>Agent management unavailable</h2><p class="form-error" role="alert">${escapeHtml(error.message)}</p><button type="button" class="primary" id="retryOwnerAgentManagement">Try again</button>`,
      ()=>void openOwnerWorkspace());
    content.querySelector('#retryOwnerAgentManagement')?.addEventListener('click',()=>void openOwnerOrganizationAgentsScreen(businessId,agentUserId));
  }
}

async function openOwnerAgentAssignment(listingId){
  try{
    const result=await apiJson('/api/agents?page=1');
    const agents=result.agents||[];
    if(!agents.length){showToast('There are no active agents available to invite yet.');return}
    openModal(`<p class="eyebrow">Owner workspace</p><h2>Assign an existing agent</h2><p>Choose an active agent. They must accept before managing this property.</p><form id="ownerAgentInviteForm"><label>Agent<select name="agentId" required>${agents.map(agent=>`<option value="${escapeHtml(agent.id)}">${escapeHtml([agent.firstName,agent.lastName].filter(Boolean).join(' '))}${agent.city?` · ${escapeHtml(agent.city)}`:''}</option>`).join('')}</select></label><p class="form-error" role="alert"></p><button class="primary" type="submit">Send invitation</button></form>`);
    const form=content.querySelector('#ownerAgentInviteForm');
    form.onsubmit=async event=>{
      event.preventDefault();
      const errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
      button.disabled=true;errorNode.textContent='';
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/owner/listings/${encodeURIComponent(listingId)}/invite-agent`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({agentId:Number(form.elements.agentId.value)})});
        closeModal();showToast('Agent invitation sent.');await openOwnerWorkspace();
      }catch(error){errorNode.textContent=error.message;button.disabled=false}
    };
  }catch(error){showToast(`Active agents could not be loaded: ${error.message}`)}
}

async function openOwnerTeamWorkspace(businessId=null){
  try{
    const [result,catalog]=await Promise.all([
      apiJson('/api/agent/settings'),
      apiJson('/api/owner/organizations')
    ]);
    const organization=businessId?(catalog.organizations||[]).find(item=>Number(item.id)===Number(businessId)):null;
    if(businessId&&!organization)throw new Error('This organization is not available in your owner workspace.');
    const members=result.subagents||[],permissions=result.permissions||[];
    const permissionMarkup=(selected=[])=>permissions.map(permission=>`<label><input type="checkbox" value="${escapeHtml(permission.key)}" ${selected.includes(permission.key)?'checked':''}> ${escapeHtml(permission.label)}</label>`).join('');
    const memberMarkup=members.map(member=>`<article class="professional-workspace-section owner-team-card" data-owner-member="${escapeHtml(member.id)}">
      <div class="owner-team-member-heading"><img src="${escapeHtml(safeMediaUrl(member.avatarUrl))}" alt=""><span><h3>${escapeHtml([member.firstName,member.lastName].filter(Boolean).join(' ')||member.email)}</h3><p class="professional-help">${escapeHtml(member.label)} · ${escapeHtml(member.status)}</p><p class="professional-help">${escapeHtml(member.email)}</p></span></div>
      <fieldset><legend>Allowed actions</legend>${permissionMarkup(member.permissions||[])}</fieldset>
      <label>Account status<select data-team-status>
        <option value="pending" ${member.status==='pending'?'selected':''}>Pending founder approval</option>
        <option value="active" ${member.status==='active'?'selected':''} ${member.status==='pending'?'disabled':''}>Active</option>
        <option value="suspended" ${member.status==='suspended'?'selected':''}>Suspended</option>
        <option value="revoked" ${member.status==='revoked'?'selected':''}>Revoked</option>
      </select></label><button class="outline-btn" type="button" data-save-team="${escapeHtml(member.id)}">Save access</button>
    </article>`).join('')||'<p class="professional-empty">No agents have been added to your team yet.</p>';
    const organizationHeader=organization?`<div class="owner-management-profile-head"><img src="${escapeHtml(safeMediaUrl(organization.profileImageUrl||'/assets/ezgif-frame-018.jpg'))}" alt="${escapeHtml(organization.legalName)} profile photo"><div><p class="eyebrow">Organization</p><h2>${escapeHtml(organization.legalName)}</h2><p>Owner-created team accounts</p></div></div>`:'';
    openOwnerPage(`${organizationHeader}<p class="eyebrow">Owner workspace</p><h2>Manage owner-created agents</h2><p>New team accounts remain locked until founder approval. Assign only the property and customer actions each team member needs.</p>
      <div class="owner-team-list">${memberMarkup}</div>
      <section class="professional-workspace-section"><p class="eyebrow">Add a team member</p><h3>Create an agent account</h3><form id="ownerCreateAgentForm">
        ${businessId?`<input type="hidden" name="businessId" value="${escapeHtml(businessId)}">`:''}
        <label>First name<input name="firstName" maxlength="80" required></label><label>Last name<input name="lastName" maxlength="80" required></label>
        <label>Email<input name="email" type="email" required></label><label>Phone<input name="phone" type="tel"></label><label>City or location<input name="location" maxlength="100"></label>
        <label>Team label<input name="label" maxlength="120" required></label><label>Profile photo<input name="profilePic" type="file" accept="image/jpeg,image/png,image/webp,image/avif"></label><label>Temporary password (minimum 12 characters)<input name="password" type="password" minlength="12" required></label>
        <fieldset><legend>Allowed actions</legend>${permissionMarkup([])}</fieldset>
        <p class="form-error" role="alert"></p><button type="submit" class="primary">Create agent account</button></form>
      </section>`,
      ()=>businessId?void openOwnerOrganizationAgentsScreen(businessId):void openOwnerOrganizationAgentsScreen(null));
    content.querySelectorAll('[data-save-team]').forEach(button=>button.addEventListener('click',async()=>{
      const card=button.closest('[data-owner-member]');
      const selected=[...card.querySelectorAll('input[type="checkbox"]:checked')].map(input=>input.value);
      if(!selected.length){showToast('Choose at least one permission for this agent.');return}
      button.disabled=true;
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        await apiJson(`/api/agent/subagents/${encodeURIComponent(button.dataset.saveTeam)}`,{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({permissions:selected,status:card.querySelector('[data-team-status]').value})});
        showToast('Agent permissions updated.');await openOwnerTeamWorkspace(businessId);
      }catch(error){showToast(error.message);button.disabled=false}
    }));
    const form=content.querySelector('#ownerCreateAgentForm');
    form.onsubmit=async event=>{
      event.preventDefault();
      const errorNode=form.querySelector('.form-error'),button=form.querySelector('button[type="submit"]');
      const selected=[...form.querySelectorAll('input[type="checkbox"]:checked')].map(input=>input.value);
      if(!selected.length){errorNode.textContent='Choose at least one permission for this agent.';return}
      button.disabled=true;errorNode.textContent='';
      const body=new FormData(form);
      body.set('permissions',JSON.stringify(selected));
      try{
        const csrf=(await apiJson('/api/auth/csrf')).token;
        const created=await apiJson('/api/agent/subagents',{method:'POST',headers:{'X-CSRF-Token':csrf},body});
        showToast(created.message||'Agent created. Founder approval is required before sign-in.');
        await openOwnerTeamWorkspace(businessId);
      }catch(error){errorNode.textContent=error.message;button.disabled=false}
    };
  }catch(error){
    openOwnerPage(`<p class="eyebrow">Owner workspace</p><h2>Team settings unavailable</h2><p class="professional-help">${escapeHtml(error.message||'Team settings could not be loaded.')}</p><button type="button" class="primary" id="ownerTeamSettingsRetry">Try again</button>`,
      ()=>businessId?void openOwnerOrganizationAgentsScreen(businessId):void openOwnerWorkspace());
    content.querySelector('#ownerTeamSettingsRetry')?.addEventListener('click',()=>void openOwnerTeamWorkspace(businessId));
  }
}

const existingShowRoleDashboard=showRoleDashboard;
showRoleDashboard=async roles=>{
  if(await openPendingEmailAction(roles))return;
  const pendingListingReturn=Number(sessionStorage.getItem('makazigo.pendingListingReturn'));
  if(Number.isSafeInteger(pendingListingReturn)&&pendingListingReturn>0){
    sessionStorage.removeItem('makazigo.pendingListingReturn');
    await openListingDetails({id:pendingListingReturn});
    return;
  }
  if(roles.includes('property_owner')&&!roles.includes('administrator'))return openOwnerWorkspace();
  return existingShowRoleDashboard(roles);
};
const existingOpenOwnProfile=openOwnProfile;
openOwnProfile=async(preferredRole='')=>{
  const signedIn=currentUser||(await apiJson('/api/auth/me')).user;
  if(signedIn?.roles?.includes('property_owner')&&!signedIn.roles.includes('administrator')
    &&(!preferredRole||preferredRole==='property_owner'||preferredRole==='professional'))return openAgentProfile(signedIn.mainAgentId||signedIn.id,true);
  return existingOpenOwnProfile(preferredRole);
};
const existingOpenOwnAgentProfile=openOwnAgentProfile;
openOwnAgentProfile=async()=>{
  const signedIn=currentUser||(await apiJson('/api/auth/me')).user;
  if(signedIn?.roles?.includes('property_owner')&&!signedIn.roles.includes('administrator'))return openAgentProfile(signedIn.mainAgentId||signedIn.id,true);
  return existingOpenOwnAgentProfile();
};
const existingStartHosting=startHosting;
startHosting=async()=>{
  try{
    const signedIn=currentUser||(await apiJson('/api/auth/me')).user;
    if(signedIn?.roles?.includes('property_owner')&&!signedIn.roles.includes('administrator'))return openOwnerWorkspace();
  }catch{}
  return existingStartHosting();
};
document.querySelectorAll('.main-nav a[href="/index.html#explore"]').forEach(link=>{link.textContent='Listings';link.setAttribute('aria-label','Browse listings')});

async function openTenantPlans(){
  const [catalog,history]=await Promise.all([
    apiJson('/api/account/monetization-plans'),
    apiJson('/api/account/subscriptions')
  ]);
  const formatFeatures=features=>Object.entries(features||{}).map(([key,value])=>`${key.replaceAll('_',' ')}: ${value===true?'included':String(value)}`);
  openModal(`<p class="eyebrow">Tenant membership</p><h2>Plans &amp; subscriptions</h2><p class="search-note">Plan renewal is manual. Makazi Go does not charge automatically.</p>${catalog.currentSubscription?`<section class="professional-workspace-section"><p class="eyebrow">Current plan</p><h3>${escapeHtml(catalog.currentSubscription.planName)}</h3><p>${escapeHtml(catalog.currentSubscription.status)} · ${escapeHtml(catalog.currentSubscription.currency)} ${escapeHtml(catalog.currentSubscription.amount)}</p><ul>${formatFeatures(catalog.currentSubscription.features).map(escapeHtml).map(text=>`<li>${text}</li>`).join('')}</ul></section>`:''}${!catalog.checkoutAvailable?'<p class="form-error">Selcom checkout is not configured. Freemium remains available; contact the platform administrator before purchasing.</p>':''}<section class="professional-workspace-section"><h3>Available plans</h3>${catalog.plans?.length?`<div class="professional-plan-grid">${catalog.plans.map(plan=>`<article class="professional-plan-card"><h4>${escapeHtml(plan.name)}</h4><p>${escapeHtml(plan.description)}</p><strong class="professional-plan-price">${escapeHtml(plan.currency)} ${escapeHtml(Number(plan.priceAmount).toLocaleString())}<small> / ${escapeHtml(String(plan.billingInterval).replaceAll('_',' '))}</small></strong><ul>${formatFeatures(plan.features).map(escapeHtml).map(text=>`<li>${text}</li>`).join('')}</ul>${Number(plan.priceAmount)>0&&catalog.checkoutAvailable?`<div class="booking-actions"><button class="primary" data-tenant-plan="${escapeHtml(plan.planKey)}" data-method="hosted">Pay with Selcom</button><button class="outline-btn" data-tenant-plan="${escapeHtml(plan.planKey)}" data-method="wallet_push">Mobile money</button></div>`:''}</article>`).join('')}</div>`:'<p class="professional-empty">No tenant plans are currently available.</p>'}</section><section class="professional-workspace-section"><h3>Subscription and payment history</h3>${history.subscriptions?.length?history.subscriptions.map(item=>`<div class="subagent-row"><span><strong>${escapeHtml(item.planName)}</strong><small>${escapeHtml(item.currency)} ${escapeHtml(item.amount)} · ${escapeHtml(item.billingInterval)} · ${escapeHtml(String(item.status).replaceAll('_',' '))}${item.expiresAt?` · expires ${escapeHtml(String(item.expiresAt).slice(0,10))}`:''}</small>${(item.payments||[]).map(payment=>`<small>Payment ${escapeHtml(payment.status)} · ${escapeHtml(payment.providerPaymentId||'')} · ${escapeHtml(payment.providerReference||'')}</small>`).join('')}</span>${item.pendingPaymentOrderId?`<span class="booking-actions">${item.pendingPaymentMethod==='hosted'&&item.pendingPaymentCheckoutUrl?`<button class="outline-btn" data-tenant-url="${escapeHtml(item.pendingPaymentCheckoutUrl)}">Continue checkout</button>`:''}<button class="outline-btn" data-tenant-check="${escapeHtml(item.pendingPaymentOrderId)}">Check payment</button></span>`:''}</div>`).join(''):'<p class="professional-empty">Your plan history will appear here.</p>'}</section>`);
  content.querySelectorAll('[data-tenant-plan]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const csrf=(await apiJson('/api/auth/csrf')).token;
      const checkout=await apiJson(`/api/account/monetization-plans/${encodeURIComponent(button.dataset.tenantPlan)}/checkout`,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({method:button.dataset.method})});
      if(checkout.method==='hosted'&&checkout.checkoutUrl){
        const url=new URL(checkout.checkoutUrl);
        if(url.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');
        location.assign(url.toString());
        return;
      }
      showToast(checkout.message||'Approve the payment request on your phone');
      await openTenantPlans();
    }catch(error){showToast(error.message);button.disabled=false}
  });
  content.querySelectorAll('[data-tenant-url]').forEach(button=>button.onclick=()=>{
    try{const url=new URL(button.dataset.tenantUrl);if(url.protocol!=='https:')throw new Error('Selcom returned an unsafe checkout URL.');location.assign(url.toString())}
    catch(error){showToast(error.message)}
  });
  content.querySelectorAll('[data-tenant-check]').forEach(button=>button.onclick=async()=>{
    button.disabled=true;
    try{
      const payment=await apiJson(`/api/payments/selcom/${encodeURIComponent(button.dataset.tenantCheck)}`);
      showToast(payment.status==='succeeded'?'Tenant plan activated':payment.status==='failed'?'Payment was not completed':'Payment is still processing');
      await openTenantPlans();
    }catch(error){showToast(error.message);button.disabled=false}
  });
}
