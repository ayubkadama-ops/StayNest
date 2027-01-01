# Makazi Go

Makazi Go is a rental and property marketplace with a Vite web client, an Express/MySQL API, a Django administrator console, and an Expo mobile app. The web and mobile clients share the same API and database.

For provider-side database and private-file backups, retention, and restore drills, see [`docs/backup-and-recovery.md`](./docs/backup-and-recovery.md).

## Subscription plans

Owner and agent plans are editable records in `monetization_plans`. A user's current plan and limits come from `professional_subscriptions` and its saved feature snapshot. The server exposes the resolved plan at `GET /api/me/entitlements`; client-provided limits are never authoritative.

- If no eligible subscription exists, the user receives the Free plan for their role.
- Active subscriptions keep their limits until their end date. Grace subscriptions keep paid limits through `grace_ends_at`; after that, the Free plan applies.
- An omitted numeric limit means unlimited. Boolean feature flags gate features such as video uploads and the full lead inbox.
- The API checks listing, photo, booking-request, organization, agent/staff, lead, and featured-day limits before writes or access. Limit errors use HTTP 403 and `PLAN_LIMIT_REACHED`.
- `bulk_upload` currently exists as a catalog feature flag, but this repository has no dedicated server bulk-upload action to enforce it against.
- A downgrade does not delete listings, organizations, agents, or staff. It blocks new usage that exceeds the new plan. Existing data remains stored.

The additive migrations are registered in the API startup migration runner. The editable Part 1 catalog seed is [`database/subscription-plans-seed.sql`](./database/subscription-plans-seed.sql); apply it once with the approved database client after the migrations, then verify the enabled plans and prices in Admin → Monetization plans. It disables legacy purchasable plan keys without deleting subscription history.

[`subscription-plans.json`](./subscription-plans.json) is an editable JSON working copy using the plan fields accepted by the admin API. Prepare plan names, prices, audiences, intervals, and feature limits there, then apply the desired values in Admin → Monetization plans; editing this file alone does not change live plans.

Startup also restores missing Owner Free and Agent Free fallback records without changing plans already present in the catalog.

Startup also runs additive repair migrations for existing databases whose migration history and schema have drifted. These restore missing owner-organization fields, supported role catalog entries, and the listing-like table without dropping existing data.

## Manually changing a subscription

In the Django admin console, open **Monetization**, search by user ID, name, email, or phone, review the current plan and usage, then choose the audience, action, plan, duration or custom end date, and a reason. The confirmation checkbox is required. Each action is recorded in the audit log with the administrator, reason, and before/after state.

The equivalent protected API is `POST /api/admin/subscription-users/:userId/actions`. It requires the `monetization` administrator permission, an action and audience, and a non-empty reason. Manual activations use `source='admin'`; they do not represent a payment.

## Payment testing and simulation

There is **no production endpoint that simulates a subscription payment**. Do not mark a paid plan active by changing client state or by sending a fabricated callback.

- For automated tests using mocked gateway responses, run `node --test tests/subscriptions.test.js tests/payment-webhook.test.js tests/selcom.test.js`.
- To exercise an actual subscription checkout, use Selcom sandbox credentials and the normal web/mobile plan checkout. The server creates a pending order; limits change only after a signed callback is reconciled against Selcom's order status, amount, and currency.
- The generic `/api/payments/webhook` endpoint is a legacy booking-payment path. It accepts only a signed terminal event matching an existing pending payment intent, booking total, and currency; it cannot create payment intents or activate subscriptions. Subscription callbacks use `/api/payments/selcom/webhook`.
- For an administrative test activation, use the protected admin workflow above and record the reason; this creates an admin-sourced change, not a simulated payment.

Payment orders receive a server-generated unique `payment_reference`; the Selcom order identifier is stored separately from Selcom's provider reference. Repeated requests for an already pending plan reuse its existing order. Repeated webhook event IDs are deduplicated.

## Connecting or changing Selcom

Before enabling live checkout:

1. Confirm the current Checkout API contract, vendor ID, API hosts, enabled channels, and signature requirements with Selcom.
2. Keep credentials in the deployment secret manager only. Configure the `SELCOM_*` values for the target environment; never put merchant secrets in source control or `EXPO_PUBLIC_*` settings.
3. Verify callback signatures against the exact Selcom-documented signed fields and timestamp format. Keep timestamp/replay checks and reject malformed or stale callbacks.
4. Create real hosted or wallet orders through Selcom's current API. Persist the generated order ID, unique internal `payment_reference`, amount, currency, subscription ID, and provider reference before relying on a callback.
5. Map callbacks to the stored payment and subscription. Do not trust callback status alone: query Selcom's order status, verify the order ID, amount, and currency, then update payment and subscription in one transaction.
6. Preserve idempotency: repeated callbacks must not activate twice, change a different order, or reuse a payment reference. Test duplicate, invalid-signature, stale, failed, and successful callbacks in the sandbox.
7. Test a complete owner and agent purchase in the sandbox, confirm audit/history and entitlement changes, then switch to production secrets only after Selcom and the project owner approve the live configuration.

See [`docs/selcom-integration.md`](./docs/selcom-integration.md) for the existing payment integration notes and operational constraints.

## Email and system notifications

The API persists in-app notifications and queues email, Expo push, and optional SMS delivery in `notification_delivery_jobs`. Jobs are encrypted at rest with `APP_ENCRYPTION_KEY`, retried with backoff, and recorded with user, type, status, timestamps, and errors. The API worker drains queued deliveries in the background; notification delivery does not block web or mobile requests.

Configure one provider in the server's ignored `.env` or deployment secret manager:

