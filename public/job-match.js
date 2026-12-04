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
    const button = $('#scoreButton');
    button.disabled = true;
    $('#scoreResult').hidden = true;
    status('#scoreStatus', 'Sedang menilai kecocokan...');
    try {
      const response = await fetch('/api/score', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          jobs: [{ id: 'current', title, company, desc }],
          cvText: cv.text.slice(0, 5000),
          role: $('#role').value.trim().slice(0, 200)
        })
      });
      if (response.status === 401) {
        const returnTo = location.pathname + location.search + location.hash;
        location.assign('/login?returnTo=' + encodeURIComponent(returnTo));
        throw new Error('Sesi berakhir. Mengarahkan ke login.');
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Permintaan gagal (${response.status}).`);
      const scored = result.jobs && result.jobs[0];
      if (!scored || typeof scored.score !== 'number') throw new Error('Hasil skor tidak valid.');
      $('#scoreValue').textContent = scored.score + '%';
      $('#scoreReason').textContent = scored.reason || 'Skor berdasarkan CV dan deskripsi lowongan.';
      $('#scoreResult').hidden = false;
      status('#scoreStatus', 'Selesai. Cocokkan hasil dengan kebutuhanmu sebelum melamar.');
    } catch (error) {
      status('#scoreStatus', error.message || 'Gagal menilai kecocokan.', true);
    } finally {
      button.disabled = false;
    }
  });
})();
