import { apiFetch, escapeHtml, initSignOut, initThemeToggle } from './common.js';

initThemeToggle();
initSignOut();

const groupId = window.location.pathname.split('/').filter(Boolean).pop();

const loadingEl = document.getElementById('detail-loading');
const errorEl = document.getElementById('detail-error');
const errorTextEl = document.getElementById('detail-error-text');
const contentEl = document.getElementById('detail-content');
const bannerEl = document.getElementById('detail-banner');

const sessionForm = document.getElementById('session-form');
const sessionErrEl = document.getElementById('session-error');
const sessionSubmitBtn = document.getElementById('session-submit');

const notesForm = document.getElementById('notes-form');
const notesInput = document.getElementById('notes-input');
const summarizeBtn = document.getElementById('summarize-btn');
const thinkingEl = document.getElementById('summary-thinking');
const warningEl = document.getElementById('summary-warning');
const summaryOutEl = document.getElementById('summary-output');
const summaryBulletsEl = document.getElementById('summary-bullets');
const summaryTagsEl = document.getElementById('summary-tags');
const summaryBadgeEl = document.getElementById('summary-source-badge');

function showBanner(msg, type = 'success') {
  bannerEl.textContent = msg;
  bannerEl.className = `alert alert-${type}`;
}

function setPageState(state) {
  loadingEl.classList.toggle('hidden', state !== 'loading');
  errorEl.classList.toggle('hidden', state !== 'error');
  contentEl.classList.toggle('hidden', state !== 'success');
}

function renderSummary(bullets, tags, source, fallbackReason = null) {
  if (!bullets || bullets.length === 0) {
    summaryOutEl.classList.add('hidden');
    summaryBadgeEl.classList.add('hidden');
    return;
  }

  summaryBadgeEl.classList.remove('hidden');
  if (source === 'model') {
    summaryBadgeEl.className = 'badge badge-success';
    summaryBadgeEl.textContent = 'AI-generated suggestion (Gemini 2.5 Flash)';
    warningEl.classList.add('hidden');
  } else {
    summaryBadgeEl.className = 'badge badge-warning';
    summaryBadgeEl.textContent = 'Deterministic fallback summary (not AI)';
    if (fallbackReason) {
      warningEl.textContent = `AI provider unavailable (${fallbackReason}). Showing a local fallback summary; your notes were saved.`;
      warningEl.classList.remove('hidden');
    }
  }

  summaryBulletsEl.innerHTML = bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('');
  summaryTagsEl.innerHTML = (tags || []).map((t) => `<span class="badge">${escapeHtml(t)}</span>`).join('');
  summaryOutEl.classList.remove('hidden');
}

