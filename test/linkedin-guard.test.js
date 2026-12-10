const assert = require('node:assert/strict');
const { test } = require('node:test');
const { isSecurityChallenge } = require('../server/lib/linkedin-guard');

test('LinkedIn security challenges stop automation instead of resuming after verification', () => {
  assert.equal(isSecurityChallenge('https://www.linkedin.com/checkpoint/challenge/'), true);
  assert.equal(isSecurityChallenge('https://www.linkedin.com/jobs/search/', 'Please complete the CAPTCHA'), true);
  assert.equal(isSecurityChallenge('https://www.linkedin.com/login'), false);
  assert.equal(isSecurityChallenge('https://www.linkedin.com/jobs/search/', 'No matching jobs found'), false);
});
