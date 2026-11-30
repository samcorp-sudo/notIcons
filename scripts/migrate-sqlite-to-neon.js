'use strict';

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const { createPostgresDatabase } = require('../server/database');

function getMigrationConnectionString() {
  const configuredUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!configuredUrl) {
    throw new Error('Set DATABASE_URL or DATABASE_URL_UNPOOLED before migrating orders.');
  }

  const url = new URL(configuredUrl);
  if (url.hostname.includes('-pooler.')) {
    url.hostname = url.hostname.replace('-pooler.', '.');
  }
  return url.toString();
}

async function main() {
  const sqlitePath = path.join(__dirname, '..', 'api', 'data', 'orders.sqlite');
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const orders = sqlite.prepare('SELECT * FROM orders ORDER BY created_at').all();
  sqlite.close();

  const postgres = createPostgresDatabase(getMigrationConnectionString());
  const pool = postgres.pool;
  let migrated = 0;

  try {
    await postgres.initialize();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const order of orders) {
        const result = await client.query(`
          INSERT INTO orders (
            id, product_id, product_name, amount_cents, currency, customer_name,
            customer_email, payment_reference, status, created_at, updated_at, verified_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (id) DO NOTHING
        `, [
          order.id,
          order.product_id,
          order.product_name,
          order.amount_cents,
          order.currency,
          order.customer_name,
          order.customer_email,
          order.payment_reference,
          order.status,
          order.created_at,
          order.updated_at,
          order.verified_at
        ]);
        migrated += result.rowCount;
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    console.log(`SQLite orders found: ${orders.length}`);
    console.log(`Orders newly copied to Neon: ${migrated}`);
    console.log('Existing Neon orders with matching IDs were left unchanged.');
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('SQLite-to-Neon migration failed:', error.message);
  process.exitCode = 1;
});
