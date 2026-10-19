import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCourseSearchConfig } from '../../src/config/elasticsearch.js';
import { CourseSearchRepository } from '../../src/modules/courses/repositories/course-search.repository.js';
import { createCourseSearchIndexer } from '../../src/modules/courses/services/course-search-index.service.js';
import { searchTokens, courseSearchVersion } from '../../src/modules/courses/schemas/course-search.schema.js';

test('provider is opt-in; invalid engine configuration fails before connecting', () => {
  assert.equal(parseCourseSearchConfig({}).provider, 'postgres');
  assert.throws(() => parseCourseSearchConfig({ COURSE_SEARCH_PROVIDER: 'other' }));
  assert.throws(() => parseCourseSearchConfig({ COURSE_SEARCH_PROVIDER: 'elasticsearch', ELASTICSEARCH_ALIAS: '*' }));
  assert.throws(() => parseCourseSearchConfig({ COURSE_SEARCH_PROVIDER: 'elasticsearch', COURSE_SEARCH_POLL_MS: 'NaN' }));
  assert.throws(() => parseCourseSearchConfig({ COURSE_SEARCH_PROVIDER: 'elasticsearch', ELASTICSEARCH_URL: 'http://secret:password@localhost' }));
  assert.deepEqual(searchTokens('ĐỒ họa LẬP trình'), ['do', 'hoa', 'lap', 'trinh']);
});

test('search rejects partial, truncated and excessive candidates; punctuation does not contact engine', async () => {
  const alias = 'academy_courses_unit';
  const index = `${alias}__1234567890123-12345678`;
  let response = { hits: { total: { value: 1, relation: 'eq' }, hits: [{ fields: { id: [1] }, _score: 1 }] }, _shards: { failed: 0 }, timed_out: false };
  const fake = { indices: {
    getAlias: async () => ({ [index]: {} }),
    getMapping: async () => ({ [index]: { mappings: { _meta: { courseSearchVersion } } } }),
  }, search: async () => response };
  const repo = new CourseSearchRepository(fake, alias);
  assert.deepEqual(await repo.search('Python'), [{ id: 1, score: 1 }]);
  response = { ...response, timed_out: true };
  await assert.rejects(repo.search('Python'), { code: 'SEARCH_UNAVAILABLE' });
  response = { timed_out: false, _shards: { failed: 0 }, hits: { total: { value: 10001, relation: 'eq' }, hits: [] } };
  await assert.rejects(repo.search('Python'), { code: 'SEARCH_QUERY_TOO_BROAD' });
  response.hits.total.value = 1;
  await assert.rejects(repo.search('Python'), { code: 'SEARCH_UNAVAILABLE' });
  response = { timed_out: false, _shards: { failed: 1 }, hits: { total: { value: 0, relation: 'eq' }, hits: [] } };
  await assert.rejects(repo.search('Python'), { code: 'SEARCH_UNAVAILABLE' });
  response._shards.failed = 0;
  response.hits.total.relation = 'gte';
  await assert.rejects(repo.search('Python'), { code: 'SEARCH_UNAVAILABLE' });
  const offline = new CourseSearchRepository(() => { throw new Error('offline'); }, alias);
  assert.deepEqual(await offline.search('!@#$'), []);
  await assert.rejects(offline.search('Python'), { code: 'SEARCH_UNAVAILABLE' });
});

test('publisher retries failed builds, repairs unchanged missing alias, serializes and stops', async () => {
  let publishes = 0;
  let active = false;
  let fail = true;
  let cleanups = 0;
  const worker = createCourseSearchIndexer({
    courses: { searchProjection: async () => [{ id: 1, title: 'Python', category: '' }] },
    search: { ready: async () => active, cleanup: async () => { cleanups++; },
      publish: async () => { publishes++; if (fail) throw new Error('bulk failed'); active = `generation${publishes}`; return active; } },
  });
  await assert.rejects(worker.runOnce());
  fail = false;
  const first = worker.runOnce();
  assert.equal(worker.runOnce(), first);
  await first;
  await worker.runOnce();
  assert.equal(publishes, 2);
  active = false;
  await worker.runOnce();
  assert.equal(publishes, 3);
  await worker.stop();
  await worker.runOnce();
  assert.equal(publishes, 3);
  assert.equal(cleanups, 3);
});

test('shutdown during projection read prevents a late publish', async () => {
  let release;
  let publishes = 0;
  const worker = createCourseSearchIndexer({
    courses: { searchProjection: () => new Promise(resolve => { release = resolve; }) },
    search: { publish: async () => { publishes++; }, cleanup: async () => {}, ready: async () => false },
  });
  const pending = worker.runOnce();
  const stopping = worker.stop();
  release([{ id: 1, title: 'Python', category: '' }]);
  await Promise.all([pending, stopping]);
  assert.equal(publishes, 0);
});
