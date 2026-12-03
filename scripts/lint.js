const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const roots = ['api', 'public', 'scripts', 'server', 'test'];
const files = [];

function collect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(file);
    else if (file.endsWith('.js')) files.push(file);
  }
}

for (const dir of roots) {
  const full = path.join(root, dir);
  if (fs.existsSync(full)) collect(full);
}

let failed = false;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write((result.stderr || result.stdout).replaceAll(root + path.sep, '') + '\n');
  }
}
if (failed) process.exitCode = 1;
else console.log(`Syntax checked ${files.length} JavaScript files.`);
