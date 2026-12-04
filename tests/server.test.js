'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createServer } = require('../server/http-server');
const { createDatabase } = require('../server/database');

const ADMIN_USERNAME = 'test-admin';
const ADMIN_PASSWORD = 'a-private-test-password-2026';
const POLAR_PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const POLAR_CHECKOUT_ID = '22222222-2222-4222-8222-222222222222';

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

test('Polar checkout is created, verified, and persisted from a signed order webhook', async (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'noticons-api-'));
  let checkoutStatus = 'open';
  let checkoutRequest;
  let webhookEvent;
  let rejectWebhook = false;
  const polarClient = {
    checkouts: {
      async create(request) {
        checkoutRequest = request;
        return {
          id: POLAR_CHECKOUT_ID,
          url: 'https://checkout.polar.sh/session/example'
        };
      },
      async get(id) {
        assert.equal(id, POLAR_CHECKOUT_ID);
        return {
          id,
          status: checkoutStatus,
          product_id: POLAR_PRODUCT_ID
        };
      }
    }
  };
  const server = createServer({
    dbPath: path.join(temporaryDirectory, 'orders.sqlite'),
    adminUsername: ADMIN_USERNAME,
    adminPassword: ADMIN_PASSWORD,
    polarClient,
    polarProductIds: { essentials: POLAR_PRODUCT_ID },
    polarWebhookSecret: 'test-webhook-secret',
    validatePolarWebhook: async () => {
      if (rejectWebhook) {
        throw new Error('invalid signature');
      }
      return webhookEvent;
    },
    publicBaseUrl: 'https://noticons.example',
    polarSuccessUrl: 'https://noticons.example/checkout/success?checkout_id={CHECKOUT_ID}',
    polarReturnUrl: 'https://noticons.example/checkout',
    nodeEnv: 'production'
  });
  const baseUrl = await listen(server);
  t.after(async () => {
    await close(server);
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  const invalidProduct = await fetch(`${baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'not-a-product' })
  });
  assert.equal(invalidProduct.status, 400);

  const missingConsents = await fetch(`${baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'essentials', customerEmail: 'buyer@example.com' })
  });
  assert.equal(missingConsents.status, 400);
  assert.match((await missingConsents.json()).error, /at least 18 and accept/);

  const checkoutResponse = await fetch(`${baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productId: 'essentials',
      customerName: 'Test Buyer',
      email: 'buyer@example.com',
      ageConfirmed: true,
      termsAccepted: true,
      userId: 'untrusted-client-user-id'
    })
  });
  assert.equal(checkoutResponse.status, 201);
  const checkoutPayload = await checkoutResponse.json();
  assert.deepEqual(checkoutPayload, { url: 'https://checkout.polar.sh/session/example' });
  assert.equal(checkoutRequest.products[0], POLAR_PRODUCT_ID);
  assert.equal(checkoutRequest.success_url, 'https://noticons.example/checkout/success?checkout_id={CHECKOUT_ID}');
  assert.equal(checkoutRequest.return_url, 'https://noticons.example/checkout');
  assert.equal(checkoutRequest.customer_name, 'Test Buyer');
  assert.equal(checkoutRequest.customer_email, 'buyer@example.com');
  assert.equal(checkoutRequest.allow_discount_codes, true);
  assert.equal(checkoutRequest.require_billing_address, false);
  assert.deepEqual(checkoutRequest.metadata, {
    noticons_order_id: checkoutRequest.metadata.noticons_order_id
  });
  assert.match(checkoutRequest.metadata.noticons_order_id, /^[a-f0-9]{32}$/);

  const pendingResponse = await fetch(`${baseUrl}/api/checkout/${POLAR_CHECKOUT_ID}`);
  assert.equal(pendingResponse.status, 200);
  assert.equal((await pendingResponse.json()).status, 'pending');

  rejectWebhook = true;
  const invalidWebhook = await fetch(`${baseUrl}/api/webhooks/polar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(invalidWebhook.status, 403);

  rejectWebhook = false;
  const orderStatusResponse = await fetch(`${baseUrl}/api/orders/${checkoutRequest.metadata.noticons_order_id}/status`);
  assert.equal(orderStatusResponse.status, 200);
  const order = await orderStatusResponse.json();
  webhookEvent = {
    type: 'order.created',
    data: {
      paid: true,
      status: 'paid',
      checkout_id: POLAR_CHECKOUT_ID,
      product_id: POLAR_PRODUCT_ID,
      subtotal_amount: order.product.amountCents,
      currency: order.product.currency,
      metadata: checkoutRequest.metadata
    }
  };
  const webhookResponse = await fetch(`${baseUrl}/api/webhooks/polar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': 'test-webhook-id',
      'webhook-timestamp': '1234567890',
      'webhook-signature': 'test-signature'
    },
    body: JSON.stringify(webhookEvent)
  });
  assert.equal(webhookResponse.status, 200);
  assert.equal((await webhookResponse.json()).received, true);

  checkoutStatus = 'succeeded';
  const successPage = await fetch(`${baseUrl}/checkout/success?checkout_id=${POLAR_CHECKOUT_ID}`);
  assert.equal(successPage.status, 200);
  assert.match(await successPage.text(), /Checking your order/);

  const verifiedResponse = await fetch(`${baseUrl}/api/checkout/${POLAR_CHECKOUT_ID}`);
  assert.equal(verifiedResponse.status, 200);
  const verified = await verifiedResponse.json();
  assert.equal(verified.status, 'succeeded');
  assert.equal(verified.product.name, order.product.name);

  const unauthorizedOrders = await fetch(`${baseUrl}/api/admin/orders`);
  assert.equal(unauthorizedOrders.status, 401);
  const loginResponse = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD })
  });
  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.get('set-cookie').split(';', 1)[0];
  const missingCsrf = await fetch(`${baseUrl}/api/admin/orders/${checkoutRequest.metadata.noticons_order_id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ status: 'paid' })
  });
  assert.equal(missingCsrf.status, 403);
  const ordersResponse = await fetch(`${baseUrl}/api/admin/orders`, {
    headers: { Cookie: cookie }
  });
  assert.equal(ordersResponse.status, 200);
  const adminOrders = await ordersResponse.json();
  assert.equal(adminOrders.orders[0].status, 'paid');
  assert.equal(adminOrders.orders[0].customerEmail, 'buyer@example.com');
  assert.equal(adminOrders.analytics.totalOrders, 1);
  assert.equal(adminOrders.analytics.paidOrders, 1);
});