- **Render (recommended): Resend** using `RESEND_API_KEY` and a verified `RESEND_FROM`. SendGrid/Mailgun or another HTTP email API can also be used. The sender domain must be verified by the provider.
- SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and a verified `EMAIL_FROM`. Gmail uses `smtp.gmail.com`, port `465`, secure TLS. **Render Free web services block outbound ports 25, 465, and 587**, so SMTP cannot deliver from those instances; use an HTTPS email provider instead. Create a fresh app password after revoking the one exposed in chat; never put it in this repository, Expo config, or a frontend environment variable.
- Or the existing custom email API: `EMAIL_API_URL`, `EMAIL_API_KEY`, and `EMAIL_FROM`.

The sender prefers Resend or the configured HTTP email API over SMTP, so hosted services with SMTP variables still use an available HTTPS provider. If no HTTP provider key is configured, an SMTP-only Render Free service will keep retrying and ultimately mark email jobs failed.

Also set `PUBLIC_APP_URL` to the canonical web app origin so verification, recovery, action, and unsubscribe links point to production. Run the normal API startup migration to create the notification queue, delivery log, preferences, and the booking `lapsed` state. Email attempts are visible in `notification_delivery_jobs` (channel, user, type, created/sent time, status, attempts, and last error); in-app/push outcomes are recorded in `notification_deliveries`.

Mandatory security, account, and payment email categories cannot be disabled. Users can choose non-critical booking, message, listing, organization, subscription, saved-search, followed-agent, price-drop, and marketing categories in account settings on web and mobile. Marketing is opt-in and includes a signed unsubscribe link. Messages enqueue push immediately and one grouped email after about 30 minutes if unread.

The current scheduler additionally sends unanswered-booking reminders at 20 hours and marks unanswered requests lapsed at 24 hours, sends stay/check-out and balance reminders, checks pending payments, and handles subscription expiry/grace reminders. `SUBSCRIPTION_GRACE_DAYS` defaults to 3. Verify that timezone and cancellation/payment policies are appropriate before production rollout.

Some requested marketplace event flows depend on capabilities the existing app does not have yet: host-initiated booking cancellation/refunds and deposit deadlines, saved-listing price/availability-change detection, and automated notification of every listing hidden by a plan downgrade. New-device sign-ins use an opaque client-generated installation ID; only its SHA-256 hash is stored. The app does not infer a device from IP addresses or collect a hardware fingerprint.

## Security and error alerts

The API stores grouped technical alerts in the additive `security_alerts` migration. Administrators with the existing **audit** permission can filter, acknowledge, and resolve alerts in Admin → Audit and security or the mobile Admin Operations → Security alerts panel. Repeated events update an existing group; only a new incident or a recurrence after resolution sends a fresh alert. High and critical groups use the existing administrator notification pipeline for in-app, push, and email delivery. Account-specific security notices remain private user notifications and contain no stack trace or server diagnostics.

The backend records server errors, repeated failed logins, request-rate limits, protected-route denials, password changes/resets, and first sign-ins from a newly registered client installation. Web and mobile clients report only an allowlisted platform and error category; they do not upload stack traces, exception messages, passwords, tokens, or payment details. Login and sensitive account routes have dedicated rate limits in addition to the general API limit.

Downtime requires an **external** uptime monitor. Configure that provider to send its own immediate push/email alert to administrators when a check fails; the Makazi Go API cannot alert while it is unreachable. The signed API webhook below records the outage in the admin inbox when the API/database is reachable again (or after the provider retries delivery). For outage records that must be persisted while the API is down, route monitor webhooks through an independently hosted relay with a durable retry queue. Configure `UPTIME_MONITOR_SECRET` in the API deployment as a random secret of at least 32 characters. Have the external monitor check `GET /api/health` and/or `GET /api/ready`, then POST down and recovery events to `/api/monitoring/uptime-events`. Sign each exact JSON request body with HMAC-SHA256 using the same secret:

1. Set `X-Makazi-Timestamp` to the current Unix time in milliseconds.
2. Compute `HMAC-SHA256(secret, timestamp + "." + exact_request_body_bytes)`, hex-encode it, and send it as `X-Makazi-Signature: sha256=<hex>`.
3. Send JSON such as `{"monitor":"api-ready","status":"down"}` when the check fails and `{"monitor":"api-ready","status":"up"}` after recovery. Allowed monitor names are `api-health` and `api-ready`. Requests outside the five-minute timestamp window are rejected.

Never put the monitor secret in browser/mobile code, a query parameter, or a public status page. If the uptime provider cannot sign the raw request body, use a small trusted webhook relay that can. Without an external monitor, the app cannot alert while the service is unreachable.

Synthetic alert testing requires an authenticated administrator with **audit** access. In production, additionally set `SECURITY_ALERT_TESTS_ENABLED=true`; otherwise the test route is disabled. The mobile Security alerts panel can trigger each allowlisted test type. High/critical test types send real administrator push/email notifications, so use a non-production environment when possible. A test group is deduplicated like a real group; resolve it before retriggering that same type to exercise a new notification incident. Test uptime loss/recovery using correctly signed webhook requests.

## Development and checks

Install the root dependencies, then run the API and web client using the scripts in `package.json`. Start Expo from `mobile/`; its README documents shared API configuration and EAS profiles.

```powershell
npm test
node --test tests/security-alerts.test.js
npm run test:django
npm run check:django
npm run build
Set-Location mobile
npm run typecheck
```

The Expo `preview` EAS profile produces an installable Android APK. EAS account access and signing configuration are required for a fresh cloud build.
