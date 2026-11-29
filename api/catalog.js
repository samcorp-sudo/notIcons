'use strict';

// Keep product IDs and prices server-owned; the browser never chooses the amount.
const PRODUCTS = Object.freeze(require('../data/catalog.json').map(Object.freeze));

const PRODUCTS_BY_ID = new Map(PRODUCTS.map((product) => [product.id, product]));

function getProduct(productId) {
  return PRODUCTS_BY_ID.get(productId);
}

function serializeProduct(product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    amountCents: product.amountCents,
    currency: product.currency
  };
}

module.exports = { PRODUCTS, getProduct, serializeProduct };
