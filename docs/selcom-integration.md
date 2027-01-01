# Selcom payments integration

## What is implemented

- Guests can pay for **stay and venue bookings** after the host approves the request. The server calculates the amount from the saved booking and charges the full amount in TZS.
- Checkout supports Selcom's hosted checkout and a mobile-money push. Wallet requests remain pending until Selcom confirms their status.
- Tenants and property owners start on an enabled Freemium plan. Tenants can view limits and plan history from their account profile; owners can manage plans from their professional workspace. Enabled paid plans support hosted checkout and mobile-money push on web and mobile.
- Owner active-listing limits and tenant saved-property/search-alert limits are checked by the API, not just by the app. Subscription feature snapshots and payment attempts remain available to administrators.
- Agent, agency, and developer plan audiences remain supported. Paid checkouts activate only after server-side reconciliation; an authorized administrator can also activate or change a plan with a required reason and an audit record.
- Selcom callbacks are authenticated, and the backend independently queries Selcom and checks the order, currency, and amount before recording payment success.
- Subscription renewal is manual. No recurring charge is created.

Long-term rental requests, viewings, refunds, and owner payouts/split settlements are not processed by this integration.

## Setup checklist for the developer

1. **Open and verify a Selcom merchant account.** Complete Selcom's merchant onboarding and request access to the Checkout API. Ask Selcom to confirm the vendor ID, API key/secret, sandbox and production API hosts, enabled wallet channels, settlement destination, and the currently supported refund process.
2. **Configure a public HTTPS deployment.** The server must be reachable at the callback URL. Use the exact deployed API URL ending in `/api/payments/selcom/webhook`; set the return and cancel URLs to the public Makazi Go web landing page. Do not use localhost for Selcom callbacks.
3. **Install credentials as deployment secrets.** Set `SELCOM_BASE_URL`, `SELCOM_API_KEY`, `SELCOM_API_SECRET`, `SELCOM_VENDOR_ID`, `SELCOM_WEBHOOK_URL`, `SELCOM_REDIRECT_URL`, and `SELCOM_CANCEL_URL` in the server's secret manager. Use the host and credentials supplied by Selcom for the chosen environment. Never put live credentials in `.env.example`, source control, mobile configuration, or chat.
4. **Deploy the application and database migrations.** The normal server startup migration runner applies the Selcom, subscription lifecycle, entitlement, and organization-membership migrations. Check deployment logs for successful migration completion. Apply `database/subscription-plans-seed.sql` separately after the schema migrations to load the editable owner and agent tiers; do not assume that seed file runs automatically.
5. **Review and configure plans.** In Admin → Monetization plans, verify tenant, owner, and agent defaults, adjust prices and feature limits, and enable paid plans only after approving their terms. Legacy tenant/owner defaults remain in the earlier migration; the Part 1 seed supplies the current owner/agent tier catalog. These values are configurable, not fixed product promises.
6. **Review subscriber operations.** Admins can inspect subscriber identity, plan snapshots, status, and payment attempts. Manual activation, extension, plan changes, and cancellation require a reason and are audited. The status-only action cannot convert an unpaid pending checkout to active; the separate, permission-protected manual action records `source='admin'`. A Freemium plan is provisioned for a tenant or professional when subscription details are opened.
7. **Run automated checks.** From the repository root, run `node --test tests/selcom.test.js tests/subscriptions.test.js tests/payment-webhook.test.js tests/schema-migrations.test.js`, then the project test suite with `npm test`. From the `mobile` directory, run `npm run typecheck`. The automated adapter tests use mocked responses and do not charge a merchant account.
8. **Complete sandbox end-to-end testing.** With Selcom-issued sandbox credentials, approve a stay and venue request, purchase one tenant and one owner plan using hosted checkout, then try wallet push with a Tanzanian mobile number. Verify limits before and after activation, pending and completed states, invalid signatures, repeated callbacks, user return to the app, and notifications. Confirm the Selcom dashboard and server records agree on each order and TZS amount.
9. **Switch to production only after reconciliation.** Replace the sandbox API host and credentials with production values in the deployment secret manager. Verify the callback URL, enabled channels, settlement account, and a controlled live transaction with Selcom before making plans or bookings available to customers.

The generic `/api/payments/webhook` endpoint is retained for booking-payment compatibility. It accepts only a signed terminal event matching an existing pending payment intent, its booking total, and currency; it cannot create payment intents or activate subscriptions. Subscription callbacks use `/api/payments/selcom/webhook`, which validates Selcom's signature and independently queries the order before activation. Internal payment references are unique and distinct from Selcom's provider reference.

## Operational decisions still required

- Payments settle to the Makazi Go merchant account configured with Selcom. Host disbursement, split settlement, and payout automation are not implemented; agree on the legal and accounting model before accepting live bookings.
- The requested cancellation policy (full refund at least 24 hours before check-in, half refund after that) is **not automated**. Booking data stores dates and venue start times, and the Checkout API reference reviewed does not establish a supported refund endpoint or the exact time-zone/cut-off semantics. Until Selcom confirms those details and a tested refund API is implemented, support must handle refunds manually and record them in the merchant dashboard.
- Subscription purchases do not renew automatically. Decide whether future recurring billing is permitted, then implement it only after confirming Selcom's recurring-payment contract and obtaining explicit customer consent.
- Selcom credentials and live-merchant onboarding are not available in this repository. A developer with merchant access must provide the secrets through deployment configuration and perform sandbox/live verification.

## References

- [Selcom Developer Portal](https://developers.selcommobile.com/)
- Selcom's Checkout API documentation is available in the Developer Portal.
