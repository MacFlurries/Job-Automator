(() => {
  const $ = selector => document.querySelector(selector);
  const PROFILE_KEY = 'ea-profile-v1';
  const fields = [
    ['name', 'Nama lengkap'], ['email', 'Email'], ['phone', 'Telepon'], ['city', 'Kota'],
    ['linkedin', 'URL LinkedIn'], ['portfolio', 'Portofolio / GitHub'],
    ['years', 'Tahun pengalaman'], ['salary', 'Ekspektasi gaji'],
    ['notice', 'Kapan bisa mulai'], ['authorized', 'Izin bekerja'], ['sponsor', 'Butuh sponsor visa?'],
    ['english', 'Level bahasa Inggris']
  ];
  const status = (selector, message, error = false) => {
    const node = $(selector);
    node.textContent = message;
    node.classList.toggle('err', error);
  };
  const requestApi = async (path, body) => {
    const response = await fetch('/api/' + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(body)
    });
    if (response.status === 401) {
      const returnTo = location.pathname + location.search + location.hash;
      location.assign('/login?returnTo=' + encodeURIComponent(returnTo));
      throw new Error('Sesi berakhir. Mengarahkan ke login.');
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Permintaan gagal (${response.status}).`);
    return result;
  };
  const readSnapshot = () => {
    try {
      const value = JSON.parse(localStorage.getItem('ea-cv-snapshot') || 'null');
      return value && typeof value === 'object' && typeof value.text === 'string' ? value : null;
    } catch (error) {
      return null;
    }
  };
  const cv = readSnapshot();
  const defaults = cv && cv.p ? {
    name: cv.p.name || '', email: cv.p.email || '', phone: cv.p.phone || '',
    city: cv.p.location || '', linkedin: cv.p.linkedin || '', portfolio: cv.p.portfolio || ''
  } : {};
  let profile = {};
  try {
    const stored = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) profile = stored;
  } catch (error) {
    status('#profileStatus', 'Data profil tersimpan tidak bisa dibaca; periksa penyimpanan browser.', true);
  }
  profile = { ...defaults, ...profile };
  $('#role').value = cv && typeof cv.role === 'string' ? cv.role.slice(0, 200) : '';

  const PREFERENCE_KEY = 'job-match-preferences-v1';
  const preferenceChoices = {
    location: ['any', 'indonesia', 'singapore', 'australia', 'asia-pacific', 'remote-worldwide', 'other'],
    workArrangement: ['any', 'remote', 'hybrid', 'onsite'],
    seniority: ['any', 'internship', 'entry', 'associate', 'mid', 'senior', 'lead', 'manager', 'director', 'executive'],
    employmentType: ['any', 'full-time', 'part-time', 'contract', 'temporary', 'internship']
  };
  const preferenceDefaults = {
    location: 'any', customLocation: '', workArrangement: 'any',
    seniority: 'any', employmentType: 'any'
  };
  let preferences = { ...preferenceDefaults };
  try {
    const stored = JSON.parse(localStorage.getItem(PREFERENCE_KEY) || 'null');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      Object.entries(preferenceChoices).forEach(([key, choices]) => {
        if (choices.includes(stored[key])) preferences[key] = stored[key];
      });
      if (typeof stored.customLocation === 'string') preferences.customLocation = stored.customLocation.slice(0, 100);
    }
  } catch (error) {
    status('#preferencesStatus', 'Preferensi tersimpan tidak bisa dibaca; gunakan pilihan saat ini.', true);
  }
  const preferenceInputs = [...document.querySelectorAll('[data-preference]')];
  preferenceInputs.forEach(input => { input.value = preferences[input.dataset.preference] || ''; });
  const syncCustomLocation = () => {
    const visible = $('#preferenceLocation').value === 'other';
    $('#customLocationField').hidden = !visible;
    $('#preferenceCustomLocation').required = visible;
  };
  syncCustomLocation();
  const savePreferences = () => {
    preferences = Object.fromEntries(preferenceInputs.map(input => [input.dataset.preference, input.value]));
    try {
      localStorage.setItem(PREFERENCE_KEY, JSON.stringify(preferences));
      status('#preferencesStatus', 'Preferensi tersimpan di browser ini.');
    } catch (error) {
      status('#preferencesStatus', 'Gagal menyimpan preferensi. Penyimpanan browser mungkin penuh atau diblokir.', true);
    }
  };
  $('#preferenceForm').addEventListener('input', event => {
    if (event.target.dataset.preference === 'location') syncCustomLocation();
    savePreferences();
  });
  $('#preferenceForm').addEventListener('change', event => {
    if (event.target.dataset.preference === 'location') syncCustomLocation();
    savePreferences();
  });

  let searchPage = 1;
  const renderSearchResults = jobs => {
    const list = $('#searchResults');
    list.replaceChildren();
    if (!jobs.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'Belum ada hasil. Ubah role atau preferensi lalu coba lagi.';
      list.append(empty);
      return;
    }
    jobs.forEach(job => {
      const card = document.createElement('article');
      card.className = 'job-result';
      const header = document.createElement('div');
      header.className = 'job-result-head';
      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = job.title;
      const meta = document.createElement('p');
      meta.className = 'job-result-meta';
      meta.textContent = [job.company, job.location, job.type, job.salary, job.posted].filter(Boolean).join(' · ');
      const source = document.createElement('p');
      source.className = 'job-result-source';
      source.textContent = 'Sumber: ' + (job.source || 'Jooble');
      titleWrap.append(title, meta, source);
      header.append(titleWrap);
      if (typeof job.score === 'number') {
        const score = document.createElement('span');
        score.className = 'job-result-score';
        score.textContent = job.score + '% cocok';
        header.append(score);
      }
      const description = document.createElement('p');
      description.className = 'job-result-description';
      description.textContent = job.desc || 'Deskripsi lowongan tidak tersedia dari sumber.';
      const applyLink = document.createElement('a');
      applyLink.className = 'button-link';
      applyLink.href = job.url;
      applyLink.target = '_blank';
      applyLink.rel = 'noopener noreferrer';
      applyLink.textContent = 'Buka lowongan / halaman lamaran';
      card.append(header, description, applyLink);
      if (job.reason) {
        const reason = document.createElement('p');
        reason.className = 'job-result-reason';
        reason.textContent = job.reason;
        card.append(reason);
      }
      list.append(card);
    });
  };
  const scoreMethod = mode => mode === 'ai' ? 'skor AI'
    : mode === 'mixed' ? 'skor gabungan AI dan lokal'
      : 'skor estimasi kata kunci lokal';
  const runJobSearch = async page => {
    const role = $('#role').value.trim();
    if (!role) {
      status('#searchStatus', 'Isi role atau kata kunci pekerjaan dulu.', true);
      return;
    }
    const button = $('#searchJobs');
    button.disabled = true;
    $('#previousJobs').disabled = true;
    $('#nextJobs').disabled = true;
    status('#searchStatus', 'Mencari lowongan dan menilai kecocokan...');
    $('#searchResults').replaceChildren();
    try {
      const found = await requestApi('jobs/search', { role, preferences, page });
      if (!Array.isArray(found.jobs)) throw new Error('Format hasil pencarian tidak valid.');
      let jobs = found.jobs;
      let matchInfo = '';
      if (cv && cv.text.trim() && jobs.length) {
        const scored = await requestApi('score', {
          jobs: jobs.map(({ id, title, company, desc }) => ({ id, title, company, desc })),
          cvText: cv.text.slice(0, 5000),
          role: role.slice(0, 200),
          preferences
        });
        if (!Array.isArray(scored.jobs)) throw new Error('Format hasil skor tidak valid.');
        const scores = new Map(scored.jobs.map(job => [job.id, job]));
        jobs = jobs.map(job => ({ ...job, ...(scores.get(job.id) || {}) }));
        matchInfo = ` ${scoreMethod(scored.mode)}.`;
      } else {
        matchInfo = ' CV belum tersedia; hasil belum diberi skor.';
      }
      searchPage = page;
      renderSearchResults(jobs);
      const total = Number(found.totalCount) || jobs.length;
      status('#searchStatus', jobs.length
        ? `Ditemukan ${total} lowongan. Menampilkan halaman ${searchPage}.${matchInfo}`
        : 'Tidak ada lowongan ditemukan untuk role dan preferensi ini.');
      $('#previousJobs').disabled = searchPage <= 1;
      $('#nextJobs').disabled = jobs.length < 10 || searchPage * 10 >= total;
    } catch (error) {
      renderSearchResults([]);
      status('#searchStatus', error.message || 'Pencarian lowongan gagal.', true);
    } finally {
      button.disabled = false;
    }
  };
  $('#searchJobs').addEventListener('click', () => runJobSearch(1));
  $('#previousJobs').addEventListener('click', () => runJobSearch(searchPage - 1));
  $('#nextJobs').addEventListener('click', () => runJobSearch(searchPage + 1));

  const profileFields = $('#profileFields');
  fields.forEach(([key, label]) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'profile-item';
    const caption = document.createElement('label');
    caption.htmlFor = 'profile-' + key;
    caption.textContent = label;
    const row = document.createElement('div');
    row.className = 'copy-row';
    const input = document.createElement('input');
    input.id = 'profile-' + key;
    input.dataset.profileKey = key;
    input.autocomplete = 'off';
    input.value = typeof profile[key] === 'string' ? profile[key] : '';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.dataset.copyKey = key;
    copy.textContent = 'Salin';
    copy.setAttribute('aria-label', 'Salin ' + label);
    row.append(input, copy);
    wrapper.append(caption, row);
    profileFields.append(wrapper);
  });
  $('#qa').value = typeof profile.qa === 'string' ? profile.qa : '';

  const saveProfile = () => {
    profile = Object.fromEntries(fields.map(([key]) => [key, $('#profile-' + key).value.trim()]));
    profile.qa = $('#qa').value;
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      status('#profileStatus', 'Data tersimpan di browser ini.');
      return true;
    } catch (error) {
      status('#profileStatus', 'Gagal menyimpan data profil. Penyimpanan browser mungkin penuh atau diblokir.', true);
      return false;
    }
  };
  $('#saveProfile').addEventListener('click', saveProfile);
  profileFields.addEventListener('input', event => {
    if (event.target.matches('[data-profile-key]')) saveProfile();
  });
  $('#qa').addEventListener('input', saveProfile);

  const copy = async value => {
    if (!value) throw new Error('Nilai masih kosong; isi dan simpan dulu.');
    await navigator.clipboard.writeText(value);
  };
  const choiceLabels = {
    location: { any: 'Bebas lokasi', indonesia: 'Indonesia', singapore: 'Singapura', australia: 'Australia', 'asia-pacific': 'Asia Pasifik', 'remote-worldwide': 'Remote / seluruh dunia', other: preferences.customLocation || 'Lokasi lain (belum diisi)' },
    workArrangement: { any: 'Bebas', remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' },
    seniority: { any: 'Bebas level', internship: 'Magang', entry: 'Entry level', associate: 'Associate', mid: 'Mid-level', senior: 'Senior', lead: 'Lead', manager: 'Manager', director: 'Director', executive: 'Executive' },
    employmentType: { any: 'Bebas', 'full-time': 'Full-time', 'part-time': 'Part-time', contract: 'Kontrak', temporary: 'Sementara', internship: 'Magang' }
  };
  const preferenceSummary = () => Object.entries(choiceLabels)
    .map(([key, labels]) => `${key}: ${labels[preferences[key]] || labels.any}`)
    .join('\n');
  const buildManualPrompt = (title, company, desc) => `Bantu saya menilai kecocokan lowongan ini dengan CV secara jujur.
Jangan mengarang pengalaman atau kualifikasi. Pisahkan bukti yang benar-benar tertulis di CV dari kualifikasi yang belum terbukti. Nilai preferensi sebagai kecocokan tambahan, bukan sebagai bukti kemampuan.

Role target: ${$('#role').value.trim() || '(belum ditentukan)'}
Preferensi pekerjaan:
${preferenceSummary()}

Lowongan:
Judul: ${title}
Perusahaan: ${company}
Deskripsi:
${desc}

CV kandidat:
${cv ? cv.text.slice(0, 5000) : ''}

Berikan:
1. Skor kecocokan 0-100 dan alasan singkat.
2. Pengalaman/keterampilan yang cocok dengan kutipan atau bukti spesifik dari CV.
3. Persyaratan yang belum terbukti atau tidak ditemukan di CV.
4. Kecocokan lokasi, pengaturan kerja, level, dan jenis pekerjaan; tulis "tidak disebutkan" jika informasinya tidak ada.
5. Pertanyaan yang perlu dikonfirmasi kandidat sebelum melamar.`;
  $('#copyMatchPrompt').addEventListener('click', async () => {
    const title = $('#title').value.trim();
    const company = $('#company').value.trim();
    const desc = $('#description').value.trim();
    if (!cv || !cv.text.trim()) {
      status('#scoreStatus', 'Snapshot CV belum tersedia.', true);
      return;
    }
    if (!title || !company || !desc) {
      status('#scoreStatus', 'Isi judul, perusahaan, dan deskripsi lowongan sebelum membuat prompt.', true);
      return;
    }
    if (preferences.location === 'other' && !preferences.customLocation.trim()) {
      status('#scoreStatus', 'Isi lokasi lain pada preferensi pekerjaan.', true);
      return;
    }
    try {
      await copy(buildManualPrompt(title, company, desc));
      status('#scoreStatus', 'Prompt beserta CV dan preferensi disalin. Tinjau sebelum ditempel ke AI pilihanmu.');
    } catch (error) {
      status('#scoreStatus', 'Clipboard tidak tersedia. Salin prompt secara manual dari browser atau coba lagi.', true);
    }
  });
  profileFields.addEventListener('click', async event => {
    const button = event.target.closest('[data-copy-key]');
    if (!button) return;
    const input = $('#profile-' + button.dataset.copyKey);
    try {
      await copy(input.value.trim());
      status('#profileStatus', 'Nilai disalin. Tempel secara manual di LinkedIn.');
    } catch (error) {
      status('#profileStatus', error.message === 'Nilai masih kosong; isi dan simpan dulu.'
        ? error.message
        : 'Clipboard tidak tersedia. Pilih nilai pada kolom lalu salin manual.', true);
      input.focus();
      input.select();
    }
  });
  $('#copyProfile').addEventListener('click', async () => {
    const lines = fields.map(([key, label]) => [label, $('#profile-' + key).value.trim()])
      .filter(([, value]) => value)
      .map(([label, value]) => `${label}: ${value}`);
    const qa = $('#qa').value.trim();
    if (qa) lines.push('Jawaban khusus / catatan:\n' + qa);
    try {
      await copy(lines.join('\n'));
      status('#profileStatus', 'Ringkasan disalin. Periksa dan tempel manual sesuai pertanyaan LinkedIn.');
    } catch (error) {
      status('#profileStatus', error.message === 'Nilai masih kosong; isi dan simpan dulu.'
        ? error.message
        : 'Clipboard tidak tersedia. Salin nilai satu per satu.', true);
    }
  });

  if (!cv || !cv.text.trim()) {
    status('#cvStatus', 'Snapshot CV belum tersedia. Buka CV Builder, pastikan CV sudah terisi, lalu kembali ke halaman ini.', true);
    $('#scoreButton').disabled = true;
    $('#copyMatchPrompt').disabled = true;
  } else {
    status('#cvStatus', `CV aktif: ${cv.fileName || 'CV'}${cv.role ? ' — ' + cv.role : ''}`);
  }

  $('#scoreForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!cv || !cv.text.trim()) {
      status('#scoreStatus', 'Snapshot CV belum tersedia.', true);
      return;
    }
    const title = $('#title').value.trim();
    const company = $('#company').value.trim();
    const desc = $('#description').value.trim();
    if (!title || !company || !desc) {
      status('#scoreStatus', 'Isi judul, perusahaan, dan deskripsi lowongan.', true);
      return;
    }
    if (preferences.location === 'other' && !preferences.customLocation.trim()) {
      status('#scoreStatus', 'Isi lokasi lain pada preferensi pekerjaan.', true);
      return;
    }
    const button = $('#scoreButton');
    button.disabled = true;
    $('#scoreResult').hidden = true;
    status('#scoreStatus', 'Sedang menilai kecocokan...');
    try {
      const result = await requestApi('score', {
        jobs: [{ id: 'current', title, company, desc }],
        cvText: cv.text.slice(0, 5000),
        role: $('#role').value.trim().slice(0, 200),
        preferences
      });
      const scored = result.jobs && result.jobs[0];
      if (!scored || typeof scored.score !== 'number') throw new Error('Hasil skor tidak valid.');
      $('#scoreValue').textContent = scored.score + '%';
      $('#scoreReason').textContent = scored.reason || 'Skor berdasarkan CV dan deskripsi lowongan.';
      $('#scoreResult').hidden = false;
      const method = result.mode === 'ai' ? 'dinilai AI'
        : result.mode === 'mixed' ? 'gabungan AI dan kata kunci lokal'
          : 'estimasi kata kunci lokal; gunakan prompt manual untuk analisis AI';
      status('#scoreStatus', `Selesai: ${method}. Cocokkan hasil dengan kebutuhanmu sebelum melamar.`);
    } catch (error) {
      status('#scoreStatus', error.message || 'Gagal menilai kecocokan.', true);
    } finally {
      button.disabled = false;
    }
  });
})();
