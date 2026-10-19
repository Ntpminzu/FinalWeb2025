export const courseSearchVersion = 2;
export const maxCourseCandidates = 10000;

export function searchTokens(value) {
  return String(value).normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

export const courseSearchMapping = {
  settings: { number_of_shards: 1, number_of_replicas: 0, max_ngram_diff: 197, analysis: {
    char_filter: { vietnamese_d: { type: 'mapping', mappings: ['đ => d', 'Đ => D'] } },
    tokenizer: { course_words: { type: 'pattern', pattern: '[^\\p{L}\\p{N}]+' } },
    filter: { course_prefixes: { type: 'edge_ngram', min_gram: 3, max_gram: 200, preserve_original: true } },
    analyzer: {
      course_text: { type: 'custom', char_filter: ['vietnamese_d'], tokenizer: 'course_words', filter: ['lowercase', 'asciifolding'] },
      course_prefix: { type: 'custom', char_filter: ['vietnamese_d'], tokenizer: 'course_words', filter: ['lowercase', 'asciifolding', 'course_prefixes'] },
    },
  } },
  mappings: { dynamic: 'strict', _meta: { courseSearchVersion }, properties: {
    id: { type: 'integer' },
    title: { type: 'text', analyzer: 'course_text', copy_to: 'search_text' },
    category: { type: 'text', analyzer: 'course_text', copy_to: 'search_text' },
    search_text: { type: 'text', analyzer: 'course_text', fields: {
      prefix: { type: 'text', analyzer: 'course_prefix', search_analyzer: 'course_text' },
    } },
  } },
};

export function courseSearchQuery(tokens, { relaxed = false } = {}) {
  const text = tokens.join(' ');
  const tier = (filter, boost) => ({ constant_score: { filter, boost } });
  const fuzzy = { bool: { must: tokens.map((token, index) => {
    const length = [...token].length;
    const options = { query: token, fuzziness: length < 3 ? 0 : relaxed && length >= 8 ? 2 : 1,
      fuzzy_transpositions: true, max_expansions: 25 };
    if (index !== tokens.length - 1) return { match: { search_text: options } };
    return { bool: { minimum_should_match: 1, should: [
      { prefix: { search_text: token } },
      ...(length >= 3 ? [{ match: { 'search_text.prefix': options } }] : []),
    ] } };
  }) } };
  // Fixed tiers guarantee exact > prefix > fuzzy regardless of BM25/token frequency.
  return { dis_max: { tie_breaker: 0, queries: [
    tier({ match: { title: { query: text, operator: 'and' } } }, 7),
    tier({ match: { search_text: { query: text, operator: 'and' } } }, 6),
    tier({ match_bool_prefix: { title: { query: text, operator: 'and' } } }, 5),
    tier({ match_bool_prefix: { search_text: { query: text, operator: 'and' } } }, 4),
    tier(fuzzy, 1),
  ] } };
}
