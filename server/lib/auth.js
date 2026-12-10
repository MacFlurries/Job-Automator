const crypto = require('node:crypto');

const SESSION_SECONDS = 8 * 60 * 60;
const OAUTH_SECONDS = 10 * 60;
let googleJwks;
let joseImport;

function getJose() {
  if (!joseImport) joseImport = import('jose');
  return joseImport;
}

function deriveKey(secret = process.env.SESSION_SECRET) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  return crypto.createHash('sha256').update(secret).digest();
}

function seal(payload, secret = process.env.SESSION_SECRET) {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('linkedin-easy-apply-studio:v1'));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}

function unseal(value, secret = process.env.SESSION_SECRET) {
  if (typeof value !== 'string') return null;
  try {
    const [version, ivText, tagText, encryptedText] = value.split('.');
    if (version !== 'v1' || !ivText || !tagText || !encryptedText) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(ivText, 'base64url'));
    decipher.setAAD(Buffer.from('linkedin-easy-apply-studio:v1'));
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]);
    const payload = JSON.parse(decrypted.toString('utf8'));
    return payload && typeof payload === 'object' ? payload : null;
  } catch (e) {
    return null;
  }
}

function createSessionCookie(secret = process.env.SESSION_SECRET, now = Date.now()) {
  return seal({ authenticated: true, exp: Math.floor(now / 1000) + SESSION_SECONDS }, secret);
}

function readSessionCookie(value, secret = process.env.SESSION_SECRET, now = Date.now()) {
  let payload;
  try { payload = unseal(value, secret); } catch (e) { return null; }
  if (!payload || payload.authenticated !== true || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null;
  return { authenticated: true, exp: payload.exp };
}

function createOAuthTransaction(data, secret = process.env.SESSION_SECRET, now = Date.now()) {
  return seal({ ...data, exp: Math.floor(now / 1000) + OAUTH_SECONDS }, secret);
}

function readOAuthTransaction(value, secret = process.env.SESSION_SECRET, now = Date.now()) {
  let payload;
  try { payload = unseal(value, secret); } catch (e) { return null; }
  if (!payload || !Number.isInteger(payload.exp) || payload.exp <= Math.floor(now / 1000)) return null;
  return payload;
}

function allowedEmails(value = process.env.ALLOWED_EMAILS) {
  return String(value || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

async function authenticateGoogleIdToken(token, { clientId, nonce, allowlist = allowedEmails(), jwks } = {}) {
  if (!clientId || !nonce || typeof token !== 'string') throw new Error('Invalid identity token.');
  const { createRemoteJWKSet, jwtVerify } = await getJose();
  if (!jwks) {
    if (!googleJwks) googleJwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
    jwks = googleJwks;
  }
  const { payload } = await jwtVerify(token, jwks, {
    algorithms: ['RS256'],
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: clientId,
    requiredClaims: ['iss', 'aud', 'exp', 'nonce', 'email', 'email_verified']
  });
  if (payload.aud !== clientId) throw new Error('Identity token audience mismatch.');
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) throw new Error('Identity token expired.');
  if (payload.nonce !== nonce) throw new Error('Identity token nonce mismatch.');
  if (payload.email_verified !== true || typeof payload.email !== 'string') throw new Error('Google email is not verified.');
  const email = payload.email.trim().toLowerCase();
  if (!allowedEmails(allowlist).includes(email)) throw new Error('Email is not allowed.');
  return { email };
}

module.exports = {
  SESSION_SECONDS,
  OAUTH_SECONDS,
  allowedEmails,
  authenticateGoogleIdToken,
  createOAuthTransaction,
  createSessionCookie,
  readOAuthTransaction,
  readSessionCookie,
  safeEqual
};
