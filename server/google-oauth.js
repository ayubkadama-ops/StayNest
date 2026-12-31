export async function verifyGoogleIdToken(oauthClient, idToken, audience) {
  if (typeof idToken !== 'string' || !idToken.trim() || !audience) {
    throw new Error('Google did not return a verifiable ID token.');
  }

  const ticket = await oauthClient.verifyIdToken({
    idToken,
    audience
  });
  const profile = ticket.getPayload();
  if (
    !profile ||
    typeof profile.sub !== 'string' ||
    typeof profile.email !== 'string' ||
    profile.email_verified !== true
  ) {
    throw new Error('Google must provide a valid ID and verified email address.');
  }
  return profile;
}

export function isValidGoogleMobileRedirectUri(value) {
  if (typeof value !== 'string' || value.length > 500) return false;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    if (/^makazigo(?:-[a-z0-9-]+)?:$/.test(url.protocol)) {
      return url.hostname === 'auth' && url.pathname === '/google';
    }
    if (url.protocol !== 'exp:') return false;
    const path = url.pathname.replace(/\/+$/, '');
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const expoGoPath = /^(?:\/[^/]+)*\/--\/auth\/google$/.test(path);
    if (!expoGoPath) return false;
    if (host === 'u.expo.dev' || host === 'exp.host' || host === 'exp.direct' || host.endsWith('.exp.direct')) {
      return true;
    }
    if (path !== '/--/auth/google') return false;
    return host === 'localhost'
      || host === '::1'
      || host === '0.0.0.0'
      || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
      || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)
      || /^172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)
      || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  } catch {
    return false;
  }
}

export function googleMobileRedirectUri(redirectUri, params = {}) {
  const target = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return target.toString();
}
