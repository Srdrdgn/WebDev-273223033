import { randomBytes } from 'node:crypto';
import express from 'express';
import { config } from '../config.js';
import {
  OAUTH_STATE_COOKIE,
  clearSessionCookie,
  parseCookies,
  requireAuthApi,
  setSessionCookie,
} from '../middleware/auth.js';
import {
  createSessionToken,
  loginLocalUser,
  loginWithOAuth,
  registerLocalUser,
  revokeSessionToken,
} from '../../services/auth.js';

export function createAuthRouter({ fetchImpl = fetch } = {}) {
  const router = express.Router();

  router.post('/api/auth/register', async (req, res, next) => {
    try {
      const { user, token } = await registerLocalUser(req.body ?? {});
      setSessionCookie(res, token);
      return res.status(201).json({ user, token });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/api/auth/login', async (req, res, next) => {
    try {
      const { user, token } = await loginLocalUser(req.body ?? {});
      setSessionCookie(res, token);
      return res.status(200).json({ user, token });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/api/auth/logout', async (req, res, next) => {
    try {
      await revokeSessionToken(req.sessionToken);
      clearSessionCookie(res);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/api/auth/me', requireAuthApi, (req, res) => {
    res.json({ user: req.user });
  });

  router.post('/api/auth/mcp-token', requireAuthApi, async (req, res, next) => {
    try {
      const token = await createSessionToken(req.user.id, 168);
      return res.status(201).json({ token, expiresInHours: 168 });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/api/auth/google', (req, res) => {
    if (!config.googleClientId || !config.googleClientSecret) {
      if (req.accepts('html') && !req.accepts('json')) {
        return res.redirect('/login?error=Google+sign-in+is+not+configured+on+this+server.');
      }
      return res.status(503).json({ error: 'Google sign-in is not configured on this server.' });
    }

    const state = randomBytes(16).toString('hex');
    const redirectUri = `${config.publicBaseUrl.replace(/\/$/, '')}/api/auth/google/callback`;
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.publicBaseUrl.startsWith('https://'),
      path: '/',
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });

    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  });

  router.get('/api/auth/google/callback', async (req, res, next) => {
    try {
      if (!config.googleClientId || !config.googleClientSecret) {
        return res.redirect('/login?error=Google+sign-in+is+not+configured+on+this+server.');
      }

      const { code, state, error } = req.query;
      if (error) {
        return res.redirect('/login?error=Google+sign-in+was+cancelled.');
      }

      const cookies = parseCookies(req.headers.cookie);
      if (!code || !state || cookies[OAUTH_STATE_COOKIE] !== state) {
        return res.redirect('/login?error=Invalid+OAuth+state.+Please+try+signing+in+again.');
      }
      res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });

      const redirectUri = `${config.publicBaseUrl.replace(/\/$/, '')}/api/auth/google/callback`;
      const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(code),
          client_id: config.googleClientId,
          client_secret: config.googleClientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });

      if (!tokenRes.ok) {
        return res.redirect('/login?error=Could+not+complete+Google+sign-in.+Please+try+again.');
      }
      const tokenData = await tokenRes.json();

      const profileRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (!profileRes.ok) {
        return res.redirect('/login?error=Could+not+read+your+Google+profile.');
      }
      const profile = await profileRes.json();

      const { token } = await loginWithOAuth({
        provider: 'google',
        providerUserId: profile.sub,
        email: profile.email,
        emailVerified: Boolean(profile.email_verified),
        name: profile.name,
      });

      setSessionCookie(res, token);
      return res.redirect('/groups');
    } catch (err) {
      if (err.status && err.status < 500) {
        return res.redirect(`/login?error=${encodeURIComponent(err.message)}`);
      }
      return next(err);
    }
  });

  return router;
}

export default createAuthRouter();
