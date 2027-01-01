# Makazi Go mobile app

The mobile app uses the shared Express API and database as the web app. Public discovery, agent
profiles and following, listing save/like/report/share actions, bookings, messaging, tenant
accounts, agent listing/profile/team/showcase workflows, and administrator listing/post/user and
agent-approval actions are implemented where the existing API exposes them.

The following web capabilities are not yet complete in the native client and are not silently
emulated locally: media reordering/removal and verification-document upload, full owner/workspace
settings, Google sign-in and MFA setup, and the remaining Django-style administrator
settings/access/badge/booking/identity-document/reports/audit queues.

This folder contains the isolated Expo + React Native + TypeScript app. The web app and API remain at the repository root.

## Current stage

The Home, Messages, Notifications, Agents, Listings, and Account icon tabs share the canonical backend API with the web client; the icon navigation remains available on profile, detail, and workspace pages too. The tenant profile, followed agents, wishlist, and profile edits are read from and written to the same `/api/tenant/profile` records used by web; mobile refreshes the profile when opened and supports pull-to-refresh, so neither client keeps a separate profile database. Mobile defaults to the same public Express API origin used by the deployed web app; all API requests use that shared origin and reject local/loopback hosts. Property categories open dedicated, filterable result pages; listing details include media, amenities, agent attribution, reviews, and booking/viewing requests. Rent listings support quoted monthly/yearly requests for agent approval; no payment is charged when a request is submitted. Web and mobile upload media through the same backend endpoints and server-owned Cloudinary configuration; Cloudinary credentials are never bundled in the client. Tenant account screens support profile/photo editing, bookings, reviews, saved homes, search alerts, notification preferences, password changes, and reviewed account-deletion requests. Secure messaging includes an inbox, conversation history, block/report controls, and a separate system-notification center. Account also supports server-session sign-in, MFA challenge, password recovery, sign-out, administrator access, and tenant/agent registration. Agent and property-owner signup requires a 20-digit NIDA number (YYYYMMDD plus 12 digits) or passport number, front and back document images, a matching selfie, and consent. The browser supports photo uploads and camera capture; native builds request camera or photo-library permission as needed. Agent applications remain pending approval. The Agent and property-owner workspaces support profile/photo editing, permitted inventory/bookings, listing create/edit/archive, team permissions, showcase creation, and booking decisions. The Admin workspace includes metrics, searchable people with protected status/MFA/email actions, listing/post moderation, and agent approvals. Broader admin sections and substantial web parity remain open. Push notifications use Expo Notifications and the shared notification center; an EAS project UUID and native APNs/FCM credentials are required for delivery. Microphone access remains disabled. The app uses a light theme and shares the canonical API/database with web and admin. See [`docs/feature-parity.md`](./docs/feature-parity.md) and [`AI-HANDOFF.md`](./AI-HANDOFF.md).

## Local development

```powershell
npm install
npm run start
```

Use the Expo Go app or an Android emulator to open the development build. Cloud iOS builds run through EAS and do not require a local Mac.

Start the API in a separate terminal from the repository root:

```powershell
npm run dev:api
```

Expo uses the shared web API by default. To point a development build at a different shared/staging API, set `EXPO_PUBLIC_API_URL` to that service's public HTTPS origin before starting Expo. Localhost, emulator, LAN, and private-network API hosts are rejected so the app does not silently connect to a device-specific backend.

```powershell
$env:EXPO_PUBLIC_API_URL = 'https://your-shared-api.example'
npm run start
```

This public URL is configuration, not a credential; do not put secrets in `EXPO_PUBLIC_*` variables. For shared production data, Express and Django must use the same `MYSQL_*` database values, and Django's `API_UPSTREAM_URL` must point to the same Express service.

## Preview and production builds

`app.config.js` selects isolated development, preview, and production app variants. All variants use the shared web API by default and require any override to be a public HTTPS origin. Production also requires the iOS bundle identifier and Android application ID registered to the app owner.

### GitHub preview builds

The GitHub Actions workflow at `.github/workflows/eas-build.yml` starts an EAS preview build for Android and iOS when mobile files are pushed to `main`, or when manually started from the repository's Actions tab. Android produces an installable APK. iOS uses EAS internal distribution.

Before running it, add an Expo access token as the repository Actions secret `EXPO_TOKEN` (Settings → Secrets and variables → Actions). The token must have access to the EAS project linked in `app.json`.

The first iOS internal build also requires an active Apple Developer account, EAS iOS signing credentials, and at least one registered device. Complete the interactive iOS credential and device setup from a trusted machine before relying on the non-interactive GitHub workflow:

```powershell
npx eas-cli@latest device:create
npx eas-cli@latest credentials --platform ios
```

Internal iOS builds can only be installed on devices included in the provisioning profile. These are preview builds, not App Store submissions; configure the production profile and registered store identifiers separately for release builds.

Configure these EAS environment variables for the matching `preview` and `production` environments:

- `EXPO_PUBLIC_API_URL` — optional public API origin override for that environment (HTTPS required; otherwise the deployed web API origin is used).
- `EXPO_PUBLIC_EAS_PROJECT_ID` — the UUID of this app's EAS project; required for push-token registration and must match the linked Expo project.
- `IOS_BUNDLE_IDENTIFIER` — the identifier registered with the owning Apple Developer account; required for production.
- `ANDROID_PACKAGE` — the identifier registered with the owning Play Console account; required for production.

The EAS profiles are in `eas.json`. Before building, link the project to the account that owns the store records, create/configure the EAS environments above, and provide signing credentials through EAS. For example, after EAS CLI is available and the project is linked:

```powershell
npx eas-cli build --profile preview --platform android
npx eas-cli build --profile production --platform all
```

### EAS Update channels

The development, preview, review-simulator, and production build profiles are assigned matching
EAS Update channels in `eas.json`. The app uses the EAS project update URL, checks for updates on
launch, and uses the app version as its runtime version. Publish a compatible JavaScript/assets
update to the intended channel with:

```powershell
npx eas-cli update --channel preview --environment preview --message "Describe the update"
npx eas-cli update --channel production --environment production --message "Describe the update"
```

Devices on that channel install the update automatically when the app next launches. Native
dependency, permission, or configuration changes still require a new EAS build; publish OTA
updates only when the change is compatible with the installed native runtime.

Do not use the development fallback identifiers for store submission. Store ownership, API host overrides, support/privacy/terms URLs, and signing credentials must be confirmed by the project owner.

Run the TypeScript check with:

```powershell
npm run typecheck
```

Do not add production credentials or private environment files here. The app uses the existing HTTP-only `staynest.sid` session cookie with credentialed API requests and fetches CSRF tokens before mutations. Verify native cookie persistence and admin IP restrictions on iOS/Android before claiming authenticated parity.
