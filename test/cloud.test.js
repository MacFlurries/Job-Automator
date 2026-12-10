const assert = require('node:assert/strict');
const pathSeparator = require('node:path').sep;
const { after, before, test } = require('node:test');

process.env.GROQ_API_KEY = '';
process.env.SESSION_SECRET = 'test-session-secret-with-at-least-32-chars';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.ALLOWED_EMAILS = 'priyanzarahmat@gmail.com,vladdifkandr13@gmail.com';
const app = require('../server/cloud');
const auth = require('../server/lib/auth');
const server = app.listen(0, '127.0.0.1');
let base;
let origin;

const request = (path, options = {}) => fetch(base + path, {
  ...options,
  headers: { 'x-forwarded-proto': 'https', ...(options.headers || {}) }
});

before(async () => {
  await new Promise(resolve => server.once('listening', resolve));
  origin = `https://127.0.0.1:${server.address().port}`;
  process.env.APP_ORIGIN = origin;
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test('public login starts OAuth with state, nonce, PKCE, and secure transaction cookie', async () => {
  const response = await request('/login?returnTo=%2Fcv', { redirect: 'manual' });
  assert.equal(response.status, 302);
  const redirect = new URL(response.headers.get('location'));
  assert.equal(redirect.origin, 'https://accounts.google.com');
  assert.ok(redirect.searchParams.get('state'));
  assert.ok(redirect.searchParams.get('nonce'));
  assert.ok(redirect.searchParams.get('code_challenge'));
  assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(redirect.searchParams.get('response_mode'), 'form_post');
  assert.match(response.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=None/);

  const invalidCallback = await request('/auth/callback', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ state: 'wrong', code: 'test' })
  });
  assert.equal(invalidCallback.status, 401);

  const oldQueryCallback = await request('/auth/callback?state=visible&code=visible', { redirect: 'manual' });
  assert.equal(oldQueryCallback.status, 303);
  assert.equal(oldQueryCallback.headers.get('location'), '/login');
  assert.match(oldQueryCallback.headers.get('referrer-policy'), /no-referrer/);
  assert.doesNotMatch(oldQueryCallback.headers.get('location'), /state|code/);

  const previousOrigin = process.env.APP_ORIGIN;
  try {
    process.env.APP_ORIGIN = 'https://canonical.example';
    const nonCanonical = await request('/login?returnTo=%2Fcv', { redirect: 'manual' });
    assert.equal(nonCanonical.status, 308);
    assert.equal(nonCanonical.headers.get('location'), 'https://canonical.example/login?returnTo=%2Fcv');
  } finally {
    process.env.APP_ORIGIN = previousOrigin;
  }
});

test('cloud pages and APIs require a valid session; local-only routes remain unavailable', async () => {
  const insecure = await fetch(base + '/cv', { redirect: 'manual' });
  assert.equal(insecure.status, 308);
  assert.match(insecure.headers.get('strict-transport-security'), /max-age=/);

  const root = await request('/', { redirect: 'manual' });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/login?returnTo=%2F');

  const page = await request('/cv', { redirect: 'manual' });
  assert.equal(page.status, 302);
  assert.match(page.headers.get('location'), /^\/login\?returnTo=/);
  const jobsPage = await request('/jobs', { redirect: 'manual' });
  assert.equal(jobsPage.status, 302);
  assert.match(jobsPage.headers.get('location'), /^\/login\?returnTo=%2Fjobs/);

  for (const route of ['/api/expand', '/api/score', '/api/login', '/api/search', '/api/apply', '/api/confirm', '/api/status', '/api/stop', '/api/unknown']) {
    const api = await request(route, { method: route.endsWith('/status') ? 'GET' : 'POST' });
    assert.equal(api.status, 401, `${route} should require a session`);
  }

  const cookie = '__Host-studio_session=' + auth.createSessionCookie();
  const apply = await request('/apply', { headers: { cookie } });
  assert.equal(apply.status, 404);
  assert.match(await apply.text(), /Hanya tersedia lokal/);

  const localEndpoint = await request('/api/login', {
    method: 'POST',
    headers: { cookie, origin, 'x-requested-with': 'XMLHttpRequest' }
  });
  assert.equal(localEndpoint.status, 404);
  assert.deepEqual(await localEndpoint.json(), { error: 'Hanya tersedia lokal.' });

  const sourceHtml = await request('/cv-original.html');
  assert.equal(sourceHtml.status, 404);
  const stylesheet = await request('/nav.css');
  assert.equal(stylesheet.status, 200);
});

