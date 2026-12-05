const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const mobileWebPreviewOrigin = 'http://localhost:8081';

export function isLoopbackDevelopmentOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && url.origin === origin && loopbackHosts.has(url.hostname);
  } catch {
    return false;
  }
}

export function isAllowedCorsOrigin(origin, configuredOrigins, environment = process.env.NODE_ENV) {
  return configuredOrigins.has(origin)
    || origin === mobileWebPreviewOrigin
    || (environment !== 'production' && isLoopbackDevelopmentOrigin(origin));
}
