'use strict';

const CONSENT_STORAGE_KEY = 'noticons-privacy-notice';
const cookieNotice = document.createElement('section');

cookieNotice.className = 'privacy-notice';
cookieNotice.setAttribute('role', 'region');
cookieNotice.setAttribute('aria-labelledby', 'privacy-notice-title');
cookieNotice.innerHTML = `
  <div>
    <h2 id="privacy-notice-title">Privacy and browser storage</h2>
    <p>We use essential local storage for your theme and this notice. No analytics or advertising cookies are active. <a href="/cookie-policy">Cookie policy</a> · <a href="/privacy-policy">Privacy policy</a></p>
  </div>
  <button class="btn" type="button" data-privacy-notice-dismiss>Continue with essential only</button>
`;
document.body.append(cookieNotice);

function showNotice() {
  cookieNotice.hidden = false;
  cookieNotice.querySelector('[data-privacy-notice-dismiss]').focus();
}

function hideNotice() {
  cookieNotice.hidden = true;
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, 'essential-only');
  } catch (error) {
    console.warn('Could not save the privacy notice preference:', error);
  }
}

try {
  cookieNotice.hidden = localStorage.getItem(CONSENT_STORAGE_KEY) === 'essential-only';
} catch (error) {
  console.warn('Could not read the privacy notice preference:', error);
  cookieNotice.hidden = false;
}

cookieNotice.querySelector('[data-privacy-notice-dismiss]').addEventListener('click', hideNotice);
document.querySelectorAll('[data-cookie-settings]').forEach((control) => {
  control.addEventListener('click', showNotice);
});
