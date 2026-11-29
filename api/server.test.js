'use strict';

// Integration checks for pricing authority, payment-reference state, and admin-only verification.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createServer } = require('./server');

test('orders use server prices and only authenticated admins can verify transfers', async (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'noticons-api-'));
  const server = createServer({
    dbPath: path.join(temporaryDirectory, 'orders.sqlite'),
    adminUsername: 'test-admin',
    adminPassword: 'a-private-test-password-2026',
    wisePaymentUrls: { essentials: 'https://wise.com/pay/example' },
    nodeEnv: 'test'
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const catalogResponse = await fetch(`${baseUrl}/data/catalog.json`);
  assert.equal(catalogResponse.status, 200);
  assert.match(catalogResponse.headers.get('content-type'), /application\/json/);
  const visibleCatalog = await catalogResponse.json();
  assert.equal(visibleCatalog.length, 8);
  assert.ok(visibleCatalog.every((product) => typeof product.description === 'string' && product.description.length > 0));

  const sendJson = (url, body, options = {}) => fetch(`${baseUrl}${url}`, {
    method: options.method || 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    body: JSON.stringify(body)
  });

  const invalidOrder = await sendJson('/api/orders', {
    productId: 'not-a-product',
    customerName: 'Test Buyer',
    customerEmail: 'buyer@example.com',
    amountCents: 1
  });
  assert.equal(invalidOrder.status, 400);

  const orderResponse = await sendJson('/api/orders', {
    productId: 'essentials',
    customerName: 'Test Buyer',
    customerEmail: 'buyer@example.com',
    amountCents: 1
  });
  assert.equal(orderResponse.status, 201);
  const order = await orderResponse.json();
  assert.equal(order.product.amountCents, 2900);
  assert.equal(order.status, 'pending_payment');
  assert.equal(order.paymentPath, `/api/orders/${order.orderId}/pay`);

  const paymentRedirect = await fetch(`${baseUrl}${order.paymentPath}`, { redirect: 'manual' });
  assert.equal(paymentRedirect.status, 303);
  assert.equal(paymentRedirect.headers.get('location'), 'https://wise.com/pay/example');

  const otherProductResponse = await sendJson('/api/orders', {
    productId: 'interface',
    customerName: 'Test Buyer',
    customerEmail: 'buyer@example.com'
  });
  assert.equal(otherProductResponse.status, 503);

  const referenceResponse = await sendJson(`/api/orders/${order.orderId}/payment-reference`, {
    reference: 'CARD-TEST-4821'
  });
  assert.equal(referenceResponse.status, 200);
  assert.equal((await referenceResponse.json()).status, 'pending_verification');

  const unauthorizedOrders = await fetch(`${baseUrl}/api/admin/orders`);
  assert.equal(unauthorizedOrders.status, 401);

  const loginResponse = await sendJson('/api/admin/login', {
    username: 'test-admin',
    password: 'a-private-test-password-2026'
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  const cookie = loginResponse.headers.get('set-cookie').split(';', 1)[0];

  const missingCsrf = await sendJson(`/api/admin/orders/${order.orderId}`, {
    status: 'paid'
  }, {
    method: 'PATCH',
    headers: { Cookie: cookie }
  });
  assert.equal(missingCsrf.status, 403);

  const verifiedResponse = await sendJson(`/api/admin/orders/${order.orderId}`, {
    status: 'paid'
  }, {
    method: 'PATCH',
    headers: {
      Cookie: cookie,
      'X-CSRF-Token': login.csrfToken
    }
  });
  assert.equal(verifiedResponse.status, 200);
  const verified = await verifiedResponse.json();
  assert.equal(verified.order.status, 'paid');
  assert.equal(verified.emailDelivery.configured, false);

  const ordersResponse = await fetch(`${baseUrl}/api/admin/orders`, {
    headers: { Cookie: cookie }
  });
  assert.equal(ordersResponse.status, 200);
  const adminOrders = await ordersResponse.json();
  assert.equal(adminOrders.orders[0].customerEmail, 'buyer@example.com');
  assert.equal(adminOrders.analytics.totalOrders, 1);
  assert.equal(adminOrders.analytics.paidOrders, 1);
  assert.equal(adminOrders.analytics.pendingPaymentOrders, 0);
  assert.equal(adminOrders.analytics.pendingVerificationOrders, 0);
  assert.deepEqual(adminOrders.analytics.revenueByCurrency, [{
    currency: verified.order.currency,
    paidOrders: 1,
    revenueCents: 2900
  }]);
  assert.equal(adminOrders.analytics.productPerformance[0].productId, 'essentials');
  assert.equal(adminOrders.analytics.dailySales.length, 1);
  assert.equal(adminOrders.analytics.salesDays.length, 7);
});

test('checkout is disabled until a hosted Wise card URL is configured', async (t) => {
  const server = createServer({
    dbPath: ':memory:',
    adminUsername: 'test-admin',
    adminPassword: 'a-private-test-password-2026',
    wisePaymentUrls: {},
    nodeEnv: 'test'
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productId: 'essentials',
      customerName: 'Test Buyer',
      customerEmail: 'buyer@example.com'
    })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/);
});
