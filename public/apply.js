// Halaman Easy Apply: satu halaman, 4 langkah (show/hide), tanpa reload.
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- CV dari halaman CV Builder (disimpan di localStorage oleh cv-bridge.js)
  let CV = null;
  try { CV = JSON.parse(localStorage.getItem('ea-cv-snapshot')); } catch (e) {}
  $('#goCV').onclick = () => { location.href = '/cv'; };
  if (!CV || !CV.html) { $('#noCV').hidden = false; return; }
  $('#app').hidden = false;
  $('#goCV2').onclick = () => { location.href = '/cv'; };
  $('#clearLocal').onclick = () => {
    if (!confirm('Hapus snapshot CV, profil, filter, dan preferensi lowongan yang tersimpan di browser ini?')) return;
    ['ea-cv-snapshot', 'ea-profile-v1', 'ea-filters', 'job-match-preferences-v1'].forEach(key => localStorage.removeItem(key));
    location.reload();
  };
  $('#cvName').textContent = (CV.fileName || 'CV') + (CV.role ? ' (' + CV.role + ')' : '');
  $('#cvMeta').textContent = 'Terakhir disimpan ' + new Date(CV.updated).toLocaleString('id-ID');

  // ---- Profil form (tersimpan di localStorage)
  const PK = 'ea-profile-v1';
  const FIELDS = [
    ['phone', 'Telepon'], ['email', 'Email'], ['city', 'Kota'], ['years', 'Total tahun pengalaman'],
    ['salary', 'Ekspektasi gaji (angka saja)'], ['notice', 'Kapan bisa mulai'],
    ['authorized', 'Boleh bekerja di negara ini? (Yes/No)'], ['sponsor', 'Butuh sponsor visa? (Yes/No)'],
    ['english', 'Level bahasa Inggris'], ['linkedin', 'URL LinkedIn'], ['portfolio', 'URL Portofolio / GitHub']
  ];
  let P = {};
  try { P = JSON.parse(localStorage.getItem(PK)) || {}; } catch (e) {}
  const c = CV.p || {};
  if (!Object.keys(P).length) P = { phone: c.phone, email: c.email, city: (c.location || '').split(',')[0], years: '1', notice: 'Immediately', authorized: 'Yes', sponsor: 'No', english: 'Professional', linkedin: c.linkedin, portfolio: c.portfolio, qa: '' };
  const saveP = () => { try { localStorage.setItem(PK, JSON.stringify(P)); } catch (e) {} };
  $('#ea_profile').innerHTML = FIELDS.map(([k, l]) => `<label for="p_${k}">${l}</label><input id="p_${k}" data-k="${k}" value="${esc(P[k])}">`).join('');
  $('#ea_qa').value = P.qa || '';
  $('#ea_profile').addEventListener('input', e => { if (e.target.dataset.k) { P[e.target.dataset.k] = e.target.value; saveP(); } });
  $('#ea_qa').addEventListener('input', e => { P.qa = e.target.value; saveP(); });

  // ---- Filter pencarian (tersimpan di localStorage, dibaca dari panel #filters)
  const FK = 'ea-filters';
  const filterPanel = $('#filters');
  const FDEF = {
    posted: 'month', levels: [1, 2, 3], workTypes: [2], jobTypes: [], easyOnly: true,
    salary: '', sortBy: '', distance: '', useDefaultLocs: true, locations: [],
    titleExclude: '', companyExclude: '', descInclude: '', descExclude: '',
    hideExcluded: false, onlyEligible: false
  };
  const PRESETS = {
    default: FDEF,
    ketat: { ...FDEF, levels: [2, 3], posted: 'week', hideExcluded: true, titleExclude: 'senior, lead, manager, director, head, principal, staff' },
    longgar: { ...FDEF, levels: [1, 2, 3, 4], workTypes: [1, 2, 3], easyOnly: false, posted: 'month' }
  };
  const readF = () => {
    if (!filterPanel) return { ...FDEF };
    const F = { levels: [], workTypes: [], jobTypes: [] };
    filterPanel.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      if (el.type === 'checkbox' && 'multi' in el.dataset) { if (el.checked) F[k].push(el.value); }
      else if (el.type === 'checkbox') F[k] = el.checked;
      else F[k] = el.value;
    });
    F.levels = F.levels.map(Number);
    F.workTypes = F.workTypes.map(Number);
    F.locations = String(F.locations || '').split('\n').map(s => s.trim()).filter(Boolean);
    return F;
  };
  const writeF = F => {
    if (!filterPanel) return;
    F = { ...FDEF, ...F };
    filterPanel.querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k, v = F[k];
      if (el.type === 'checkbox' && 'multi' in el.dataset) el.checked = (v || []).map(String).includes(el.value);
      else if (el.type === 'checkbox') el.checked = !!v;
      else if (k === 'locations') el.value = (v || []).join('\n');
      else el.value = v == null ? '' : v;
    });
  };
  const saveF = () => { try { localStorage.setItem(FK, JSON.stringify(readF())); } catch (e) {} };
  let savedF = null;
  try { savedF = JSON.parse(localStorage.getItem(FK)); } catch (e) {}
  writeF(savedF || FDEF);
  if (filterPanel) {
    filterPanel.addEventListener('change', saveF);
    filterPanel.addEventListener('input', saveF);
    filterPanel.addEventListener('click', e => {
      const b = e.target.closest('[data-preset]');
      if (b) { writeF(PRESETS[b.dataset.preset]); saveF(); }
    });
  }

  // ---- State UI (sessionStorage): langkah, input, pilihan. Tidak hilang saat pindah langkah.
  const UK = 'ea-ui-v1';
  let U = {};
  try { U = JSON.parse(sessionStorage.getItem(UK)) || {}; } catch (e) {}
  let titles = U.titles || [], picked = new Set(U.picked || []);
  const IDS = ['ea_role', 'ea_loc', 'ea_limit', 'ea_max'];
  const saveU = () => {
    U.titles = titles; U.picked = [...picked];
    IDS.forEach(i => { U[i] = $('#' + i).value; });
    U.mode = $('#ea_mode').value === 'auto' ? 'review' : $('#ea_mode').value; // jangan pernah ingat mode otomatis
    try { sessionStorage.setItem(UK, JSON.stringify(U)); } catch (e) {}
  };
  IDS.forEach(i => { if (U[i] != null) $('#' + i).value = U[i]; });
  if (!$('#ea_role').value) $('#ea_role').value = CV.role || '';
  $('#ea_mode').value = 'review';
  $('#apply').addEventListener('input', saveU);
  $('#apply').addEventListener('change', saveU);

  const cvText = () => (CV.text || '').slice(0, 5000);

  // ---- Stepper
  function go(n) {
    U.step = n;
    $$('[data-step]').forEach(s => { s.hidden = +s.dataset.step !== n; });
    $$('.stp').forEach(b => b.classList.toggle('on', +b.dataset.go === n));
    saveU();
    window.scrollTo({ top: 0 });
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(+b.dataset.go); });
  go(U.step || 1);

  // ---- API
  const api = async (p, body) => {
    const r = await fetch('/api/' + p, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.status === 401) {
      const returnTo = location.pathname + location.search + location.hash;
      location.assign('/login?returnTo=' + encodeURIComponent(returnTo));
      throw new Error('Sesi berakhir. Mengarahkan ke login.');
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  };
  const showMessage = (selector, message) => {
    const node = $(selector);
    if (!node) return;
    node.textContent = message;
    node.hidden = !message;
  };
  const fail = (e, selector) => showMessage(selector,
    e.message === 'Failed to fetch' ? 'Server belum jalan. Jalankan: npm start, lalu buka http://localhost:3000/apply' : e.message);

  // ---- Chips role mirip
  const drawChips = () => {
    $('#ea_chips').innerHTML = titles.map((t, i) => `<span class="chip ${t.on ? 'on' : ''}" data-i="${i}" title="${esc(t.why)}">${t.on ? '&#10003; ' : ''}${esc(t.title)}</span>`).join('');
  };
  drawChips();
  $('#ea_chips').addEventListener('click', e => { const x = e.target.closest('.chip'); if (!x) return; titles[+x.dataset.i].on = !titles[+x.dataset.i].on; drawChips(); saveU(); });

  $('#ea_expand').onclick = async () => {
    showMessage('#ea_expand_error', '');
    const role = $('#ea_role').value.trim(); if (!role) return showMessage('#ea_expand_error', 'Isi role tujuan dulu.');
    $('#ea_expand').textContent = 'Mencari...';
    try {
      const r = await api('expand', { role, cvText: cvText() });
      titles = (Array.isArray(r.titles) ? r.titles : []).map((t, i) => ({ ...t, on: i < 6 }));
      drawChips(); saveU();
    } catch (e) { fail(e, '#ea_expand_error'); }
    $('#ea_expand').textContent = 'Cari role mirip (AI)';
  };
  $('#ea_login').onclick = () => {
    showMessage('#ea_login_error', '');
    $('#loginNote').hidden = false;
    api('login', {}).catch(e => fail(e, '#ea_login_error'));
  };
  $('#ea_stop').onclick = () => {
    showMessage('#ea_login_error', '');
    api('stop', {}).catch(e => fail(e, '#ea_login_error'));
  };
  let searchAwaiting = false, searchAccepted = false;
  $('#ea_search').onclick = () => {
    showMessage('#ea_search_error', '');
    const role = $('#ea_role').value.trim(); if (!role) return showMessage('#ea_search_error', 'Isi role tujuan dulu.');
    const list = titles.filter(t => t.on).map(t => t.title);
    const filters = readF();
    if (!filters.levels.length && !filters.workTypes.length && !confirm('Level dan tempat kerja sama-sama kosong, jadi pencarian tanpa batasan. Lanjut?')) return;
    searchAwaiting = true; searchAccepted = false;
    showMessage('#ea_search_progress', 'Sedang mencari...');
    go(4);
    api('search', {
      role, titles: list.length ? list : [role], location: $('#ea_loc').value,
      posted: filters.posted, filters, limit: $('#ea_limit').value, cvText: cvText()
    }).then(() => { searchAccepted = true; poll(); })
      .catch(e => {
        searchAwaiting = false; searchAccepted = false;
        showMessage('#ea_search_progress', '');
        fail(e, '#ea_search_error');
      });
  };
  $('#ea_apply').onclick = () => {
    showMessage('#ea_apply_error', '');
    if (!picked.size) return showMessage('#ea_apply_error', 'Centang minimal satu lowongan.');
    const mode = $('#ea_mode').value;
    if (mode === 'auto' && !confirm('Mode otomatis mengirim lamaran tanpa kamu cek. Lanjut?')) return;
    const max = Math.min(Math.max(+$('#ea_max').value || 5, 1), 25);
    api('apply', { ids: [...picked], profile: P, mode, max, cvHtml: CV.html, cvSize: CV.size })
      .catch(e => fail(e, '#ea_apply_error'));
  };
  $('#ea_jobs').addEventListener('change', e => { if (e.target.dataset.id) { e.target.checked ? picked.add(e.target.dataset.id) : picked.delete(e.target.dataset.id); saveU(); } });
  $('#ea_jobs').addEventListener('click', e => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = 'Tersalin'; setTimeout(() => { b.textContent = 'Salin tautan'; }, 1500); }).catch(() => {});
  });
  $('#waitBox').addEventListener('click', e => { const a = e.target.dataset.a; if (a) api('confirm', { action: a }).catch(fail); });

  // ---- Panel status + review
  function stage(s) {
    const last = s.log[s.log.length - 1] || '';
    if (s.waiting) {
      const t = s.waiting.text;
      if (s.waiting.type === 'submit') return ['Menunggu klik Submit', 'wait'];
      if (/login|verifikasi/i.test(t)) return ['Berhenti: CAPTCHA / verifikasi', 'wait'];
      if (/isian wajib/i.test(t)) return ['Berhenti: pertanyaan belum terjawab', 'wait'];
      return ['Menunggu kamu', 'wait'];
    }
    if (s.busy === 'Cari lowongan') return ['Mencari lowongan', 'run'];
    if (s.busy) return ['Mengisi form', 'run'];
    if (/Selesai|Total terkirim/.test(last)) return ['Selesai', ''];
    return ['Siap', ''];
  }
  function reviewHtml(s) {
    const w = s.waiting;
    const j = s.jobs.find(x => x.id === w.jobId);
    const filled = FIELDS.filter(([k]) => P[k]).map(([k, l]) => `<dt>${esc(l)}</dt><dd>${esc(P[k])}</dd>`).join('');
    const qa = (P.qa || '').split('\n').filter(x => x.includes('=')).length;
    const resume = j && j.resume ? j.resume : 'PDF dari CV: ' + (CV.fileName || 'CV');
    const warn = j && j.warnings && j.warnings.length
      ? `<div class="note"><b>Peringatan isian:</b><br>${j.warnings.map(esc).join('<br>')}</div>` : '';
    return `<div class="review"><b>Review sebelum kirim</b>
      <dl><dt>Lowongan</dt><dd>${esc(j ? j.title + ' - ' + j.company : w.text)}</dd>
      ${j ? `<dt>Kecocokan</dt><dd>${esc(j.score ?? 0)}% ${esc(j.reason || '')}</dd>` : ''}
      <dt>Resume di LinkedIn</dt><dd>${esc(resume)}</dd>${filled}<dt>Bank jawaban</dt><dd>${qa} aturan</dd></dl>
      ${warn}
      <p class="hint" style="margin:0 0 8px">Data di atas yang dipakai untuk mengisi form. Isian final per kolom bisa kamu lihat di jendela Chromium terpisah. Cek di sana dulu, lalu putuskan di sini.</p>
      <div class="bar"><button class="primary" data-a="submit">Submit</button><button data-a="skip">Lewati</button></div></div>`;
  }
  let lastJobs = '', lastWait = '';
  async function poll() {
    try {
      const s = await api('status');
      if (searchAwaiting) {
        if (s.busy === 'Cari lowongan') searchAccepted = true;
        if (searchAccepted && s.jobs.length) {
          searchAwaiting = false;
          showMessage('#ea_search_progress', '');
        } else if (searchAccepted && !s.busy) {
          searchAwaiting = false;
          showMessage('#ea_search_progress', 'Pencarian selesai, belum ada lowongan.');
        } else {
          showMessage('#ea_search_progress', 'Sedang mencari...');
        }
      }
      const [name, cls] = stage(s);
      $('#badge').textContent = name; $('#badge').className = 'badge ' + cls;
      $('#ea_status').textContent = (s.busy ? 'Sedang jalan: ' + s.busy + '. ' : 'Server siap. ') + (s.ai ? 'Mode AI aktif.' : 'Mode lokal (tanpa AI key).');
      const lg = $('#ea_log'), bottom = lg.scrollTop + lg.clientHeight >= lg.scrollHeight - 20;
      lg.textContent = s.log.join('\n'); if (bottom) lg.scrollTop = lg.scrollHeight;
      const wb = $('#waitBox'), sig = JSON.stringify(s.waiting);
      if (sig !== lastWait) {
        lastWait = sig;
        if (!s.waiting) { wb.hidden = true; wb.innerHTML = ''; }
        else {
          wb.hidden = false;
          wb.innerHTML = s.waiting.type === 'submit' ? reviewHtml(s)
            : `<div class="note"><b>${esc(s.waiting.text)}</b><br>Selesaikan di jendela Chromium terpisah (CAPTCHA, verifikasi, atau isian yang diminta), lalu klik Lanjut di sini.
               <div class="bar" style="margin-top:8px"><button class="primary" data-a="continue">Lanjut</button><button data-a="skip">Lewati</button></div></div>`;
        }
      }
      const js = JSON.stringify(s.jobs);
      if (js !== lastJobs) {
        lastJobs = js;
        $('#ea_jobs').innerHTML = s.jobs.length ? s.jobs.map(j => `<div class="job"><input type="checkbox" data-id="${esc(j.id)}" ${picked.has(j.id) ? 'checked' : ''}>
          <span><b>${esc(j.title)}</b><small>${esc(j.company)} &middot; ${esc(j.location)}</small><small>${esc(j.reason || '')}</small>
          <small><span class="tag">${esc(j.applyType || '')}</span> <span class="tag ${j.elig === 'Layak' ? 'ok' : j.elig === 'Dikecualikan' ? 'no' : 'maybe'}">${esc(j.elig || '')}</span> ${esc(j.eligWhy || '')}</small>
          <small><button class="small" data-copy="${esc(j.url)}">Salin tautan</button> ${j.result ? `<span class="res">&middot; ${esc(j.result)}</span>` : ''}</small></span>
          <span class="score ${j.score >= 70 ? 'hi' : ''}">${esc(j.score ?? 0)}%</span></div>`).join('') : '<p class="hint">Belum ada hasil.</p>';
      }
    } catch (e) { $('#ea_status').textContent = 'Server belum jalan. Buka lewat http://localhost:3000/apply'; }
  }
  setInterval(poll, 1500); poll();
})();