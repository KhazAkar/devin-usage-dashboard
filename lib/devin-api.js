'use strict';

const { mergeTokenUsage, unixToDateString } = require('./analytics-api');

class DevinApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = 'DevinApiError';
    this.status = status;
    this.detail = detail;
  }
}

function compactServiceUserId(serviceUserId) {
  if (!serviceUserId) return '';
  const suffix = serviceUserId.length > 10 ? serviceUserId.slice(-6) : serviceUserId;
  return `service user ${suffix}`;
}

function normalizePullRequest(pr) {
  if (!pr || typeof pr !== 'object') return {};
  return {
    pr_url: pr.pr_url || pr.url || '',
    pr_state: pr.pr_state || pr.state || '',
    merged_at: pr.merged_at ?? null,
  };
}

function normalizeSession(raw, memberById = new Map()) {
  const userId = raw.user_id || null;
  const serviceUserId = raw.service_user_id || null;
  const member = userId ? memberById.get(userId) : null;
  let userLabel = member?.name || member?.email || userId || compactServiceUserId(serviceUserId) || 'unknown';
  if (raw.bot_name) userLabel = raw.bot_name;
  const userIdentity = userId || serviceUserId || 'unknown';
  const numUserMessages = Number(raw.num_user_messages || 0);
  const numDevinMessages = Number(raw.num_devin_messages || 0);
  const pullRequests = Array.isArray(raw.pull_requests) ? raw.pull_requests.map(normalizePullRequest) : [];
  const childSessionIds = Array.isArray(raw.child_session_ids) ? raw.child_session_ids : [];

  return {
    session_id: raw.session_id || raw.devin_id || '',
    devin_id: raw.devin_id || raw.session_id || '',
    title: raw.title || 'Untitled session',
    url: raw.url || (raw.session_id ? `https://app.devin.ai/sessions/${raw.session_id}` : ''),
    created_at: Number(raw.created_at || 0),
    updated_at: Number(raw.updated_at || 0),
    status: raw.status || 'unknown',
    status_detail: raw.status_detail || '',
    origin: raw.origin || 'unknown',
    category: raw.category || 'uncategorized',
    subcategory: raw.subcategory || '',
    devin_mode: raw.devin_mode || 'unknown',
    user_id: userId,
    service_user_id: serviceUserId,
    user_identity: userIdentity,
    user_label: userLabel,
    bot_name: raw.bot_name || '',
    parent_session_id: raw.parent_session_id || null,
    child_session_ids: childSessionIds,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    pull_requests: pullRequests,
    pr_count: pullRequests.length,
    num_user_messages: numUserMessages,
    num_devin_messages: numDevinMessages,
    total_messages: numUserMessages + numDevinMessages,
    acus_consumed: Number(raw.acus_consumed || 0),
    on_demand_usage: raw.on_demand_usage ?? null,
    on_demand_usage_usd: raw.on_demand_usage_usd ?? null,
    session_size: raw.session_size || '',
  };
}

function createDevinClient({ apiKey, orgId, baseUrl = 'https://api.devin.ai', fetchImpl = globalThis.fetch }) {
  async function request(pathname, { version = 'v3', timeoutMs = 30000 } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}/${version}/${pathname}`, {
        headers: {
          authorization: `Bearer ${apiKey}`,
          'x-cog-org-id': orgId,
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let body = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = { detail: text };
        }
      }
      if (!response.ok) {
        throw new DevinApiError(`Devin API request failed with HTTP ${response.status}`, response.status, body?.detail || body);
      }
      return body;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function listSessionInsights() {
    const items = [];
    let after = null;
    let hasNextPage = true;
    let pages = 0;
    while (hasNextPage) {
      const query = new URLSearchParams({ first: '100' });
      if (after) query.set('after', after);
      const data = await request(`organizations/${encodeURIComponent(orgId)}/sessions/insights?${query}`);
      items.push(...(data.items || []));
      hasNextPage = Boolean(data.has_next_page);
      after = data.end_cursor;
      pages += 1;
      if (pages >= 100) throw new DevinApiError('Session insights pagination exceeded 100 pages', 502);
      if (hasNextPage && !after) throw new DevinApiError('Session insights pagination did not provide a cursor', 502);
    }
    return { items, pages };
  }

  async function listMembers() {
    const data = await request(`organizations/${encodeURIComponent(orgId)}/members/users?first=100`, { version: 'v3beta1' });
    return data.items || [];
  }

  async function refreshUsageData({ analyticsClient = null } = {}) {
    const [sessionsResult, membersResult] = await Promise.allSettled([listSessionInsights(), listMembers()]);
    if (sessionsResult.status === 'rejected') throw sessionsResult.reason;
    const rawMembers = membersResult.status === 'fulfilled' ? membersResult.value : [];
    const memberById = new Map(rawMembers.map((member) => [member.user_id, member]));
    const rawSessions = sessionsResult.value.items;
    const warnings = membersResult.status === 'rejected' ? ['Organization member names could not be loaded; IDs are displayed instead.'] : [];
    let sessions = rawSessions.map((session) => normalizeSession(session, memberById));
    let tokenUsage = {
      status: 'not_configured',
      message: 'Per-session token totals require a Devin service-user API key with Use Local Analytics API permission.',
    };

    if (analyticsClient) {
      try {
        const createdTimes = rawSessions.map((session) => Number(session.created_at || 0)).filter(Boolean);
        const startDate = createdTimes.length ? unixToDateString(Math.min(...createdTimes)) : unixToDateString(Date.now() / 1000 - 89 * 24 * 60 * 60);
        const endDate = unixToDateString(Date.now() / 1000);
        const rows = await analyticsClient.listSessionConsumptionRowsForRange({ startDate, endDate });
        const merged = mergeTokenUsage(sessions, rows);
        sessions = merged.sessions;
        const tokenStatus = merged.meta.rows_with_tokens === 0
          ? 'no_token_rows'
          : merged.meta.matched_sessions === 0
            ? 'no_matched_sessions'
            : 'available';
        const tokenMessage = {
          available: 'Per-session token totals are loaded from Devin Analytics.',
          no_token_rows: 'Devin Analytics is reachable, but it returned no per-session token rows for this workspace.',
          no_matched_sessions: 'Devin Analytics returned token rows, but none matched Devin Cloud sessions in this workspace.',
        }[tokenStatus];
        tokenUsage = {
          status: tokenStatus,
          message: tokenMessage,
          start_date: startDate,
          end_date: endDate,
          ...merged.meta,
        };
      } catch (error) {
        tokenUsage = {
          status: 'unavailable',
          message: `Per-session token totals could not be loaded: ${error.message}`,
        };
        warnings.push(tokenUsage.message);
      }
    }

    return {
      meta: {
        org_id: orgId,
        fetched_at: new Date().toISOString(),
        source: 'Devin v3 session insights API',
        session_count: rawSessions.length,
        member_count: rawMembers.length,
        pages: sessionsResult.value.pages,
        token_usage: tokenUsage,
        warnings,
      },
      members: rawMembers.map((member) => ({
        user_id: member.user_id,
        email: member.email || '',
        name: member.name || '',
      })),
      sessions,
    };
  }

  return { listMembers, listSessionInsights, refreshUsageData };
}

module.exports = {
  DevinApiError,
  createDevinClient,
  normalizeSession,
};
