'use strict';

const themeToggle = document.querySelector('.theme-toggle');
const savedTheme = localStorage.getItem('noticons-theme');
const initialTheme = savedTheme === 'light' ? 'light' : 'dark';

function setTheme(theme) {
  document.body.dataset.theme = theme;
  themeToggle.textContent = theme === 'light' ? 'Dark mode' : 'Light mode';
  themeToggle.setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  localStorage.setItem('noticons-theme', theme);
}

if (themeToggle) {
  setTheme(initialTheme);
  themeToggle.addEventListener('click', () => {
    setTheme(document.body.dataset.theme === 'light' ? 'dark' : 'light');
  });
}
