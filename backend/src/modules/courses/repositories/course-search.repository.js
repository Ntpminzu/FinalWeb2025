import { randomUUID } from 'node:crypto';
import { getSearchClient, courseSearchConfig } from '../../../config/elasticsearch.js';
import { AppError } from '../../../common/errors/app-error.js';
import { courseSearchMapping, courseSearchQuery, courseSearchVersion, maxCourseCandidates, searchTokens } from '../schemas/course-search.schema.js';

export const searchUnavailable = () => new AppError('Tìm kiếm đang tạm gián đoạn. Vui lòng thử lại.', 503, 'SEARCH_UNAVAILABLE');

export class CourseSearchRepository {
  constructor(client = getSearchClient, alias = courseSearchConfig.provider === 'elasticsearch' ? courseSearchConfig.alias : 'academy_courses_local') {
    if (!/^academy_courses_[a-z0-9][a-z0-9_-]{0,60}$/.test(alias)) throw new Error('Unsafe course search namespace.');
    this.client = typeof client === 'function' ? client : () => client;
    this.alias = alias;
    this.prefix = `${alias}__`;
  }
  async aliases(signal) {
    try { return await this.client().indices.getAlias({ name: this.alias }, { signal }); }
    catch (error) { if (error.meta?.statusCode === 404) return {}; throw error; }
  }
  async ready(signal) {
    const names = Object.keys(await this.aliases(signal));
    if (names.length !== 1 || !names[0].startsWith(this.prefix)) return false;
    try {
      const mapping = await this.client().indices.getMapping({ index: names[0] }, { signal });
      return mapping[names[0]]?.mappings?._meta?.courseSearchVersion === courseSearchVersion ? names[0] : false;
    } catch (error) { if (error.meta?.statusCode === 404) return false; throw error; }
  }
  async search(q, { relaxed = false } = {}) {
    const tokens = searchTokens(q);
    if (!tokens.length) return [];
    try {
      if (!await this.ready()) throw searchUnavailable();
      const result = await this.client().search({ index: this.alias, size: maxCourseCandidates, track_total_hits: true,
        allow_partial_search_results: false, _source: false, fields: ['id'],
        sort: [{ _score: 'desc' }, { id: 'desc' }], query: courseSearchQuery(tokens, { relaxed }) });
      const total = result.hits?.total;
      if (result.timed_out || result.terminated_early || !result._shards || result._shards.failed || total?.relation !== 'eq') throw searchUnavailable();
      if (total.value > maxCourseCandidates) throw new AppError('Có quá nhiều kết quả. Hãy nhập từ khóa cụ thể hơn.', 422, 'SEARCH_QUERY_TOO_BROAD');
      const hits = result.hits.hits;
      if (hits.length !== total.value) throw searchUnavailable();
      const candidates = hits.map(hit => ({ id: Number(hit.fields?.id?.[0]), score: hit._score }));
      if (new Set(candidates.map(hit => hit.id)).size !== candidates.length || candidates.some(hit => !Number.isInteger(hit.id) || hit.id <= 0 || hit.id > 2147483647 || !Number.isFinite(hit.score))) throw searchUnavailable();
      return candidates;
    } catch (error) { if (error instanceof AppError) throw error; throw searchUnavailable(); }
  }
  async publish(documents, signal) {
    const index = `${this.prefix}${Date.now()}-${randomUUID().slice(0, 8)}`;
    const client = this.client();
    await client.indices.create({ index, ...courseSearchMapping }, { signal });
    for (let start = 0; start < documents.length; start += 500) {
      const operations = documents.slice(start, start + 500).flatMap(document => [{ index: { _id: String(document.id) } }, document]);
      const bulk = await client.bulk({ index, operations }, { signal });
      if (bulk.errors || bulk.items?.length !== operations.length / 2 || bulk.items.some(item => !item.index || item.index.status >= 300 || item.index.error)) throw new Error('Course search bulk failed.');
    }
    const refresh = await client.indices.refresh({ index }, { signal });
    if (refresh._shards.failed || (await client.count({ index }, { signal })).count !== documents.length) throw new Error('Course search generation validation failed.');
    const previous = Object.keys(await this.aliases(signal));
    const actions = [...previous.map(old => ({ remove: { index: old, alias: this.alias, must_exist: true } })), { add: { index, alias: this.alias } }];
    // An acknowledgement can be lost after the server commits. Read back before deciding what is active.
    try {
      const swap = await client.indices.updateAliases({ actions }, { signal });
      if (!swap.acknowledged || swap.errors || swap.action_results?.some(action => action.error)) throw new Error('Course search alias swap failed.');
    } catch (error) {
      if (signal?.aborted || (await this.ready(signal)) !== index) throw error;
    }
    if ((await this.ready(signal)) !== index) throw new Error('Course search alias verification failed.');
    return index;
  }
  async cleanup(signal) {
    const active = new Set(Object.keys(await this.aliases(signal)));
    if (active.size !== 1 || ![...active][0].startsWith(this.prefix)) return;
    const indices = await this.client().indices.get({ index: `${this.prefix}*`, allow_no_indices: true }, { signal });
    const referenced = new Set(Object.entries(indices).filter(([, info]) => Object.keys(info.aliases || {}).length).map(([name]) => name));
    const owned = Object.keys(indices).filter(name => name.startsWith(this.prefix) && /^\d{13}-[a-f0-9]{8}$/.test(name.slice(this.prefix.length))).sort().reverse();
    const previous = owned.find(name => !active.has(name));
    const obsolete = owned.filter(name => !active.has(name) && !referenced.has(name) && name !== previous);
    if (obsolete.length) await this.client().indices.delete({ index: obsolete }, { signal });
  }
}

export default new CourseSearchRepository();
