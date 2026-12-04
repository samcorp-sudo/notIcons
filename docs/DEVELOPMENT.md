# notIcons developer guide

**Added:** 2026-11-28 20:12:07 +08:00

This guide is an addition to the project. Existing documentation files are left in place.

## Current payment setup — Polar

The storefront creates hosted checkouts with the official `@polar-sh/sdk`. Configure `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, and the matching `POLAR_PRODUCT_ID_*` value for each product you intend to sell. `POLAR_SUCCESS_URL` may be set to an absolute URL containing the literal `{CHECKOUT_ID}` placeholder; otherwise the API builds `/checkout/success?checkout_id={CHECKOUT_ID}` from `APP_BASE_URL` (or `http://127.0.0.1:4174` for local development). `POLAR_RETURN_URL` controls the hosted checkout's back button and defaults to `/checkout.html`.

The API uses Polar's sandbox outside `NODE_ENV=production` and production credentials in production. It stores orders before redirecting, verifies checkout status on the success page, and confirms paid orders through signed `order.created` or `order.paid` webhooks at `/api/webhooks/polar`. Configure that webhook in Polar and use its signing secret for `POLAR_WEBHOOK_SECRET`.

Customer authentication and subscriptions are not implemented. Checkout metadata uses the server-generated order ID, not a client-supplied user ID. Email delivery remains manual.

## Privacy, consent, and storefront dependencies

The storefront collects only the required delivery email and an optional name for a checkout. It sends those details to Polar and stores the order record in Neon. The contact form prepares a message in the visitor's own email application; it does not submit form contents to the site. The placeholder newsletter was removed because no mailing-list provider or subscription-management flow is configured.

Google Fonts and advertising pixels are not used. Vercel Web Analytics is loaded only after explicit visitor opt-in; it records page views and provider-described browser/device/approximate-region details for aggregate traffic insights. The order-status page removes `checkout_id` from the URL before loading the analytics script, and the storefront sends no custom analytics events. The analytics choice, theme, and privacy-notice preferences use browser `localStorage`; the admin area uses an essential HTTP-only session cookie. Visitors can change the analytics choice through the footer privacy settings.

Server-side integrations are limited to the Polar SDK for hosted checkout and webhook validation, `pg` for PostgreSQL, and `@vercel/functions` for serverless database-pool lifecycle handling. `@neon/config` is used by `neon.ts` for project configuration. The legal pages describe Vercel, Neon, and Polar as providers. The HTML Vercel Analytics script requires Web Analytics to be enabled in the Vercel project dashboard and the site to be redeployed. Review data practices and update consent and disclosures before adding other third-party browser resources.

Checkout requires the buyer to confirm they are at least 18 and accept the Terms of Service and asset license; the API rejects requests without both confirmations. Privacy requests and manual unsubscribe requests go to `support@noticons.com`. The operator's full legal name and street address must be supplied before the policy pages are treated as final.

## Project layout

- `index.html`, `about.html`, `contact.html`, and `checkout.html` are the browser pages.
- `pages/admin.html` is the private-facing admin interface. The API requires sign-in before it returns order data.
- `css/main.css` contains shared storefront styles; `css/pages.css` contains information, checkout, and admin page styles.
- `js/` contains browser-only behavior: shared navigation, contact validation, checkout requests, admin requests, and the placeholder newsletter handler.
- `api/` contains the Vercel catch-all function. Shared HTTP server, database, and catalog code live in `server/`, with integration tests under `tests/`.
- `data/catalog.json` is the shared product list used by both the checkout page and the server-side API.
- `payment-gateway/polar.js` configures the official Polar SDK and verifies webhook signatures.
- `validation/order.js` contains checkout input validation, separate from database and HTTP handling.
- `payment-gateway/email-delivery.js` explicitly reports that automatic delivery is not configured.
- `assets/` contains static artwork and purchased icon files.
- `docs/` contains developer notes. Keep this guide and append dated notes rather than replacing older documentation.

