'use strict';

// Admin browser logic; all order access and payment status changes are enforced by the API.
const loginForm = document.querySelector('#admin-login-form');
const adminPassword = document.querySelector('#admin-password');
const adminPasswordToggle = document.querySelector('#admin-password-toggle');
const dashboard = document.querySelector('#admin-dashboard');
const loginStatus = document.querySelector('#login-status');
const dashboardStatus = document.querySelector('#dashboard-status');
const orderList = document.querySelector('#order-list');
const signOutButton = document.querySelector('#sign-out');
const refreshOrdersButton = document.querySelector('#refresh-orders');
const adminNavigation = document.querySelector('#admin-navigation');
const adminPageTitle = document.querySelector('#admin-page-title');
const adminPageSubtitle = document.querySelector('#admin-page-subtitle');
const orderSearchContainer = document.querySelector('#order-search-container');
const orderSearch = document.querySelector('#order-search');
const analyticsSummary = document.querySelector('#analytics-summary');
const analyticsPeriod = document.querySelector('#analytics-period');
const analyticsStatus = document.querySelector('#analytics-status');
const analyticsTrend = document.querySelector('#analytics-trend');
const analyticsProducts = document.querySelector('#analytics-products');
let csrfToken = '';
let currentOrders = [];
let emailDeliveryMessage = '';

if (adminPassword && adminPasswordToggle) {
  adminPasswordToggle.addEventListener('click', () => {
    const showPassword = adminPassword.type === 'password';
    adminPassword.type = showPassword ? 'text' : 'password';
    adminPasswordToggle.setAttribute('aria-pressed', String(showPassword));
    adminPasswordToggle.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
  });
}

async function apiRequest(url, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (csrfToken && options.method && options.method !== 'GET') {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'The request could not be completed.');
  }
  return payload;
}

function showDashboard(isSignedIn) {
  loginForm.hidden = isSignedIn;
  dashboard.hidden = !isSignedIn;
  adminNavigation.hidden = !isSignedIn;
  orderSearchContainer.hidden = !isSignedIn;
  adminPageTitle.textContent = isSignedIn ? 'Store dashboard' : 'Admin sign in';
  adminPageSubtitle.textContent = isSignedIn
    ? 'Welcome back. Here is your store at a glance.'
    : 'Sign in to review orders and store performance.';
}

function formatPrice(amountCents, currency) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency
  }).format(amountCents / 100);
}

function createAnalyticsMetric(label, value, detail) {
  const card = document.createElement('article');
  card.className = 'analytics-card';

  const title = document.createElement('h3');
  title.textContent = label;
  const metric = document.createElement('p');
  metric.className = 'analytics-metric-value';
  metric.textContent = value;
  card.append(title, metric);

  if (detail) {
    const note = document.createElement('p');
    note.className = 'analytics-metric-note';
    note.textContent = detail;
    card.append(note);
  }
  return card;
}

function renderAnalytics(analytics) {
  if (!analytics) {
    throw new Error('Analytics data is unavailable. Restart the Node server and refresh this dashboard.');
  }

  const revenueText = analytics.revenueByCurrency.length
    ? analytics.revenueByCurrency
      .map((item) => `${formatPrice(item.revenueCents, item.currency)} ${item.currency}`)
      .join(' · ')
    : 'No verified revenue yet';
  const revenueOrders = analytics.revenueByCurrency
    .reduce((total, item) => total + item.paidOrders, 0);

  analyticsSummary.replaceChildren(
    createAnalyticsMetric('Total orders', String(analytics.totalOrders), 'Across all order statuses'),
    createAnalyticsMetric('Paid orders', String(analytics.paidOrders), 'Manually verified'),
    createAnalyticsMetric('Awaiting review', String(analytics.pendingVerificationOrders), 'Reference submitted'),
    createAnalyticsMetric('Collected revenue', revenueText, `${revenueOrders} verified order(s)`)
  );

  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
  const firstDay = new Date(`${analytics.periodStart}T00:00:00.000Z`);
  const lastDay = new Date(`${analytics.periodEnd}T00:00:00.000Z`);
  analyticsPeriod.textContent = `All-time order totals · Revenue trend ${dateFormatter.format(firstDay)}–${dateFormatter.format(lastDay)} (UTC)`;

  renderStatusDistribution(analytics);
  renderSalesTrend(analytics);
  renderProductPerformance(analytics.productPerformance);
}

