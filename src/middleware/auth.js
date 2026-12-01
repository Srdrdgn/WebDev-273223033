import { config } from '../config.js';
import { getUserBySessionToken } from '../../services/auth.js';

export const SESSION_COOKIE = 'sg_session';
export const OAUTH_STATE_COOKIE = 'sg_oauth_state';

export function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function extractSessionToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || null;
}

export function setSessionCookie(res, token) {
  const isHttps = config.publicBaseUrl.startsWith('https://');
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export async function attachUser(req, _res, next) {
  try {
    const token = extractSessionToken(req);
    req.sessionToken = token;
    req.user = token ? await getUserBySessionToken(token) : null;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuthApi(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Sign in first to continue.' });
  }
  return next();
}

export function requireAuthPage(req, res, next) {
  if (!req.user) {
    return res.redirect(302, '/login');
  }
  return next();
}
