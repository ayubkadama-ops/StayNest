const LOCAL_API_ORIGIN = 'https://local.invalid';
const configuredApiOrigin = import.meta.env?.VITE_PUBLIC_LISTINGS_API_BASE_URL?.trim() || '';

function publicApiOrigin(baseUrl) {
  if (!baseUrl) return '';
  const parsed = new URL(baseUrl);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new TypeError('The public listings API URL must be an HTTP(S) origin without credentials.');
  }
  return parsed.origin;
}

export function publicListingsApiUrl(path, baseUrl = configuredApiOrigin) {
  const request = new URL(path, LOCAL_API_ORIGIN);
  const isPublicListingRead = request.origin === LOCAL_API_ORIGIN
    && (request.pathname === '/api/listings/discover' || /^\/api\/listings\/[^/]+\/details$/.test(request.pathname));
  if (!isPublicListingRead) {
    throw new TypeError('Only public listing discovery and detail requests can use the external listings API.');
  }

  const origin = publicApiOrigin(baseUrl);
  return origin ? new URL(`${request.pathname}${request.search}`, origin).toString() : `${request.pathname}${request.search}`;
}

export function publicListingsRequestOptions(options = {}, baseUrl = configuredApiOrigin) {
  return baseUrl ? { ...options, credentials: 'omit' } : options;
}