function renderStatusDistribution(analytics) {
  const states = [
    { label: 'Awaiting payment', count: analytics.pendingPaymentOrders, color: '#5486df' },
    { label: 'Awaiting review', count: analytics.pendingVerificationOrders, color: '#f0b34b' },
    { label: 'Paid', count: analytics.paidOrders, color: '#35bdb3' },
    { label: 'Rejected', count: analytics.rejectedOrders, color: '#e26a70' }
  ];
  const donut = document.createElement('div');
  donut.className = 'status-donut';
  donut.setAttribute('role', 'img');

  let cumulativePercent = 0;
  const segments = states
    .filter((state) => state.count > 0 && analytics.totalOrders > 0)
    .map((state) => {
      const start = cumulativePercent;
      cumulativePercent += (state.count / analytics.totalOrders) * 100;
      return `${state.color} ${start}% ${cumulativePercent}%`;
    });
  donut.style.backgroundImage = segments.length
    ? `conic-gradient(${segments.join(', ')})`
    : 'conic-gradient(#e9eef4 0% 100%)';
  donut.setAttribute(
    'aria-label',
    `Order status: ${states.map((state) => `${state.label}, ${state.count}`).join('; ')}`
  );

  const center = document.createElement('span');
  center.className = 'status-donut-center';
  const total = document.createElement('strong');
  total.textContent = String(analytics.totalOrders);
  const caption = document.createElement('span');
  caption.textContent = 'Orders';
  center.append(total, caption);
  donut.append(center);

  const legend = document.createElement('ul');
  legend.className = 'status-legend';
  for (const state of states) {
    const item = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'status-legend-swatch';
    swatch.style.backgroundColor = state.color;
    const label = document.createElement('span');
    label.textContent = state.label;
    const count = document.createElement('strong');
    count.textContent = String(state.count);
    item.append(swatch, label, count);
    legend.append(item);
  }
  analyticsStatus.replaceChildren(donut, legend);
}

function renderSalesTrend(analytics) {
  analyticsTrend.replaceChildren();
  if (analytics.revenueByCurrency.length === 0) {
    const emptyState = document.createElement('p');
    emptyState.className = 'analytics-empty';
    emptyState.textContent = 'Verified sales will appear here after an order is marked paid.';
    analyticsTrend.append(emptyState);
    return;
  }

  for (const { currency } of analytics.revenueByCurrency) {
    const series = document.createElement('section');
    series.className = 'analytics-currency-series';
    const heading = document.createElement('h4');
    heading.textContent = currency;

    const sales = new Map(
      analytics.dailySales
        .filter((sale) => sale.currency === currency)
        .map((sale) => [sale.date, sale])
    );
    const maxRevenue = Math.max(
      0,
      ...analytics.salesDays.map((day) => sales.get(day)?.revenueCents || 0)
    );
    const list = document.createElement('ol');
    list.className = 'analytics-bar-chart';
    list.setAttribute('aria-label', `Daily verified revenue in ${currency}`);

    for (const day of analytics.salesDays) {
      const sale = sales.get(day);
      const revenueCents = sale?.revenueCents || 0;
      const paidOrders = sale?.paidOrders || 0;
      const label = new Date(`${day}T00:00:00.000Z`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      });
      const row = document.createElement('li');
      row.setAttribute(
        'aria-label',
        `${label}: ${formatPrice(revenueCents, currency)}, ${paidOrders} paid order(s)`
      );

      const bar = document.createElement('span');
      bar.className = 'analytics-column-bar';
      bar.style.height = maxRevenue ? `${(revenueCents / maxRevenue) * 100}%` : '0%';
      const barSlot = document.createElement('span');
      barSlot.className = 'analytics-column-slot';
      barSlot.append(bar);
      const date = document.createElement('span');
      date.className = 'analytics-column-date';
      date.textContent = label;
      row.append(barSlot, date);
      list.append(row);
    }

    series.append(heading, list);
    analyticsTrend.append(series);
  }
}

