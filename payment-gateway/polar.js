'use strict';

const { createPolar, webhooks } = require('@polar-sh/sdk/2026-10');

const PRODUCT_ID_ENV_KEYS = Object.freeze({
  essentials: 'POLAR_PRODUCT_ID_ESSENTIALS',
  interface: 'POLAR_PRODUCT_ID_INTERFACE',
  commerce: 'POLAR_PRODUCT_ID_COMMERCE',
  communication: 'POLAR_PRODUCT_ID_COMMUNICATION',
  settings: 'POLAR_PRODUCT_ID_SETTINGS',
  navigation: 'POLAR_PRODUCT_ID_NAVIGATION',
  media: 'POLAR_PRODUCT_ID_MEDIA',
  'complete-suite': 'POLAR_PRODUCT_ID_COMPLETE_SUITE'
});

function getPolarProductId(productId, configuredId) {
  const environmentKey = PRODUCT_ID_ENV_KEYS[productId];
  if (!environmentKey) {
    throw new Error(`No Polar product setting is defined for "${productId}".`);
  }

  const value = configuredId === undefined ? process.env[environmentKey] : configuredId;
  if (!value) {
    return null;
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`${environmentKey} must contain a valid Polar product ID.`);
  }

  return value;
}

function createPolarClient(accessToken, environment = process.env.NODE_ENV === 'production' ? 'production' : 'sandbox') {
  return createPolar({ accessToken, environment });
}

function validatePolarWebhook(rawBody, headers, secret) {
  return webhooks.validateEvent(rawBody, headers, secret);
}

module.exports = {
  createPolarClient,
  getPolarProductId,
  validatePolarWebhook
};
