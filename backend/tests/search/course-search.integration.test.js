import assert from 'node:assert/strict';
import { before, after, test, mock } from 'node:test';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

process.env.NODE_ENV = 'test';
process.env.COURSE_SEARCH_PROVIDER = 'elasticsearch';
process.env.ELASTICSEARCH_URL = process.env.COURSE_SEARCH_TEST_URL || 'http://127.0.0.1:9200';
process.env.ELASTICSEARCH_ALIAS = `academy_courses_it_${randomUUID().replaceAll('-', '')}`;
process.env.ELASTICSEARCH_API_KEY = '';
process.env.ELASTICSEARCH_USERNAME = '';
process.env.ELASTICSEARCH_PASSWORD = '';
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(process.env.ELASTICSEARCH_URL).hostname)) throw new Error('Integration tests require a loopback Elasticsearch test engine.');
const { getSearchClient, closeSearchClient } = await import('../../src/config/elasticsearch.js');
const { default: search, CourseSearchRepository } = await import('../../src/modules/courses/repositories/course-search.repository.js');
const { createCourseSearchIndexer } = await import('../../src/modules/courses/services/course-search-index.service.js');
const { default: db } = await import('../../src/config/database.js');
const { postgres } = await import('../helpers/embedded-db.js');
const { default: app } = await import('../../src/app.js');
const { default: request } = await import('supertest');
const client = getSearchClient();
const worker = createCourseSearchIndexer();
const ids = async q => (await search.search(q)).map(hit => hit.id);

before(async () => {
  assert.ok(await client.ping(), 'Start docker compose -f compose.search.yml up -d --wait');
  await db.migrate.latest();
  await db('users').insert({ id: 1, username: 'teacher', name: 'Teacher', email: 'teacher@test.local', password: 'unused', permission: 2 });
  await db('categories').insert([{ id: 1, catname: 'Lập trình' }, { id: 2, catname: 'Thiết kế' }, { id: 3, catname: 'React' }]);
  await db('courses').insert([
    { id: 1, title: 'ReactJS từ cơ bản', category_id: 1, instructor_id: 1, price: 300 },
    { id: 2, title: 'Python nhập môn', category_id: 1, instructor_id: 1, price: 200 },
    { id: 3, title: 'Đồ họa căn bản', category_id: 2, instructor_id: 1, price: 100 },
    { id: 4, title: 'React', category_id: 1, instructor_id: 1, price: 50 },
    { id: 5, title: 'Workshop', category_id: 3, instructor_id: 1, price: 50 },
    { id: 7, title: 'JavaScript cơ bản', category_id: 1, instructor_id: 1, price: 400 },
  ]);
  await worker.runOnce();
});
after(async () => {
  mock.restoreAll();
  await worker.stop();
  const indices = await client.indices.get({ index: `${search.prefix}*`, allow_no_indices: true }).catch(() => ({}));
  const owned = Object.keys(indices).filter(name => name.startsWith(search.prefix));
  if (owned.length) await client.indices.delete({ index: owned });
  await closeSearchClient(); await db.destroy(); await postgres.close();
});

test('real analyzer, accent normalization, typo, final prefix, multiword AND and relevance', async () => {
  const index = await search.ready();
  for (const text of ['Đồ họa', 'ĐỒ HỌA']) {
    const result = await client.indices.analyze({ index, analyzer: 'course_text', text: text.normalize('NFC') });
    assert.deepEqual(result.tokens.map(token => token.token), ['do', 'hoa']);
  }
  assert.ok((await ids('lap trinh')).includes(2));
  assert.ok((await ids('ĐỒ HỌA')).includes(3));
  assert.ok((await ids('do hoa')).includes(3));
  assert.ok((await ids('React')).includes(1));
  assert.equal((await ids('React'))[0], 4);
  assert.ok((await ids('pyhton')).includes(2));
  assert.ok((await ids('pith')).includes(2));
  assert.deepEqual(await ids('pi'), []);
  assert.ok((await ids('lpa trinh')).includes(2));
  assert.ok((await ids('lap trih')).includes(2));
  assert.ok((await ids('javascrip')).includes(7));
  assert.deepEqual(await ids('Python lap trinh'), [2]);
  assert.deepEqual(await ids('Python thiet ke'), []);
  assert.ok((await ids('co ban rea')).includes(1));
  assert.equal((await ids('React co ban')).includes(1), false);
  assert.ok((await ids('Recat')).includes(1));
  assert.deepEqual(await ids('!@#'), []);
});

test('fixed relevance tiers, short-word boundaries and two edits only after a filtered zero total', async () => {
  const repo = new CourseSearchRepository(client, `${search.alias}_rank`);
  try {
    await repo.publish([
      { id: 1, title: 'Python', category: '' },
      { id: 2, title: 'Pythonista', category: '' },
      { id: 3, title: 'Pythxn', category: '' },
      { id: 4, title: 'Elephant', category: '' },
    ]);
    const ranked = await repo.search('python');
    assert.deepEqual(ranked.map(hit => hit.id), [1, 2, 3]);
    assert.ok(ranked[0].score > ranked[1].score && ranked[1].score > ranked[2].score);
    assert.deepEqual(await repo.search('px'), [], 'two characters never get a fuzzy edit');
    assert.ok((await repo.search('pyt')).some(hit => hit.id === 1));
    assert.ok((await repo.search('pit')).some(hit => hit.id === 1), 'three characters allow one edit');
    assert.deepEqual(await repo.search('elxphxnt'), []);
    assert.deepEqual((await repo.search('elxphxnt', { relaxed: true })).map(hit => hit.id), [4]);
    assert.deepEqual(await repo.search('elxphxn', { relaxed: true }), [], 'seven characters stay at one edit even in relaxed mode');
    assert.deepEqual(await repo.search('elephant python missing'), [], 'all query words remain required');
  } finally {
    const owned = Object.keys(await client.indices.get({ index: `${repo.prefix}*`, allow_no_indices: true }));
    if (owned.length) await client.indices.delete({ index: owned });
  }
  assert.deepEqual(await ids('javxscropt'), []);
  let response = await request(app).get('/api/v1/courses?q=javxscropt');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body.data.map(course => course.id), [7], 'API tries two edits for a long word after zero results');
  response = await request(app).get('/api/v1/courses?q=jxvxscr');
  assert.equal(response.body.pagination.total, 0, 'short words cannot use two edits');
});

