'use strict';

const { createServer } = require('../server/http-server');

let application;

function getApplication() {
  if (!process.env.DATABASE_URL) {
    throw new Error('Set DATABASE_URL to a persistent PostgreSQL database for Vercel deployments.');
  }

  if (!application) {
    application = createServer({
      databaseUrl: process.env.DATABASE_URL,
      nodeEnv: process.env.VERCEL_ENV === 'production' ? 'production' : 'development'
    });
  }

  return application;
}

module.exports = async function handler(request, response) {
  try {
    const app = getApplication();
    await app.databaseReady;
    await app.handleRequest(request, response);
  } catch (error) {
    console.error('Vercel API initialization failed:', error);
    if (response.headersSent) {
      response.destroy(error);
      return;
    }

    response.writeHead(503, {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8'
    });
    response.end(JSON.stringify({ error: 'The API is not configured or is temporarily unavailable.' }));
  }
};
