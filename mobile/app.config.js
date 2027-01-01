const appConfig = require('./app.json').expo;

const appVariants = new Set(['development', 'preview', 'production']);
const iosBundleIdPattern = /^(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z0-9][A-Za-z0-9-]*$/;
const androidPackagePattern = /^(?:[A-Za-z][A-Za-z0-9_]*\.)+[A-Za-z][A-Za-z0-9_]*$/;
const easProjectIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const defaultApiOrigin = 'https://staynest-fb9b.onrender.com';

function isLocalHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (['::1', '0.0.0.0', '10.0.2.2'].includes(host)) return true;
  if (/^(?:fc|fd|fe80:|fec0:)/i.test(host)) return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  const [first, second] = octets;
  return first === 0
    || first === 10
    || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168);
}

function configuredApiOrigin(variant) {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim() || defaultApiOrigin;

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be a public HTTPS origin without a path, query, or fragment.');
  }

  if (
    url.protocol !== 'https:' ||
    isLocalHostname(url.hostname) ||
    url.hostname.includes(';') ||
    url.hostname.includes(',') ||
    url.username ||
    url.password ||
    (url.pathname !== '' && url.pathname !== '/') ||
    url.search ||
    url.hash
  ) {
    throw new Error('EXPO_PUBLIC_API_URL must be a public HTTPS origin without a path, query, or fragment.');
  }
  return url.origin;
}

function configuredIdentifier(value, envName, pattern, variant, developmentFallback) {
  const identifier = value?.trim() || (variant === 'production' ? '' : developmentFallback);
  if (!identifier) {
    throw new Error(`${variant} builds require ${envName}; use the identifier registered to the app owner.`);
  }
  if (!pattern.test(identifier)) {
    throw new Error(`${envName} is not a valid native application identifier.`);
  }
  return identifier;
}

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT?.trim() || 'development';
  if (!appVariants.has(variant)) {
    throw new Error('APP_VARIANT must be development, preview, or production.');
  }

  const apiOrigin = configuredApiOrigin(variant);
  const iosBundleIdentifier = configuredIdentifier(
    process.env.IOS_BUNDLE_IDENTIFIER,
    'IOS_BUNDLE_IDENTIFIER',
    iosBundleIdPattern,
    variant,
    `com.makazigo.mobile.${variant}`,
  );
  const androidPackage = configuredIdentifier(
    process.env.ANDROID_PACKAGE,
    'ANDROID_PACKAGE',
    androidPackagePattern,
    variant,
    `com.makazigo.mobile.${variant}`,
  );
  const scheme = variant === 'production' ? appConfig.scheme : `${appConfig.scheme}-${variant}`;
  const googleServicesFile = variant === 'preview' ? './google-services.json' : null;
  if (googleServicesFile) {
    const firebaseConfig = require(googleServicesFile);
    const firebasePackages = (firebaseConfig.client || [])
      .map(client => client.client_info?.android_client_info?.package_name)
      .filter(Boolean);
    if (!firebasePackages.includes(androidPackage)) {
      throw new Error(`Firebase configuration does not include the Android package ${androidPackage}.`);
    }
  }
  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  if (easProjectId && !easProjectIdPattern.test(easProjectId)) {
    throw new Error('EXPO_PUBLIC_EAS_PROJECT_ID must be the UUID of the linked EAS project.');
  }

  return {
    ...config,
    name: variant === 'preview' ? `${appConfig.name} Preview` : appConfig.name,
    scheme,
    ios: {
      ...config.ios,
      bundleIdentifier: iosBundleIdentifier,
    },
    android: {
      ...config.android,
      package: androidPackage,
      intentFilters: [
        ...(config.android?.intentFilters || []),
        {
          action: 'VIEW',
          autoVerify: false,
          data: [{ scheme, host: 'auth', path: '/google' }],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    extra: {
      ...config.extra,
      appVariant: variant,
      ...(apiOrigin ? { apiOrigin } : {}),
      ...(easProjectId
        ? { eas: { ...config.extra?.eas, projectId: easProjectId } }
        : {}),
    },
  };
};
