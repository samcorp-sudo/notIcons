'use strict';

const themeToggle = document.querySelector('.theme-toggle');
let savedTheme = null;
try {
  savedTheme = localStorage.getItem('noticons-theme');
} catch (error) {
  console.warn('Could not read the theme preference:', error);
}
const initialTheme = savedTheme === 'light' ? 'light' : 'dark';

function setTheme(theme) {
  document.body.dataset.theme = theme;
  themeToggle.textContent = theme === 'light' ? 'Dark mode' : 'Light mode';
  themeToggle.setAttribute('aria-label', `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`);
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  try {
    localStorage.setItem('noticons-theme', theme);
  } catch (error) {
    console.warn('Could not save the theme preference:', error);
  }
}

if (themeToggle) {
  setTheme(initialTheme);
  themeToggle.addEventListener('click', () => {
    setTheme(document.body.dataset.theme === 'light' ? 'dark' : 'light');
  });
}
