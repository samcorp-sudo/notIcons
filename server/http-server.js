'use strict';

// API entry point: creates Polar checkouts, verifies payment webhooks, and protects admin actions.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { createDatabase } = require('./database');
const { getProduct, PRODUCTS, serializeProduct } = require('./catalog');
const { createPolarClient, getPolarProductId, validatePolarWebhook } = require('../payment-gateway/polar');
const { getEmailDeliveryStatus } = require('../payment-gateway/email-delivery');
const { validatePolarCheckout } = require('../validation/order');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const MAX_BODY_BYTES = 16 * 1024;
const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
const SESSION_COOKIE = 'admin_session';
const ADMIN_PASSWORD_HASH_BYTES = 64;
const scryptAsync = promisify(scrypt);
const CONTENT_TYPES = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml']
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function sameValue(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

async function hashAdminPassword(password) {
  const salt = randomBytes(16);
  const passwordHash = await scryptAsync(password, salt, ADMIN_PASSWORD_HASH_BYTES);
  return `scrypt$${salt.toString('base64url')}$${passwordHash.toString('base64url')}`;
}

async function verifyAdminPassword(password, storedHash) {
  const [algorithm, encodedSalt, encodedHash, extra] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !encodedSalt || !encodedHash || extra !== undefined) {
    return false;
  }

  const salt = Buffer.from(encodedSalt, 'base64url');
  const expectedHash = Buffer.from(encodedHash, 'base64url');
  if (salt.length !== 16 || expectedHash.length !== ADMIN_PASSWORD_HASH_BYTES) {
    return false;
  }

  const actualHash = await scryptAsync(password, salt, expectedHash.length);
  return timingSafeEqual(actualHash, expectedHash);
}

async function initializeAdminUser(database, username, password) {
  const existingAdmin = await database.get('SELECT id FROM admin_users LIMIT 1');
  if (existingAdmin) {
    return;
  }
  if (
    typeof username !== 'string' ||
    username.length === 0 ||
    typeof password !== 'string' ||
    password.length < 14
  ) {
    throw new Error('Set ADMIN_USERNAME and ADMIN_PASSWORD (at least 14 characters) to initialize the first admin account.');
  }

  await database.run(
    `INSERT INTO admin_users (id, username, password_hash, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO NOTHING`,
    'primary',
    username,
    await hashAdminPassword(password),
    new Date().toISOString()
  );
}

function getPublicBaseUrl(value, production) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      (production && url.protocol !== 'https:') ||
      (!production && url.protocol !== 'https:' && url.protocol !== 'http:')
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function getPolarUrl(value, production, expectedOrigin, requiresCheckoutId = false) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }
  if (requiresCheckoutId && value.split('{CHECKOUT_ID}').length !== 2) {
    return null;
  }

  try {
    const url = new URL(value.replace('{CHECKOUT_ID}', 'polar-checkout-id'));
    if (
      url.username ||
      url.password ||
      url.hash ||
      (expectedOrigin && url.origin !== expectedOrigin) ||
      (production && url.protocol !== 'https:') ||
      (!production && url.protocol !== 'https:' && url.protocol !== 'http:')
    ) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

function makeRateLimiter(limit, windowMs) {
  const attempts = new Map();

  return (key) => {
    const now = Date.now();
    const current = attempts.get(key);
    if (!current || current.windowStartedAt + windowMs <= now) {
      attempts.set(key, { count: 1, windowStartedAt: now });
      return true;
    }

    current.count += 1;
    return current.count <= limit;
  };
}

function readRawBody(request, maximumBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > maximumBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });

    request.on('error', reject);
    request.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'Webhook request body is too large.'));
        return;
      }
      resolve(Buffer.concat(chunks));
    });
  });
}

function readJsonBody(request) {
  const contentType = request.headers['content-type'] || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return Promise.reject(new HttpError(415, 'Send this request as JSON.'));
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });

    request.on('error', reject);
    request.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'Request body is too large.'));
        return;
      }

      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          reject(new HttpError(400, 'Send a JSON object.'));
          return;
        }
        resolve(body);
      } catch {
        reject(new HttpError(400, 'Request body must contain valid JSON.'));
      }
    });
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8'
  });
  response.end(JSON.stringify(payload));
}

