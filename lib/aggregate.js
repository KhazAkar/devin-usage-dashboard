'use strict';

const DAY_SECONDS = 24 * 60 * 60;

function asNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function dateKey(unixSeconds) {
  return new Date(asNumber(unixSeconds) * 1000).toISOString().slice(0, 10);
}

function startOfDayUnix(dateString) {
  return Math.floor(new Date(`${dateString}T00:00:00Z`).getTime() / 1000);
}

function endOfDayUnix(dateString) {
  return startOfDayUnix(dateString) + DAY_SECONDS - 1;
}

function uniqueValues(sessions, field) {
  return [...new Set(sessions.map((session) => session[field]).filter(Boolean))].sort();
}

function countBy(items, field) {
  const counts = new Map();
  for (const item of items) {
    const key = item[field] || 'unknown';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function countPullRequests(session) {
  return Array.isArray(session.pull_requests) ? session.pull_requests.length : 0;
}

function mergedPullRequests(session) {
  if (!Array.isArray(session.pull_requests)) return 0;
  return session.pull_requests.filter((pr) => String(pr.pr_state || pr.state || '').toLowerCase() === 'merged').length;
}

function searchableText(session) {
  return [
    session.title,
    session.session_id,
    session.status,
    session.status_detail,
    session.origin,
    session.category,
    session.subcategory,
    session.devin_mode,
    session.user_label,
    session.user_id,
    session.service_user_id,
    ...(session.tags || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function filterSessions(sessions, filters = {}) {
  const query = String(filters.q || '').trim().toLowerCase();
  return sessions.filter((session) => {
    if (filters.start && asNumber(session.created_at) < startOfDayUnix(filters.start)) return false;
    if (filters.end && asNumber(session.created_at) > endOfDayUnix(filters.end)) return false;
    if (filters.status && session.status !== filters.status) return false;
    if (filters.origin && session.origin !== filters.origin) return false;
    if (filters.category && session.category !== filters.category) return false;
    if (filters.mode && session.devin_mode !== filters.mode) return false;
    if (filters.user && session.user_identity !== filters.user) return false;
    if (filters.tag && !(session.tags || []).includes(filters.tag)) return false;
    if (filters.hasPr === true && countPullRequests(session) === 0) return false;
    if (query && !searchableText(session).includes(query)) return false;
    return true;
  });
}

function sortSessions(sessions, sortBy = 'created_at', sortOrder = 'desc') {
  const direction = sortOrder === 'asc' ? 1 : -1;
  const keys = new Set([
    'title',
    'created_at',
    'updated_at',
    'status',
    'origin',
    'category',
    'devin_mode',
    'user_label',
    'num_user_messages',
    'num_devin_messages',
    'total_messages',
    'pr_count',
    'token_total',
  ]);
  const numericKeys = new Set(['created_at', 'updated_at', 'num_user_messages', 'num_devin_messages', 'total_messages', 'pr_count', 'token_total']);
  const key = keys.has(sortBy) ? sortBy : 'created_at';
  return [...sessions].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    if (numericKeys.has(key)) return ((left ?? -1) - (right ?? -1)) * direction;
    return String(left || '').localeCompare(String(right || '')) * direction;
  });
}

function costAvailability(sessions) {
  const dollarKeys = ['on_demand_usage', 'on_demand_usage_usd'];
  if (sessions.some((session) => dollarKeys.some((key) => Object.hasOwn(session, key) && session[key] !== null && session[key] !== undefined))) {
    return {
      kind: 'dollars',
      available: true,
      label: 'On-demand dollar usage is available for at least some sessions. Child sessions are excluded by the Devin API.',
    };
  }
  if (sessions.some((session) => asNumber(session.acus_consumed) > 0)) {
    return {
      kind: 'acus',
      available: true,
      label: 'ACU consumption is available. Dollar conversion is not shown because this workspace is billed in dollars.',
    };
  }
  return {
    kind: 'unavailable',
    available: false,
    label: 'Per-session dollar spend is not exposed by the public Devin API for this workspace. Zero ACUs are a billing-model artifact, not free usage.',
  };
}

function dailyBuckets(sessions) {
  const buckets = new Map();
  for (const session of sessions) {
    const key = dateKey(session.created_at);
    const bucket = buckets.get(key) || {
      date: key,
      sessions: 0,
      user_messages: 0,
      devin_messages: 0,
      prs: 0,
    };
    bucket.sessions += 1;
    bucket.user_messages += asNumber(session.num_user_messages);
    bucket.devin_messages += asNumber(session.num_devin_messages);
    bucket.prs += countPullRequests(session);
    buckets.set(key, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function aggregateSessions(sessions) {
  const totals = sessions.reduce(
    (acc, session) => {
      acc.sessions += 1;
      acc.user_messages += asNumber(session.num_user_messages);
      acc.devin_messages += asNumber(session.num_devin_messages);
      acc.prs += countPullRequests(session);
      acc.merged_prs += mergedPullRequests(session);
      acc.child_sessions += Array.isArray(session.child_session_ids) ? session.child_session_ids.length : 0;
      if (session.token_usage) {
        acc.sessions_with_token_usage += 1;
        acc.input_tokens += asNumber(session.token_usage.input_tokens);
        acc.cache_read_tokens += asNumber(session.token_usage.cache_read_tokens);
        acc.cache_write_tokens += asNumber(session.token_usage.cache_write_tokens);
        acc.output_tokens += asNumber(session.token_usage.output_tokens);
      }
      return acc;
    },
    {
      sessions: 0,
      user_messages: 0,
      devin_messages: 0,
      prs: 0,
      merged_prs: 0,
      child_sessions: 0,
      sessions_with_token_usage: 0,
      input_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      output_tokens: 0,
    },
  );
  totals.total_messages = totals.user_messages + totals.devin_messages;
  totals.total_input_tokens = totals.input_tokens + totals.cache_read_tokens + totals.cache_write_tokens;
  totals.total_tokens = totals.total_input_tokens + totals.output_tokens;

  return {
    totals,
    daily: dailyBuckets(sessions),
    breakdowns: {
      status: countBy(sessions, 'status'),
      origin: countBy(sessions, 'origin'),
      category: countBy(sessions, 'category'),
      mode: countBy(sessions, 'devin_mode'),
      user: countBy(sessions, 'user_label'),
    },
    cost: costAvailability(sessions),
  };
}

function filterOptions(sessions) {
  const tags = [...new Set(sessions.flatMap((session) => session.tags || []))].sort();
  const users = [...new Map(sessions.map((session) => [session.user_identity, session.user_label])).entries()]
    .filter(([value, label]) => value && label)
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return {
    status: uniqueValues(sessions, 'status'),
    origin: uniqueValues(sessions, 'origin'),
    category: uniqueValues(sessions, 'category'),
    mode: uniqueValues(sessions, 'devin_mode'),
    users,
    tags,
  };
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!/[",\n\r]/.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

function sessionsToCsv(sessions) {
  const headers = [
    'session_id',
    'title',
    'url',
    'created_at',
    'updated_at',
    'status',
    'status_detail',
    'origin',
    'category',
    'subcategory',
    'devin_mode',
    'user_label',
    'user_messages',
    'devin_messages',
    'total_messages',
    'pr_count',
    'merged_pr_count',
    'acus_consumed',
    'on_demand_usage',
    'on_demand_usage_usd',
    'session_size',
    'input_tokens',
    'cache_read_tokens',
    'cache_write_tokens',
    'output_tokens',
    'total_input_tokens',
    'total_tokens',
    'tags',
    'parent_session_id',
    'child_session_count',
  ];
  const rows = sessions.map((session) => [
    session.session_id,
    session.title,
    session.url,
    new Date(asNumber(session.created_at) * 1000).toISOString(),
    new Date(asNumber(session.updated_at) * 1000).toISOString(),
    session.status,
    session.status_detail,
    session.origin,
    session.category,
    session.subcategory,
    session.devin_mode,
    session.user_label,
    asNumber(session.num_user_messages),
    asNumber(session.num_devin_messages),
    asNumber(session.num_user_messages) + asNumber(session.num_devin_messages),
    countPullRequests(session),
    mergedPullRequests(session),
    asNumber(session.acus_consumed),
    session.on_demand_usage,
    session.on_demand_usage_usd,
    session.session_size,
    session.token_usage?.input_tokens,
    session.token_usage?.cache_read_tokens,
    session.token_usage?.cache_write_tokens,
    session.token_usage?.output_tokens,
    session.token_usage?.total_input_tokens,
    session.token_usage?.total_tokens,
    (session.tags || []).join(' '),
    session.parent_session_id,
    Array.isArray(session.child_session_ids) ? session.child_session_ids.length : 0,
  ]);
  return [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n') + '\n';
}

module.exports = {
  aggregateSessions,
  costAvailability,
  countPullRequests,
  endOfDayUnix,
  filterOptions,
  filterSessions,
  mergedPullRequests,
  sessionsToCsv,
  sortSessions,
  startOfDayUnix,
};
