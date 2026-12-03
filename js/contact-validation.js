'use strict';

const contactForm = document.querySelector('#contact-form');
const contactStatus = document.querySelector('#contact-status');

if (contactForm && contactStatus) {
  contactForm.addEventListener('submit', (event) => {
    event.preventDefault();
    contactStatus.textContent = '';

    if (!contactForm.reportValidity()) {
      contactStatus.textContent = 'Please correct the highlighted fields.';
      return;
    }

    const formData = new FormData(contactForm);
    const name = String(formData.get('name') || '').trim();
    const subject = String(formData.get('subject') || '').trim();
    const message = String(formData.get('message') || '').trim();
    const email = String(formData.get('email') || '').trim();
    const body = `${name ? `Name: ${name}\n` : ''}Email: ${email}\n\n${message}`;
    window.location.href = `mailto:support@noticons.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    contactStatus.textContent = 'Your email app should open with this message. The website has not sent it; send it from your email app to contact support.';
  });
}
