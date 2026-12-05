((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.CvImport = api;
    if (root.document) mountImporter(root, api);
  }
})(globalThis, () => {
  const aliases = {
    summary: ['summary', 'professional summary', 'profile', 'about me', 'about', 'objective', 'career objective'],
    experience: ['experience', 'work experience', 'working experience', 'professional experience', 'employment', 'employment history', 'career history', 'work history'],
    education: ['education', 'academic background', 'educational background', 'academic experience'],
    projects: ['projects', 'personal projects', 'project experience', 'selected projects'],
    organization: ['organizational experience', 'organization experience', 'leadership', 'leadership experience', 'volunteer experience', 'extracurricular activities'],
    skills: ['skills', 'technical skills', 'core skills', 'core competencies', 'technologies', 'tech stack'],
    achievements: ['achievements', 'certifications', 'certificates', 'awards', 'licenses']
  };
  const reserved = new Set(['name', 'location', 'phone', 'email', 'linkedin', 'portfolio', 'size', 'meta', 'v', 'sections']);
  const entries = new Set(['experience', 'education', 'projects', 'organization']);
  const dateMonth = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\\d{1,2}/)?';
  const dateRange = new RegExp(`\\b${dateMonth}\\s*(?:19|20)\\d{2}\\s*(?:-|–|—|to)\\s*${dateMonth}\\s*(?:(?:19|20)\\d{2}|present|current|now)\\b`, 'i');
  const bulletPrefix = /^(?:[•●▪◦‣*-]|\d+[.)])\s*/;
  const normalize = value => String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const aliasByName = new Map(Object.entries(aliases).flatMap(([id, names]) =>
    names.map(name => [normalize(name), id])));
  const canonicalSectionId = value => {
    const key = normalize(value);
    return aliasByName.get(key) || key.replace(/\s+/g, '-');
  };
  const findSection = (sections, reference) => {
    const key = String(reference || '').trim();
    const exactId = sections.find(section => section.id === key);
    if (exactId) return exactId;
    const normalized = normalize(key);
    const exactHeading = sections.filter(section => normalize(section.heading) === normalized);
    if (exactHeading.length === 1) return exactHeading[0];
    if (exactHeading.length > 1) throw new Error(`Nama section "${key}" cocok dengan beberapa section; gunakan id.`);
    const canonical = canonicalSectionId(key);
    const matches = sections.filter(section =>
      canonicalSectionId(section.id) === canonical || canonicalSectionId(section.heading) === canonical);
    if (matches.length > 1) throw new Error(`Nama section "${key}" cocok dengan beberapa section; gunakan id.`);
    return matches[0] || null;
  };

  function cleanLine(value) {
    return String(value || '').replace(/\u00a0/g, ' ').replace(/[\t ]+/g, ' ').trim();
  }

  function isUpperHeading(line) {
    const letters = line.match(/[A-Za-z]/g) || [];
    if (letters.length < 3 || line.length > 64 || line.includes(':')) return false;
    return letters.filter(char => char === char.toUpperCase()).length / letters.length >= 0.88;
  }

  function sectionType(id) {
    if (entries.has(id)) return 'entries';
    if (id === 'skills') return 'skills';
    if (id === 'achievements') return 'list';
    if (id === 'summary') return 'text';
    return 'text';
  }

  function makeUniqueId(label, used) {
    const base = canonicalSectionId(label).replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '') || 'section';
    let id = /^[a-z]/.test(base) ? base : 'section-' + base;
    if (reserved.has(id)) id = 'custom-' + id;
    let suffix = 2;
    while (used.has(id)) id = `${base}-${suffix++}`;
    used.add(id);
    return id;
  }

  function headerData(lines) {
    const data = { v: 3, size: '10.5', name: '', location: '', phone: '', email: '', linkedin: '', portfolio: '', sections: [] };
    const remaining = [];
    const first = lines.find(line => line && !/@/.test(line));
    if (first && first.length <= 90 && !/[.!?]$/.test(first)) {
      data.name = first.replace(/^[|•\s]+|[|•\s]+$/g, '');
    }
    for (const line of lines) {
      if (!line || line === first) continue;
      const email = line.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      if (email) data.email = email[0];
      const linkedin = line.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[^\s|,)]+/i);
      if (linkedin) data.linkedin = /^https?:\/\//i.test(linkedin[0]) ? linkedin[0] : 'https://' + linkedin[0];
      const github = line.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s|,)]+/i);
      if (github) data.portfolio = /^https?:\/\//i.test(github[0]) ? github[0] : 'https://' + github[0];
      const phone = line.match(/(?:\+\d[\d ().-]{7,}\d|\b\d[\d ().-]{7,}\d\b)/);
      if (phone) data.phone = phone[0].trim();
      const contactLine = email || linkedin || github || phone;
      if (!contactLine && line !== data.name) remaining.push(line);
    }
    return { data, summaryLines: remaining };
  }

  function splitTitle(line, id) {
    const parts = line.split(/\s*(?:\||,| \u2014 | \u2013 | \u2011 | at )\s*/i).map(cleanLine).filter(Boolean);
    if (parts.length < 2) return { title: cleanLine(line), sub: '' };
    if (id === 'education') return { title: parts.slice(1).join(' - '), sub: parts[0] };
    return { title: parts[0], sub: parts.slice(1).join(' - ') };
  }

  function parseEntries(lines, id) {
    const items = [];
    let current = null;
    const startEntry = (line, date = '') => {
      const titleText = date ? line.slice(0, date.index).trim() : line;
      const parts = splitTitle(titleText, id);
      current = { ...parts, dates: date ? cleanLine(date[0]) : '', link: '', bullets: '' };
      items.push(current);
    };
    const addBullet = line => {
      if (!current) startEntry(line);
      else current.bullets = current.bullets ? `${current.bullets}\n${line}` : line;
    };
    for (const raw of lines) {
      const line = cleanLine(raw);
      if (!line) continue;
      const date = dateRange.exec(line);
      if (date) {
        startEntry(line, date);
        continue;
      }
      const explicitBullet = bulletPrefix.test(line);
      const content = line.replace(bulletPrefix, '').trim();
      if (explicitBullet) addBullet(content);
      else if (!current) startEntry(content);
      else addBullet(content);
    }
    return items;
  }

  function parseProjects(lines) {
    const items = [];
    let current = null;
    for (const raw of lines) {
      const line = cleanLine(raw);
      if (!line) continue;
      const explicitBullet = bulletPrefix.test(line);
      const content = line.replace(bulletPrefix, '').trim();
      const isNewTitle = !explicitBullet && current && current.bullets &&
        content.length <= 100 && !/[.!?]$/.test(content);
      if (!current || isNewTitle) {
        current = { title: content, sub: '', dates: '', link: '', bullets: '' };
        items.push(current);
      } else {
        current.bullets = current.bullets ? `${current.bullets}\n${content}` : content;
      }
    }
    return items;
  }

  function parseSkills(lines) {
    const items = [];
    let current = null;
    for (const raw of lines) {
      const line = cleanLine(raw);
      if (!line) continue;
      const match = line.match(/^([^:]{2,48}):\s*(.*)$/);
      if (match) {
        current = { label: cleanLine(match[1]), value: cleanLine(match[2]) };
        items.push(current);
      } else if (current) {
        current.value = [current.value, line].filter(Boolean).join(' ');
      } else {
        current = { label: 'Skills', value: line };
        items.push(current);
      }
    }
    return items;
  }

  function parseResumeText(input) {
    const rawText = String(input || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
    const lines = rawText.split('\n').map(cleanLine);
    const blocks = [];
    const preamble = [];
    let current = null;
    let afterBlank = true;
    for (const line of lines) {
      if (!line) { afterBlank = true; continue; }
      const normalized = normalize(line);
      const knownId = aliasByName.get(normalized);
      const customHeading = !knownId && afterBlank && (blocks.length > 0 || preamble.length > 0) && isUpperHeading(line);
      if (knownId || customHeading) {
        current = { heading: line.replace(/:$/, ''), id: knownId || '', lines: [] };
        blocks.push(current);
      } else if (current) current.lines.push(line);
      else preamble.push(line);
      afterBlank = false;
    }

    const { data, summaryLines } = headerData(preamble);
    const summary = summaryLines.join(' ').replace(/\s+/g, ' ').trim();
    const used = new Set();
    if (summary) {
      data.sections.push({ id: 'summary', heading: 'Summary', type: 'text', visible: true });
      data.summary = summary;
      used.add('summary');
    }
    const warnings = [];
    for (const block of blocks) {
      const id = block.id || makeUniqueId(block.heading, used);
      const type = sectionType(id);
      const existing = block.id && data.sections.find(section => section.id === id);
      if (existing) {
        const addition = type === 'entries'
          ? (id === 'projects' ? parseProjects(block.lines) : parseEntries(block.lines, id))
          : type === 'skills' ? parseSkills(block.lines)
            : type === 'list' ? block.lines.map(line => line.replace(bulletPrefix, '').trim()).filter(Boolean).join('\n')
              : block.lines.join('\n').trim();
        if (type === 'entries' || type === 'skills') data[id].push(...addition);
        else data[id] = [data[id], addition].filter(Boolean).join('\n');
        continue;
      }
      if (block.id) used.add(id);
      const section = { id, heading: block.heading, type, visible: true };
      if (type === 'entries') data[id] = id === 'projects' ? parseProjects(block.lines) : parseEntries(block.lines, id);
      else if (type === 'skills') data[id] = parseSkills(block.lines);
      else if (type === 'list') data[id] = block.lines.map(line => line.replace(bulletPrefix, '').trim()).filter(Boolean).join('\n');
      else data[id] = block.lines.join('\n').trim();
      data.sections.push(section);
      if (!block.id) warnings.push(`Section "${block.heading}" dipertahankan sebagai section teks kustom.`);
    }
    if (!data.sections.length && summary) {
      data.sections.push({ id: 'summary', heading: 'Summary', type: 'text', visible: true });
      data.summary = summary;
    }
    if (!data.name && !data.sections.length) warnings.push('Nama dan section belum dapat dikenali dari teks.');
    return { data, warnings, rawText };
  }

  async function extractPdf(arrayBuffer, pdfjs) {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    if (pdf.numPages > 20) throw new Error('PDF terlalu panjang untuk impor langsung (maksimal 20 halaman).');
    const pages = [];
    let charCount = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const rows = [];
      for (const item of content.items) {
        if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
        const x = item.transform && item.transform[4] || 0;
        const y = item.transform && item.transform[5] || 0;
        let row = rows.find(candidate => Math.abs(candidate.y - y) <= 2.5);
        if (!row) {
          row = { y, items: [] };
          rows.push(row);
        }
        row.items.push({ x, width: item.width || 0, text: item.str });
      }
      rows.sort((a, b) => b.y - a.y);
      const pageText = rows.map(row => {
        row.items.sort((a, b) => a.x - b.x);
        let output = '';
        let end = null;
        for (const item of row.items) {
          const gap = end === null ? 0 : item.x - end;
          output += (end === null ? '' : gap > 28 ? '  ' : ' ') + item.text;
          end = item.x + item.width;
        }
        return cleanLine(output);
      }).filter(Boolean).join('\n');
      charCount += pageText.length;
      if (charCount > 60000) throw new Error('Teks PDF melebihi batas 60.000 karakter.');
      pages.push(pageText);
    }
    const text = pages.join('\n\n').trim();
    if (!text) throw new Error('Tidak ada teks yang bisa diekstrak. PDF mungkin hasil scan; gunakan file yang teksnya dapat dipilih.');
    return text;
  }

  async function extractDocx(arrayBuffer, mammoth) {
    const result = await mammoth.extractRawText({ arrayBuffer });
    const text = String(result.value || '').trim();
    if (!text) throw new Error('Dokumen DOCX tidak berisi teks yang bisa diekstrak.');
    if (text.length > 60000) throw new Error('Teks DOCX melebihi batas 60.000 karakter.');
    return text;
  }

  return { canonicalSectionId, extractDocx, extractPdf, findSection, parseResumeText };
});

