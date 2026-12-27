'use strict';

class AnalyticsApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = 'AnalyticsApiError';
    this.status = status;
    this.detail = detail;
  }
}

function normalizeAnalyticsSessionId(sessionId) {
  return String(sessionId || '').toLowerCase().replace(/^devin-/, '').replaceAll('-', '');
}

function emptyTokenUsage() {
  return {
    input_tokens: 0,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    output_tokens: 0,
    total_input_tokens: 0,
    total_tokens: 0,
    billing_message_count: 0,
    analytics_user_message_count: 0,
  };
}

function addTokenUsage(target, row) {
  const tokens = row.tokens || {};
  target.input_tokens += Number(tokens.input_tokens || 0);
  target.cache_read_tokens += Number(tokens.cache_read_tokens || 0);
  target.cache_write_tokens += Number(tokens.cache_write_tokens || 0);
  target.output_tokens += Number(tokens.output_tokens || 0);
  target.billing_message_count += Number(row.consumption?.message_count || 0);
  target.analytics_user_message_count += Number(row.consumption?.user_message_count || 0);
  target.total_input_tokens = target.input_tokens + target.cache_read_tokens + target.cache_write_tokens;
  target.total_tokens = target.total_input_tokens + target.output_tokens;
}

function mergeTokenUsage(sessions, rows) {
  const usageBySession = new Map();
  let rowsWithTokens = 0;
  for (const row of rows || []) {
    if (!row.tokens) continue;
    rowsWithTokens += 1;
    const sessionId = normalizeAnalyticsSessionId(row.session_id);
    if (!sessionId) continue;
    const usage = usageBySession.get(sessionId) || emptyTokenUsage();
    addTokenUsage(usage, row);
    usageBySession.set(sessionId, usage);
  }

  let matchedSessions = 0;
  const mergedSessions = sessions.map((session) => {
    const usage = usageBySession.get(normalizeAnalyticsSessionId(session.session_id));
    if (!usage) return { ...session, token_usage: null, token_total: null };
    matchedSessions += 1;
    return { ...session, token_usage: usage, token_total: usage.total_tokens };
  });

  return {
    sessions: mergedSessions,
    meta: {
      rows: rows?.length || 0,
      rows_with_tokens: rowsWithTokens,
      matched_sessions: matchedSessions,
    },
  };
}

function dateAddDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function unixToDateString(unixSeconds) {
  return new Date(Number(unixSeconds || Date.now() / 1000) * 1000).toISOString().slice(0, 10);
}

function dateChunks(startDate, endDate, maxSpanDays = 89) {
  const chunks = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    const chunkEnd = dateAddDays(cursor, maxSpanDays) <= endDate ? dateAddDays(cursor, maxSpanDays) : endDate;
    chunks.push({ startDate: cursor, endDate: chunkEnd });
    cursor = dateAddDays(chunkEnd, 1);
  }
  return chunks;
}

function createAnalyticsClient({ apiKey, baseUrl = 'https://server.codeium.com/api/v2beta', fetchImpl = globalThis.fetch }) {
  async function request(pathname, params, { timeoutMs = 30000 } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const query = new URLSearchParams(params);
      const response = await fetchImpl(`${baseUrl}/${pathname}?${query}`, {
        headers: { authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      const text = await response.text();
      let body = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = { error: text };
        }
      }
      if (!response.ok) {
        throw new AnalyticsApiError(`Devin Analytics API request failed with HTTP ${response.status}`, response.status, body?.error || body?.detail || body);
      }
      return body;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function listSessionConsumptionRows({ startDate, endDate }) {
    const rows = [];
    let pageCursor = null;
    let pages = 0;
    do {
      const params = {
        start_date: startDate,
        end_date: endDate,
        product: 'agent',
        group_by: 'session',
        page_size: '10000',
      };
      if (pageCursor) params.page_cursor = pageCursor;
      const data = await request('analytics/consumption', params);
      rows.push(...(data.data || []));
      pageCursor = data.pagination?.next_page_cursor || null;
      pages += 1;
      if (pages >= 20) throw new AnalyticsApiError('Analytics pagination exceeded 20 pages', 502);
    } while (pageCursor);
    return rows;
  }

  async function listSessionConsumptionRowsForRange({ startDate, endDate }) {
    const rows = [];
    for (const chunk of dateChunks(startDate, endDate)) {
      rows.push(...await listSessionConsumptionRows(chunk));
    }
    return rows;
  }

  return { listSessionConsumptionRows, listSessionConsumptionRowsForRange };
}

module.exports = {
  AnalyticsApiError,
  createAnalyticsClient,
  dateChunks,
  emptyTokenUsage,
  mergeTokenUsage,
  normalizeAnalyticsSessionId,
  unixToDateString,
};
