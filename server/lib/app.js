const express = require('express');
const path = require('path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { expandRoles, scoreJobs } = require('./ai');
const auth = require('./auth');

const PUBLIC = path.join(__dirname, '../../public');
const PAGES = path.join(__dirname, '../pages');
const LOCAL_ONLY_API = ['login', 'search', 'apply', 'confirm', 'status', 'stop'];
const SESSION_COOKIE = '__Host-studio_session';
const OAUTH_COOKIE = '__Host-oauth_transaction';

function isPreviewAuthBypassEnabled(mode) {
  return mode === 'cloud' &&
    process.env.VERCEL === '1' &&
    process.env.VERCEL_ENV === 'preview' &&
    process.env.PREVIEW_AUTH_BYPASS === '1' &&
    !!process.env.VERCEL_URL;
}

const safe = (mode, fn) => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  console.error('API error:', e.message);
  res.status(500).json({ error: mode === 'local' ? e.message : 'Internal server error' });
});

function appOrigin(mode) {
  const previewOrigin = isPreviewAuthBypassEnabled(mode) ? `https://${process.env.VERCEL_URL}` : '';
  const value = previewOrigin || process.env.APP_ORIGIN || (mode === 'local' ? `http://localhost:${process.env.PORT || 3000}` : '');
  if (!value) throw new Error('APP_ORIGIN is required in cloud mode.');
  const url = new URL(value);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('APP_ORIGIN must be an origin only.');
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (mode === 'cloud' && url.protocol !== 'https:') throw new Error('Cloud APP_ORIGIN must use HTTPS.');
  if (mode === 'local' && url.protocol !== 'https:' && !localHost) throw new Error('Local APP_ORIGIN must use HTTPS or localhost.');
  return url.origin;
}

function canonicalRequestUrl(req, origin) {
  const parsed = new URL(req.originalUrl, 'http://hireflow.invalid');
  if (parsed.origin !== 'http://hireflow.invalid') return null;
  return new URL(parsed.pathname + parsed.search, origin);
}

function readCookies(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(part => {
    const index = part.indexOf('=');
    return index < 0 ? ['', ''] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }).filter(([name]) => name));
}

function appendCookie(res, name, value, maxAge, sameSite = 'Lax') {
  const prior = res.getHeader('Set-Cookie');
  const cookies = prior ? [].concat(prior) : [];
  cookies.push(`${name}=${value}; Path=/; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAge}`);
  res.setHeader('Set-Cookie', cookies);
}

function clearCookie(res, name) {
  appendCookie(res, name, '', 0);
}

