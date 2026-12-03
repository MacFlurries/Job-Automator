const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { before, test } = require('node:test');
const { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } = require('jose');
const { cspFor } = require('../server/lib/app');
const {
  authenticateGoogleIdToken,
  createSessionCookie,
  readSessionCookie
} = require('../server/lib/auth');

const clientId = 'local-test-client';
const nonce = 'local-test-nonce';
const allowlist = ['priyanzarahmat@gmail.com', 'vladdifkandr13@gmail.com'];
const secret = 'test-session-secret-with-at-least-32-chars';
let privateKey;
let jwks;

before(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const publicJwk = await exportJWK(pair.publicKey);
  publicJwk.kid = 'local-test-key';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  jwks = createLocalJWKSet({ keys: [publicJwk] });
});

async function token(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: clientId,
    exp: now + 300,
    email: allowlist[0],
    email_verified: true,
    nonce,
    ...overrides
  };
  return new SignJWT({
    email: claims.email,
    email_verified: claims.email_verified,
    nonce: claims.nonce
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'local-test-key' })
    .setIssuer(claims.iss)
    .setAudience(claims.aud)
    .setIssuedAt(now)
    .setExpirationTime(claims.exp)
    .setSubject('local-user')
    .sign(privateKey);
}

async function verify(overrides) {
  return authenticateGoogleIdToken(await token(overrides), { clientId, nonce, allowlist, jwks });
}

test('accepts both allowlisted verified Google accounts case-insensitively', async () => {
  for (const email of allowlist) {
    const identity = await verify({ email: email.toUpperCase() });
    assert.equal(identity.email, email);
  }
});

test('rejects non-allowlisted and unverified accounts', async () => {
  await assert.rejects(verify({ email: 'someone@example.com' }), /not allowed/);
  await assert.rejects(verify({ email_verified: false }), /not verified/);
});

test('rejects incorrect audience, issuer, nonce, and expired ID tokens', async () => {
  await assert.rejects(verify({ aud: 'wrong-client' }));
  await assert.rejects(verify({ aud: [clientId, 'another-client'] }));
  await assert.rejects(verify({ iss: 'https://issuer.example' }));
  await assert.rejects(verify({ nonce: 'wrong-nonce' }), /nonce mismatch/);
  await assert.rejects(verify({ exp: Math.floor(Date.now() / 1000) - 30 }));
});

test('encrypted session cookies expire and contain no identity claims', () => {
  const now = Date.now();
  const cookie = createSessionCookie(secret, now);
  assert.deepEqual(readSessionCookie(cookie, secret, now), {
    authenticated: true,
    exp: Math.floor(now / 1000) + 8 * 60 * 60
  });
  assert.equal(readSessionCookie(cookie, secret, now + 8 * 60 * 60 * 1000), null);
  assert.equal(readSessionCookie(cookie + 'tampered', secret, now), null);
});

test('CSP hashes inline scripts and forbids eval and framing', () => {
  const csp = cspFor('<script>window.ready = true;</script>');
  assert.match(csp, /script-src 'self' 'sha256-/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /frame-ancestors 'none'/);
  const crlfBody = 'window.ready = true;\r\nwindow.done = true;';
  const browserHash = crypto.createHash('sha256').update(crlfBody.replace(/\r\n?/g, '\n')).digest('base64');
  assert.ok(cspFor(`<script>${crlfBody}</script>`).includes(`'sha256-${browserHash}'`));
});
