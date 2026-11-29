'use strict';

// Contact form validation only; connect a trusted form/API service before claiming messages are delivered.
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

    contactStatus.textContent = 'Server Error. Nothing was sent.';
  });
}