test('Google auth bypass is limited to enabled Vercel previews', async () => {
  const keys = ['VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'PREVIEW_AUTH_BYPASS'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'preview';
    process.env.VERCEL_URL = `127.0.0.1:${server.address().port}`;
    process.env.PREVIEW_AUTH_BYPASS = '1';
    const preview = await request('/api/login', {
      method: 'POST',
      headers: { origin: `https://${process.env.VERCEL_URL}`, 'x-requested-with': 'XMLHttpRequest' }
    });
    assert.equal(preview.status, 404);
    assert.deepEqual(await preview.json(), { error: 'Hanya tersedia lokal.' });

    process.env.VERCEL_ENV = 'production';
    const production = await request('/api/login', { method: 'POST' });
    assert.equal(production.status, 401);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test('score endpoint validates and scores stateless jobs, and rejects invalid Origin', async () => {
  const cookie = '__Host-studio_session=' + auth.createSessionCookie();
  const headers = {
    cookie,
    origin,
    'x-requested-with': 'XMLHttpRequest',
    'content-type': 'application/json'
  };
  const response = await request('/api/score', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jobs: [{ id: 'one', title: 'Data Engineer', company: 'Example', desc: 'Build data pipelines' }],
      cvText: 'Build data pipelines with SQL',
      role: 'Data Engineer',
      preferences: {
        location: 'indonesia',
        workArrangement: 'remote',
        seniority: 'entry',
        employmentType: 'full-time'
      }
    })
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].id, 'one');
  assert.equal(typeof result.jobs[0].score, 'number');
  assert.ok(['ai', 'local', 'mixed'].includes(result.mode));

  const invalidPreference = await request('/api/score', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jobs: [{ id: 'one', title: 'Data Engineer', company: 'Example', desc: 'Build data pipelines' }],
      cvText: 'Build data pipelines with SQL',
      role: 'Data Engineer',
      preferences: { seniority: 'unlimited' }
    })
  });
  assert.equal(invalidPreference.status, 400);

  const oversized = await request('/api/score', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jobs: Array.from({ length: 11 }, (_, i) => ({ id: String(i), title: 'Role', company: 'Example', desc: '' })),
      cvText: '',
      role: ''
    })
  });
  assert.equal(oversized.status, 400);

  const badOrigin = await request('/logout', {
    method: 'POST',
    headers: { cookie, origin: 'https://other.example', 'x-requested-with': 'XMLHttpRequest' }
  });
  assert.equal(badOrigin.status, 403);
  const missingOrigin = await request('/logout', {
    method: 'POST',
    headers: { cookie, 'x-requested-with': 'XMLHttpRequest' }
  });
  assert.equal(missingOrigin.status, 403);
  const missingHeader = await request('/logout', {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' }
  });
  assert.equal(missingHeader.status, 403);
});

test('cloud entrypoint does not load local automation modules', () => {
  for (const modulePath of ['linkedin.js', 'pdf.js', 'resume.js', 'state.js']) {
    assert.equal(
      Object.keys(require.cache).some(file => file.endsWith(pathSeparator + modulePath)),
      false,
      `${modulePath} was loaded in cloud mode`
    );
  }
  assert.equal(Object.keys(require.cache).some(file => file.includes(`${pathSeparator}playwright${pathSeparator}`)), false);
});

test('Jooble search endpoint requires its key and returns normalized listings', async t => {
  const previousKey = process.env.JOOBLE_API_KEY;
  const originalFetch = global.fetch;
  t.after(() => {
    if (previousKey === undefined) delete process.env.JOOBLE_API_KEY;
    else process.env.JOOBLE_API_KEY = previousKey;
    global.fetch = originalFetch;
  });

  const cookie = '__Host-studio_session=' + auth.createSessionCookie();
  const headers = {
    cookie,
    origin,
    'x-requested-with': 'XMLHttpRequest',
    'content-type': 'application/json'
  };
  delete process.env.JOOBLE_API_KEY;
  const missingKey = await request('/api/jobs/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({ role: 'Data Engineer', preferences: { location: 'indonesia' }, page: 1 })
  });
  assert.equal(missingKey.status, 503);

  process.env.JOOBLE_API_KEY = 'test-jooble-key';
  const joobleUrl = 'https://jooble.org/api/test-jooble-key';
  global.fetch = async (url, options) => {
    if (String(url) === joobleUrl) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          totalCount: 1,
          jobs: [{
            id: 'one',
            title: 'Data Engineer',
            company: 'Example',
            location: 'Jakarta',
            snippet: 'Build data pipelines',
            link: 'https://jobs.example/apply',
            source: 'Example Jobs'
          }]
        })
      };
    }
    return originalFetch(url, options);
  };

  const response = await request('/api/jobs/search', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      role: 'Data Engineer',
      preferences: { location: 'indonesia', workArrangement: 'remote' },
      page: 1
    })
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.provider, 'Jooble');
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].url, 'https://jobs.example/apply');
});
