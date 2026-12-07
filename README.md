# Makazi Go

Makazi Go is a rental and property marketplace with a Vite web client, an Express/MySQL API, a Django administrator console, and an Expo mobile app. The web and mobile clients share the same API and database.

## Subscription plans

Owner and agent plans are editable records in `monetization_plans`. A user's current plan and limits come from `professional_subscriptions` and its saved feature snapshot. The server exposes the resolved plan at `GET /api/me/entitlements`; client-provided limits are never authoritative.

- If no eligible subscription exists, the user receives the Free plan for their role.
- Active subscriptions keep their limits until their end date. Grace subscriptions keep paid limits through `grace_ends_at`; after that, the Free plan applies.
- An omitted numeric limit means unlimited. Boolean feature flags gate features such as video uploads and the full lead inbox.
- The API checks listing, photo, booking-request, organization, agent/staff, lead, and featured-day limits before writes or access. Limit errors use HTTP 403 and `PLAN_LIMIT_REACHED`.
- `bulk_upload` currently exists as a catalog feature flag, but this repository has no dedicated server bulk-upload action to enforce it against.
- A downgrade does not delete listings, organizations, agents, or staff. It blocks new usage that exceeds the new plan. Existing data remains stored.

The additive migrations are registered in the API startup migration runner. The editable Part 1 catalog seed is [`database/subscription-plans-seed.sql`](./database/subscription-plans-seed.sql); apply it once with the approved database client after the migrations, then verify the enabled plans and prices in Admin → Monetization plans. It disables legacy purchasable plan keys without deleting subscription history.

## Manually changing a subscription

In the Django admin console, open **Monetization**, search by user ID, name, email, or phone, review the current plan and usage, then choose the audience, action, plan, duration or custom end date, and a reason. The confirmation checkbox is required. Each action is recorded in the audit log with the administrator, reason, and before/after state.

The equivalent protected API is `POST /api/admin/subscription-users/:userId/actions`. It requires the `monetization` administrator permission, an action and audience, and a non-empty reason. Manual activations use `source='admin'`; they do not represent a payment.

## Payment testing and simulation

There is **no production endpoint that simulates a subscription payment**. Do not mark a paid plan active by changing client state or by sending a fabricated callback.

- For automated tests using mocked gateway responses, run `node --test tests/subscriptions.test.js tests/payment-webhook.test.js tests/selcom.test.js`.
- To exercise an actual subscription checkout, use Selcom sandbox credentials and the normal web/mobile plan checkout. The server creates a pending order; limits change only after a signed callback is reconciled against Selcom's order status, amount, and currency.
- The generic `/api/payments/webhook` endpoint is a legacy booking-payment test path. It is not a subscription activation path. Subscription callbacks use `/api/payments/selcom/webhook`.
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

## Development and checks

Install the root dependencies, then run the API and web client using the scripts in `package.json`. Start Expo from `mobile/`; its README documents shared API configuration and EAS profiles.

```powershell
npm test
npm run test:django
npm run check:django
npm run build
Set-Location mobile
npm run typecheck
```

The Expo `preview` EAS profile produces an installable Android APK. EAS account access and signing configuration are required for a fresh cloud build.
