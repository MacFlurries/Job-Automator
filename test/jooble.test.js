const assert = require('node:assert/strict');
const { test } = require('node:test');
const { searchJooble } = require('../server/lib/jooble');

test('searchJooble sends a paginated query and normalizes safe listing links', async t => {
  const oldFetch = global.fetch;
  t.after(() => { global.fetch = oldFetch; });
  let endpoint;
  let requestBody;
  global.fetch = async (url, options) => {
    endpoint = new URL(url);
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        totalCount: 11,
        jobs: [
          {
            id: 'job-1',
            title: 'Data Engineer',
            company: 'Example',
            location: 'Jakarta',
            snippet: '<b>Build</b> data pipelines',
            link: 'https://jobs.example/apply',
            source: 'Example Jobs',
            type: 'Full-time',
            salary: 'IDR',
            updated: 'Today'
          },
          { title: 'Unsafe', link: 'javascript:alert(1)' }
        ]
      })
    };
  };

  const result = await searchJooble({
    apiKey: 'test-key',
    keywords: 'Data Engineer remote',
    location: 'Indonesia',
    page: 2,
    limit: 10
  });
  assert.equal(endpoint.origin, 'https://jooble.org');
  assert.equal(endpoint.pathname, '/api/test-key');
  assert.deepEqual(requestBody, {
    keywords: 'Data Engineer remote',
    location: 'Indonesia',
    page: '2',
    ResultOnPage: '10'
  });
  assert.equal(result.totalCount, 11);
  assert.equal(result.jobs.length, 1);
  assert.match(result.jobs[0].id, /^[a-f0-9]{64}$/);
  assert.equal(result.jobs[0].desc, 'Build data pipelines');
  assert.equal(result.jobs[0].url, 'https://jobs.example/apply');
  assert.equal(result.jobs[0].source, 'Example Jobs');
});

test('searchJooble decodes HTML entities and repairs joined description text', async t => {
  const oldFetch = global.fetch;
  t.after(() => { global.fetch = oldFetch; });
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      jobs: [{
        title: 'Data Engineer',
        link: 'https://jobs.example/apply',
        snippet: '&nbsp;Data Engineer OpportunityMindex is hiring;Requirements:Candidates need SQL &amp; Python&nbsp;'
      }]
    })
  });

  const result = await searchJooble({ apiKey: 'test-key', keywords: 'Data Engineer', location: '' });
  assert.equal(
    result.jobs[0].desc,
    'Data Engineer Opportunity Mindex is hiring; Requirements: Candidates need SQL & Python'
  );
});

test('searchJooble requires an API key', async () => {
  await assert.rejects(() => searchJooble({
    apiKey: '',
    keywords: 'Engineer',
    location: '',
    page: 1,
    limit: 10
  }), /JOOBLE_API_KEY/);
});
