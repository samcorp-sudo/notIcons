'use strict';

// Checkout requests server-priced orders and hands card payment to Wise's hosted page.
const checkoutForm = document.querySelector('#checkout-form');
const paymentStep = document.querySelector('#payment-step');
const paymentReferenceForm = document.querySelector('#payment-reference-form');
const checkoutStatus = document.querySelector('#checkout-status');
const referenceStatus = document.querySelector('#reference-status');
const productList = document.querySelector('#checkout-products');
const wiseCheckoutLink = document.querySelector('#wise-card-checkout');
let currentOrderId = '';

class CheckoutResponseError extends Error {
  constructor(status, detail, unexpectedResponse = false) {
    super(detail);
    this.status = status;
    this.unexpectedResponse = unexpectedResponse;
  }
}

async function readJsonResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new CheckoutResponseError(response.status, 'Expected JSON from the checkout service.', true);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new CheckoutResponseError(response.status, 'The checkout service returned invalid data.', true);
  }

  if (!response.ok) {
    throw new CheckoutResponseError(response.status, payload.error || 'Checkout request failed.');
  }
  return payload;
}

function customerErrorMessage(error, action) {
  if (error instanceof CheckoutResponseError) {
    if (error.unexpectedResponse || error.status >= 500) {
      return action === 'catalog'
        ? 'Our icon sets are temporarily unavailable. Please refresh the page or try again later.'
        : 'Checkout is temporarily unavailable. Please try again later.';
    }
    if (error.status === 429) {
      return 'Too many attempts. Please wait a few minutes and try again.';
    }
    if (error.status === 400) {
      return action === 'reference'
        ? 'Please check the payment reference and try again.'
        : 'Please check your order details and try again.';
    }
    if (error.status === 404 || error.status === 409) {
      return 'We could not match this payment to your order. Please contact support for help.';
    }
  }

  return action === 'catalog'
    ? 'Our icon sets are temporarily unavailable. Please refresh the page or try again later.'
    : 'We could not complete your request. Please try again or contact support if the problem continues.';
}

function showCustomerError(element, error, action) {
  console.error(`Checkout ${action} failed:`, error);
  element.textContent = customerErrorMessage(error, action);
}

function formatPrice(amountCents, currency) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency
  }).format(amountCents / 100);
}

async function loadProducts() {
  const response = await fetch('/data/catalog.json', { headers: { Accept: 'application/json' } });
  const products = await readJsonResponse(response);
  const selectedProduct = new URLSearchParams(window.location.search).get('product');
  const defaultProduct = products.some((product) => product.id === selectedProduct)
    ? selectedProduct
    : products[0]?.id;

  productList.replaceChildren();
  products.forEach((product) => {
    const label = document.createElement('label');
    label.className = 'checkout-product-option';

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'productId';
    input.value = product.id;
    input.required = true;
    input.checked = product.id === defaultProduct;

    const details = document.createElement('span');
    details.className = 'checkout-product-details';
    const copy = document.createElement('span');
    copy.className = 'checkout-product-copy';
    const name = document.createElement('strong');
    name.textContent = product.name;
    const description = document.createElement('span');
    description.className = 'checkout-product-description';
    description.textContent = product.description;
    const price = document.createElement('span');
    price.className = 'checkout-product-price';
    price.textContent = formatPrice(product.amountCents, product.currency);
    copy.append(name, description);
    details.append(copy, price);
    label.append(input, details);
    productList.append(label);
  });
}

if (checkoutForm && paymentStep && paymentReferenceForm && checkoutStatus && referenceStatus && productList && wiseCheckoutLink) {
  loadProducts().catch((error) => {
    showCustomerError(checkoutStatus, error, 'catalog');
    checkoutForm.querySelector('button[type="submit"]').disabled = true;
  });

  checkoutForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    checkoutStatus.textContent = '';

    if (!checkoutForm.reportValidity()) {
      return;
    }

    const submitButton = checkoutForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          productId: checkoutForm.querySelector('input[name="productId"]:checked')?.value,
          customerName: document.querySelector('#customer-name').value,
          customerEmail: document.querySelector('#customer-email').value
        })
      });
      const order = await readJsonResponse(response);

      currentOrderId = order.orderId;
      document.querySelector('#order-id').textContent = currentOrderId;
      document.querySelector('#order-product').textContent = order.product.name;
      document.querySelector('#order-total').textContent = formatPrice(order.product.amountCents, order.product.currency);
      wiseCheckoutLink.href = order.paymentPath;

      checkoutForm.hidden = true;
      paymentStep.hidden = false;
      paymentStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      showCustomerError(checkoutStatus, error, 'order');
      submitButton.disabled = false;
    }
  });

  paymentReferenceForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    referenceStatus.textContent = '';
    if (!paymentReferenceForm.reportValidity()) {
      return;
    }

    const submitButton = paymentReferenceForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(currentOrderId)}/payment-reference`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ reference: document.querySelector('#payment-reference').value })
      });
      const result = await readJsonResponse(response);
      referenceStatus.textContent = `${result.message} Order: ${result.orderId}.`;
      paymentReferenceForm.hidden = true;
    } catch (error) {
      showCustomerError(referenceStatus, error, 'reference');
      submitButton.disabled = false;
    }
  });
}
