'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIRECTORY = path.join(PROJECT_ROOT, 'public');
const STATIC_PAGES = [
  'about.html',
  'changelog.html',
  'checkout-success.html',
  'checkout.html',
  'contact.html',
  'cookie-policy.html',
  'index.html',
  'license.html',
  'privacy-policy.html',
  'refund-policy.html',
  'terms-of-service.html'
];
const STATIC_FILES = ['robots.txt', 'sitemap.xml'];
const STATIC_DIRECTORIES = ['assets', 'css', 'js', 'pages'];

function buildStaticSite(outputDirectory = OUTPUT_DIRECTORY) {
  const resolvedOutput = path.resolve(outputDirectory);
  if (resolvedOutput === PROJECT_ROOT) {
    throw new Error('The static output directory cannot be the project root.');
  }

  fs.mkdirSync(resolvedOutput, { recursive: true });

  for (const page of STATIC_PAGES) {
    fs.copyFileSync(path.join(PROJECT_ROOT, page), path.join(resolvedOutput, page));
  }

  for (const file of STATIC_FILES) {
    fs.copyFileSync(path.join(PROJECT_ROOT, file), path.join(resolvedOutput, file));
  }

  for (const directory of STATIC_DIRECTORIES) {
    fs.cpSync(path.join(PROJECT_ROOT, directory), path.join(resolvedOutput, directory), { recursive: true });
  }

  const publicDataDirectory = path.join(resolvedOutput, 'data');
  fs.mkdirSync(publicDataDirectory, { recursive: true });
  fs.copyFileSync(
    path.join(PROJECT_ROOT, 'data', 'catalog.json'),
    path.join(publicDataDirectory, 'catalog.json')
  );
}

if (require.main === module) {
  fs.rmSync(OUTPUT_DIRECTORY, { recursive: true, force: true });
  buildStaticSite();
  console.log('Vercel static site generated in public/.');
}

module.exports = { buildStaticSite };
