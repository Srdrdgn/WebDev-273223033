import { apiFetch, initThemeToggle } from './common.js';

initThemeToggle();

const statusEl = document.getElementById('auth-status');
const tabSignin = document.getElementById('tab-signin');
const tabRegister = document.getElementById('tab-register');
const panelSignin = document.getElementById('panel-signin');
const panelRegister = document.getElementById('panel-register');
const loginSubmit = document.getElementById('login-submit');
const registerSubmit = document.getElementById('register-submit');

function showError(message) {
  statusEl.textContent = message;
  statusEl.className = 'alert alert-error';
}

function clearError() {
  statusEl.textContent = '';
  statusEl.className = 'alert alert-error hidden';
}

const urlError = new URLSearchParams(window.location.search).get('error');
if (urlError) {
  showError(urlError);
}

function selectMode(mode) {
  clearError();
  const isSignin = mode === 'signin';
  tabSignin.setAttribute('aria-selected', String(isSignin));
  tabRegister.setAttribute('aria-selected', String(!isSignin));
  panelSignin.classList.toggle('hidden', !isSignin);
  panelRegister.classList.toggle('hidden', isSignin);
}

tabSignin.addEventListener('click', () => selectMode('signin'));
tabRegister.addEventListener('click', () => selectMode('register'));

panelSignin.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  loginSubmit.disabled = true;
  loginSubmit.textContent = 'Signing in...';

  try {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value,
      }),
    });
    window.location.assign('/groups');
  } catch (err) {
    showError(err.message);
  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = 'Sign in with email';
  }
});

panelRegister.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  registerSubmit.disabled = true;
  registerSubmit.textContent = 'Creating account...';

  try {
    await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('reg-name').value,
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-password').value,
      }),
    });
    window.location.assign('/groups');
  } catch (err) {
    showError(err.message);
  } finally {
    registerSubmit.disabled = false;
    registerSubmit.textContent = 'Create account';
  }
});