test('checkout success verification persists a Polar-paid order when no webhook has arrived yet', async (t) => {
  const checkoutId = '33333333-3333-4333-8333-333333333333';
  let createdCheckout;
  const server = createServer({
    dbPath: ':memory:',
    adminUsername: ADMIN_USERNAME,
    adminPassword: ADMIN_PASSWORD,
    polarProductIds: { essentials: POLAR_PRODUCT_ID },
    polarClient: {
      checkouts: {
        async create(request) {
          createdCheckout = request;
          return { id: checkoutId, url: 'https://checkout.polar.sh/session/without-webhook' };
        },
        async get(id) {
          return { id, status: 'succeeded', product_id: POLAR_PRODUCT_ID };
        }
      }
    },
    publicBaseUrl: 'http://localhost:3000',
    nodeEnv: 'test'
  });
  const baseUrl = await listen(server);
  t.after(() => close(server));

  const createResponse = await fetch(`${baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'essentials', ageConfirmed: true, termsAccepted: true })
  });
  assert.equal(createResponse.status, 201);
  assert.equal(Object.hasOwn(createdCheckout, 'customer_email'), false);
  assert.equal(Object.hasOwn(createdCheckout, 'customer_name'), false);

  const verificationResponse = await fetch(`${baseUrl}/api/checkout/${checkoutId}`);
  assert.equal(verificationResponse.status, 200);
  assert.equal((await verificationResponse.json()).status, 'succeeded');
  const orderResponse = await fetch(`${baseUrl}/api/orders/${createdCheckout.metadata.noticons_order_id}/status`);
  assert.equal((await orderResponse.json()).status, 'paid');
});

test('checkout rejects unconfigured products and permits checkout email to be omitted', async (t) => {
  const server = createServer({
    dbPath: ':memory:',
    adminUsername: ADMIN_USERNAME,
    adminPassword: ADMIN_PASSWORD,
    polarClient: { checkouts: { create: async () => { throw new Error('must not be called'); } } },
    polarProductIds: {},
    nodeEnv: 'test'
  });
  const baseUrl = await listen(server);
  t.after(() => close(server));

  const response = await fetch(`${baseUrl}/api/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'essentials', ageConfirmed: true, termsAccepted: true })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/);
});

