const elements = {
  notice: document.querySelector('#notice'),
  lastRefresh: document.querySelector('#last-refresh'),
  refreshButton: document.querySelector('#refresh-button'),
  range: document.querySelector('#filter-range'),
  startWrap: document.querySelector('#start-wrap'),
  endWrap: document.querySelector('#end-wrap'),
  start: document.querySelector('#filter-start'),
  end: document.querySelector('#filter-end'),
  q: document.querySelector('#filter-q'),
  status: document.querySelector('#filter-status'),
  origin: document.querySelector('#filter-origin'),
  category: document.querySelector('#filter-category'),
  mode: document.querySelector('#filter-mode'),
  user: document.querySelector('#filter-user'),
  tag: document.querySelector('#filter-tag'),
  hasPr: document.querySelector('#filter-has-pr'),
  reset: document.querySelector('#reset-filters'),
  exportLink: document.querySelector('#export-link'),
  metricSessions: document.querySelector('#metric-sessions'),
  metricMessages: document.querySelector('#metric-messages'),
  metricUserMessages: document.querySelector('#metric-user-messages'),
  metricPrs: document.querySelector('#metric-prs'),
  metricMergedPrs: document.querySelector('#metric-merged-prs'),
  metricTokens: document.querySelector('#metric-tokens'),
  metricTokenCoverage: document.querySelector('#metric-token-coverage'),
  dailyChart: document.querySelector('#daily-chart'),
  breakdowns: document.querySelector('#breakdowns'),
  rows: document.querySelector('#session-rows'),
  tableCount: document.querySelector('#table-count'),
  previousPage: document.querySelector('#previous-page'),
  nextPage: document.querySelector('#next-page'),
  pageLabel: document.querySelector('#page-label'),
};

const state = {
  page: 1,
  sort: 'created_at',
  order: 'desc',
  loading: false,
};

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function defaultDates() {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 29);
  elements.start.value = isoDate(start);
  elements.end.value = isoDate(end);
}

function currentDateRange() {
  const value = elements.range.value;
  if (value === 'all') return { start: '', end: '' };
  if (value === 'custom') return { start: elements.start.value, end: elements.end.value };
  const days = Number(value);
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - days + 1);
  return { start: isoDate(start), end: isoDate(end) };
}

