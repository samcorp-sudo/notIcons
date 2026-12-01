'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const { attachDatabasePool } = require('@vercel/functions');

const POSTGRES_MIGRATION_PATH = path.join(__dirname, 'migrations', '001_initial_schema.sql');
const POSTGRES_POLAR_MIGRATION_PATH = path.join(__dirname, 'migrations', '002_polar_checkout.sql');
const POSTGRES_ADMIN_MIGRATION_PATH = path.join(__dirname, 'migrations', '003_admin_users.sql');

function createSqliteDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      currency TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      payment_reference TEXT,
      polar_checkout_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('pending_payment', 'pending_verification', 'paid', 'rejected')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      verified_at TEXT
    );
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      csrf_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS admin_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders(created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(status);
    CREATE INDEX IF NOT EXISTS admin_sessions_expiry_idx ON admin_sessions(expires_at);
  `);

  const orderColumns = sqlite.prepare('PRAGMA table_info(orders)').all();
  if (!orderColumns.some((column) => column.name === 'polar_checkout_id')) {
    sqlite.exec('ALTER TABLE orders ADD COLUMN polar_checkout_id TEXT');
  }
  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS orders_polar_checkout_id_idx
      ON orders(polar_checkout_id) WHERE polar_checkout_id IS NOT NULL;
  `);

  return {
    get: (sql, ...parameters) => sqlite.prepare(sql).get(...parameters),
    all: (sql, ...parameters) => sqlite.prepare(sql).all(...parameters),
    run: (sql, ...parameters) => sqlite.prepare(sql).run(...parameters),
    close: () => sqlite.close()
  };
}

function toPostgresPlaceholders(sql) {
  let index = 0;
  return sql
    .replace(/\bdate\(verified_at\)/g, 'verified_at::date')
    .replace(/\?/g, () => `$${++index}`);
}

function normalizePostgresRow(row) {
  if (!row) {
    return row;
  }

  for (const [key, value] of Object.entries(row)) {
    if (
      typeof value === 'string' &&
      /^\d+$/.test(value) &&
      /(?:count|orders|revenue|cents|expires_at)$/i.test(key)
    ) {
      const number = Number(value);
      if (Number.isSafeInteger(number)) {
        row[key] = number;
      }
    }
  }
  return row;
}

function createPostgresDatabase(databaseUrl) {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000
  });
  if (process.env.VERCEL === '1') {
    attachDatabasePool(pool);
  }

  return {
    pool,
    async get(sql, ...parameters) {
      const result = await pool.query(toPostgresPlaceholders(sql), parameters);
      return normalizePostgresRow(result.rows[0]);
    },
    async all(sql, ...parameters) {
      const result = await pool.query(toPostgresPlaceholders(sql), parameters);
      return result.rows.map(normalizePostgresRow);
    },
    async run(sql, ...parameters) {
      const result = await pool.query(toPostgresPlaceholders(sql), parameters);
      return { changes: result.rowCount };
    },
    async initialize() {
      const migration = fs.readFileSync(POSTGRES_MIGRATION_PATH, 'utf8');
      await pool.query(migration);
      const polarMigration = fs.readFileSync(POSTGRES_POLAR_MIGRATION_PATH, 'utf8');
      await pool.query(polarMigration);
      const adminMigration = fs.readFileSync(POSTGRES_ADMIN_MIGRATION_PATH, 'utf8');
      await pool.query(adminMigration);
    },
    close: () => pool.end()
  };
}

async function createDatabase(options = {}) {
  if (options.databaseUrl) {
    const database = createPostgresDatabase(options.databaseUrl);
    await database.initialize();
    return database;
  }
  return createSqliteDatabase(options.dbPath || ':memory:');
}

module.exports = {
  createDatabase,
  createPostgresDatabase,
  createSqliteDatabase,
  toPostgresPlaceholders
};
