import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import db from '../db.js';
import { ConflictError, UnauthorizedError, ValidationError } from './errors.js';

function getSessionSecret() {
  return process.env.SESSION_SECRET || 'dev-session-secret';
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return timingSafeEqual(keyBuf, derivedBuf);
}

export function hashSessionToken(token) {
  return createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

export async function createSessionToken(userId, ttlHours = 168) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  await db.query(
    'INSERT INTO user_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, tokenHash, expiresAt],
  );
  return token;
}

export async function getUserBySessionToken(token) {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const result = await db.query(
    `SELECT u.id, u.email, u.name, u.role
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [tokenHash],
  );
  return result.rows[0] ?? null;
}

export async function revokeSessionToken(token) {
  if (!token) return;
  await db.query('DELETE FROM user_sessions WHERE token_hash = $1', [hashSessionToken(token)]);
}

function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

export async function registerLocalUser({ email, name, password }) {
  const cleanEmail = normalizeEmail(email);
  const cleanName = String(name ?? '').trim();
  const rawPassword = String(password ?? '');

  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new ValidationError('Please enter a valid email address.');
  }
  if (cleanName.length < 2) {
    throw new ValidationError('Name must be at least 2 characters.');
  }
  if (rawPassword.length < 8) {
    throw new ValidationError('Password must be at least 8 characters.');
  }

  const existing = await db.query('SELECT id FROM users WHERE email = $1', [cleanEmail]);
  if (existing.rows.length > 0) {
    throw new ConflictError('An account with this email already exists.');
  }

  const passwordHash = hashPassword(rawPassword);
  const created = await db.query(
    `INSERT INTO users (email, name, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, email, name, role`,
    [cleanEmail, cleanName, passwordHash],
  );

  const user = created.rows[0];
  const token = await createSessionToken(user.id);
  return { user, token };
}

export async function loginLocalUser({ email, password }) {
  const cleanEmail = normalizeEmail(email);
  const rawPassword = String(password ?? '');

  if (!cleanEmail || !rawPassword) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const found = await db.query(
    'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
    [cleanEmail],
  );
  const row = found.rows[0];
  if (!row || !verifyPassword(rawPassword, row.password_hash)) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const user = { id: row.id, email: row.email, name: row.name, role: row.role };
  const token = await createSessionToken(user.id);
  return { user, token };
}

export async function loginWithOAuth({ provider, providerUserId, email, emailVerified, name }) {
  const cleanEmail = normalizeEmail(email);
  const cleanProvider = String(provider ?? '').trim().toLowerCase();
  const cleanProviderUserId = String(providerUserId ?? '').trim();

  if (!cleanProvider || !cleanProviderUserId || !cleanEmail) {
    throw new ValidationError('Incomplete profile returned by identity provider.');
  }

  const linked = await db.query(
    `SELECT u.id, u.email, u.name, u.role
     FROM oauth_accounts oa
     JOIN users u ON u.id = oa.user_id
     WHERE oa.provider = $1 AND oa.provider_user_id = $2`,
    [cleanProvider, cleanProviderUserId],
  );

  let user = linked.rows[0];

  if (!user) {
    if (emailVerified !== true) {
      throw new UnauthorizedError('Your social account email must be verified before linking or signing in.');
    }

    const byEmail = await db.query('SELECT id, email, name, role FROM users WHERE email = $1', [cleanEmail]);
    if (byEmail.rows.length > 0) {
      user = byEmail.rows[0];
    } else {
      const displayName = String(name ?? '').trim() || cleanEmail.split('@')[0];
      const inserted = await db.query(
        'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, NULL) RETURNING id, email, name, role',
        [cleanEmail, displayName],
      );
      user = inserted.rows[0];
    }

    await db.query(
      `INSERT INTO oauth_accounts (user_id, provider, provider_user_id, email, email_verified)
       VALUES ($1, $2, $3, $4, TRUE)`,
      [user.id, cleanProvider, cleanProviderUserId, cleanEmail],
    );
  }

  const token = await createSessionToken(user.id);
  return { user, token };
}

export async function exchangeGoogleCodeForUser({
  code,
  redirectUri,
  clientId,
  clientSecret,
  fetchImpl = fetch,
}) {
  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenRes.ok) {
    return { errorRedirect: '/login?error=Could+not+complete+Google+sign-in.+Please+try+again.' };
  }

  const tokenData = await tokenRes.json();
  const profileRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!profileRes.ok) {
    return { errorRedirect: '/login?error=Could+not+read+your+Google+profile.' };
  }

  const profile = await profileRes.json();
  const result = await loginWithOAuth({
    provider: 'google',
    providerUserId: profile.sub,
    email: profile.email,
    emailVerified: Boolean(profile.email_verified),
    name: profile.name,
  });

  return { token: result.token };
}
