'use strict';

// Customers are redirected to Wise's hosted checkout; this app never handles card numbers or CVVs.
const PAYMENT_URL_ENV_KEYS = Object.freeze({
  essentials: 'WISE_CARD_PAYMENT_URL_ESSENTIALS',
  interface: 'WISE_CARD_PAYMENT_URL_INTERFACE',
  commerce: 'WISE_CARD_PAYMENT_URL_COMMERCE',
  communication: 'WISE_CARD_PAYMENT_URL_COMMUNICATION',
  settings: 'WISE_CARD_PAYMENT_URL_SETTINGS',
  navigation: 'WISE_CARD_PAYMENT_URL_NAVIGATION',
  media: 'WISE_CARD_PAYMENT_URL_MEDIA',
  'complete-suite': 'WISE_CARD_PAYMENT_URL_COMPLETE_SUITE'
});

function getWiseCardPaymentUrl(productId, configuredUrl) {
  const environmentKey = PAYMENT_URL_ENV_KEYS[productId];
  if (!environmentKey) {
    throw new Error(`No Wise payment setting is defined for product "${productId}".`);
  }

  const urlValue = configuredUrl === undefined ? process.env[environmentKey] : configuredUrl;
  if (!urlValue) {
    return null;
  }

  let paymentUrl;
  try {
    paymentUrl = new URL(urlValue);
  } catch {
    throw new Error(`${environmentKey} must be a valid HTTPS Wise hosted-checkout URL.`);
  }

  const isWiseHost = paymentUrl.hostname === 'wise.com' || paymentUrl.hostname.endsWith('.wise.com');
  if (paymentUrl.protocol !== 'https:' || !isWiseHost || paymentUrl.username || paymentUrl.password) {
    throw new Error(`${environmentKey} must use HTTPS and a Wise-owned hostname.`);
  }

  return paymentUrl.toString();
}

module.exports = { getWiseCardPaymentUrl };
