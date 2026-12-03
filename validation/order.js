'use strict';

// Keep untrusted order and payment-reference checks outside route handlers for easier review and testing.
function invalid(error) {
  return { valid: false, error };
}

function validateOrderDetails(body, getProduct) {
  const product = getProduct(typeof body.productId === 'string' ? body.productId : '');
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const customerEmail = typeof body.customerEmail === 'string' ? body.customerEmail.trim().toLowerCase() : '';

  if (!product) {
    return invalid('Choose a valid icon set.');
  }
  if (customerName.length < 2 || customerName.length > 100 || /[\u0000-\u001f\u007f]/.test(customerName)) {
    return invalid('Enter a name between 2 and 100 characters.');
  }
  if (customerEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customerEmail)) {
    return invalid('Enter a valid email address.');
  }

  return {
    valid: true,
    value: { product, customerName, customerEmail }
  };
}

function validatePolarCheckout(body, getProduct) {
  const product = getProduct(typeof body.productId === 'string' ? body.productId : '');
  const hasName = body.customerName !== undefined;
  const hasEmail = body.customerEmail !== undefined || body.email !== undefined;
  const rawName = body.customerName;
  const rawEmail = body.customerEmail !== undefined ? body.customerEmail : body.email;
  const customerName = typeof rawName === 'string' ? rawName.trim() : '';
  const customerEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';

  if (!product) {
    return invalid('Choose a valid icon set.');
  }
  if (body.ageConfirmed !== true || body.termsAccepted !== true) {
    return invalid('Confirm that you are at least 18 and accept the purchase terms.');
  }
  if ((hasName && typeof rawName !== 'string') || (hasEmail && typeof rawEmail !== 'string')) {
    return invalid('Customer name and email must be text.');
  }
  if (customerName.length > 100 || /[\u0000-\u001f\u007f]/.test(customerName)) {
    return invalid('Enter a name of no more than 100 characters.');
  }
  if (customerEmail.length > 254 || (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customerEmail))) {
    return invalid('Enter a valid email address.');
  }

  return {
    valid: true,
    value: {
      product,
      customerName,
      customerEmail
    }
  };
}

function validatePaymentReference(body) {
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  if (!/^[A-Za-z0-9 ._-]{4,80}$/.test(reference)) {
    return invalid('Enter the Wise payment reference (4–80 letters, numbers, spaces, or . _ -).');
  }

  return { valid: true, value: reference };
}

module.exports = { validateOrderDetails, validatePaymentReference, validatePolarCheckout };
