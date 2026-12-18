'use strict';

function recentFilters(filters, newest) {
  const entries = [newest, ...(Array.isArray(filters) ? filters : [])];
  return [...new Set(entries.filter(f => typeof f === 'string' && f.trim()))].slice(0, 20);
}

function suggest(filters, input) {
  const query = input.trim().toLowerCase();
  if (!query || query === '.') return filters.filter(f => f !== input);
  const terms = query.split(/\s+/);
  const prefix = [], other = [];
  for (const filter of filters) {
    const text = filter.trim().toLowerCase();
    if (filter === input || !terms.every(term => text.includes(term))) continue;
    (text.startsWith(query) ? prefix : other).push(filter);
  }
  return prefix.concat(other);
}

module.exports = { recentFilters, suggest };