function setSecurityHeaders(response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'"
  );
}

function getClientKey(request) {
  return request.socket.remoteAddress || 'unknown';
}

function parseCookies(request) {
  const cookieHeader = request.headers.cookie || '';
  const cookies = new Map();
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator > 0) {
      cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
    }
  }
  return cookies;
}

async function getAdminSession(request, database) {
  const sessionToken = parseCookies(request).get(SESSION_COOKIE);
  if (!sessionToken) {
    throw new HttpError(401, 'Sign in to access the admin area.');
  }

  const tokenHash = hashToken(sessionToken);
  const session = await database.get(
    'SELECT token_hash, csrf_hash, expires_at FROM admin_sessions WHERE token_hash = ?',
    tokenHash
  );

  if (!session || session.expires_at <= Date.now()) {
    if (session) {
      await database.run('DELETE FROM admin_sessions WHERE token_hash = ?', tokenHash);
    }
    throw new HttpError(401, 'Your admin session has expired. Sign in again.');
  }

  return session;
}

function requireCsrf(request, session) {
  const csrfToken = request.headers['x-csrf-token'];
  if (typeof csrfToken !== 'string' || !sameValue(hashToken(csrfToken), session.csrf_hash)) {
    throw new HttpError(403, 'The security token is missing or expired. Refresh your admin session.');
  }
}

function serializeOrder(order) {
  return {
    id: order.id,
    productId: order.product_id,
    productName: order.product_name,
    amountCents: order.amount_cents,
    currency: order.currency,
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    paymentReference: order.payment_reference,
    status: order.status,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    verifiedAt: order.verified_at
  };
}

async function getOrderAnalytics(database) {
  const [counts, revenueByCurrency, productPerformance] = await Promise.all([
    database.get(`
    SELECT
      COUNT(*) AS "totalOrders",
      SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS "paidOrders",
      SUM(CASE WHEN status = 'pending_payment' THEN 1 ELSE 0 END) AS "pendingPaymentOrders",
      SUM(CASE WHEN status = 'pending_verification' THEN 1 ELSE 0 END) AS "pendingVerificationOrders",
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS "rejectedOrders"
    FROM orders
  `),
    database.all(`
    SELECT currency, COUNT(*) AS "paidOrders", SUM(amount_cents) AS "revenueCents"
    FROM orders
    WHERE status = 'paid'
    GROUP BY currency
    ORDER BY currency
  `),
    database.all(`
    SELECT
      product_id AS "productId",
      product_name AS "productName",
      currency,
      COUNT(*) AS "totalOrders",
      SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS "paidOrders",
      SUM(CASE WHEN status = 'paid' THEN amount_cents ELSE 0 END) AS "revenueCents"
    FROM orders
    GROUP BY product_id, product_name, currency
    ORDER BY "paidOrders" DESC, "totalOrders" DESC, product_name
  `)
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const firstDay = new Date(`${today}T00:00:00.000Z`);
  firstDay.setUTCDate(firstDay.getUTCDate() - 6);
  const periodStart = firstDay.toISOString().slice(0, 10);
  const salesDays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(firstDay);
    day.setUTCDate(day.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });
  const dailySales = await database.all(`
    SELECT
      date(verified_at) AS date,
      currency,
      COUNT(*) AS "paidOrders",
      SUM(amount_cents) AS "revenueCents"
    FROM orders
    WHERE status = 'paid' AND date(verified_at) BETWEEN ? AND ?
    GROUP BY date(verified_at), currency
    ORDER BY date(verified_at), currency
  `, periodStart, today);

  return {
    totalOrders: counts.totalOrders,
    paidOrders: counts.paidOrders || 0,
    pendingPaymentOrders: counts.pendingPaymentOrders || 0,
    pendingVerificationOrders: counts.pendingVerificationOrders || 0,
    rejectedOrders: counts.rejectedOrders || 0,
    revenueByCurrency,
    productPerformance,
    periodStart,
    periodEnd: today,
    salesDays,
    dailySales
  };
}

function setSessionCookie(response, token, secureCookies) {
  const secure = secureCookies ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_LIFETIME_MS / 1000}${secure}`
  );
}

function clearSessionCookie(response, secureCookies) {
  const secure = secureCookies ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`
  );
}

