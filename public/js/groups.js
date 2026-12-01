import { apiFetch, escapeHtml, initSignOut, initThemeToggle } from './common.js';

initThemeToggle();
initSignOut();

const loadingEl = document.getElementById('groups-loading');
const errorEl = document.getElementById('groups-error');
const errorTextEl = document.getElementById('groups-error-text');
const emptyEl = document.getElementById('groups-empty');
const listEl = document.getElementById('groups-list');
const bannerEl = document.getElementById('action-banner');
const courseSelect = document.getElementById('filter-course');
const tagSelect = document.getElementById('filter-tag');
const searchInput = document.getElementById('filter-search');
const greetingEl = document.getElementById('user-greeting');

const mcpPanel = document.getElementById('mcp-panel');
const mcpOutput = document.getElementById('mcp-token-output');
const mintMcpBtn = document.getElementById('mint-mcp-btn');

document.getElementById('toggle-mcp-btn').addEventListener('click', () => {
  mcpPanel.classList.toggle('hidden');
});
document.getElementById('close-mcp-btn').addEventListener('click', () => {
  mcpPanel.classList.add('hidden');
});

mintMcpBtn.addEventListener('click', async () => {
  mintMcpBtn.disabled = true;
  mintMcpBtn.textContent = 'Generating...';
  try {
    const data = await apiFetch('/api/auth/mcp-token', { method: 'POST' });
    mcpOutput.textContent = `MCP_TOKEN=${data.token}`;
    mcpOutput.classList.remove('hidden');
  } catch (err) {
    showBanner(err.message, 'error');
  } finally {
    mintMcpBtn.disabled = false;
    mintMcpBtn.textContent = 'Generate personal token';
  }
});

function showBanner(message, type = 'success') {
  bannerEl.textContent = message;
  bannerEl.className = `alert alert-${type}`;
}

function setState(state) {
  loadingEl.classList.toggle('hidden', state !== 'loading');
  errorEl.classList.toggle('hidden', state !== 'error');
  emptyEl.classList.toggle('hidden', state !== 'empty');
  listEl.classList.toggle('hidden', state !== 'success');
}

function renderGroups(groups) {
  listEl.innerHTML = groups
    .map((g) => {
      const tags = (g.summary_tags || [])
        .map((t) => `<span class="badge">${escapeHtml(t)}</span>`)
        .join(' ');
      const actionBtn = g.is_member
        ? `<button type="button" class="btn" data-leave="${g.id}">Leave group</button>`
        : g.open_slots > 0
          ? `<button type="button" class="btn btn-primary" data-join="${g.id}">Join group</button>`
          : `<button type="button" class="btn" data-join="${g.id}">Join (Full)</button>`;

      return `
        <article class="card stack" style="justify-content:space-between;">
          <div class="stack" style="gap:var(--space-2);">
            <div class="row" style="justify-content:space-between;">
              <span class="badge">${escapeHtml(g.course_code)}</span>
              <span class="badge ${g.open_slots > 0 ? 'badge-success' : 'badge-warning'}">
                ${g.member_count}/${g.max_members} members · ${g.open_slots} open
              </span>
            </div>
            <h3><a href="/groups/${g.id}">${escapeHtml(g.title)}</a></h3>
            <p class="muted">${escapeHtml(g.description || 'No description provided yet.')}</p>
            ${tags ? `<div class="row">${tags}</div>` : ''}
          </div>
          <div class="row" style="justify-content:space-between;">
            <a href="/groups/${g.id}" class="btn">Details</a>
            ${actionBtn}
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadGroups() {
  setState('loading');
  try {
    const params = new URLSearchParams();
    if (courseSelect.value) params.set('courseId', courseSelect.value);
    if (tagSelect.value) params.set('tag', tagSelect.value);
    if (searchInput.value.trim()) params.set('q', searchInput.value.trim());

    const data = await apiFetch(`/api/groups?${params.toString()}`);
    if (!data.groups || data.groups.length === 0) {
      setState('empty');
    } else {
      renderGroups(data.groups);
      setState('success');
    }
  } catch (err) {
    errorTextEl.textContent = err.message;
    setState('error');
  }
}

listEl.addEventListener('click', async (e) => {
  const joinBtn = e.target.closest('[data-join]');
  const leaveBtn = e.target.closest('[data-leave]');
  const btn = joinBtn || leaveBtn;
  if (!btn) return;

  const groupId = btn.dataset.join || btn.dataset.leave;
  const action = joinBtn ? 'join' : 'leave';
  btn.disabled = true;
  try {
    await apiFetch(`/api/groups/${groupId}/${action}`, { method: 'POST' });
    showBanner(action === 'join' ? 'Joined study group successfully.' : 'Left study group.', 'success');
    await loadGroups();
  } catch (err) {
    showBanner(err.message, 'error');
    btn.disabled = false;
  }
});

document.getElementById('retry-groups-btn').addEventListener('click', loadGroups);
document.getElementById('clear-filters-btn').addEventListener('click', () => {
  courseSelect.value = '';
  tagSelect.value = '';
  searchInput.value = '';
  loadGroups();
});

courseSelect.addEventListener('change', loadGroups);
tagSelect.addEventListener('change', loadGroups);
let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadGroups, 250);
});

async function init() {
  try {
    const [me, coursesData] = await Promise.all([
      apiFetch('/api/auth/me'),
      apiFetch('/api/courses'),
    ]);
    greetingEl.textContent = `Signed in as ${me.user.name}`;
    for (const c of coursesData.courses) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.code} · ${c.title}`;
      courseSelect.appendChild(opt);
    }
  } catch (err) {
    showBanner(err.message, 'error');
  }
  await loadGroups();
}

init();
