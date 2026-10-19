import { createHash } from 'node:crypto';
import CourseRepository from '../repositories/course.repository.js';
import searchRepository from '../repositories/course-search.repository.js';
import { courseSearchVersion } from '../schemas/course-search.schema.js';
import { courseSearchConfig } from '../../../config/elasticsearch.js';

export function createCourseSearchIndexer({ courses = CourseRepository, search = searchRepository, intervalMs = courseSearchConfig.pollMs, logger = console } = {}) {
  let fingerprint;
  let generation;
  let running;
  let timer;
  let started = false;
  let stopped = false;
  const abort = new AbortController();
  function runOnce() {
    if (stopped) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      const documents = await courses.searchProjection();
      const next = createHash('sha256').update(JSON.stringify([courseSearchVersion, documents])).digest('hex');
      if (stopped) return;
      if (next !== fingerprint || (await search.ready(abort.signal)) !== generation) {
        if (stopped) return;
        generation = await search.publish(documents, abort.signal);
        fingerprint = next;
      }
      if (!stopped) await search.cleanup(abort.signal);
    })().finally(() => { running = undefined; });
    return running;
  }
  async function sweep() {
    try { await runOnce(); }
    catch { if (!stopped) logger.error('Course search sync failed; previous index retained, retrying next sweep.'); }
    if (!stopped) { timer = setTimeout(sweep, intervalMs); timer.unref(); }
  }
  return {
    runOnce,
    start() { if (!started && !stopped) { started = true; void sweep(); } },
    async stop() { stopped = true; clearTimeout(timer); abort.abort(); await running?.catch(() => {}); },
  };
}

let indexer;
export function startCourseSearchIndexer() {
  if (courseSearchConfig.provider !== 'elasticsearch') return null;
  indexer ||= createCourseSearchIndexer();
  indexer.start();
  return indexer;
}
