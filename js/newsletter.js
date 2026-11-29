'use strict';

// The newsletter form is a visual placeholder until a mailing-list provider is configured.
const newsletterForm = document.querySelector('.newsletter-form');

if (newsletterForm) {
  newsletterForm.addEventListener('submit', (event) => {
    event.preventDefault();
  });
}
