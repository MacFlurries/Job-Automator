// Render HTML CV jadi PDF sementara. Nama file = nama orang + hash isi CV,
// jadi nama yang sama pasti berarti isi yang sama.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const TMP = path.join(__dirname, '../../data/tmp');

const safe = (n) => String(n || '').normalize('NFKD').replace(/[^\w\- ]+/g, '')
  .trim().replace(/\s+/g, '_').slice(0, 60);

const CSS = `body{margin:0;font-family:Arial,Helvetica,sans-serif;line-height:1.38;color:#000}
h1{font-size:20pt;margin:0 0 4px;text-align:center}.contact{text-align:center;font-size:9.5pt;margin-bottom:8px}
h2{font-size:11pt;margin:12px 0 5px;padding-bottom:2px;border-bottom:1.2px solid #000;text-transform:uppercase}
.row{display:flex;justify-content:space-between;gap:12px;margin-top:6px}.sub{font-style:italic}ul{margin:3px 0 0;padding-left:18px}p{margin:0}`;

function resumeName(html, size, name) {
  const hash = crypto.createHash('sha1').update(String(size || 10.5) + '|' + html).digest('hex').slice(0, 6);
  return `${safe(name) || 'CV'}_CV_${hash}.pdf`;
}

async function makePdf(html, size, name) {
  fs.mkdirSync(TMP, { recursive: true });
  const out = path.join(TMP, resumeName(html, size, name));
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    await p.setContent(`<!doctype html><meta charset="utf-8"><style>${CSS}</style><div style="font-size:${size || 10.5}pt">${html}</div>`);
    await p.pdf({ path: out, format: 'A4', margin: { top: '12mm', bottom: '12mm', left: '14mm', right: '14mm' } });
  } finally {
    await b.close();
  }
  return out;
}

function cleanupTmp() {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
}

module.exports = { makePdf, resumeName, cleanupTmp };