import './load-env.js';
import { Client } from '@elastic/elasticsearch';

export function parseCourseSearchConfig(input = process.env) {
  const provider = input.COURSE_SEARCH_PROVIDER || 'postgres';
  if (!['postgres', 'elasticsearch'].includes(provider)) throw new Error('Invalid COURSE_SEARCH_PROVIDER.');
  const alias = input.ELASTICSEARCH_ALIAS || 'academy_courses_local';
  const url = input.ELASTICSEARCH_URL || 'http://127.0.0.1:9200';
  const timeoutMs = Number(input.COURSE_SEARCH_TIMEOUT_MS || 5000);
  const pollMs = Number(input.COURSE_SEARCH_POLL_MS || 15000);
  if (provider === 'elasticsearch') {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('Invalid ELASTICSEARCH_URL.');
    if (!/^academy_courses_[a-z0-9][a-z0-9_-]{0,60}$/.test(alias)) throw new Error('ELASTICSEARCH_ALIAS must start with academy_courses_ and use lowercase letters, digits, _ or -.');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000 || !Number.isInteger(pollMs) || pollMs < 1000 || pollMs > 3600000) throw new Error('Invalid course search timeout/poll interval.');
    if (Boolean(input.ELASTICSEARCH_USERNAME) !== Boolean(input.ELASTICSEARCH_PASSWORD)) throw new Error('Both Elasticsearch username and password are required.');
  }
  return Object.freeze({ provider, alias, url, timeoutMs, pollMs,
    apiKey: input.ELASTICSEARCH_API_KEY,
    username: input.ELASTICSEARCH_USERNAME, password: input.ELASTICSEARCH_PASSWORD });
}

export const courseSearchConfig = parseCourseSearchConfig();
let client;
export function getSearchClient() {
  if (!client) {
    const config = courseSearchConfig;
    client = new Client({ node: config.url, requestTimeout: config.timeoutMs, maxRetries: 0,
      ...(config.apiKey ? { auth: { apiKey: config.apiKey } } : config.username ? { auth: { username: config.username, password: config.password } } : {}) });
  }
  return client;
}
export async function closeSearchClient() {
  const previous = client;
  client = undefined;
  if (previous) await previous.close();
}
