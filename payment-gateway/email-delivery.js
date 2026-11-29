'use strict';

// Email fulfillment is deliberately not simulated; configure a provider and licensed product files before enabling delivery.
function getEmailDeliveryStatus() {
  return {
    configured: false,
    message: 'Email delivery is not configured. Verified orders must be fulfilled manually for now.'
  };
}

module.exports = { getEmailDeliveryStatus };
