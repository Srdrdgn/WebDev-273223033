import { apiFetch, initSignOut, initThemeToggle } from './common.js';

initThemeToggle();
initSignOut();

const loadingEl = document.getElementById('new-group-loading');
const statusEl = document.getElementById('new-group-status');
const formEl = document.getElementById('new-group-form');
const courseSelect = document.getElementById('group-course');
const submitBtn = document.getElementById('create-group-btn');

function showError(message) {
  statusEl.textContent = message;
  statusEl.className = 'alert alert-error';
}

async function loadCourses() {
  try {
    const data = await apiFetch('/api/courses');
    loadingEl.classList.add('hidden');
    if (!data.courses || data.courses.length === 0) {
      showError('No courses are available yet. Ask an instructor to seed courses.');
      return;
    }
    for (const c of data.courses) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.code} · ${c.title}`;
      courseSelect.appendChild(opt);
    }
    formEl.classList.remove('hidden');
  } catch (err) {
    loadingEl.classList.add('hidden');
    showError(err.message);
  }
}

formEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  statusEl.classList.add('hidden');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating group...';

  try {
    const res = await apiFetch('/api/groups', {
      method: 'POST',
      body: JSON.stringify({
        courseId: Number(courseSelect.value),
        title: document.getElementById('group-title').value,
        description: document.getElementById('group-description').value,
        maxMembers: Number(document.getElementById('group-max').value),
      }),
    });
    window.location.assign(`/groups/${res.group.id}`);
  } catch (err) {
    showError(err.message);
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create study group';
  }
});

loadCourses();
