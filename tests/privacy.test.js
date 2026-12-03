'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const privacyScript = fs.readFileSync(path.join(__dirname, '..', 'js', 'privacy.js'), 'utf8');

function createPrivacyFixture({ storedChoice = null, href = 'https://noticons.vercel.app/' } = {}) {
  const values = new Map();
  if (storedChoice) values.set('noticons-privacy-notice', storedChoice);

  const scripts = [];
  const controls = new Map();
  const createControl = () => ({
    listeners: new Map(),
    addEventListener(event, listener) {
      this.listeners.set(event, listener);
    },
    focus() {},
    click() {
      this.listeners.get('click')();
    }
  });
  const analyticsButton = createControl();
  const essentialButton = createControl();
  const settingsButton = createControl();
  controls.set('[data-privacy-analytics]', analyticsButton);
  controls.set('[data-privacy-essential]', essentialButton);

  const notice = {
    hidden: false,
    setAttribute() {},
    querySelector(selector) {
      return controls.get(selector);
    }
  };
  const location = new URL(href);
  const window = {
    location,
    history: {
      state: null,
      replaceState(_state, _title, url) {
        window.location = new URL(url, window.location);
      }
    }
  };
  const document = {
    createElement(tagName) {
      return tagName === 'section' ? notice : {};
    },
    body: {
      append() {}
    },
    head: {
      querySelector() {
        return scripts.length > 0;
      },
      append(script) {
        scripts.push(script);
      }
    },
    querySelectorAll() {
      return [settingsButton];
    }
  };
  const localStorage = {
    getItem(key) {
      return values.get(key) || null;
    },
    setItem(key, value) {
      values.set(key, value);
    }
  };

  vm.runInNewContext(privacyScript, { document, window, localStorage, URL, console });
  return { analyticsButton, essentialButton, notice, scripts, settingsButton, values, window };
}

test('analytics stays disabled until the visitor opts in', () => {
  const fixture = createPrivacyFixture();

  assert.equal(fixture.notice.hidden, false);
  assert.equal(fixture.scripts.length, 0);

  fixture.essentialButton.click();

  assert.equal(fixture.values.get('noticons-privacy-notice'), 'essential-only');
  assert.equal(fixture.scripts.length, 0);
});

test('analytics opt-in loads Vercel tracking after removing checkout IDs from the URL', () => {
  const fixture = createPrivacyFixture({
    href: 'https://noticons.vercel.app/checkout/success?checkout_id=private-order-id&source=polar'
  });

  fixture.analyticsButton.click();

  assert.equal(fixture.values.get('noticons-privacy-notice'), 'analytics');
  assert.equal(fixture.scripts.length, 1);
  assert.equal(fixture.scripts[0].src, '/_vercel/insights/script.js');
  assert.equal(fixture.window.location.search, '?source=polar');
});

test('a saved analytics choice loads tracking and can be changed to essential only', () => {
  const fixture = createPrivacyFixture({ storedChoice: 'analytics' });

  assert.equal(fixture.notice.hidden, true);
  assert.equal(fixture.scripts.length, 1);

  fixture.settingsButton.click();
  fixture.essentialButton.click();

  assert.equal(fixture.values.get('noticons-privacy-notice'), 'essential-only');
  assert.equal(fixture.notice.hidden, true);
});
