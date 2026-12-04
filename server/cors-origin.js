const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLoopbackDevelopmentOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && url.origin === origin && loopbackHosts.has(url.hostname);
  } catch {
    return false;
  }
}
