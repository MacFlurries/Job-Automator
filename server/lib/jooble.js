const crypto = require('node:crypto');

const API_ROOT = 'https://jooble.org/api/';

const HTML_ENTITIES = {
  amp: '&',
  apos: "'",
  gt: '>',
  hellip: '…',
  ldquo: '“',
  lsquo: '‘',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  rdquo: '”',
  rsquo: '’'
};

function decodeHtmlEntities(value) {
  return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z][a-z0-9]+);/gi, (entity, name) => {
    if (name[0] !== '#') return HTML_ENTITIES[name.toLowerCase()] || entity;
    const hexadecimal = name[1].toLowerCase() === 'x';
    const codePoint = Number.parseInt(name.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
    if (!Number.isInteger(codePoint) || codePoint <= 0 || codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)) return entity;
    return String.fromCodePoint(codePoint);
  });
}

function text(value, maxLength) {
  if (typeof value !== 'string') return '';
  return decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/([a-z]{4,})([A-Z][a-z]{4,})/g, '$1 $2')
    .replace(/([:;])(?=[A-Za-z])/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function jobUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

async function searchJooble({ apiKey, keywords, location, page = 1, limit = 10 }) {
  if (!apiKey) throw new Error('JOOBLE_API_KEY belum dikonfigurasi.');
  const endpoint = new URL(encodeURIComponent(apiKey), API_ROOT);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let payload;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        keywords,
        location,
        page: String(page),
        ResultOnPage: String(limit)
      }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Jooble menolak pencarian (HTTP ${response.status}).`);
    payload = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Jooble tidak merespons dalam 8 detik.');
    if (error instanceof SyntaxError) throw new Error('Jooble mengirim respons yang tidak valid.');
    if (error.message.startsWith('Jooble menolak')) throw error;
    throw new Error('Tidak dapat terhubung ke Jooble.');
  } finally {
    clearTimeout(timeout);
  }
  if (!payload || !Array.isArray(payload.jobs)) throw new Error('Format respons Jooble tidak dikenali.');

  const seen = new Set();
  const jobs = payload.jobs.slice(0, limit).map((job, index) => {
    if (!job || typeof job !== 'object' || Array.isArray(job)) return null;
    const url = jobUrl(job.link);
    const title = text(job.title, 200);
    if (!url || !title || seen.has(url)) return null;
    seen.add(url);
    return {
      id: crypto.createHash('sha256').update(url).digest('hex'),
      title,
      company: text(job.company, 200),
      location: text(job.location, 200),
      desc: text(job.snippet || job.description, 5000),
      url,
      source: text(job.source, 100) || 'Jooble',
      type: text(job.type, 100),
      salary: text(job.salary, 100),
      posted: text(job.updated || job.date, 100),
      order: index
    };
  }).filter(Boolean);

  const totalCount = Number(payload.totalCount);
  return {
    jobs,
    totalCount: Number.isFinite(totalCount) && totalCount >= 0 ? totalCount : jobs.length
  };
}

module.exports = { searchJooble };