function mountImporter(root, api) {
  const $ = selector => root.document.querySelector(selector);
  const input = $('#resumeImportFile');
  const status = $('#resumeImportStatus');
  const review = $('#resumeImportReview');
  if (!input || !status || !review) return;
  let pending = null;
  const showStatus = (message, error = false) => {
    status.textContent = message;
    status.className = 'msg' + (error ? ' err' : '');
  };
  const parseFile = async file => {
    const lower = file.name.toLowerCase();
    if (file.size > 15 * 1024 * 1024) throw new Error('Ukuran file maksimal 15 MB.');
    const buffer = await file.arrayBuffer();
    if (lower.endsWith('.pdf')) {
      const pdfjs = await import('/vendor/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs';
      return api.extractPdf(buffer, pdfjs);
    }
    if (lower.endsWith('.docx')) {
      if (!root.mammoth) throw new Error('Pustaka DOCX belum termuat. Muat ulang halaman dan coba lagi.');
      return api.extractDocx(buffer, root.mammoth);
    }
    throw new Error('Pilih file PDF atau DOCX.');
  };
  $('#resumeImportButton').addEventListener('click', () => input.click());
  $('#resumeImportCancel').addEventListener('click', () => {
    pending = null;
    review.hidden = true;
    input.value = '';
  });
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    pending = null;
    review.hidden = true;
    showStatus('Mengekstrak teks secara lokal di browser...');
    try {
      const rawText = await parseFile(file);
      pending = { fileName: file.name, parsed: api.parseResumeText(rawText) };
      $('#resumeImportText').textContent = pending.parsed.rawText;
      const sectionNames = pending.parsed.data.sections.map(section => section.heading);
      const warnings = pending.parsed.warnings.length ? '\n' + pending.parsed.warnings.join('\n') : '';
      $('#resumeImportSummary').textContent =
        `Terdeteksi ${sectionNames.length} section: ${sectionNames.join(', ') || 'belum dikenali'}. ` +
        `Data awal dibuat otomatis; tinjau dan koreksi di editor setelah diimpor.${warnings}`;
      review.hidden = false;
      showStatus('Ekstraksi selesai. Tinjau teks sebelum membuat CV.');
    } catch (error) {
      showStatus(error.message || 'Gagal membaca file. Coba PDF teks atau DOCX.', true);
    }
  });
  $('#resumeImportCreate').addEventListener('click', () => {
    if (!pending || typeof root.cvImportNewFile !== 'function') {
      showStatus('Hasil impor tidak siap. Pilih file dan coba lagi.', true);
      return;
    }
    const base = pending.fileName.replace(/\.(pdf|docx)$/i, '').trim() || 'CV hasil impor';
    const name = pending.parsed.data.name ? `CV - ${pending.parsed.data.name}` : base;
    try {
      root.cvImportNewFile(name, pending.parsed.data);
      review.hidden = true;
      input.value = '';
      pending = null;
      showStatus('CV baru dibuat. Periksa dan rapikan hasil impor di editor.');
    } catch (error) {
      showStatus(error.message || 'Gagal membuat CV dari hasil impor.', true);
    }
  });
}
