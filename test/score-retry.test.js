const assert = require('node:assert/strict');
const { test } = require('node:test');
const { scoreJobs, scoreJobsDetailed } = require('../server/lib/ai');

test('scoreJobs retries at most once after a rate limit', async t => {
  const oldKey = process.env.GROQ_API_KEY;
  const oldFetch = global.fetch;
  t.after(() => {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = oldKey;
    global.fetch = oldFetch;
  });

  process.env.GROQ_API_KEY = 'test-key';
  let calls = 0;
  global.fetch = async () => {
    calls++;
    if (calls === 1) return {
      ok: false,
      status: 429,
      headers: { get: () => '0.001' },
      text: async () => 'rate limited'
    };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"scores":[{"id":"one","score":90,"reason":"match"}]}' } }] })
    };
  };

  const result = await scoreJobs([{ id: 'one', title: 'Engineer', company: 'Example', desc: 'Build systems' }], 'systems', 'Engineer');
  assert.equal(calls, 2);
  assert.equal(result[0].score, 90);
});

test('scoreJobsDetailed includes preferences and reports AI scoring', async t => {
  const oldKey = process.env.GROQ_API_KEY;
  const oldFetch = global.fetch;
  t.after(() => {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = oldKey;
    global.fetch = oldFetch;
  });

  process.env.GROQ_API_KEY = 'test-key';
  let prompt = '';
  global.fetch = async (url, options) => {
    prompt = JSON.parse(options.body).messages[1].content;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: '{"scores":[{"id":"one","score":90,"reason":"Pengalaman sesuai"}]}' } }] })
    };
  };

  const result = await scoreJobsDetailed(
    [{ id: 'one', title: 'Engineer', company: 'Example', desc: 'Build systems' }],
    'systems',
    'Engineer',
    { location: 'indonesia', workArrangement: 'remote', seniority: 'entry', employmentType: 'full-time' }
  );
  assert.equal(result.mode, 'ai');
  assert.match(prompt, /"workArrangement":"remote"/);
  assert.equal(result.jobs[0].score, 90);
});

test('scoreJobsDetailed reports local scoring when no AI key is configured', async t => {
  const oldKey = process.env.GROQ_API_KEY;
  t.after(() => {
    if (oldKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = oldKey;
  });
  delete process.env.GROQ_API_KEY;

  const result = await scoreJobsDetailed(
    [{ id: 'one', title: 'Data Engineer', company: 'Example', desc: 'Build data pipelines' }],
    'Build data pipelines with SQL',
    'Data Engineer',
    { location: 'indonesia' }
  );
  assert.equal(result.mode, 'local');
  assert.equal(typeof result.jobs[0].score, 'number');
});
