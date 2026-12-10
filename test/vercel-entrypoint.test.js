const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');

test('Vercel entrypoint loads in a fresh Node process', () => {
  execFileSync(process.execPath, [
    '-e',
    "const app = require('./api/index.js'); if (typeof app !== 'function') process.exit(1);"
  ], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe'
  });
});
