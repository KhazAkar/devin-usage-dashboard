'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createAnalyticsClient,
  dateChunks,
  mergeTokenUsage,
  normalizeAnalyticsSessionId,
} = require('../lib/analytics-api');
const { aggregateSessions, sessionsToCsv } = require('../lib/aggregate');
const { createDevinClient } = require('../lib/devin-api');

function tokenRow(sessionId, tokens, overrides = {}) {
  return {
    session_id: sessionId,
    consumption: { message_count: 3, user_message_count: 1 },
    tokens: {
      input_tokens: 100,
      cache_read_tokens: 200,
      cache_write_tokens: 50,
      output_tokens: 25,
      ...tokens,
    },
    ...overrides,
  };
}

test('hyphenated analytics session IDs match unprefixed Devin IDs', () => {
  assert.equal(normalizeAnalyticsSessionId('01234567-89ab-cdef-0123-456789abcdef'), '0123456789abcdef0123456789abcdef');
  assert.equal(normalizeAnalyticsSessionId('devin-0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
});

test('token usage rows are summed across chunks and unmatched sessions remain null', () => {
  const id = '01234567-89ab-cdef-0123-456789abcdef';
  const merged = mergeTokenUsage(
    [
      { session_id: '0123456789abcdef0123456789abcdef' },
      { session_id: 'ffffffffffffffffffffffffffffffff' },
    ],
    [
      tokenRow(id, { input_tokens: 100 }),
      tokenRow(id, { input_tokens: 300, output_tokens: 75 }),
      { session_id: id, consumption: { message_count: 1 } },
    ],
  );
  const usage = merged.sessions[0].token_usage;
  assert.equal(usage.input_tokens, 400);
  assert.equal(usage.cache_read_tokens, 400);
  assert.equal(usage.cache_write_tokens, 100);
  assert.equal(usage.output_tokens, 100);
  assert.equal(usage.total_input_tokens, 900);
  assert.equal(usage.total_tokens, 1000);
  assert.equal(merged.sessions[0].token_total, 1000);
  assert.equal(merged.sessions[1].token_usage, null);
  assert.equal(merged.meta.rows_with_tokens, 2);
  assert.equal(merged.meta.matched_sessions, 1);
});

test('token totals aggregate only sessions with token rows', () => {
  const aggregate = aggregateSessions([
    {
      created_at: 1767225600,
      num_user_messages: 0,
      num_devin_messages: 0,
      pull_requests: [],
      child_session_ids: [],
      token_usage: {
        input_tokens: 10,
        cache_read_tokens: 20,
        cache_write_tokens: 5,
        output_tokens: 7,
      },
    },
    { created_at: 1767225600, num_user_messages: 0, num_devin_messages: 0, pull_requests: [], child_session_ids: [], token_usage: null },
  ]);
  assert.equal(aggregate.totals.sessions_with_token_usage, 1);
  assert.equal(aggregate.totals.total_input_tokens, 35);
  assert.equal(aggregate.totals.total_tokens, 42);
});

test('CSV export includes token columns without inventing zeros', () => {
  const csv = sessionsToCsv([{ session_id: 's1', created_at: 1, updated_at: 1, token_usage: null, pull_requests: [], tags: [] }]);
  const header = csv.split('\n')[0];
  assert.match(header, /input_tokens,cache_read_tokens,cache_write_tokens,output_tokens,total_input_tokens,total_tokens/);
  const row = csv.split('\n')[1];
  assert.match(row, /,,,,,,,/);
});

test('analytics date chunks respect the 90-day inclusive API limit', () => {
  assert.deepEqual(dateChunks('2026-01-01', '2026-03-31'), [{ startDate: '2026-01-01', endDate: '2026-03-31' }]);
  assert.deepEqual(dateChunks('2026-01-01', '2026-04-01'), [
    { startDate: '2026-01-01', endDate: '2026-03-31' },
    { startDate: '2026-04-01', endDate: '2026-04-01' },
  ]);
});

test('analytics client requests session consumption without exposing the key in errors', async () => {
  const calls = [];
  const client = createAnalyticsClient({
    apiKey: 'test-key',
    baseUrl: 'https://analytics.example',
    fetchImpl: async (url, options) => {
      calls.push({ url, authorization: options.headers.authorization });
      return new Response(JSON.stringify({ data: [], pagination: { next_page_cursor: null } }), { status: 200 });
    },
  });
  await client.listSessionConsumptionRows({ startDate: '2026-12-01', endDate: '2026-12-27' });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /group_by=session/);
  assert.match(calls[0].url, /product=agent/);
  assert.equal(calls[0].authorization, 'Bearer test-key');

  const failing = createAnalyticsClient({
    apiKey: 'test-key',
    baseUrl: 'https://analytics.example',
    fetchImpl: async () => new Response(JSON.stringify({ error: 'denied' }), { status: 401 }),
  });
  await assert.rejects(() => failing.listSessionConsumptionRows({ startDate: '2026-12-01', endDate: '2026-12-27' }), (error) => {
    assert.equal(error.status, 401);
    assert.equal(JSON.stringify({ message: error.message, detail: error.detail }).includes('test-key'), false);
    return true;
  });
});

test('Devin refresh merges analytics token usage onto sessions', async () => {
  const bareId = '0123456789abcdef0123456789abcdef';
  const analyticsId = '01234567-89ab-cdef-0123-456789abcdef';
  const devin = createDevinClient({
    apiKey: 'devin-key',
    orgId: 'org-test',
    fetchImpl: async (url) => {
      if (url.includes('sessions/insights')) {
        return new Response(JSON.stringify({
          items: [{ session_id: bareId, title: 'Token session', created_at: 1767225600, updated_at: 1767229200 }],
          has_next_page: false,
          end_cursor: null,
        }), { status: 200 });
      }
      if (url.includes('members/users')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });
  const analyticsClient = {
    async listSessionConsumptionRowsForRange({ startDate, endDate }) {
      assert.match(startDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(endDate, /^\d{4}-\d{2}-\d{2}$/);
      return [tokenRow(analyticsId, { input_tokens: 500, output_tokens: 100 })];
    },
  };

  const data = await devin.refreshUsageData({ analyticsClient });
  assert.equal(data.meta.token_usage.status, 'available');
  assert.equal(data.sessions[0].token_usage.input_tokens, 500);
  assert.equal(data.sessions[0].token_usage.output_tokens, 100);
  assert.equal(data.sessions[0].token_total, 850);
  assert.equal(JSON.stringify(data).includes('devin-key'), false);
});
