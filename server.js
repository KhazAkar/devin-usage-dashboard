'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDevinClient } = require('./lib/devin-api');
const { createAnalyticsClient } = require('./lib/analytics-api');
const {
  aggregateSessions,
  filterOptions,
  filterSessions,
  sessionsToCsv,
  sortSessions,
} = require('./lib/aggregate');

const rootDir = __dirname;
const publicDir = path.join(rootDir, 'public');
const defaultCacheFile = path.join(os.homedir(), '.devin-usage-dashboard-cache.json');

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(payload);
}

function sendError(response, status, error) {
  sendJson(response, status, {
    error: error.message || 'Unexpected server error',
    status,
  });
}

function parseBoolean(value) {
  return value === 'true' || value === '1';
}

function filtersFromQuery(query) {
  const filters = {
    q: query.get('q') || '',
    start: query.get('start') || '',
    end: query.get('end') || '',
    status: query.get('status') || '',
    origin: query.get('origin') || '',
    category: query.get('category') || '',
    mode: query.get('mode') || '',
    user: query.get('user') || '',
    tag: query.get('tag') || '',
  };
  if (parseBoolean(query.get('has_pr'))) filters.hasPr = true;
  return filters;
}

function validateDateFilters(filters) {
  for (const key of ['start', 'end']) {
    if (filters[key] && !/^\d{4}-\d{2}-\d{2}$/.test(filters[key])) {
      throw new Error(`${key} must use YYYY-MM-DD format`);
    }
  }
  if (filters.start && filters.end && filters.start > filters.end) {
    throw new Error('start must be before or equal to end');
  }
}

function parsePage(query) {
  const page = Math.max(1, Number.parseInt(query.get('page') || '1', 10) || 1);
  const pageSize = Math.min(200, Math.max(10, Number.parseInt(query.get('page_size') || '50', 10) || 50));
  return { page, pageSize };
}

async function readJsonFile(filePath) {
  const text = await fs.readFile(filePath, 'utf8');
  return JSON.parse(text);
}

async function writeJsonFileAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp-${process.pid}`;
  await fs.writeFile(temporaryPath, JSON.stringify(data), 'utf8');
  await fs.rename(temporaryPath, filePath);
}

function createApp({
  cacheFile = process.env.DEVIN_CACHE_FILE || defaultCacheFile,
  apiKey = process.env.DEVIN_API_KEY || '',
  orgId = process.env.DEVIN_ORG_ID || '',
  analyticsApiKey = process.env.DEVIN_ANALYTICS_API_KEY || '',
  fetchImpl = globalThis.fetch,
  autoRefresh = false,
} = {}) {
  let cachedData = null;
  let cacheError = null;
  let refreshPromise = null;

  const configured = Boolean(apiKey && orgId);
  const client = configured ? createDevinClient({ apiKey, orgId, fetchImpl }) : null;
  const analyticsClient = analyticsApiKey ? createAnalyticsClient({ apiKey: analyticsApiKey, fetchImpl }) : null;

  async function loadCache() {
    if (cachedData) return cachedData;
    try {
      cachedData = await readJsonFile(cacheFile);
      return cachedData;
    } catch (error) {
      if (error.code !== 'ENOENT') cacheError = `Cache could not be read: ${error.message}`;
      if (!configured) throw new Error('DEVIN_API_KEY and DEVIN_ORG_ID are required before usage data can be loaded');
      return refreshData();
    }
  }

  async function refreshData() {
    if (!configured) throw new Error('DEVIN_API_KEY and DEVIN_ORG_ID are required');
    if (!refreshPromise) {
      refreshPromise = client.refreshUsageData({ analyticsClient })
        .then(async (data) => {
          await writeJsonFileAtomic(cacheFile, data);
          cachedData = data;
          cacheError = null;
          return data;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }
    return refreshPromise;
  }

  async function dashboardPayload(url) {
    const filters = filtersFromQuery(url.searchParams);
    validateDateFilters(filters);
    const data = await loadCache();
    const allSessions = data.sessions || [];
    const filtered = filterSessions(allSessions, filters);
    const sorted = sortSessions(filtered, url.searchParams.get('sort'), url.searchParams.get('order'));
    const { page, pageSize } = parsePage(url.searchParams);
    const startIndex = (page - 1) * pageSize;
    return {
      meta: {
        ...(data.meta || {}),
        cache_error: cacheError,
        generated_at: new Date().toISOString(),
      },
      options: filterOptions(allSessions),
      aggregate: aggregateSessions(filtered),
      pagination: {
        page,
        page_size: pageSize,
        total: sorted.length,
        total_pages: Math.max(1, Math.ceil(sorted.length / pageSize)),
      },
      sessions: sorted.slice(startIndex, startIndex + pageSize),
    };
  }

  async function csvPayload(url) {
    const filters = filtersFromQuery(url.searchParams);
    validateDateFilters(filters);
    const data = await loadCache();
    const filtered = filterSessions(data.sessions || [], filters);
    const sorted = sortSessions(filtered, url.searchParams.get('sort'), url.searchParams.get('order'));
    return sessionsToCsv(sorted);
  }

  async function serveStatic(response, pathname) {
    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(pathname);
    } catch {
      response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Bad path');
      return;
    }
    const requested = decodedPathname === '/' ? '/index.html' : decodedPathname;
    const filePath = path.normalize(path.join(publicDir, requested));
    if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${path.sep}`)) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    try {
      const body = await fs.readFile(filePath);
      response.writeHead(200, {
        'content-type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      response.end(body);
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Not found');
    }
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname === '/api/health') {
        sendJson(response, 200, { ok: true, configured });
      } else if (url.pathname === '/api/sessions' && request.method === 'GET') {
        sendJson(response, 200, await dashboardPayload(url));
      } else if (url.pathname === '/api/export.csv' && request.method === 'GET') {
        const csv = await csvPayload(url);
        response.writeHead(200, {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="devin-usage-sessions.csv"',
          'cache-control': 'no-store',
        });
        response.end(csv);
      } else if (url.pathname === '/api/refresh' && request.method === 'POST') {
        sendJson(response, 200, { meta: (await refreshData()).meta });
      } else if (url.pathname.startsWith('/api/')) {
        sendJson(response, 404, { error: 'Unknown API endpoint', status: 404 });
      } else if (request.method === 'GET') {
        await serveStatic(response, url.pathname);
      } else {
        response.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Method not allowed');
      }
    } catch (error) {
      const status = error.message.includes('required') ? 503 : error.message.includes('YYYY-MM-DD') || error.message.includes('start must') ? 400 : 500;
      sendError(response, status, error);
    }
  });

  if (autoRefresh && configured) {
    refreshData().catch(() => {});
    const interval = setInterval(() => refreshData().catch(() => {}), 15 * 60 * 1000);
    interval.unref();
  }

  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const server = createApp({ autoRefresh: true });
  server.listen(port, () => {
    console.log(`Devin usage dashboard listening on http://localhost:${port}`);
  });
}

module.exports = { createApp };
