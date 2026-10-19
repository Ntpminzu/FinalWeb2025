import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import db from '../../src/config/database.js';
import { postgres } from '../helpers/embedded-db.js';
import { up as initial } from '../../database/migrations/001_initial_schema.js';
import { up, down } from '../../database/migrations/002_api_tokens_and_cart.js';
import { up as constraints } from '../../database/migrations/003_legacy_constraints.js';
import { migrateDatabase } from '../../scripts/migrate.js';

after(async () => { await db.destroy(); await postgres.close(); });
test('API migration preserves existing users and pre-existing idempotency history', async () => {
  await initial(db);
  await db('users').insert({ username: 'preserved', name: 'Preserved User', email: 'preserved@example.com', password: 'hash' });
  await db.schema.createTable('idempotency_keys', table => {
    table.increments('id'); table.integer('user_id'); table.string('endpoint'); table.string('idempotency_key'); table.text('request_fingerprint'); table.integer('status_code'); table.jsonb('response_body');
  });
  await db('idempotency_keys').insert({ user_id: 1, endpoint: 'checkout', idempotency_key: 'old', request_fingerprint: 'user:1|courses:1', status_code: 201, response_body: { purchased: 1 } });
  await up(db);
  assert.equal((await db('users').first()).username, 'preserved');
  assert.equal((await db('idempotency_keys').first()).response_body.purchased, 1);
  assert.ok(await db.schema.hasTable('auth_sessions'));
  assert.ok(await db.schema.hasTable('cart_items'));
  await down(db);
  assert.equal(Number((await db('users').count('* as n').first()).n), 1);
  assert.equal(Number((await db('idempotency_keys').count('* as n').first()).n), 1);
});

test('legacy migration failure rolls back all schema changes before exposing API tables', async () => {
  const [duplicate] = await db('users').insert({ username: 'PRESERVED', name: 'Duplicate', email: 'different@example.test', password: 'hash' }).returning('id');
  await assert.rejects(migrateDatabase(db), /duplicate group/);
  assert.equal(await db.schema.hasTable('auth_sessions'), false);
  assert.equal(await db.schema.hasTable('refresh_tokens'), false);
  assert.equal(await db.schema.hasTable('cart_items'), false);
  assert.equal(await db.schema.hasTable('knex_migrations'), false);
  assert.equal((await db('idempotency_keys').first()).response_body.purchased, 1);
  await db('users').where('id', duplicate.id).del();
});

test('legacy migration runner skips initial schema, removes global watchlist uniqueness and reruns safely', async () => {
  await db.raw('CREATE ROLE anon NOLOGIN');
  await db.raw('CREATE ROLE authenticated NOLOGIN');
  await db.raw('GRANT USAGE ON SCHEMA public TO anon, authenticated');
  await db.raw('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated');
  await db.raw('GRANT ALL ON TABLE public.idempotency_keys TO anon, authenticated');
  await db.raw('GRANT ALL ON SEQUENCE public.idempotency_keys_id_seq TO anon, authenticated');
  await db.schema.alterTable('watchlist', table => table.unique(['course_id'], { indexName: 'watchlist_course_id_key' }));
  const result = await migrateDatabase(db);
  assert.equal(result.legacyBaseline, true);
  assert.deepEqual(result.applied, ['002_api_tokens_and_cart.js', '003_legacy_constraints.js', '004_chatbot_pgvector.js', '005_api_private_tables.js']);
  assert.equal((await db('users').first()).username, 'preserved');
  const [{ id: userId }] = await db('users').insert({ username: 'second', name: 'Second User', email: 'second@example.com', password: 'hash' }).returning('id');
  const [cat] = await db('categories').insert({ catname: 'Legacy' }).returning('id');
  const [course] = await db('courses').insert({ title: 'Legacy', instructor_id: 1, category_id: cat.id }).returning('id');
  await db('watchlist').insert([{ user_id: 1, course_id: course.id }, { user_id: userId, course_id: course.id }]);
  assert.equal(Number((await db('watchlist').count('* as n').first()).n), 2);
  assert.deepEqual((await migrateDatabase(db)).applied, []);
  await assert.rejects(db('users').insert({ username: 'PRESERVED', name: 'Duplicate', email: 'new@example.com', password: 'hash' }), error => error.code === '23505');
  await constraints(db);
});

test('API private tables deny browser roles while backend CRUD remains usable', async () => {
  for (const table of ['auth_sessions', 'refresh_tokens', 'cart_items', 'idempotency_keys']) {
    const { rows } = await db.raw('SELECT relrowsecurity FROM pg_class WHERE oid = ?::regclass', [`public.${table}`]);
    assert.equal(rows[0].relrowsecurity, true);
    for (const role of ['anon', 'authenticated']) {
      const permissions = await db.raw("SELECT has_table_privilege(?, ?, 'SELECT') AS read, has_table_privilege(?, ?, 'INSERT') AS write", [role, `public.${table}`, role, `public.${table}`]);
      assert.deepEqual(permissions.rows[0], { read: false, write: false });
    }
  }
  const permissions = await db.raw("SELECT has_sequence_privilege('anon', 'public.idempotency_keys_id_seq', 'USAGE') AS usage");
  assert.equal(permissions.rows[0].usage, false);
  const sessionId = '4a24912f-0e50-4c64-b8f3-c87879640802';
  await db('auth_sessions').insert({ id: sessionId, user_id: 1, expires_at: new Date(Date.now() + 60000) });
  assert.equal((await db('auth_sessions').where('id', sessionId).first()).user_id, 1);
  await assert.rejects(db.transaction(async connection => {
    await connection.raw('SET LOCAL ROLE anon');
    await connection('auth_sessions').select('id');
  }), error => error.code === '42501');
  // RLS also blocks reads if a table-level grant is accidentally restored later.
  const rollback = new Error('rollback RLS probe');
  await assert.rejects(db.transaction(async connection => {
    await connection.raw('GRANT SELECT ON public.auth_sessions TO authenticated');
    await connection.raw('SET LOCAL ROLE authenticated');
    assert.deepEqual(await connection('auth_sessions').select('id'), []);
    throw rollback;
  }), error => error === rollback);
  await db('auth_sessions').where('id', sessionId).del();
});