function sendStaticFile(response, pathname) {
  const requestedPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const relativePath = path.extname(requestedPath) ? requestedPath : `${requestedPath}.html`;
  const fullPath = path.resolve(PROJECT_ROOT, relativePath);
  const pathFromRoot = path.relative(PROJECT_ROOT, fullPath);
  if (pathFromRoot.startsWith('..') || path.isAbsolute(pathFromRoot)) {
    throw new HttpError(404, 'Page not found.');
  }

  const contentType = CONTENT_TYPES.get(path.extname(fullPath).toLowerCase());
  if (!contentType || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new HttpError(404, 'Page not found.');
  }

  response.writeHead(200, {
    'Cache-Control': 'no-cache',
    'Content-Type': contentType
  });
  fs.createReadStream(fullPath).pipe(response);
}

function createServer(options = {}) {
  const adminUsername = Object.hasOwn(options, 'adminUsername') ? options.adminUsername : process.env.ADMIN_USERNAME;
  const adminPassword = Object.hasOwn(options, 'adminPassword') ? options.adminPassword : process.env.ADMIN_PASSWORD;

  const databaseOptions = Object.hasOwn(options, 'dbPath')
    ? { dbPath: options.dbPath }
    : {
        databaseUrl: options.databaseUrl || process.env.DATABASE_URL,
        dbPath: process.env.ORDERS_DB_PATH || path.join(PROJECT_ROOT, 'api', 'data', 'orders.sqlite')
      };
  const databasePromise = createDatabase(databaseOptions).then(async (database) => {
    await initializeAdminUser(database, adminUsername, adminPassword);
    return database;
  });
  const vercelEnvironment = process.env.VERCEL_ENV;
  const runtimeEnvironment = vercelEnvironment
    ? (vercelEnvironment === 'production' ? 'production' : 'development')
    : options.nodeEnv || process.env.NODE_ENV;
  const production = runtimeEnvironment === 'production';
  const polarProductIds = new Map(PRODUCTS.map((product) => {
    const configuredId = Object.hasOwn(options, 'polarProductIds')
      ? (options.polarProductIds && options.polarProductIds[product.id]) || null
      : undefined;
    return [product.id, getPolarProductId(product.id, configuredId)];
  }));
  const polarAccessToken = Object.hasOwn(options, 'polarAccessToken')
    ? options.polarAccessToken
    : process.env.POLAR_ACCESS_TOKEN;
  const polarClient = options.polarClient || (
    polarAccessToken ? createPolarClient(polarAccessToken, production ? 'production' : 'sandbox') : null
  );
  const polarWebhookSecret = Object.hasOwn(options, 'polarWebhookSecret')
    ? options.polarWebhookSecret
    : process.env.POLAR_WEBHOOK_SECRET;
  const webhookValidator = options.validatePolarWebhook || validatePolarWebhook;
  const vercelBaseUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  const configuredPublicBaseUrl = getPublicBaseUrl(
    Object.hasOwn(options, 'publicBaseUrl') ? options.publicBaseUrl : process.env.APP_BASE_URL || vercelBaseUrl,
    production
  );
  const configuredSuccessUrl = Object.hasOwn(options, 'polarSuccessUrl')
    ? options.polarSuccessUrl
    : process.env.POLAR_SUCCESS_URL;
  const successUrlOrigin = configuredSuccessUrl
    ? getPolarUrl(configuredSuccessUrl, production, null, true)
    : null;
  const publicBaseUrl = configuredPublicBaseUrl ||
    (successUrlOrigin ? new URL(successUrlOrigin.replace('{CHECKOUT_ID}', 'polar-checkout-id')).origin : null) ||
    (!production ? 'http://127.0.0.1:4174' : null);
  const successUrl = getPolarUrl(
    configuredSuccessUrl || (publicBaseUrl ? `${publicBaseUrl}/checkout/success?checkout_id={CHECKOUT_ID}` : null),
    production,
    publicBaseUrl,
    true
  );
  const returnUrl = getPolarUrl(
    Object.hasOwn(options, 'polarReturnUrl') ? options.polarReturnUrl : process.env.POLAR_RETURN_URL || (publicBaseUrl && `${publicBaseUrl}/checkout`),
    production,
    publicBaseUrl
  );
  const allowOrderRequest = makeRateLimiter(10, 15 * 60 * 1000);
  const allowLogin = makeRateLimiter(5, 15 * 60 * 1000);
  const secureCookies = production || Boolean(process.env.VERCEL);

  const handleRequest = async (request, response) => {
    setSecurityHeaders(response);

    try {
      const database = await databasePromise;
      let pathname;
      try {
        pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      } catch {
        throw new HttpError(400, 'Request path is invalid.');
      }

      if (request.method === 'GET' && pathname === '/api/health') {
        sendJson(response, 200, { status: 'ok' });
        return;
      }

      if (request.method === 'GET' && pathname === '/api/catalog') {
        sendJson(response, 200, { products: PRODUCTS.map(serializeProduct) });
        return;
      }

      if (request.method === 'GET' && pathname === '/checkout/success') {
        sendStaticFile(response, '/checkout-success.html');
        return;
      }

      if (request.method === 'POST' && pathname === '/api/webhooks/polar') {
        if (!polarWebhookSecret) {
          throw new HttpError(503, 'Polar webhook verification is not configured.');
        }

        const rawBody = await readRawBody(request, MAX_WEBHOOK_BODY_BYTES);
        const webhookHeaders = {};
        for (const name of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
          const value = request.headers[name];
          if (typeof value === 'string') {
            webhookHeaders[name] = value;
          }
        }

        let event;
        try {
          event = await webhookValidator(rawBody, webhookHeaders, polarWebhookSecret);
        } catch {
          throw new HttpError(403, 'Polar webhook signature could not be verified.');
        }

        if (event.type !== 'order.created' && event.type !== 'order.paid') {
          sendJson(response, 200, { received: true });
          return;
        }

        const paidOrder = event.data;
        if (paidOrder.paid !== true || paidOrder.status !== 'paid') {
          sendJson(response, 200, { received: true });
          return;
        }
        const metadataOrderId = typeof paidOrder.metadata?.noticons_order_id === 'string'
          ? paidOrder.metadata.noticons_order_id
          : '';
        const order = metadataOrderId && /^[a-f0-9]{32}$/i.test(metadataOrderId)
          ? await database.get('SELECT * FROM orders WHERE id = ?', metadataOrderId)
          : typeof paidOrder.checkout_id === 'string'
            ? await database.get('SELECT * FROM orders WHERE polar_checkout_id = ?', paidOrder.checkout_id)
            : null;
        if (!order) {
          throw new HttpError(503, 'The Polar payment could not yet be matched to an order.');
        }

        const expectedPolarProductId = polarProductIds.get(order.product_id);
        const paymentMatchesOrder = paidOrder.paid === true &&
          paidOrder.status === 'paid' &&
          typeof paidOrder.checkout_id === 'string' &&
          (!order.polar_checkout_id || paidOrder.checkout_id === order.polar_checkout_id) &&
          paidOrder.product_id === expectedPolarProductId &&
          paidOrder.subtotal_amount === order.amount_cents &&
          typeof paidOrder.currency === 'string' &&
          paidOrder.currency.toLowerCase() === order.currency.toLowerCase();
        if (!paymentMatchesOrder) {
          console.error('Polar paid webhook did not match its stored order:', order.id);
          sendJson(response, 200, { received: true, ignored: true });
          return;
        }

        if (order.status === 'paid') {
          sendJson(response, 200, { received: true, duplicate: true });
          return;
        }

        const verifiedAt = new Date().toISOString();
        const updateResult = await database.run(`
          UPDATE orders
          SET status = 'paid', polar_checkout_id = COALESCE(polar_checkout_id, ?),
              verified_at = ?, updated_at = ?
          WHERE id = ? AND status = 'pending_payment'
            AND (polar_checkout_id IS NULL OR polar_checkout_id = ?)
        `, paidOrder.checkout_id, verifiedAt, verifiedAt, order.id, paidOrder.checkout_id);
        if (updateResult.changes === 0) {
          const currentOrder = await database.get('SELECT status FROM orders WHERE id = ?', order.id);
          if (currentOrder?.status !== 'paid') {
            throw new HttpError(503, 'The Polar payment could not yet be applied to its order.');
          }
        }

        sendJson(response, 200, { received: true });
        return;
      }

      if (request.method === 'POST' && (pathname === '/api/checkout' || pathname === '/api/orders')) {
        if (!allowOrderRequest(getClientKey(request))) {
          throw new HttpError(429, 'Too many order attempts. Try again later.');
        }

        const body = await readJsonBody(request);
        const validation = validatePolarCheckout(body, getProduct);
        if (!validation.valid) {
          throw new HttpError(400, validation.error);
        }
        const { product, customerName, customerEmail } = validation.value;
        const polarProductId = polarProductIds.get(product.id);
        if (!polarClient || !polarProductId || !successUrl || !returnUrl) {
          throw new HttpError(503, 'Online card checkout is not configured yet. Please try again later.');
        }

        const orderId = randomBytes(16).toString('hex');
        const createdAt = new Date().toISOString();
        await database.run(`
          INSERT INTO orders (
            id, product_id, product_name, amount_cents, currency, customer_name,
            customer_email, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?)
        `,
          orderId,
          product.id,
          product.name,
          product.amountCents,
          product.currency,
          customerName,
          customerEmail,
          createdAt,
          createdAt
        );

        let checkout;
        try {
          checkout = await polarClient.checkouts.create({
            products: [polarProductId],
            ...(customerName ? { customer_name: customerName } : {}),
            ...(customerEmail ? { customer_email: customerEmail } : {}),
            success_url: successUrl,
            return_url: returnUrl,
            allow_discount_codes: true,
            require_billing_address: false,
            metadata: { noticons_order_id: orderId }
          });
        } catch (error) {
          console.error('Polar checkout creation failed:', error.message);
          throw new HttpError(502, 'We could not start card checkout. Please try again later.');
        }

        let checkoutUrl;
        try {
          checkoutUrl = new URL(checkout.url);
        } catch {
          console.error('Polar returned an invalid checkout URL for order:', orderId);
          throw new HttpError(502, 'We could not start card checkout. Please try again later.');
        }
        if (
          checkoutUrl.protocol !== 'https:' ||
          (checkoutUrl.hostname !== 'polar.sh' && !checkoutUrl.hostname.endsWith('.polar.sh')) ||
          checkoutUrl.username ||
          checkoutUrl.password ||
          typeof checkout.id !== 'string'
        ) {
          console.error('Polar returned an unexpected checkout response for order:', orderId);
          throw new HttpError(502, 'We could not start card checkout. Please try again later.');
        }
        await database.run(`
          UPDATE orders SET polar_checkout_id = ?, updated_at = ?
          WHERE id = ? AND status = 'pending_payment'
        `, checkout.id, new Date().toISOString(), orderId);

        sendJson(response, 201, { url: checkoutUrl.toString() });
        return;
      }

      const checkoutMatch = pathname.match(/^\/api\/checkout\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i);
      if (request.method === 'GET' && checkoutMatch) {
        const checkoutId = checkoutMatch[1];
        const order = await database.get('SELECT * FROM orders WHERE polar_checkout_id = ?', checkoutId);
        if (!order) {
          throw new HttpError(404, 'Checkout not found.');
        }
        if (!polarClient) {
          throw new HttpError(503, 'Checkout verification is not configured.');
        }

        let checkout;
        try {
          checkout = await polarClient.checkouts.get(checkoutId);
        } catch (error) {
          console.error('Polar checkout verification failed:', error.message);
          throw new HttpError(502, 'We could not verify this checkout yet. Please try again.');
        }

        const checkoutSucceeded = checkout.id === checkoutId &&
          checkout.status === 'succeeded' &&
          checkout.product_id === polarProductIds.get(order.product_id);
        if (checkoutSucceeded && order.status !== 'paid') {
          const verifiedAt = new Date().toISOString();
          await database.run(`
            UPDATE orders SET status = 'paid', verified_at = ?, updated_at = ?
            WHERE id = ? AND status = 'pending_payment'
          `, verifiedAt, verifiedAt, order.id);
        }

        sendJson(response, 200, {
          status: checkoutSucceeded ? 'succeeded' : 'pending',
          product: {
            id: order.product_id,
            name: order.product_name,
            amountCents: order.amount_cents,
            currency: order.currency
          }
        });
        return;
      }

      const orderStatusMatch = pathname.match(/^\/api\/orders\/([a-f0-9]{32})\/status$/i);
      if (request.method === 'GET' && orderStatusMatch) {
        const order = await database.get('SELECT product_id, product_name, amount_cents, currency, status FROM orders WHERE id = ?', orderStatusMatch[1]);
        if (!order) {
          throw new HttpError(404, 'Order not found.');
        }
        sendJson(response, 200, {
          orderId: orderStatusMatch[1],
          product: {
            id: order.product_id,
            name: order.product_name,
            amountCents: order.amount_cents,
            currency: order.currency
          },
          status: order.status
        });
        return;
      }

      if (request.method === 'POST' && pathname === '/api/admin/login') {
        if (!allowLogin(getClientKey(request))) {
          throw new HttpError(429, 'Too many sign-in attempts. Try again in 15 minutes.');
        }

        const body = await readJsonBody(request);
        const username = typeof body.username === 'string' ? body.username : '';
        const password = typeof body.password === 'string' ? body.password : '';
        const admin = await database.get('SELECT password_hash FROM admin_users WHERE username = ?', username);
        if (!admin || !(await verifyAdminPassword(password, admin.password_hash))) {
          throw new HttpError(401, 'Username or password is incorrect.');
        }

        const sessionToken = randomBytes(32).toString('base64url');
        const csrfToken = randomBytes(32).toString('base64url');
        const expiresAt = Date.now() + SESSION_LIFETIME_MS;
        await database.run('DELETE FROM admin_sessions WHERE expires_at <= ?', Date.now());
        await database.run(
          'INSERT INTO admin_sessions (token_hash, csrf_hash, expires_at) VALUES (?, ?, ?)',
          hashToken(sessionToken),
          hashToken(csrfToken),
          expiresAt
        );
        setSessionCookie(response, sessionToken, secureCookies);
        sendJson(response, 200, { csrfToken, expiresAt });
        return;
      }

      if (pathname.startsWith('/api/admin/')) {
        const session = await getAdminSession(request, database);

        if (request.method === 'GET' && pathname === '/api/admin/session') {
          const csrfToken = randomBytes(32).toString('base64url');
          await database.run(
            'UPDATE admin_sessions SET csrf_hash = ? WHERE token_hash = ?',
            hashToken(csrfToken),
            session.token_hash
          );
          sendJson(response, 200, { csrfToken, expiresAt: session.expires_at });
          return;
        }

        if (request.method === 'POST' && pathname === '/api/admin/logout') {
          requireCsrf(request, session);
          await database.run('DELETE FROM admin_sessions WHERE token_hash = ?', session.token_hash);
          clearSessionCookie(response, secureCookies);
          sendJson(response, 200, { status: 'signed_out' });
          return;
        }

        if (request.method === 'GET' && pathname === '/api/admin/orders') {
          const url = new URL(request.url, 'http://localhost');
          const status = url.searchParams.get('status');
          const allowedStatuses = new Set(['pending_payment', 'pending_verification', 'paid', 'rejected']);
          if (status && !allowedStatuses.has(status)) {
            throw new HttpError(400, 'Order status filter is invalid.');
          }

          const rows = status
            ? await database.all('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT 100', status)
            : await database.all('SELECT * FROM orders ORDER BY created_at DESC LIMIT 100');
          sendJson(response, 200, {
            orders: rows.map(serializeOrder),
            analytics: await getOrderAnalytics(database),
            emailDelivery: getEmailDeliveryStatus()
          });
          return;
        }

        const orderStatusMatch = pathname.match(/^\/api\/admin\/orders\/([a-f0-9]{32})$/i);
        if (request.method === 'PATCH' && orderStatusMatch) {
          requireCsrf(request, session);
          const body = await readJsonBody(request);
          if (body.status !== 'paid' && body.status !== 'rejected') {
            throw new HttpError(400, 'Choose paid or rejected when reviewing a legacy payment.');
          }

          const now = new Date().toISOString();
          const result = body.status === 'paid'
            ? await database.run(`
                UPDATE orders SET status = 'paid', verified_at = ?, updated_at = ?
                WHERE id = ? AND status = 'pending_verification'
              `, now, now, orderStatusMatch[1])
            : await database.run(`
                UPDATE orders SET status = 'rejected', updated_at = ?
                WHERE id = ? AND status = 'pending_verification'
              `, now, orderStatusMatch[1]);

          if (result.changes === 0) {
            throw new HttpError(409, 'Only orders awaiting verification can be reviewed.');
          }

          const order = await database.get('SELECT * FROM orders WHERE id = ?', orderStatusMatch[1]);
          sendJson(response, 200, {
            order: serializeOrder(order),
            emailDelivery: getEmailDeliveryStatus()
          });
          return;
        }

        throw new HttpError(404, 'Admin API route not found.');
      }

      if (pathname.startsWith('/api/')) {
        throw new HttpError(404, 'API route not found.');
      }

      if (request.method === 'GET') {
        if (/\.html$/i.test(pathname)) {
          const requestUrl = new URL(request.url, 'http://localhost');
          const cleanPath = pathname.slice(0, -'.html'.length);
          const location = cleanPath === '/index' ? '/' : cleanPath;
          const redirectTarget = new URL(`${location}${requestUrl.search}`, 'http://noticons.invalid');
          if (redirectTarget.origin !== 'http://noticons.invalid') {
            throw new HttpError(400, 'Redirect path is invalid.');
          }
          response.writeHead(308, {
            'Cache-Control': 'no-store',
            Location: `${redirectTarget.pathname}${redirectTarget.search}`
          });
          response.end();
          return;
        }
        sendStaticFile(response, pathname);
        return;
      }
      throw new HttpError(405, 'Method not allowed.');
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }

      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }

      console.error('Request failed:', error);
      sendJson(response, 500, { error: 'The server could not complete this request.' });
    }
  };
  const server = http.createServer(handleRequest);

  server.databaseReady = databasePromise;
  server.handleRequest = handleRequest;
  server.on('close', () => {
    databasePromise.then((database) => database.close()).catch((error) => {
      console.error('Database shutdown failed:', error.message);
    });
  });
  return server;
}

if (require.main === module) {
  let server;
  try {
    server = createServer();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }

  if (server) {
    const port = Number(process.env.PORT || 4174);
    const host = process.env.HOST || '127.0.0.1';
    server.databaseReady
      .then(() => {
        server.listen(port, host, () => {
          console.log(`notIcons server listening on http://${host}:${port}`);
        });
      })
      .catch((error) => {
        console.error('Database startup failed:', error.message);
        process.exitCode = 1;
        server.close();
      });
  }
}

module.exports = { createServer };