function renderProductPerformance(products) {
  analyticsProducts.replaceChildren();
  if (products.length === 0) {
    const emptyState = document.createElement('p');
    emptyState.className = 'analytics-empty';
    emptyState.textContent = 'Product performance will appear after orders are placed.';
    analyticsProducts.append(emptyState);
    return;
  }

  const table = document.createElement('table');
  table.className = 'analytics-table';
  const header = document.createElement('thead');
  const headerRow = document.createElement('tr');
  for (const label of ['Icon set', 'Orders', 'Paid', 'Revenue']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headerRow.append(cell);
  }
  header.append(headerRow);

  const body = document.createElement('tbody');
  for (const product of products) {
    const row = document.createElement('tr');
    const values = [
      product.productName,
      String(product.totalOrders),
      String(product.paidOrders),
      `${formatPrice(product.revenueCents, product.currency)} ${product.currency}`
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(header, body);
  const tableWrapper = document.createElement('div');
  tableWrapper.className = 'analytics-table-wrap';
  tableWrapper.append(table);
  analyticsProducts.append(tableWrapper);
}

function createOrderRow(order) {
  const row = document.createElement('tr');
  const idCell = document.createElement('td');
  idCell.className = 'order-id-cell';
  idCell.textContent = `#${order.id.slice(0, 8)}`;
  idCell.title = order.id;
  idCell.setAttribute('aria-label', `Order ${order.id}`);

  const productCell = document.createElement('td');
  productCell.textContent = order.productName;

  const dateCell = document.createElement('td');
  dateCell.textContent = new Date(order.createdAt).toLocaleString();

  const statusCell = document.createElement('td');
  const status = document.createElement('span');
  status.className = `order-status order-status-${order.status.replaceAll('_', '-')}`;
  status.textContent = order.status.replaceAll('_', ' ');
  statusCell.append(status);

  const totalCell = document.createElement('td');
  totalCell.className = 'order-total-cell';
  totalCell.textContent = formatPrice(order.amountCents, order.currency);

  const customerCell = document.createElement('td');
  const customerName = document.createElement('strong');
  customerName.textContent = order.customerName;
  const customerEmail = document.createElement('span');
  customerEmail.className = 'order-customer-email';
  customerEmail.textContent = order.customerEmail;
  customerCell.append(customerName, customerEmail);

  const actionCell = document.createElement('td');
  if (order.status === 'pending_verification') {
    const actions = document.createElement('div');
    actions.className = 'order-review-actions';
    for (const [nextStatus, label] of [['paid', 'Verify'], ['rejected', 'Reject']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `order-review-button order-review-${nextStatus}`;
      button.textContent = label;
      button.setAttribute('aria-label', `${label} payment for order ${order.id}`);
      button.addEventListener('click', () => updateOrderStatus(order.id, nextStatus, button));
      actions.append(button);
    }
    actionCell.append(actions);
  } else {
    actionCell.textContent = '—';
  }

  row.append(idCell, productCell, dateCell, statusCell, totalCell, customerCell, actionCell);
  return row;
}

function renderOrderList() {
  orderList.replaceChildren();

  if (emailDeliveryMessage) {
    const emailNotice = document.createElement('p');
    emailNotice.className = 'form-notice admin-inline-notice';
    emailNotice.textContent = emailDeliveryMessage;
    orderList.append(emailNotice);
  }

  const query = orderSearch.value.trim().toLocaleLowerCase();
  const filteredOrders = currentOrders.filter((order) => [
    order.id,
    order.productName,
    order.customerName,
    order.customerEmail,
    order.paymentReference || '',
    order.status
  ].some((value) => value.toLocaleLowerCase().includes(query)));

  dashboardStatus.textContent = `Showing ${filteredOrders.length} of ${currentOrders.length} recent order(s).`;
  if (filteredOrders.length === 0) {
    const emptyState = document.createElement('p');
    emptyState.className = 'analytics-empty';
    emptyState.textContent = currentOrders.length
      ? 'No recent orders match your search.'
      : 'No orders have been placed yet.';
    orderList.append(emptyState);
    return;
  }

  const table = document.createElement('table');
  table.className = 'admin-table';
  const head = document.createElement('thead');
  const headerRow = document.createElement('tr');
  for (const label of ['Order ID', 'Product', 'Order time', 'Status', 'Total', 'Customer', 'Review']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    headerRow.append(cell);
  }
  head.append(headerRow);

  const body = document.createElement('tbody');
  filteredOrders.forEach((order) => body.append(createOrderRow(order)));
  table.append(head, body);
  const tableWrapper = document.createElement('div');
  tableWrapper.className = 'admin-table-wrap';
  tableWrapper.append(table);
  orderList.append(tableWrapper);
}

async function loadOrders() {
  dashboardStatus.textContent = 'Loading dashboard…';
  const result = await apiRequest('/api/admin/orders');
  renderAnalytics(result.analytics);
  currentOrders = result.orders;
  emailDeliveryMessage = result.emailDelivery.message;
  renderOrderList();
}

function clearDashboardData() {
  orderList.replaceChildren();
  analyticsSummary.replaceChildren();
  analyticsStatus.replaceChildren();
  analyticsTrend.replaceChildren();
  analyticsProducts.replaceChildren();
  analyticsPeriod.textContent = '';
  dashboardStatus.textContent = '';
  orderSearch.value = '';
  currentOrders = [];
  emailDeliveryMessage = '';
}

async function updateOrderStatus(orderId, status, button) {
  dashboardStatus.textContent = '';
  button.disabled = true;
  try {
    const result = await apiRequest(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    const successMessage = status === 'paid'
      ? `Payment marked verified. ${result.emailDelivery.message}`
      : 'Payment reference rejected.';
    await loadOrders();
    dashboardStatus.textContent = successMessage;
  } catch (error) {
    dashboardStatus.textContent = error.message;
    button.disabled = false;
  }
}

if (
  loginForm && dashboard && loginStatus && dashboardStatus && orderList &&
  signOutButton && refreshOrdersButton && adminNavigation && adminPageTitle &&
  adminPageSubtitle && orderSearchContainer && orderSearch && analyticsSummary &&
  analyticsPeriod && analyticsStatus && analyticsTrend && analyticsProducts
) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    loginStatus.textContent = '';
    if (!loginForm.reportValidity()) {
      return;
    }

    const button = loginForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.querySelector('#admin-username').value,
          password: document.querySelector('#admin-password').value
        })
      });
      csrfToken = result.csrfToken;
      loginForm.reset();
      showDashboard(true);
      try {
        await loadOrders();
      } catch (error) {
        dashboardStatus.textContent = error.message;
      }
    } catch (error) {
      loginStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  orderSearch.addEventListener('input', renderOrderList);

  signOutButton.addEventListener('click', async () => {
    try {
      await apiRequest('/api/admin/logout', { method: 'POST', body: '{}' });
      csrfToken = '';
      clearDashboardData();
      showDashboard(false);
      loginStatus.textContent = 'You have signed out.';
    } catch (error) {
      dashboardStatus.textContent = error.message;
    }
  });

  refreshOrdersButton.addEventListener('click', async () => {
    refreshOrdersButton.disabled = true;
    try {
      await loadOrders();
    } catch (error) {
      dashboardStatus.textContent = error.message;
    } finally {
      refreshOrdersButton.disabled = false;
    }
  });

  apiRequest('/api/admin/session')
    .then((result) => {
      csrfToken = result.csrfToken;
      showDashboard(true);
      return loadOrders();
    })
    .catch(() => showDashboard(false));
}
