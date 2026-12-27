'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  aggregateSessions,
  costAvailability,
  filterSessions,
  sessionsToCsv,
  sortSessions,
} = require('../lib/aggregate');

function session(overrides = {}) {
  return {
    session_id: 's1',
    title: 'Fix billing dashboard',
    url: 'https://app.devin.ai/sessions/s1',
    created_at: 1767225600,
    updated_at: 1767229200,
    status: 'finished',
    status_detail: '',
    origin: 'web',
    category: 'engineering',
    subcategory: 'bugfix',
    devin_mode: 'standard',
    user_identity: 'email|user',
    user_label: 'user@example.com',
    num_user_messages: 2,
    num_devin_messages: 8,
    total_messages: 10,
    pull_requests: [{ pr_url: 'https://example.com/pr/1', pr_state: 'merged' }],
    child_session_ids: ['child-1'],
    tags: ['usage'],
    acus_consumed: 0,
    ...overrides,
  };
}

test('overview aggregation matches input sessions', () => {
  const sessions = [
    session(),
    session({ session_id: 's2', created_at: 1767225600 + 86400, num_user_messages: 1, num_devin_messages: 3, pull_requests: [], child_session_ids: [], status: 'working' }),
  ];
  const aggregate = aggregateSessions(sessions);
  assert.equal(aggregate.totals.sessions, 2);
  assert.equal(aggregate.totals.user_messages, 3);
  assert.equal(aggregate.totals.devin_messages, 11);
  assert.equal(aggregate.totals.total_messages, 14);
  assert.equal(aggregate.totals.prs, 1);
  assert.equal(aggregate.totals.merged_prs, 1);
  assert.equal(aggregate.totals.child_sessions, 1);
  assert.equal(aggregate.daily.length, 2);
  assert.deepEqual(aggregate.daily[0], {
    date: '2026-01-01',
    sessions: 1,
    user_messages: 2,
    devin_messages: 8,
    prs: 1,
  });
  assert.equal(aggregate.breakdowns.status.find((row) => row.key === 'finished').count, 1);
});

test('dollar cost fields take precedence over ACU fields', () => {
  const cost = costAvailability([
    session({ on_demand_usage: 0, acus_consumed: 5 }),
  ]);
  assert.equal(cost.kind, 'dollars');
  assert.equal(cost.available, true);
});

test('nonzero ACUs are reported when dollar fields are absent', () => {
  const cost = costAvailability([session({ acus_consumed: 2.5 })]);
  assert.equal(cost.kind, 'acus');
});

test('absent or all-zero usage fields are unavailable rather than free usage', () => {
  const cost = costAvailability([session({ acus_consumed: 0 })]);
  assert.equal(cost.kind, 'unavailable');
  assert.match(cost.label, /not exposed/i);
  assert.match(cost.label, /not free usage/i);
});

test('filters are conjunctive across fields and search', () => {
  const sessions = [
    session({ session_id: 's1', title: 'Fix usage export', tags: ['billing'], status: 'finished' }),
    session({ session_id: 's2', title: 'Write docs', tags: ['docs'], status: 'working' }),
  ];
  assert.deepEqual(filterSessions(sessions, { q: 'usage', status: 'finished', tag: 'billing' }).map((row) => row.session_id), ['s1']);
  assert.equal(filterSessions(sessions, { q: 'usage', status: 'working' }).length, 0);
});

test('date filters include the entire end day', () => {
  const sessions = [
    session({ session_id: 'early', created_at: 1767225600 }),
    session({ session_id: 'late', created_at: 1767312000 + 3600 }),
  ];
  assert.deepEqual(filterSessions(sessions, { start: '2026-01-01', end: '2026-01-02' }).map((row) => row.session_id), ['early', 'late']);
  assert.deepEqual(filterSessions(sessions, { start: '2026-01-02', end: '2026-01-02' }).map((row) => row.session_id), ['late']);
});

test('sorting uses numeric comparison for message counts', () => {
  const sorted = sortSessions([
    session({ session_id: 'small', total_messages: 2 }),
    session({ session_id: 'large', total_messages: 10 }),
  ], 'total_messages', 'asc');
  assert.deepEqual(sorted.map((row) => row.session_id), ['small', 'large']);
});

test('CSV export escapes commas, quotes, and newlines', () => {
  const csv = sessionsToCsv([session({ title: 'A, "quoted"\ntitle' })]);
  assert.ok(csv.includes('"A, ""quoted""\ntitle"'));
  assert.match(csv, /session_id,title,url/);
});
