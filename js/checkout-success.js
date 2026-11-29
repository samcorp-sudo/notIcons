'use strict';

const checkoutTitle = document.querySelector('#checkout-title');
const checkoutMessage = document.querySelector('#checkout-message');
const productDetails = document.querySelector('#checkout-product');
const totalDetails = document.querySelector('#checkout-total');
const refreshButton = document.querySelector('#refresh-checkout');
const checkoutId = new URLSearchParams(window.location.search).get('checkout_id');

function showFailure(message) {
  checkoutTitle.textContent = 'We could not verify this checkout';
  checkoutMessage.textContent = message;
}

async function checkCheckout() {
  refreshButton.disabled = true;
  refreshButton.hidden = true;

  if (!checkoutId) {
    showFailure('The checkout link is missing its session ID. If you completed payment, please contact support.');
    return;
  }

  try {
    const response = await fetch(`/api/checkout/${encodeURIComponent(checkoutId)}`, {
      headers: { Accept: 'application/json' }
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || 'Checkout verification is temporarily unavailable.');
    }

    productDetails.hidden = false;
    totalDetails.hidden = false;
    productDetails.textContent = `Product: ${payload.product.name}`;
    totalDetails.textContent = `Order total: ${new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: payload.product.currency
    }).format(payload.product.amountCents / 100)}`;

    if (payload.status === 'succeeded') {
      checkoutTitle.textContent = 'Payment confirmed';
      checkoutMessage.textContent = 'Thank you. Your order has been recorded and will be fulfilled manually.';
      return;
    }

    checkoutTitle.textContent = 'Payment is processing';
    checkoutMessage.textContent = 'We have not received confirmation yet. If you just paid, wait a moment and check again.';
    refreshButton.hidden = false;
    refreshButton.disabled = false;
  } catch (error) {
    showFailure(error.message);
    refreshButton.hidden = false;
    refreshButton.disabled = false;
  }
}

refreshButton.addEventListener('click', checkCheckout);
checkCheckout();
