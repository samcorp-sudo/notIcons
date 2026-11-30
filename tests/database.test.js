'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { toPostgresPlaceholders } = require('../server/database');

test('Postgres adapter translates placeholders and SQLite date expressions', () => {
  const sql = 'SELECT date(verified_at) AS date FROM orders WHERE status = ? AND date(verified_at) BETWEEN ? AND ?';
  assert.equal(
    toPostgresPlaceholders(sql),
    'SELECT verified_at::date AS date FROM orders WHERE status = $1 AND verified_at::date BETWEEN $2 AND $3'
  );
});
