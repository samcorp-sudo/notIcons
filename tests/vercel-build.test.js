'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildStaticSite } = require('../scripts/build-vercel');

test('Vercel build copies the storefront without server or database files', (t) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'noticons-vercel-'));
  t.after(() => fs.rmSync(temporaryDirectory, { recursive: true, force: true }));

  buildStaticSite(temporaryDirectory);

  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'index.html')), true);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'assets', 'favicon.svg')), true);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'assets', 'icon-set-preview.svg')), true);
  const storefrontHtml = fs.readFileSync(path.join(temporaryDirectory, 'index.html'), 'utf8');
  assert.equal((storefrontHtml.match(/class="product-preview-image"/g) || []).length, 8);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'pages', 'admin.html')), true);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'data', 'catalog.json')), true);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'js', 'privacy.js')), true);
  for (const policyPage of ['privacy-policy.html', 'terms-of-service.html', 'refund-policy.html', 'cookie-policy.html']) {
    assert.equal(fs.existsSync(path.join(temporaryDirectory, policyPage)), true);
  }
  assert.doesNotMatch(storefrontHtml, /Trusted by builders|Bestseller|newsletter-form/);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'robots.txt')), true);
  assert.match(fs.readFileSync(path.join(temporaryDirectory, 'sitemap.xml'), 'utf8'), /https:\/\/noticons\.vercel\.app\/about/);
  assert.doesNotMatch(fs.readFileSync(path.join(temporaryDirectory, 'sitemap.xml'), 'utf8'), /checkout|admin/);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'api')), false);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'server')), false);
  assert.equal(fs.existsSync(path.join(temporaryDirectory, 'data', 'orders.sqlite')), false);
});