function activeParams(includePagination = true) {
  const params = new URLSearchParams();
  const range = currentDateRange();
  if (range.start) params.set('start', range.start);
  if (range.end) params.set('end', range.end);
  for (const [key, element] of [
    ['q', elements.q],
    ['status', elements.status],
    ['origin', elements.origin],
    ['category', elements.category],
    ['mode', elements.mode],
    ['user', elements.user],
    ['tag', elements.tag],
  ]) {
    if (element.value) params.set(key, element.value);
  }
  if (elements.hasPr.checked) params.set('has_pr', 'true');
  params.set('sort', state.sort);
  params.set('order', state.order);
  if (includePagination) {
    params.set('page', String(state.page));
    params.set('page_size', '50');
  }
  return params;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatNumber(value) {
  return new Intl.NumberFormat().format(value || 0);
}

function formatCompactNumber(value) {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function formatDateTime(unixSeconds) {
  if (!unixSeconds) return '—';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(unixSeconds * 1000));
}

function compactId(id) {
  if (!id) return '';
  return id.length <= 13 ? id : `${id.slice(0, 6)}…${id.slice(-5)}`;
}

function setNotice(messages) {
  const visible = messages.filter(Boolean);
  elements.notice.classList.toggle('hidden', visible.length === 0);
  elements.notice.innerHTML = visible.map((message) => `<div>${escapeHtml(message)}</div>`).join('');
}

function populateSelect(select, values, selectedValue) {
  const current = selectedValue ?? select.value;
  const options = ['<option value="">All</option>'];
  for (const value of values) {
    const item = typeof value === 'object' ? value : { value, label: value };
    options.push(`<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`);
  }
  select.innerHTML = options.join('');
  select.value = values.some((value) => (typeof value === 'object' ? value.value : value) === current) ? current : '';
}

function populateOptions(options) {
  populateSelect(elements.status, options.status || []);
  populateSelect(elements.origin, options.origin || []);
  populateSelect(elements.category, options.category || []);
  populateSelect(elements.mode, options.mode || []);
  populateSelect(elements.user, options.users || []);
  populateSelect(elements.tag, options.tags || []);
}

function renderMetrics(aggregate) {
  const totals = aggregate.totals;
  elements.metricSessions.textContent = formatNumber(totals.sessions);
  elements.metricMessages.textContent = formatNumber(totals.total_messages);
  elements.metricUserMessages.textContent = formatNumber(totals.user_messages);
  elements.metricPrs.textContent = formatNumber(totals.prs);
  elements.metricMergedPrs.textContent = formatNumber(totals.merged_prs);
  const tokenCoverage = totals.sessions_with_token_usage || 0;
  elements.metricTokens.textContent = tokenCoverage ? formatCompactNumber(totals.total_tokens) : '—';
  elements.metricTokens.title = tokenCoverage ? `${formatNumber(totals.total_tokens)} total tokens` : '';
  elements.metricTokenCoverage.textContent = tokenCoverage ? `${tokenCoverage}/${totals.sessions} sessions` : '';
}

function renderDailyChart(daily) {
  if (!daily.length) {
    elements.dailyChart.innerHTML = '<div class="empty-state">No activity in this range.</div>';
    return;
  }
  const width = 820;
  const height = 230;
  const pad = { top: 14, right: 16, bottom: 32, left: 38 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const maxSessions = Math.max(1, ...daily.map((day) => day.sessions));
  const maxMessages = Math.max(1, ...daily.map((day) => day.user_messages + day.devin_messages));
  const step = innerWidth / daily.length;
  const barWidth = Math.max(2, Math.min(28, step * 0.62));
  const bars = daily
    .map((day, index) => {
      const x = pad.left + index * step + (step - barWidth) / 2;
      const barHeight = (day.sessions / maxSessions) * innerHeight;
      const y = pad.top + innerHeight - barHeight;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" rx="2"><title>${escapeHtml(day.date)}: ${day.sessions} sessions</title></rect>`;
    })
    .join('');
  const points = daily
    .map((day, index) => {
      const x = pad.left + index * step + step / 2;
      const messages = day.user_messages + day.devin_messages;
      const y = pad.top + innerHeight - (messages / maxMessages) * innerHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const firstDate = daily[0].date;
  const lastDate = daily[daily.length - 1].date;
  elements.dailyChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily session and message activity">
      <line x1="${pad.left}" x2="${width - pad.right}" y1="${pad.top + innerHeight}" y2="${pad.top + innerHeight}" stroke="#c8d2dc" />
      <g fill="#2563eb">${bars}</g>
      <polyline points="${points}" fill="none" stroke="#0f766e" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
      <text x="${pad.left}" y="${height - 8}" font-size="11" fill="#607080">${escapeHtml(firstDate)}</text>
      <text x="${width - pad.right}" y="${height - 8}" font-size="11" fill="#607080" text-anchor="end">${escapeHtml(lastDate)}</text>
      <text x="4" y="${pad.top + 9}" font-size="11" fill="#607080">${maxSessions}</text>
    </svg>
    <div class="legend"><span style="color:#2563eb">Sessions</span><span style="color:#0f766e">Messages</span></div>
  `;
}

function renderBreakdowns(breakdowns) {
  const sections = [
    ['status', 'Status'],
    ['origin', 'Origin'],
    ['category', 'Category'],
    ['mode', 'Mode'],
    ['user', 'User'],
  ];
  elements.breakdowns.innerHTML = sections
    .map(([key, label]) => {
      const rows = (breakdowns[key] || []).slice(0, 6);
      const max = Math.max(1, ...rows.map((row) => row.count));
      const body = rows.length
        ? rows
            .map(
              (row) => `
                <div class="breakdown-row">
                  <span class="breakdown-label" title="${escapeHtml(row.key)}">${escapeHtml(row.key)}</span>
                  <span class="breakdown-track"><span class="breakdown-bar" style="width:${((row.count / max) * 100).toFixed(1)}%"></span></span>
                  <span class="breakdown-count">${row.count}</span>
                </div>`,
            )
            .join('')
        : '<div class="muted">No data</div>';
      return `<section class="breakdown"><h3>${label}</h3>${body}</section>`;
    })
    .join('');
}

function statusBadge(status) {
  const normalized = String(status || 'unknown').toLowerCase();
  let tone = 'default';
  if (/finish|success|complete/.test(normalized)) tone = 'finished';
  if (/work|run|active/.test(normalized)) tone = 'working';
  if (/block|error|fail/.test(normalized)) tone = 'blocked';
  return `<span class="badge ${tone}">${escapeHtml(status || 'unknown')}</span>`;
}

function renderPrs(session) {
  if (!session.pull_requests?.length) return '<span class="muted">—</span>';
  return `<div class="pr-list">${session.pull_requests
    .map((pr) => {
      const label = pr.pr_url ? pr.pr_url.replace(/^https?:\/\//, '').split('/').slice(-2).join('/') : 'PR';
      return `<a href="${escapeHtml(pr.pr_url)}" target="_blank" rel="noreferrer" title="${escapeHtml(pr.pr_url)}">${escapeHtml(label)}${pr.pr_state ? ` · ${escapeHtml(pr.pr_state)}` : ''}</a>`;
    })
    .join('')}</div>`;
}

function relationshipLine(session) {
  const parts = [];
  if (session.parent_session_id) {
    const parentUrl = `https://app.devin.ai/sessions/${session.parent_session_id}`;
    parts.push(`<a href="${escapeHtml(parentUrl)}" target="_blank" rel="noreferrer">parent ${escapeHtml(compactId(session.parent_session_id))}</a>`);
  }
  const childCount = session.child_session_ids?.length || 0;
  if (childCount) parts.push(`${childCount} child session${childCount === 1 ? '' : 's'}`);
  return parts.length ? `<span class="session-relations">${parts.join(' · ')}</span>` : '';
}

function renderTokenUsage(session) {
  const usage = session.token_usage;
  if (!usage) return '<span class="muted">—</span>';
  const title = [
    `${formatNumber(usage.input_tokens)} uncached input tokens`,
    `${formatNumber(usage.cache_read_tokens)} cache-read tokens`,
    `${formatNumber(usage.cache_write_tokens)} cache-write tokens`,
    `${formatNumber(usage.output_tokens)} output tokens`,
  ].join('\n');
  return `<span title="${escapeHtml(title)}">${formatCompactNumber(usage.total_tokens)}</span><br><span class="muted">${formatCompactNumber(usage.total_input_tokens)} in / ${formatCompactNumber(usage.output_tokens)} out</span>`;
}

function renderRows(sessions) {
  if (!sessions.length) {
    elements.rows.innerHTML = '<tr><td colspan="12" class="empty-state">No sessions match these filters.</td></tr>';
    return;
  }
  elements.rows.innerHTML = sessions
    .map((session) => {
      const tags = (session.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
      const detail = session.status_detail ? `<span class="muted">${escapeHtml(session.status_detail)}</span>` : '';
      const relationships = relationshipLine(session);
      const distinctSubcategory = session.subcategory && session.subcategory.toLowerCase() !== String(session.category || '').toLowerCase();
      return `
        <tr>
          <td><span class="session-title"><a href="${escapeHtml(session.url)}" target="_blank" rel="noreferrer">${escapeHtml(session.title)}</a></span><span class="session-id">${escapeHtml(compactId(session.session_id))}</span>${relationships}</td>
          <td>${formatDateTime(session.created_at)}</td>
          <td>${formatDateTime(session.updated_at)}</td>
          <td>${statusBadge(session.status)}<br>${detail}</td>
          <td>${escapeHtml(session.origin || '—')}</td>
          <td>${escapeHtml(session.category || '—')}${distinctSubcategory ? `<br><span class="muted">${escapeHtml(session.subcategory)}</span>` : ''}</td>
          <td>${escapeHtml(session.devin_mode || '—')}</td>
          <td>${escapeHtml(session.user_label || '—')}</td>
          <td class="numeric">${formatNumber(session.total_messages)}<br><span class="muted">${formatNumber(session.num_user_messages)} you / ${formatNumber(session.num_devin_messages)} Devin</span></td>
          <td class="numeric">${renderTokenUsage(session)}</td>
          <td class="numeric">${formatNumber(session.pr_count)}<br>${renderPrs(session)}</td>
          <td><div class="tag-list">${tags || '<span class="muted">—</span>'}</div></td>
        </tr>`;
    })
    .join('');
}

function renderSortIndicators() {
  document.querySelectorAll('th[data-sort]').forEach((th) => {
    th.classList.remove('sorted-asc', 'sorted-desc');
    if (th.dataset.sort === state.sort) th.classList.add(state.order === 'asc' ? 'sorted-asc' : 'sorted-desc');
  });
}

async function loadDashboard() {
  if (state.loading) return;
  state.loading = true;
  try {
    const params = activeParams(true);
    elements.exportLink.href = `/api/export.csv?${activeParams(false).toString()}`;
    const response = await fetch(`/api/sessions?${params.toString()}`, { cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Dashboard request failed with HTTP ${response.status}`);

    populateOptions(body.options || {});
    renderMetrics(body.aggregate || { totals: {} });
    renderDailyChart(body.aggregate?.daily || []);
    renderBreakdowns(body.aggregate?.breakdowns || {});
    renderRows(body.sessions || []);
    renderSortIndicators();

    const pagination = body.pagination || { page: 1, total_pages: 1, total: 0 };
    elements.tableCount.textContent = `${formatNumber(pagination.total)} filtered sessions`;
    elements.pageLabel.textContent = `Page ${pagination.page} of ${pagination.total_pages}`;
    elements.previousPage.disabled = pagination.page <= 1;
    elements.nextPage.disabled = pagination.page >= pagination.total_pages;

    const fetchedAt = body.meta?.fetched_at ? new Date(body.meta.fetched_at) : null;
    elements.lastRefresh.textContent = fetchedAt ? `Updated ${fetchedAt.toLocaleString()}` : '';
    const warnings = [...(body.meta?.warnings || [])];
    if (body.meta?.cache_error) warnings.push(body.meta.cache_error);
    const tokenStatus = body.meta?.token_usage?.status;
    if ((tokenStatus === 'not_configured' || tokenStatus === 'no_token_rows' || tokenStatus === 'no_matched_sessions') && body.meta?.token_usage?.message) {
      warnings.push(body.meta.token_usage.message);
    }
    setNotice([body.aggregate?.cost?.label, ...new Set(warnings)]);
  } catch (error) {
    setNotice([error.message]);
    elements.rows.innerHTML = '<tr><td colspan="12" class="empty-state">Usage data could not be loaded.</td></tr>';
  } finally {
    state.loading = false;
  }
}

function resetToFirstPageAndLoad() {
  state.page = 1;
  loadDashboard();
}

function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function bindEvents() {
  const debouncedLoad = debounce(resetToFirstPageAndLoad);
  elements.q.addEventListener('input', debouncedLoad);
  for (const element of [elements.status, elements.origin, elements.category, elements.mode, elements.user, elements.tag, elements.hasPr, elements.start, elements.end]) {
    element.addEventListener('change', resetToFirstPageAndLoad);
  }
  elements.range.addEventListener('change', () => {
    const custom = elements.range.value === 'custom';
    elements.startWrap.classList.toggle('hidden', !custom);
    elements.endWrap.classList.toggle('hidden', !custom);
    resetToFirstPageAndLoad();
  });
  elements.reset.addEventListener('click', () => {
    elements.q.value = '';
    elements.range.value = '30';
    defaultDates();
    for (const element of [elements.status, elements.origin, elements.category, elements.mode, elements.user, elements.tag]) element.value = '';
    elements.hasPr.checked = false;
    elements.startWrap.classList.add('hidden');
    elements.endWrap.classList.add('hidden');
    state.sort = 'created_at';
    state.order = 'desc';
    resetToFirstPageAndLoad();
  });
  elements.previousPage.addEventListener('click', () => {
    state.page -= 1;
    loadDashboard();
  });
  elements.nextPage.addEventListener('click', () => {
    state.page += 1;
    loadDashboard();
  });
  elements.refreshButton.addEventListener('click', async () => {
    elements.refreshButton.disabled = true;
    elements.refreshButton.textContent = 'Refreshing...';
    try {
      const response = await fetch('/api/refresh', { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Refresh failed with HTTP ${response.status}`);
      await loadDashboard();
    } catch (error) {
      setNotice([error.message]);
    } finally {
      elements.refreshButton.disabled = false;
      elements.refreshButton.textContent = 'Refresh data';
    }
  });
  document.querySelectorAll('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sort === key) {
        state.order = state.order === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort = key;
        state.order = key === 'title' || key === 'user_label' ? 'asc' : 'desc';
      }
      resetToFirstPageAndLoad();
    });
  });
}

defaultDates();
bindEvents();
loadDashboard();
