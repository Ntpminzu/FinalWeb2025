import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import db from '../../src/config/database.js';
import { postgres } from '../helpers/embedded-db.js';
import { migrateDatabase } from '../../scripts/migrate.js';

after(async () => { await db.destroy(); await postgres.close(); });
test('atomic migration runner provisions a fresh database with private API tables and safely reruns', async () => {
  const result = await migrateDatabase(db);
  assert.equal(result.legacyBaseline, false);
  assert.equal(result.applied.length, 5);
  assert.ok(result.applied.includes('005_api_private_tables.js'));
  assert.equal((await db('users').count('* as n').first()).n, 0);
  for (const table of ['auth_sessions', 'refresh_tokens', 'cart_items', 'idempotency_keys']) {
    assert.equal((await db.raw('SELECT relrowsecurity FROM pg_class WHERE oid=?::regclass', [`public.${table}`])).rows[0].relrowsecurity, true);
  }
  assert.deepEqual((await migrateDatabase(db)).applied, []);
});
