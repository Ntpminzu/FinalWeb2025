import assert from 'node:assert/strict';
import { before, after, test, mock } from 'node:test';

// File-isolated test process: opt into ES orchestration with a fake engine, never a live DB.
process.env.NODE_ENV = 'test';
process.env.COURSE_SEARCH_PROVIDER = 'elasticsearch';
process.env.ELASTICSEARCH_URL = 'http://127.0.0.1:9';
process.env.ELASTICSEARCH_ALIAS = 'academy_courses_api_test';
const { default: request } = await import('supertest');
const { default: app } = await import('../../src/app.js');
const { default: db } = await import('../../src/config/database.js');
const { postgres } = await import('../helpers/embedded-db.js');
const { default: search } = await import('../../src/modules/courses/repositories/course-search.repository.js');
const { AppError } = await import('../../src/common/errors/app-error.js');
const { default: courses } = await import('../../src/modules/courses/repositories/course.repository.js');
const { closeSearchClient } = await import('../../src/config/elasticsearch.js');

before(async () => {
  await db.migrate.latest();
  await db('users').insert({ id: 1, username: 'teacher', name: 'Teacher', email: 'teacher@test.local', password: 'unused', permission: 2 });
  await db('categories').insert([{ id: 1, catname: 'Lập trình' }, { id: 2, catname: 'Đồ họa' }]);
  await db('courses').insert(Array.from({ length: 30 }, (_, i) => ({ id: i + 1, title: `Python ${i + 1}`, instructor_id: 1, category_id: 1, price: 100 + i })));
});
after(async () => { mock.restoreAll(); await closeSearchClient(); await db.destroy(); await postgres.close(); });

test('current PG guards filter before count/page, and numeric sort reads current values without reindex', async () => {
  const candidates = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, score: 30 - i }));
  mock.method(search, 'search', async () => {
    // Mutation commits after candidate collection, before the SQL snapshot.
    await db('courses').whereIn('id', [1, 2, 3, 4]).update({ is_disabled: true });
    await db('courses').where('id', 5).del();
    return candidates;
  });
  let response = await request(app).get('/api/v1/courses?q=Python');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.pagination.total, 25);
  assert.equal(response.body.data.length, 12);
  assert.equal(response.body.data[0].id, 6);
  assert.equal('score' in response.body.data[0], false);
  response = await request(app).get('/api/v1/courses?q=Python&page=99');
  assert.equal(response.body.pagination.total, 25);
  assert.deepEqual(response.body.data, []);
  await db('courses').where('id', 20).update({ sale_price: 0, category_id: 2, view_count: 999, rating_avg: 5, rating_count: 10 });
  for (const sort of ['price_asc', 'popular', 'rating_desc']) {
    response = await request(app).get(`/api/v1/courses?q=Python&sort=${sort}`);
    assert.equal(response.body.data[0].id, 20);
  }
  response = await request(app).get('/api/v1/courses?q=Python&categoryId=2');
  assert.equal(response.body.pagination.total, 1);
  assert.equal(response.body.data[0].salePrice, 0);
  const first = await request(app).get('/api/v1/courses?q=Python&sort=newest&page=1');
  const second = await request(app).get('/api/v1/courses?q=Python&sort=newest&page=2');
  assert.equal(new Set([...first.body.data, ...second.body.data].map(item => item.id)).size, 24);
  // Legacy page size and HTML remain compatible with the same ES path.
  const legacy = await request(app).get('/search?q=Python&sort=default').set('Accept', 'text/html');
  assert.equal(legacy.status, 200);
  const legacyResult = await (await import('../../src/modules/courses/services/course.service.js')).searchCourses({ q: 'Python' });
  assert.equal(legacyResult.courses.length, 8);
  const projection = await courses.searchProjection();
  assert.ok(projection.some(item => item.id === 1));
  assert.deepEqual(Object.keys(projection[0]), ['id', 'title', 'category']);
  mock.restoreAll();
});

test('ES outage is explicit; blank browse still works and invalid parameters stay validated', async () => {
  mock.method(search, 'search', async () => { throw new AppError('Tìm kiếm đang tạm gián đoạn. Vui lòng thử lại.', 503, 'SEARCH_UNAVAILABLE'); });
  const failed = await request(app).get('/api/v1/courses?q=Python');
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error.code, 'SEARCH_UNAVAILABLE');
  assert.equal((await request(app).get('/api/v1/courses')).status, 200);
  assert.equal((await request(app).get('/api/v1/courses?q=Python&sort=invalid')).status, 400);
  assert.equal((await request(app).get('/api/v1/courses?q=Python&categoryId=-1')).status, 400);
  mock.restoreAll();
  const punctuation = await request(app).get('/api/v1/courses?q=%21%40%23');
  assert.equal(punctuation.status, 200);
  assert.equal(punctuation.body.pagination.total, 0);
});

test('relaxed fallback runs once after filtered zero, preserves sorting/legacy, and never treats an empty page as zero', async () => {
  const calls = [];
  mock.method(search, 'search', async (q, options) => {
    calls.push({ q, relaxed: options?.relaxed === true });
    return options?.relaxed
      ? [{ id: 20, score: 1 }, { id: 21, score: 7 }]
      : [{ id: 1, score: 7 }, { id: 6, score: 7 }];
  });
  // id1 is disabled; id6 belongs to category1. Neither can suppress category2 fallback.
  let response = await request(app).get('/api/v1/courses?q=javxscropt&categoryId=2&sort=price_asc');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(calls.map(call => call.relaxed), [false, true]);
  assert.deepEqual(response.body.data.map(course => course.id), [20]);
  assert.equal(response.body.data[0].salePrice, 0);
  calls.length = 0;
  response = await request(app).get('/api/v1/courses?q=javxscropt&page=99');
  assert.deepEqual(response.body.data, []);
  assert.equal(response.body.pagination.total, 1);
  assert.deepEqual(calls.map(call => call.relaxed), [false]);
  calls.length = 0;
  response = await request(app).get('/api/v1/courses?q=recat&categoryId=2');
  assert.equal(response.body.pagination.total, 0);
  assert.deepEqual(calls.map(call => call.relaxed), [false]);
  calls.length = 0;
  await db('courses').where('id', 6).update({ is_disabled: true });
  const legacy = await (await import('../../src/modules/courses/services/course.service.js')).searchCourses({ q: 'javxscropt' });
  assert.deepEqual(calls.map(call => call.relaxed), [false, true]);
  assert.deepEqual(legacy.courses.map(course => course.id), [21, 20]);
  mock.restoreAll();
  let attempts = 0;
  mock.method(search, 'search', async () => { attempts++; return []; });
  response = await request(app).get('/api/v1/courses?q=javxscropt');
  assert.equal(response.body.pagination.total, 0);
  assert.equal(attempts, 2, 'empty relaxed search never triggers a third pass');
  mock.restoreAll();
  for (const [status, code] of [[503, 'SEARCH_UNAVAILABLE'], [422, 'SEARCH_QUERY_TOO_BROAD']]) {
    attempts = 0;
    mock.method(search, 'search', async () => { attempts++; throw new AppError('search failed', status, code); });
    response = await request(app).get('/api/v1/courses?q=javxscropt');
    assert.equal(response.status, status);
    assert.equal(attempts, 1, 'engine failure/cap is not a reason to widen the query');
    mock.restoreAll();
  }
});