## Run locally

1. Use Node.js 22.13 or newer (the local server uses Node's built-in `node:sqlite`).
2. Copy `.env.example` to `.env`.
3. Replace `ADMIN_USERNAME` and `ADMIN_PASSWORD` with private values. The password must be at least 14 characters. On the first startup only, these values create the admin account in the database; its password is stored as a scrypt hash. Later logins use the database account, and changing these environment variables does not overwrite it. Do not commit `.env`.
4. Configure the Polar environment variables described above and set the product IDs only for icon sets you are ready to sell.
5. Run `npm start` and open `http://127.0.0.1:4174`.
6. Open `http://127.0.0.1:4174/pages/admin.html` and sign in with the configured admin credentials.
7. Run `npm test` for the API checks.

The local order database is created at `api/data/orders.sqlite`. Back it up securely and restrict access to the server and its backups because it contains customer names and email addresses.

## Historical Wise QR flow (superseded)

The following describes the earlier QR prototype. It is retained for documentation history and is not the active payment flow.

1. The browser requests the catalog; the API owns product prices and ignores client-supplied prices.
2. The API validates the product, name, and email, then stores an order as `pending_payment`.
3. The customer scans the configured Wise QR and submits a transfer reference. The API updates the order to `pending_verification`.
4. Sign in to Wise independently, check that the transfer and amount match, then mark the order paid or reject the reference in the admin page.
5. The current email-delivery module is intentionally not connected. After verification, fulfill the order manually until a trusted email provider and actual deliverable icon files are configured.

Do not treat a submitted reference as proof of payment. The project has no Wise API verification or webhook. Never put payment secrets or admin passwords in browser JavaScript.

## Contact page status

The contact form currently validates fields in the browser only. It does not submit, email, or save the message. Connect a server-side contact endpoint or trusted form provider before changing the page to imply messages are delivered.

## Deploy the full app to Vercel

The repository's `vercel.json` builds a whitelisted static site into `public/` and routes `/checkout/success` to the confirmation page. The build does not copy server code, environment files, or SQLite databases into the public output. Vercel exposes root, admin, and checkout catch-all Node.js Function routes under `api/`; these delegate to the shared server handler, with server modules and tests kept outside that directory.

Use the repository root as the Vercel Root Directory, Node.js 22.13 or newer, and `npm install` as the install command. The build command is `npm run build`; the output directory is `public` and is set by `vercel.json`.

Configure these Vercel environment variables:

- `DATABASE_URL`: pooled Neon PostgreSQL connection string. Vercel must use PostgreSQL; its function filesystem is not a persistent SQLite database.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD`: used to create the first admin account if the database has none; the password must be at least 14 characters. The database account is authoritative afterward, and changing these variables does not reset its password.
- `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, and each `POLAR_PRODUCT_ID_*` for products you sell.
- `NODEJS_HELPERS=0`: disable Vercel's request helpers so the API can read raw request streams, including Polar webhook bodies used for signature verification.
- `APP_BASE_URL` is optional. When unset, the API derives the deployment origin from Vercel's `VERCEL_URL`. Public pages use clean URLs such as `/checkout` and `/about`; Vercel redirects old `.html` paths.
- Set `APP_BASE_URL`, `POLAR_SUCCESS_URL`, and `POLAR_RETURN_URL` for Production only if you want explicit URLs. When unset, the API derives the origin from Vercel's `VERCEL_URL`. The success URL must preserve the literal uppercase `{CHECKOUT_ID}`, for example `https://your-domain.example/checkout/success?checkout_id={CHECKOUT_ID}`. The return URL should point to `https://your-domain.example/checkout`.

Use sandbox Polar credentials/product IDs for Preview deployments and live credentials/product IDs for Production. The API selects the sandbox for Preview and live Polar for Production. Configure the Polar webhook to call `https://your-domain.example/api/webhooks/polar`.

If existing local orders need to be retained, migrate them to Neon with `npm run db:migrate-sqlite` before deploying; the migration command uses a direct Neon connection, while the app uses the pooled `DATABASE_URL`.

## Before deployment

- Configure HTTPS and run with `NODE_ENV=production` so the admin session cookie uses the `Secure` attribute.
- Set a unique admin username and long password through the deployment environment; never use the example credentials.
- Keep the SQLite database and backups private and outside any public static hosting bucket.
- Configure Polar production credentials, product IDs, success/return URLs, and the signed webhook before accepting orders.
- Configure and test a trusted email sender and the purchased icon download files before promising automatic delivery.
- Review data retention, privacy, and local legal requirements for customer information and manual payments.
- Run `npm test` after changing the API, catalog, or checkout flow.

## Checkout catalog note — added 2026-11-29 13:10:06 +08:00

The checkout page reads the shared `data/catalog.json` file directly, so icon sets and prices can display on static previews. Placing an order still requires the Node API (`npm start`); a static-only server cannot create or track orders.

## Static preview versus app server — added 2026-11-29 13:11:56 +08:00

VS Code Live Server and Python's `http.server` serve files only; they do not implement `/api/orders` or the admin endpoints. The Node application defaults to port `4174` to avoid a static preview already using `4173`. After setting up `.env`, run `npm start` and open the Node server's URL, not the static preview URL.

## Checkout product descriptions — added 2026-11-29 13:28:59 +08:00

The shared catalog includes a short description for each icon set. Checkout shows each description beside its price; the server continues to own the catalog and checkout amount.

## Historical Wise payment-link setup (superseded)

Payment links are stored in the ignored `.env` file as product-specific variables (for example, `WISE_CARD_PAYMENT_URL_ESSENTIALS`), never in HTML, JavaScript, or the shared catalog. The order API derives the selected product from the server-owned catalog and returns only a local `/api/orders/{id}/pay` path; the server maps that order to its configured Wise URL and redirects. A browser cannot choose or replace the destination for other customers.

Wise checkout URLs are customer-facing links, not credentials: the destination will be visible when the browser follows the redirect. Keep `.env` and server access private, do not put real payment URLs in tracked files, and use only Wise-owned HTTPS URLs. Only configured product links can be purchased.

## Admin dashboard analytics — added 2026-11-29 13:38:01 +08:00

The authenticated admin orders response includes all-time order counts, verified revenue grouped by currency, per-product order performance, and a seven-calendar-day revenue trend based on `verified_at` in UTC. Revenue includes only orders confirmed as paid; pending checkouts are not counted as sales. The recent-order list remains capped at 100 records, while analytics aggregate across the full order history. The browser renders these metrics without an external chart service or library.

## Admin dashboard visual refresh — added 2026-11-29 13:45:12 +08:00

The admin page uses a responsive light dashboard layout inspired by the supplied reference: sidebar navigation, summary cards, an order-status chart, a seven-day sales chart, recent-order and product-performance tables, and order search. Widgets are limited to data available in this app; visitor counts, messages, member chat, ratings, and other unavailable data are not fabricated. Payment review actions remain protected by the authenticated API.

## Neon PostgreSQL database — added 2026-11-29 14:13:05 +08:00

The Node API uses the `pg` connection pool and `DATABASE_URL` when present; Neon pooled URLs are intended for application queries. Without `DATABASE_URL`, local development and tests continue to use SQLite. The versioned Postgres schema lives in `server/migrations/001_initial_schema.sql` and is initialized idempotently when the API starts.

To copy existing local orders to Neon, run `npm run db:migrate-sqlite`. This reads `api/data/orders.sqlite`, uses a direct Neon connection (it removes `-pooler` from the supplied endpoint unless `DATABASE_URL_UNPOOLED` is set), preserves matching Neon order IDs without overwriting them, and does not copy admin sessions. Keep the connection string in ignored `.env`; do not commit it. The Neon CLI project is linked in ignored `.neon`; `neon deploy` still requires a separate `neon login` because this workspace could not start the browser sign-in.