test('real ES candidates, current DB data, refresh/rebuild recovery, no partial publication', async () => {
  const original = await search.ready();
  const pinnedAlias = `${search.alias}_pinned`;
  await client.indices.putAlias({ index: original, name: pinnedAlias });
  await db('courses').where('id', 1).update({ is_disabled: true });
  let response = await request(app).get('/api/v1/courses?q=React');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.data.some(course => course.id === 1), false);
  await db('courses').where('id', 1).update({ is_disabled: false, sale_price: 0 });
  response = await request(app).get('/api/v1/courses?q=React&sort=price_asc');
  assert.equal(response.body.data[0].id, 1);
  await worker.runOnce();
  assert.equal(await search.ready(), original, 'price/visibility do not rebuild the text index');
  await db('categories').where('id', 2).update({ catname: 'Designupdated' });
  const broken = mock.method(client, 'bulk', async () => ({ errors: true, items: [] }));
  await assert.rejects(worker.runOnce());
  assert.equal(await search.ready(), original);
  broken.mock.restore();
  const refresh = mock.method(client.indices, 'refresh', async () => { throw new Error('test refresh failure'); });
  await assert.rejects(worker.runOnce());
  assert.equal(await search.ready(), original);
  refresh.mock.restore();
  const failedSwap = mock.method(client.indices, 'updateAliases', async () => { throw new Error('test alias failure before commit'); });
  await assert.rejects(worker.runOnce());
  assert.equal(await search.ready(), original);
  failedSwap.mock.restore();
  await worker.runOnce();
  assert.ok((await ids('Designupdated')).includes(3));
  const generation = await search.ready();
  await client.indices.deleteAlias({ index: generation, name: search.alias });
  assert.equal((await request(app).get('/api/v1/courses?q=Python')).status, 503);
  assert.equal((await request(app).get('/api/v1/courses')).status, 200);
  await worker.runOnce();
  assert.ok(await search.ready(), 'unchanged database repairs missing alias');
  await db('courses').insert({ id: 6, title: 'Golang mới', category_id: 1, instructor_id: 1, price: 10 });
  assert.deepEqual(await ids('Golang'), []);
  const originalSwap = client.indices.updateAliases.bind(client.indices);
  const lostAck = mock.method(client.indices, 'updateAliases', async (...args) => { await originalSwap(...args); throw new Error('test lost acknowledgement after commit'); });
  await worker.runOnce();
  lostAck.mock.restore();
  assert.deepEqual(await ids('Golang'), [6], 'read-back recovers a lost alias acknowledgement');
  const originalPublish = search.publish.bind(search);
  const concurrentWrite = mock.method(search, 'publish', async (...args) => {
    await db('courses').where('id', 6).update({ title: 'Rustupdated' });
    return originalPublish(...args);
  });
  await db('categories').where('id', 3).update({ catname: 'Reactupdated' });
  await worker.runOnce();
  concurrentWrite.mock.restore();
  assert.deepEqual(await ids('Rustupdated'), []);
  await worker.runOnce();
  assert.deepEqual(await ids('Rustupdated'), [6], 'writes during build converge next sweep');
  await db('courses').where('id', 2).del();
  assert.equal((await request(app).get('/api/v1/courses?q=Python')).body.pagination.total, 0);
  await worker.runOnce();
  assert.deepEqual(await ids('Python'), []);
  assert.equal(await client.indices.exists({ index: original }), true, 'cleanup protects every referenced generation');
  await client.indices.deleteAlias({ index: original, name: pinnedAlias });
  await search.cleanup();
  const remaining = Object.keys(await client.indices.get({ index: `${search.prefix}*` }));
  assert.ok(remaining.length <= 2, 'generation cleanup bounds disk growth');
});

test('10,000 real matching documents are complete; 10,001 fails explicitly before category filtering', async () => {
  const documents = Array.from({ length: 10000 }, (_, i) => ({ id: i + 1, title: 'BoundedProbe', category: '' }));
  const start = performance.now();
  await search.publish(documents);
  const built = performance.now();
  const candidates = await search.search('BoundedProbe');
  assert.equal(candidates.length, 10000);
  assert.equal(new Set(candidates.map(hit => hit.id)).size, 10000);
  const queried = performance.now();
  documents.push({ id: 10001, title: 'BoundedProbe', category: '' });
  await search.publish(documents);
  await assert.rejects(search.search('BoundedProbe'), { code: 'SEARCH_QUERY_TOO_BROAD' });
  const response = await request(app).get('/api/v1/courses?q=BoundedProbe&categoryId=2');
  assert.equal(response.status, 422);
  assert.equal(response.body.error.code, 'SEARCH_QUERY_TOO_BROAD');
  console.log(JSON.stringify({ fixtureDocuments: 10000, buildMs: Math.round(built - start), candidateQueryMs: Math.round(queried - built) }));
});
