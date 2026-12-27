'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return `http://127.0.0.1:${address.port}`;
}

async function close(server) {
  await new Promise((resolve) => server.close(resolve));
}

function cachedData() {
  return {
    meta: {
      org_id: 'org-test',
      fetched_at: '2026-01-02T00:00:00.000Z',
      session_count: 2,
      warnings: [],
    },
    members: [],
    sessions: [
      {
        session_id: 's1',
        title: 'Alpha, export',
        url: 'https://app.devin.ai/sessions/s1',
        created_at: 1767225600,
        updated_at: 1767229200,
        status: 'finished',
        status_detail: '',
        origin: 'web',
        category: 'engineering',
        subcategory: '',
        devin_mode: 'standard',
        user_identity: 'email|user',
        user_label: 'user@example.com',
        user_id: 'email|user',
        service_user_id: null,
        parent_session_id: null,
        child_session_ids: [],
        tags: ['billing'],
        pull_requests: [],
        pr_count: 0,
        num_user_messages: 2,
        num_devin_messages: 8,
        total_messages: 10,
        acus_consumed: 0,
      },
      {
        session_id: 's2',
        title: 'Beta',
        url: 'https://app.devin.ai/sessions/s2',
        created_at: 1767312000,
        updated_at: 1767315600,
        status: 'working',
        status_detail: '',
        origin: 'api',
        category: 'analysis',
        subcategory: '',
        devin_mode: 'ultra',
        user_identity: 'email|user',
        user_label: 'user@example.com',
        user_id: 'email|user',
        service_user_id: null,
        parent_session_id: null,
        child_session_ids: [],
        tags: [],
        pull_requests: [],
        pr_count: 0,
        num_user_messages: 1,
        num_devin_messages: 3,
        total_messages: 4,
        acus_consumed: 0,
      },
    ],
  };
}

test('server returns filtered sessions, aggregates, and safe metadata', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devin-usage-dashboard-test-'));
  const cacheFile = path.join(dir, 'cache.json');
  await fs.writeFile(cacheFile, JSON.stringify(cachedData()), 'utf8');
  const server = createApp({ cacheFile, apiKey: '', orgId: '' });
  t.after(() => close(server));
  const base = await listen(server);

  const response = await fetch(`${base}/api/sessions?status=finished&sort=created_at&order=desc`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.pagination.total, 1);
  assert.equal(body.sessions[0].session_id, 's1');
  assert.equal(body.aggregate.totals.total_messages, 10);
  assert.equal(body.aggregate.cost.kind, 'unavailable');
  assert.equal(body.meta.org_id, 'org-test');
  assert.equal(JSON.stringify(body).includes('Bearer'), false);
});

test('CSV endpoint respects filters and escapes rows', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devin-usage-dashboard-test-'));
  const cacheFile = path.join(dir, 'cache.json');
  await fs.writeFile(cacheFile, JSON.stringify(cachedData()), 'utf8');
  const server = createApp({ cacheFile, apiKey: '', orgId: '' });
  t.after(() => close(server));
  const base = await listen(server);

  const response = await fetch(`${base}/api/export.csv?q=alpha`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/csv/);
  const csv = await response.text();
  assert.match(csv, /"Alpha, export"/);
  assert.doesNotMatch(csv, /Beta/);
});

test('unconfigured server returns a safe configuration error', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devin-usage-dashboard-test-'));
  const server = createApp({ cacheFile: path.join(dir, 'missing-cache.json'), apiKey: '', orgId: '' });
  t.after(() => close(server));
  const base = await listen(server);

  const response = await fetch(`${base}/api/sessions`);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.match(body.error, /DEVIN_API_KEY/);
  assert.equal(JSON.stringify(body).includes('secret'), false);
});

test('invalid dates are rejected', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devin-usage-dashboard-test-'));
  const cacheFile = path.join(dir, 'cache.json');
  await fs.writeFile(cacheFile, JSON.stringify(cachedData()), 'utf8');
  const server = createApp({ cacheFile, apiKey: '', orgId: '' });
  t.after(() => close(server));
  const base = await listen(server);

  const response = await fetch(`${base}/api/sessions?start=01-01-2026`);
  assert.equal(response.status, 400);
});

test('static file serving rejects path traversal', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'devin-usage-dashboard-test-'));
  const cacheFile = path.join(dir, 'cache.json');
  await fs.writeFile(cacheFile, JSON.stringify(cachedData()), 'utf8');
  const server = createApp({ cacheFile, apiKey: '', orgId: '' });
  t.after(() => close(server));
  const base = await listen(server);

  const response = await fetch(`${base}/..%2fpackage.json`);
  assert.equal(response.status, 403);
});
