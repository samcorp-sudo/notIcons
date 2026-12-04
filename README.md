# notIcons

Private storefront for downloadable SVG icon collections. The project includes a static storefront, a Node.js API for checkout and order management, and an admin dashboard.

## Features

- Product catalog shared between the storefront and server; prices are server-owned.
- Hosted checkout and signed webhooks through Polar.
- Admin sign-in, order review, and sales analytics.
- SQLite for local development and tests; Neon PostgreSQL for Vercel deployments.
- Responsive, static HTML/CSS/JavaScript pages.

## Get started

### Requirements

- Node.js 22.13 or newer
- npm

### Local development

1. Install dependencies:

   ```sh
   npm ci
   ```

2. Create a private, untracked `.env` file in the repository root. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD`; use a password of at least 14 characters. Add Polar sandbox credentials and product IDs if you need to exercise checkout locally. Never commit `.env` or `.env.example`.

3. Start the app:

   ```sh
   npm start
   ```

4. Open the storefront at <http://127.0.0.1:4174> or the admin dashboard at <http://127.0.0.1:4174/pages/admin.html>.

Without `DATABASE_URL`, local development uses SQLite at `api/data/orders.sqlite`. The first startup creates the admin account from `ADMIN_USERNAME` and `ADMIN_PASSWORD` if no account exists yet. After that, the database account is authoritative; changing those environment variables does not reset its password.

## Common commands

| Command | Purpose |
| --- | --- |
| `npm start` | Start the local Node.js server |
| `npm test` | Run the automated test suite |
| `npm run build` | Check server files and generate the Vercel static output in `public/` |
| `npm run db:migrate-sqlite` | Migrate local SQLite orders to PostgreSQL |

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html`, `checkout.html`, and other root HTML files | Storefront and customer-facing pages |
| `pages/admin.html` | Admin dashboard UI |
| `css/`, `js/`, `assets/` | Styles, browser behavior, and static assets |
| `data/catalog.json` | Server-owned product catalog and prices |
| `server/` | HTTP server, database adapters, and SQL migrations |
| `api/` | Vercel function routes that delegate to the shared server handler |
| `payment-gateway/`, `validation/` | Payment-provider integration and request validation |
| `tests/` | Automated tests |
| `docs/DEVELOPMENT.md` | Detailed configuration, data, and deployment notes |

## Deployment

The app is configured for Vercel from the repository root. `vercel.json` sets `npm run build` as the build command and `public/` as the static output directory. Vercel deployments need a persistent PostgreSQL database; configure a pooled Neon `DATABASE_URL` for application traffic.

Configure admin credentials, Polar access and webhook credentials, and product IDs in the Vercel environment settings. Use sandbox credentials for Preview deployments and production credentials for Production. See [the developer guide](docs/DEVELOPMENT.md) for all environment variables, webhook setup, and migration details.

## Security

Keep `.env` and `.env.example` out of commits, even in this private repository. Do not put database URLs, admin passwords, Polar credentials, or customer data in source files or issue reports. Use the repository's deployment environment settings for production secrets.
