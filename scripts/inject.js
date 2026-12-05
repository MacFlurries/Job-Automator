// Membangun halaman privat server/pages dari sumber HTML dan CSS.
const fs = require('fs'), path = require('path');
const pub = f => path.join(__dirname, '../public', f);
const pages = path.join(__dirname, '../server/pages');
const cloud = process.env.DEPLOY_MODE === 'cloud' || !!process.env.VERCEL;
const vendor = path.join(pub('vendor'));
fs.mkdirSync(vendor, { recursive: true });
[
  ['pdfjs-dist/legacy/build/pdf.mjs', 'pdf.mjs'],
  ['pdfjs-dist/legacy/build/pdf.worker.mjs', 'pdf.worker.mjs'],
  ['mammoth/mammoth.browser.min.js', 'mammoth.browser.min.js']
].forEach(([source, destination]) => fs.copyFileSync(
  require.resolve(source),
  path.join(vendor, destination)
));
const src = fs.readFileSync(pub('cv-original.html'), 'utf8')
  .replace(/<nav class="topnav">[\s\S]*?<\/nav>/, '');
const nav = on => `<nav class="topnav"><a class="brand" href="/cv"><img src="/hireflow-logo.jpg" alt=""><span>Hireflow</span></a><a href="/cv"${on === 'cv' ? ' class="on" aria-current="page"' : ''}>CV Builder</a><a href="/jobs"${on === 'jobs' ? ' class="on" aria-current="page"' : ''}>Cocokkan Lowongan</a>${cloud ? '' : `<a href="/apply"${on === 'apply' ? ' class="on" aria-current="page"' : ''}>Easy Apply</a>`}</nav>`;

const cv = src
  .replace('</style>', () => '</style>\n<link rel="stylesheet" href="nav.css">')
  .replace(/<body[^>]*>/, m => m + '\n' + nav('cv'))
  .replace('</body>', () => '<script src="/vendor/mammoth.browser.min.js"></script>\n<script src="cv-import.js"></script>\n<script src="cv-bridge.js"></script>\n</body>');
fs.mkdirSync(pages, { recursive: true });
fs.writeFileSync(path.join(pages, 'cv.html'), cv);

const jobMatch = fs.readFileSync(pub('job-match.template.html'), 'utf8')
  .replace('<!--NAV-->', () => nav('jobs'))
  .replace('</head>', () => '<link rel="stylesheet" href="nav.css">\n<link rel="stylesheet" href="job-match.css">\n</head>')
  .replace('</body>', () => '<script src="job-match.js"></script>\n</body>');
fs.writeFileSync(path.join(pages, 'jobs.html'), jobMatch);

const css = (src.match(/<style>([\s\S]*?)<\/style>/) || [, ''])[1];
const apply = fs.readFileSync(pub('apply.template.html'), 'utf8')
  .replace('/*CV_STYLE*/', () => css)
  .replace('<!--NAV-->', () => nav('apply'));
fs.writeFileSync(path.join(pages, 'apply.html'), apply);
fs.rmSync(pub('cv.html'), { force: true });
fs.rmSync(pub('apply.html'), { force: true });
fs.rmSync(pub('index.html'), { force: true });
console.log('server/pages/cv.html dan server/pages/apply.html dibuat.');
