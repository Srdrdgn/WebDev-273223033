export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (res.status === 204) return null;

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/login')) {
      window.location.assign('/login');
    }
    const msg =
      body && typeof body.error === 'string' && body.error.trim()
        ? body.error
        : 'Something went wrong while contacting the server. Please try again.';
    const error = new Error(msg);
    error.status = res.status;
    throw error;
  }

  return body;
}

export function initThemeToggle() {
  const root = document.documentElement;
  try {
    const saved = localStorage.getItem('sg_theme');
    if (saved === 'dark' || saved === 'light') {
      root.dataset.theme = saved;
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      root.dataset.theme = 'dark';
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }

  const btn = document.querySelector('[data-theme-toggle]');
  if (!btn) return;

  const updateLabel = () => {
    const isDark = root.dataset.theme === 'dark';
    btn.textContent = isDark ? 'Light mode' : 'Dark mode';
    btn.setAttribute('aria-pressed', String(isDark));
  };
  updateLabel();

  btn.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      localStorage.setItem('sg_theme', next);
    } catch {
      // Ignore storage errors
    }
    updateLabel();
  });
}

export function initSignOut() {
  const btn = document.querySelector('[data-signout]');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Redirect even if already signed out
    }
    window.location.assign('/login');
  });
}
