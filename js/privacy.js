'use strict';

const CONSENT_STORAGE_KEY = 'noticons-privacy-notice';
const ANALYTICS_SCRIPT_SRC = '/_vercel/insights/script.js';
const cookieNotice = document.createElement('section');

cookieNotice.className = 'privacy-notice';
cookieNotice.setAttribute('role', 'region');
cookieNotice.setAttribute('aria-labelledby', 'privacy-notice-title');
cookieNotice.innerHTML = `
  <div>
    <h2 id="privacy-notice-title">Privacy choices</h2>
    <p>Optional Vercel Web Analytics records page views and browser, device, and approximate region details if you allow it. Vercel says it does not use third-party cookies and uses a temporary hashed visitor identifier. <a href="/cookie-policy">Cookie policy</a> · <a href="/privacy-policy">Privacy policy</a></p>
  </div>
  <div class="privacy-notice-actions">
    <button class="btn" type="button" data-privacy-analytics>Allow analytics</button>
    <button class="btn" type="button" data-privacy-essential>Essential only</button>
  </div>
`;
document.body.append(cookieNotice);

const analyticsButton = cookieNotice.querySelector('[data-privacy-analytics]');
const essentialButton = cookieNotice.querySelector('[data-privacy-essential]');

function showNotice() {
  cookieNotice.hidden = false;
  analyticsButton.focus();
}

function loadAnalytics() {
  const hostname = window.location.hostname;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return;
  }

  const existingScript = document.head.querySelector(`script[src="${ANALYTICS_SCRIPT_SRC}"]`);
  if (existingScript) return;

  const pageUrl = new URL(window.location.href);
  if (pageUrl.searchParams.has('checkout_id')) {
    pageUrl.searchParams.delete('checkout_id');
    window.history.replaceState(
      window.history.state,
      '',
      `${pageUrl.pathname}${pageUrl.search}${pageUrl.hash}`
    );
  }

  window.va = window.va || function () {
    (window.vaq = window.vaq || []).push(arguments);
  };

  const analyticsScript = document.createElement('script');
  analyticsScript.src = ANALYTICS_SCRIPT_SRC;
  analyticsScript.defer = true;
  analyticsScript.onerror = () => {
    console.error('Could not load Vercel Web Analytics. Enable Web Analytics for this Vercel project.');
  };
  document.head.append(analyticsScript);
}

function saveChoice(choice) {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, choice);
  } catch (error) {
    console.warn('Could not save the privacy choice:', error);
  }

  cookieNotice.hidden = true;
  if (choice === 'analytics') loadAnalytics();
}

let savedChoice = null;
try {
  savedChoice = localStorage.getItem(CONSENT_STORAGE_KEY);
} catch (error) {
  console.warn('Could not read the privacy choice:', error);
}

cookieNotice.hidden = savedChoice === 'essential-only' || savedChoice === 'analytics';
if (savedChoice === 'analytics') loadAnalytics();

analyticsButton.addEventListener('click', () => saveChoice('analytics'));
essentialButton.addEventListener('click', () => saveChoice('essential-only'));
document.querySelectorAll('[data-cookie-settings]').forEach((control) => {
  control.addEventListener('click', showNotice);
});
