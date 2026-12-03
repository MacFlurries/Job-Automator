const assert = require('node:assert/strict');
const { test } = require('node:test');
const { scoreJobs } = require('../server/lib/ai');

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