function cspFor(html = '') {
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attrs, body]) => !/\bsrc\s*=/i.test(attrs) && body.length)
    .map(([, , body]) => `'sha256-${crypto.createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'"
  ].join('; ');
}

function safeReturnTo(value, origin) {
  if (typeof value !== 'string' || value.length > 2000 || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/cv';
  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || ['/login', '/auth/callback', '/logout'].includes(target.pathname)) return '/cv';
    return target.pathname + target.search + target.hash;
  } catch (e) { return '/cv'; }
}

async function sendPrivatePage(file, req, res, next) {
  try {
    const html = await fs.readFile(path.join(PAGES, file), 'utf8');
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'private, no-store');
    res.set('Content-Security-Policy', cspFor(html));
    res.send(html);
  } catch (e) { next(e); }
}

function createApp({ mode, localRoutes } = {}) {
  const app = express();
  if (mode === 'cloud') app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('Content-Security-Policy', cspFor());
    res.set('X-Frame-Options', 'DENY');
    if (mode === 'cloud') {
      res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      if (!req.secure) {
        try {
          const target = canonicalRequestUrl(req, appOrigin(mode));
          return target ? res.redirect(308, target.href) : res.status(400).send('Invalid request path.');
        }
        catch (e) { return res.status(503).send('HTTPS origin is not configured.'); }
      }
      try {
        const canonicalOrigin = appOrigin(mode);
        if (String(req.get('host') || '').toLowerCase() !== new URL(canonicalOrigin).host.toLowerCase()) {
          let target;
          if (req.path === '/auth/callback') {
            target = new URL('/login', canonicalOrigin);
          } else {
            target = canonicalRequestUrl(req, canonicalOrigin);
            if (!target) return res.status(400).send('Invalid request path.');
          }
          return res.redirect(req.path === '/auth/callback' ? 303 : 308, target.href);
        }
      } catch (e) { return res.status(503).send('HTTPS origin is not configured.'); }
    }
    next();
  });

  app.use((req, res, next) => {
    req.session = auth.readSessionCookie(readCookies(req)[SESSION_COOKIE]) ||
      (isPreviewAuthBypassEnabled(mode) ? { preview: true } : null);
    next();
  });
  const requirePageSession = (req, res, next) => req.session
    ? next()
    : res.redirect('/login?returnTo=' + encodeURIComponent(req.originalUrl));
  app.use('/api', (req, res, next) => {
    if (!req.session) return res.status(401).json({ error: 'Sesi tidak valid.' });
    next();
  });
  app.use((req, res, next) => {
    if (req.method !== 'POST' || req.path === '/auth/callback') return next();
    let expected;
    try { expected = appOrigin(mode); } catch (e) { return res.status(503).json({ error: 'Origin aplikasi belum dikonfigurasi.' }); }
    const origin = req.get('origin');
    const host = req.get('host');
    let validOrigin = false;
    try { validOrigin = new URL(origin).origin === expected && new URL(expected).host.toLowerCase() === String(host || '').toLowerCase(); } catch (e) {}
    if (!validOrigin || req.get('x-requested-with') !== 'XMLHttpRequest') {
      return res.status(403).json({ error: 'Origin atau header permintaan tidak diizinkan.' });
    }
    next();
  });
  app.use(express.json({ limit: mode === 'cloud' ? '128kb' : '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  const staticAssets = express.static(PUBLIC, { index: false });
  app.use((req, res, next) => {
    if (!['.css', '.js', '.jpg', '.mjs'].includes(path.extname(req.path).toLowerCase())) return next();
    staticAssets(req, res, next);
  });

  const sessionValid = req => !!req.session;
  app.get('/login', safe(mode, async (req, res) => {
    if (sessionValid(req)) return res.redirect(safeReturnTo(req.query.returnTo, appOrigin(mode)));
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret || !process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || !auth.allowedEmails().length) {
      return res.status(503).send('Google OAuth belum dikonfigurasi.');
    }
    const origin = appOrigin(mode);
    const state = crypto.randomBytes(32).toString('base64url');
    const nonce = crypto.randomBytes(32).toString('base64url');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const transaction = auth.createOAuthTransaction({
      state, nonce, verifier,
      returnTo: safeReturnTo(req.query.returnTo, origin)
    });
    appendCookie(res, OAUTH_COOKIE, transaction, auth.OAUTH_SECONDS, 'None');
    const redirectUri = origin + '/auth/callback';
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      response_mode: 'form_post',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });
    res.set('Cache-Control', 'no-store');
    res.redirect(302, 'https://accounts.google.com/o/oauth2/v2/auth?' + params);
  }));

  app.post('/auth/callback', safe(mode, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    const transaction = auth.readOAuthTransaction(readCookies(req)[OAUTH_COOKIE]);
    clearCookie(res, OAUTH_COOKIE);
    const callback = req.body || {};
    if (!transaction || !auth.safeEqual(callback.state, transaction.state) || typeof callback.code !== 'string') {
      return res.status(401).send('Login tidak dapat diverifikasi. Kembali ke /login.');
    }
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return res.status(503).send('Google OAuth belum dikonfigurasi.');
    const origin = appOrigin(mode);
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: callback.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: origin + '/auth/callback',
        grant_type: 'authorization_code',
        code_verifier: transaction.verifier
      }),
      signal: AbortSignal.timeout(10000)
    });
    if (!tokenResponse.ok) return res.status(401).send('Login Google gagal diverifikasi.');
    const tokens = await tokenResponse.json();
    if (typeof tokens.id_token !== 'string') return res.status(401).send('Login Google gagal diverifikasi.');
    let identity;
    try {
      identity = await auth.authenticateGoogleIdToken(tokens.id_token, {
        clientId,
        nonce: transaction.nonce
      });
    } catch (e) { return res.status(401).send('Akun Google tidak dapat diverifikasi atau tidak diizinkan.'); }
    if (!identity.email) return res.status(401).send('Akun tidak diizinkan.');
    appendCookie(res, SESSION_COOKIE, auth.createSessionCookie(), auth.SESSION_SECONDS);
    res.set('Cache-Control', 'no-store');
    res.redirect(303, safeReturnTo(transaction.returnTo, origin));
  }));
  app.get('/auth/callback', (req, res) => {
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Cache-Control', 'no-store');
    res.redirect(303, '/login');
  });

  app.post('/logout', (req, res) => {
    clearCookie(res, SESSION_COOKIE);
    clearCookie(res, OAUTH_COOKIE);
    res.status(204).end();
  });

  app.get('/', requirePageSession, (req, res, next) => mode === 'cloud' ? res.redirect('/cv') : sendPrivatePage('cv.html', req, res, next));
  app.get('/cv', requirePageSession, (req, res, next) => sendPrivatePage('cv.html', req, res, next));
  app.get('/jobs', requirePageSession, (req, res, next) => sendPrivatePage('jobs.html', req, res, next));
  app.get('/apply', requirePageSession, (req, res, next) => {
    if (mode === 'cloud') return res.status(404).send('Hanya tersedia lokal.');
    sendPrivatePage('apply.html', req, res, next);
  });

  if (mode === 'cloud') {
    LOCAL_ONLY_API.forEach(route => {
      app.all('/api/' + route, (req, res) => res.status(404).json({ error: 'Hanya tersedia lokal.' }));
    });
  }

  app.post('/api/expand', safe(mode, async (req, res) => {
    const body = req.body || {};
    const role = typeof body.role === 'string' ? body.role.slice(0, 200) : '';
    const cvText = typeof body.cvText === 'string' ? body.cvText.slice(0, 5000) : '';
    res.json(await expandRoles(role, cvText));
  }));

  app.post('/api/score', safe(mode, async (req, res) => {
    const body = req.body;
    if (!body || !Array.isArray(body.jobs) || body.jobs.length > 10) {
      return res.status(400).json({ error: 'jobs harus berupa array dengan maksimal 10 lowongan.' });
    }
    if (typeof body.cvText !== 'string' || body.cvText.length > 5000) {
      return res.status(400).json({ error: 'cvText wajib berupa teks maksimal 5000 karakter.' });
    }
    if (typeof body.role !== 'string' || body.role.length > 200) {
      return res.status(400).json({ error: 'role wajib berupa teks maksimal 200 karakter.' });
    }
    const limits = { id: 200, title: 200, company: 200, desc: 5000 };
    const jobs = [];
    for (const job of body.jobs) {
      if (!job || typeof job !== 'object' || Array.isArray(job)) {
        return res.status(400).json({ error: 'Setiap lowongan harus berisi id, title, company, dan desc.' });
      }
      for (const [field, max] of Object.entries(limits)) {
        if (typeof job[field] !== 'string' || job[field].length > max) {
          return res.status(400).json({ error: `${field} wajib berupa teks maksimal ${max} karakter.` });
        }
      }
      jobs.push({ id: job.id, title: job.title, company: job.company, desc: job.desc });
    }
    res.json({ jobs: await scoreJobs(jobs, body.cvText, body.role) });
  }));

  if (mode === 'local') localRoutes.registerRoutes(app);

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
    res.status(404).send('Not found.');
  });
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number(err.status) || 500;
    console.error('Request error:', err.message);
    res.status(status).json({ error: status === 413 ? 'Request body too large.' : status === 400 ? 'Invalid request.' : 'Internal server error.' });
  });
  return app;
}

module.exports = { createApp, cspFor };