test('admin login bootstraps once and verifies credentials from the database', async (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'noticons-admin-'));
  const dbPath = path.join(temporaryDirectory, 'orders.sqlite');
  let server;
  t.after(async () => {
    if (server) {
      await close(server);
    }
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  async function startServer(adminUsername, adminPassword) {
    server = createServer({
      dbPath,
      adminUsername,
      adminPassword,
      nodeEnv: 'test'
    });
    return listen(server);
  }

  async function signIn(baseUrl, username, password) {
    return fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
  }

  const originalPassword = 'original-private-test-password';
  const firstUrl = await startServer(ADMIN_USERNAME, originalPassword);
  assert.equal((await signIn(firstUrl, ADMIN_USERNAME, originalPassword)).status, 200);

  const database = await createDatabase({ dbPath });
  const storedAdmin = await database.get('SELECT username, password_hash FROM admin_users WHERE id = ?', 'primary');
  assert.equal(storedAdmin.username, ADMIN_USERNAME);
  assert.match(storedAdmin.password_hash, /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.notEqual(storedAdmin.password_hash, originalPassword);
  await database.close();

  await close(server);
  server = null;
  const secondUrl = await startServer('changed-admin', 'changed-private-test-password');
  assert.equal((await signIn(secondUrl, ADMIN_USERNAME, originalPassword)).status, 200);
  assert.equal((await signIn(secondUrl, 'changed-admin', 'changed-private-test-password')).status, 401);
});

test('clean page routes serve content and redirect legacy HTML URLs', async (t) => {
  const server = createServer({
    dbPath: ':memory:',
    adminUsername: ADMIN_USERNAME,
    adminPassword: ADMIN_PASSWORD,
    nodeEnv: 'test'
  });
  const baseUrl = await listen(server);
  t.after(() => close(server));

  const cleanPage = await fetch(`${baseUrl}/about`);
  assert.equal(cleanPage.status, 200);
  const cleanPageHtml = await cleanPage.text();
  assert.match(cleanPageHtml, /About notIcons \| SVG Icon Collections for Digital Products/);
  assert.match(cleanPageHtml, /Better interfaces start with/);

  for (const [route, heading] of [
    ['/privacy-policy', /Privacy Policy/],
    ['/terms-of-service', /Terms of Service/],
    ['/refund-policy', /Refund Policy/],
    ['/cookie-policy', /Cookie &amp; Browser Storage Policy/]
  ]) {
    const policyResponse = await fetch(`${baseUrl}${route}`);
    assert.equal(policyResponse.status, 200);
    assert.match(await policyResponse.text(), heading);
  }

  const legacyPage = await fetch(`${baseUrl}/about.html?source=legacy`, { redirect: 'manual' });
  assert.equal(legacyPage.status, 308);
  assert.equal(legacyPage.headers.get('location'), '/about?source=legacy');

  const legacyHome = await fetch(`${baseUrl}/index.html`, { redirect: 'manual' });
  assert.equal(legacyHome.headers.get('location'), '/');

  for (const maliciousPath of [
    '/%2fattacker.example/path.html?source=x',
    '/%5c%5cattacker.example/path.html?source=x'
  ]) {
    const maliciousRedirect = await fetch(`${baseUrl}${maliciousPath}`, { redirect: 'manual' });
    assert.equal(maliciousRedirect.status, 400);
    assert.equal(maliciousRedirect.headers.get('location'), null);
  }
});
