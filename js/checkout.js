'use strict';

const checkoutForm = document.querySelector('#checkout-form');
const checkoutStatus = document.querySelector('#checkout-status');
const productList = document.querySelector('#checkout-products');
const summaryProductName = document.querySelector('#summary-product-name');
const summaryProductDescription = document.querySelector('#summary-product-description');
const summaryProductPrice = document.querySelector('#summary-product-price');
const summaryTotal = document.querySelector('#summary-total');

class CheckoutResponseError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
  }
}

async function readJsonResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new CheckoutResponseError(response.status, 'The checkout service returned an unexpected response.');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new CheckoutResponseError(response.status, 'The checkout service returned invalid data.');
  }

  if (!response.ok) {
    throw new CheckoutResponseError(response.status, payload.error || 'Checkout request failed.');
  }
  return payload;
}

function showCheckoutError(error) {
  console.error('Polar checkout failed:', error);
  if (error instanceof CheckoutResponseError && error.status === 400) {
    checkoutStatus.textContent = error.message;
  } else if (error instanceof CheckoutResponseError && error.status === 429) {
    checkoutStatus.textContent = 'Too many checkout attempts. Please wait a few minutes and try again.';
  } else {
    checkoutStatus.textContent = 'Checkout is temporarily unavailable. Please try again later.';
  }
}

function formatPrice(amountCents, currency) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency
  }).format(amountCents / 100);
}

function updateOrderSummary(products) {
  const selectedProductId = productList.querySelector('input[name="productId"]:checked')?.value;
  const product = products.find((item) => item.id === selectedProductId);
  if (!product) {
    return;
  }

  const price = formatPrice(product.amountCents, product.currency);
  summaryProductName.textContent = product.name;
  summaryProductDescription.textContent = product.description;
  summaryProductPrice.textContent = price;
  summaryTotal.textContent = price;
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

  productList.addEventListener('change', () => updateOrderSummary(products));
  updateOrderSummary(products);
}

if (checkoutForm && checkoutStatus && productList && summaryProductName && summaryProductDescription && summaryProductPrice && summaryTotal) {
  loadProducts().catch((error) => {
    showCheckoutError(error);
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
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          productId: checkoutForm.querySelector('input[name="productId"]:checked')?.value,
          customerName: document.querySelector('#customer-name').value,
          customerEmail: document.querySelector('#customer-email').value,
          ageConfirmed: checkoutForm.querySelector('input[name="ageConfirmation"]').checked,
          termsAccepted: checkoutForm.querySelector('input[name="purchaseTerms"]').checked
        })
      });
      const checkout = await readJsonResponse(response);
      const checkoutUrl = new URL(checkout.url);
      if (
        checkoutUrl.protocol !== 'https:' ||
        (checkoutUrl.hostname !== 'polar.sh' && !checkoutUrl.hostname.endsWith('.polar.sh'))
      ) {
        throw new Error('Checkout returned an unexpected URL.');
      }
      window.location.assign(checkoutUrl.href);
    } catch (error) {
      showCheckoutError(error);
      submitButton.disabled = false;
    }
  });
}
