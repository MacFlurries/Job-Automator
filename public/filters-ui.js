// Panel filter pencarian LinkedIn untuk /apply.
// Pasang: <div id="filters"></div> + <script src="filters-ui.js"></script> di apply.html.
// Ambil nilainya dengan window.EAFilters.get() lalu kirim ke /api/search sebagai "filters".
(function () {
  const KEY = 'ea-filters';
  const DEF = {
    posted: 'month', levels: [1, 2, 3], workTypes: [2], jobTypes: [], easyOnly: true,
    salary: '', sortBy: '', distance: '', useDefaultLocs: true, locations: [],
    titleExclude: '', companyExclude: '', descInclude: '', descExclude: '',
    hideExcluded: false, onlyEligible: false,
  };
  const PRESETS = {
    'Default (remote, entry)': DEF,
    'Ketat': { ...DEF, levels: [2, 3], posted: 'week', hideExcluded: true, titleExclude: 'senior, lead, manager, director, head, principal, staff' },
    'Longgar': { ...DEF, levels: [1, 2, 3, 4], workTypes: [1, 2, 3], easyOnly: false, posted: 'month' },
  };
  const LEVELS = [[1, 'Internship'], [2, 'Entry level'], [3, 'Associate'], [4, 'Mid-Senior'], [5, 'Director'], [6, 'Executive']];
  const WT = [[1, 'On-site'], [2, 'Remote'], [3, 'Hybrid']];
  const JT = [['F', 'Full-time'], ['P', 'Part-time'], ['C', 'Kontrak'], ['T', 'Sementara'], ['I', 'Magang'], ['V', 'Sukarela'], ['O', 'Lainnya']];
  const POSTED = [['hour', '1 jam terakhir'], ['day', '24 jam terakhir'], ['week', '7 hari terakhir'], ['month', '30 hari terakhir'], ['any', 'Kapan saja']];
  const SAL = [['', 'Semua'], [1, '$40rb+'], [2, '$60rb+'], [3, '$80rb+'], [4, '$100rb+'], [5, '$120rb+'], [6, '$140rb+'], [7, '$160rb+'], [8, '$180rb+'], [9, '$200rb+']];
  const SORT = [['', 'Default LinkedIn'], ['DD', 'Terbaru'], ['R', 'Paling relevan']];
  const DIST = [['', 'Default'], [5, '5 mil'], [10, '10 mil'], [25, '25 mil'], [50, '50 mil'], [100, '100 mil']];

  const CSS = `
  .eaf{border:1px solid rgba(128,128,128,.35);border-radius:10px;padding:10px 14px;margin:12px 0}
  .eaf summary{cursor:pointer;font-weight:600}
  .eaf fieldset{border:0;margin:12px 0 0;padding:0}
  .eaf legend{font-size:13px;opacity:.75;margin-bottom:4px;padding:0}
  .eaf .chips{display:flex;flex-wrap:wrap;gap:6px}
  .eaf .chip{display:inline-flex;align-items:center;gap:5px;border:1px solid rgba(128,128,128,.4);border-radius:999px;padding:3px 10px;font-size:13px;cursor:pointer}
  .eaf .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}
  .eaf select,.eaf input[type=text],.eaf textarea{width:100%;box-sizing:border-box;padding:6px 8px;font:inherit;font-size:13px}
  .eaf textarea{min-height:58px;resize:vertical}
  .eaf .hint{font-size:12px;opacity:.65;margin-top:3px}
  .eaf .bar{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}
  .eaf .bar button{padding:4px 10px;font-size:13px;cursor:pointer}`;

  const chk = (k, list) => list.map(([v, l]) =>
    `<label class="chip"><input type="checkbox" data-k="${k}" data-multi value="${v}"> ${l}</label>`).join('');
  const sel = (k, list) => `<select data-k="${k}">${list.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;

  const HTML = `
  <details class="eaf" open>
    <summary>Filter pencarian</summary>
    <div class="bar" data-presets></div>
    <fieldset><legend>Level pengalaman</legend><div class="chips">${chk('levels', LEVELS)}</div></fieldset>
    <fieldset><legend>Tempat kerja</legend><div class="chips">${chk('workTypes', WT)}</div></fieldset>
    <fieldset><legend>Jenis pekerjaan (kosong = semua)</legend><div class="chips">${chk('jobTypes', JT)}</div></fieldset>
    <fieldset class="grid">
      <div><legend>Diposting</legend>${sel('posted', POSTED)}</div>
      <div><legend>Gaji minimum (USD/tahun)</legend>${sel('salary', SAL)}</div>
      <div><legend>Urutkan</legend>${sel('sortBy', SORT)}</div>
      <div><legend>Radius lokasi</legend>${sel('distance', DIST)}</div>
    </fieldset>
    <fieldset><legend>Tipe lamaran</legend>
      <label class="chip"><input type="checkbox" data-k="easyOnly"> Hanya Easy Apply</label>
    </fieldset>
    <fieldset><legend>Lokasi (satu per baris)</legend>
      <textarea data-k="locations" placeholder="Jakarta&#10;Singapore"></textarea>
      <label class="chip" style="margin-top:6px"><input type="checkbox" data-k="useDefaultLocs"> Tambahkan lokasi bawaan (Worldwide, Asia Pacific, Singapore, Australia, Indonesia, tanpa lokasi)</label>
    </fieldset>
    <fieldset class="grid">
      <div><legend>Buang jika judul memuat</legend><input type="text" data-k="titleExclude" placeholder="senior, lead, manager">
        <div class="hint">Pisahkan dengan koma.</div></div>
      <div><legend>Buang perusahaan</legend><input type="text" data-k="companyExclude" placeholder="nama perusahaan">
        <div class="hint">Cocok sebagian, tidak peka huruf besar.</div></div>
      <div><legend>Deskripsi harus memuat salah satu</legend><input type="text" data-k="descInclude" placeholder="sql, python">
        <div class="hint">Kosong = tidak dipakai.</div></div>
      <div><legend>Buang jika deskripsi memuat</legend><input type="text" data-k="descExclude" placeholder="10+ years, security clearance"></div>
    </fieldset>
    <fieldset><legend>Kelayakan negara (hasil dari deteksi teks)</legend>
      <div class="chips">
        <label class="chip"><input type="checkbox" data-k="hideExcluded"> Sembunyikan yang "Dikecualikan"</label>
        <label class="chip"><input type="checkbox" data-k="onlyEligible"> Hanya yang "Layak"</label>
      </div>
    </fieldset>
  </details>`;

  let root;
  const $all = (s) => root.querySelectorAll(s);

  function read() {
    const F = { levels: [], workTypes: [], jobTypes: [] };
    $all('[data-k]').forEach((el) => {
      const k = el.dataset.k;
      if (el.type === 'checkbox' && 'multi' in el.dataset) { if (el.checked) F[k].push(el.value); }
      else if (el.type === 'checkbox') F[k] = el.checked;
      else F[k] = el.value;
    });
    F.levels = F.levels.map(Number);
    F.workTypes = F.workTypes.map(Number);
    F.locations = String(F.locations || '').split('\n').map((s) => s.trim()).filter(Boolean);
    return F;
  }

  function write(F) {
    F = { ...DEF, ...F };
    $all('[data-k]').forEach((el) => {
      const k = el.dataset.k, v = F[k];
      if (el.type === 'checkbox' && 'multi' in el.dataset) el.checked = (v || []).map(String).includes(el.value);
      else if (el.type === 'checkbox') el.checked = !!v;
      else if (k === 'locations') el.value = (v || []).join('\n');
      else el.value = v == null ? '' : v;
    });
  }

  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(read())); } catch (_) {} };

  function mount() {
    root = document.getElementById('filters') || document.getElementById('filters-box');
    if (!root) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root.innerHTML = HTML;
    const bar = root.querySelector('[data-presets]');
    Object.entries(PRESETS).forEach(([name, val]) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
      b.onclick = () => { write(val); save(); };
      bar.appendChild(b);
    });
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
    write(saved || DEF);
    root.addEventListener('change', save);
    root.addEventListener('input', save);
  }

  window.EAFilters = { get: () => (root ? read() : { ...DEF }), set: (F) => { write(F); save(); }, reset: () => { write(DEF); save(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();