function renderDetail(group) {
  document.title = `${group.title} · Study Groups`;
  document.getElementById('group-course-badge').textContent = `${group.course_code} · ${group.course_title}`;
  const slotsBadge = document.getElementById('group-slots-badge');
  slotsBadge.textContent = `${group.member_count}/${group.max_members} members · ${group.open_slots} open`;
  slotsBadge.className = `badge ${group.open_slots > 0 ? 'badge-success' : 'badge-warning'}`;
  document.getElementById('group-title').textContent = group.title;
  document.getElementById('group-desc').textContent = group.description || 'No description provided.';

  const actionsEl = document.getElementById('group-actions');
  const buttons = [];
  if (group.is_member) {
    buttons.push('<button type="button" id="leave-btn" class="btn">Leave group</button>');
  } else {
    buttons.push('<button type="button" id="join-btn" class="btn btn-primary">Join group</button>');
  }
  if (group.is_owner) {
    buttons.push('<button type="button" id="delete-group-btn" class="btn btn-danger">Delete group</button>');
  }
  actionsEl.innerHTML = buttons.join('');

  document.getElementById('join-btn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await apiFetch(`/api/groups/${groupId}/join`, { method: 'POST' });
      showBanner('You joined this study group.', 'success');
      await loadDetail();
    } catch (err) {
      showBanner(err.message, 'error');
      e.target.disabled = false;
    }
  });

  document.getElementById('leave-btn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await apiFetch(`/api/groups/${groupId}/leave`, { method: 'POST' });
      showBanner('You left this study group.', 'success');
      await loadDetail();
    } catch (err) {
      showBanner(err.message, 'error');
      e.target.disabled = false;
    }
  });

  document.getElementById('delete-group-btn')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await apiFetch(`/api/groups/${groupId}`, { method: 'DELETE' });
      window.location.assign('/groups');
    } catch (err) {
      showBanner(err.message, 'error');
      e.target.disabled = false;
    }
  });

  // Roster
  const rosterBody = document.getElementById('roster-body');
  const rosterEmpty = document.getElementById('roster-empty');
  const rosterWrap = document.getElementById('roster-table-wrap');
  if (!group.roster || group.roster.length === 0) {
    rosterEmpty.classList.remove('hidden');
    rosterWrap.classList.add('hidden');
  } else {
    rosterEmpty.classList.add('hidden');
    rosterWrap.classList.remove('hidden');
    rosterBody.innerHTML = group.roster
      .map(
        (m) => `
          <tr>
            <td>${escapeHtml(m.name)}</td>
            <td>${new Date(m.joined_at).toLocaleDateString()}</td>
          </tr>
        `,
      )
      .join('');
  }

  // Sessions
  const sessionsList = document.getElementById('sessions-list');
  const sessionsEmpty = document.getElementById('sessions-empty');
  if (!group.sessions || group.sessions.length === 0) {
    sessionsEmpty.classList.remove('hidden');
    sessionsList.innerHTML = '';
  } else {
    sessionsEmpty.classList.add('hidden');
    sessionsList.innerHTML = group.sessions
      .map(
        (s) => `
          <div class="card" style="padding:var(--space-3);">
            <div class="row" style="justify-content:space-between;">
              <strong>${escapeHtml(s.title)}</strong>
              ${
                group.is_owner
                  ? `<button type="button" class="btn btn-danger" data-cancel-session="${s.id}">Cancel</button>`
                  : ''
              }
            </div>
            <p class="muted" style="margin:var(--space-1) 0 0;">
              ${new Date(s.starts_at).toLocaleString()} – ${new Date(s.ends_at).toLocaleString()}
            </p>
          </div>
        `,
      )
      .join('');
  }

  sessionForm.classList.toggle('hidden', !group.is_owner);
  notesForm.classList.toggle('hidden', !(group.is_owner || group.is_member));
  if (group.notes) notesInput.value = group.notes;
  renderSummary(group.summary_bullets, group.summary_tags, group.summary_source);
}

async function loadDetail() {
  setPageState('loading');
  try {
    const data = await apiFetch(`/api/groups/${groupId}`);
    renderDetail(data.group);
    setPageState('success');
  } catch (err) {
    errorTextEl.textContent = err.message;
    setPageState('error');
  }
}

document.getElementById('sessions-list').addEventListener('click', async (e) => {
  const cancelBtn = e.target.closest('[data-cancel-session]');
  if (!cancelBtn) return;
  cancelBtn.disabled = true;
  try {
    await apiFetch(`/api/sessions/${cancelBtn.dataset.cancelSession}`, { method: 'DELETE' });
    showBanner('Study session cancelled.', 'success');
    await loadDetail();
  } catch (err) {
    showBanner(err.message, 'error');
    cancelBtn.disabled = false;
  }
});

sessionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  sessionErrEl.classList.add('hidden');
  sessionSubmitBtn.disabled = true;
  sessionSubmitBtn.textContent = 'Scheduling...';

  try {
    await apiFetch(`/api/groups/${groupId}/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('session-title').value,
        startsAt: document.getElementById('session-start').value,
        endsAt: document.getElementById('session-end').value,
      }),
    });
    sessionForm.reset();
    showBanner('Study session scheduled.', 'success');
    await loadDetail();
  } catch (err) {
    sessionErrEl.textContent = err.message;
    sessionErrEl.classList.remove('hidden');
  } finally {
    sessionSubmitBtn.disabled = false;
    sessionSubmitBtn.textContent = 'Schedule session';
  }
});

notesForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  warningEl.classList.add('hidden');
  thinkingEl.classList.remove('hidden');
  summarizeBtn.disabled = true;
  summarizeBtn.textContent = 'Thinking...';

  try {
    const res = await apiFetch(`/api/groups/${groupId}/notes/summarize`, {
      method: 'POST',
      body: JSON.stringify({ notes: notesInput.value }),
    });
    renderSummary(res.bullets, res.tags, res.source, res.fallbackReason);
    showBanner('Notes summarized and saved.', 'success');
  } catch (err) {
    showBanner(err.message, 'error');
  } finally {
    thinkingEl.classList.add('hidden');
    summarizeBtn.disabled = false;
    summarizeBtn.textContent = 'Summarize notes with AI';
  }
});

document.getElementById('retry-detail-btn').addEventListener('click', loadDetail);
loadDetail();
