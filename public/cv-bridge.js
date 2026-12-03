// Dimuat di /cv. (1) Menyimpan salinan CV yang sedang dibuka agar bisa dibaca /apply.
// (2) Panel "Script perubahan": tempel JSON dari AI, lalu CV diubah otomatis (tanpa eval, aman).
// Memakai skema v2 dari cv.html: S.sections = [{id, heading, type, visible, items|text}].
(() => {
  /* ---------- 1. Snapshot untuk /apply (tidak berubah) ---------- */
  let t = null;
  const secText = sc => sc.type === 'text' || sc.type === 'list' ? sc.text
    : sc.type === 'skills' ? sc.items.map(x => (x.label ? x.label + ': ' : '') + x.value).join('\n')
    : sc.items.map(e => [e.title, e.sub, e.bullets].filter(Boolean).join(' ')).join('\n');
  const snap = () => {
    try {
      const f = cur(), el = document.getElementById('cv');
      const text = S.sections.filter(sc => sc.visible).map(secText).filter(x => x && x.trim()).join('\n');
      localStorage.setItem('ea-cv-snapshot', JSON.stringify({
        v: 2, html: el.innerHTML, size: S.size, role: f.role || '', fileName: f.name || '', text,
        p: { phone: S.phone, email: S.email, location: S.location, linkedin: S.linkedin, portfolio: S.portfolio }, updated: Date.now()
      }));
    } catch (e) {}
  };
  const later = () => { clearTimeout(t); t = setTimeout(snap, 300); };
  new MutationObserver(later).observe(document.getElementById('cv'), { childList: true, subtree: true, characterData: true });
  snap();

  /* ---------- 2. Script perubahan ---------- */
  const HEAD_KEYS = ['name', 'location', 'phone', 'email', 'linkedin', 'portfolio'];
  const FIELDS = { entries: ['title', 'sub', 'dates', 'link', 'bullets'], skills: ['label', 'value'] };
  const TYPES = ['entries', 'list', 'text', 'skills'];
  const META = ['name', 'role', 'notes'];
  let undoStack = null;

  const str = v => Array.isArray(v) ? v.map(String).join('\n') : String(v ?? '');
  const fail = (i, op, msg) => { throw new Error(`Langkah #${i + 1} (${op.op || '?'}): ${msg}`); };
  const idList = root => root.sections.map(x => `${x.id} (${x.type})`).join(', ');
  const findSec = (root, id, i, op) => {
    const sc = root.sections.find(x => x.id === id);
    if (!sc) fail(i, op, `section "${id}" tidak dikenal. Section yang ada: ${idList(root)}`);
    return sc;
  };
  // Nama section: dari field "section", atau dari awalan "path" (mis. "projects.0.title").
  const secFor = (root, op, i) => {
    const id = op.section || (op.path ? String(op.path).split('.')[0] : '');
    if (!id) fail(i, op, `butuh "section" atau "path". Section yang ada: ${idList(root)}`);
    return findSec(root, id, i, op);
  };
  const mkItem = (type, v) => { const e = {}; FIELDS[type].forEach(f => { e[f] = str(v?.[f]); }); return e; };
  const getArr = (sc, i, op) => {
    if (sc.type === 'text') fail(i, op, `section "${sc.id}" bertipe text, pakai set/append`);
    return sc.type === 'list' ? sc.text.split('\n').filter(x => x.trim()) : sc.items;
  };
  const putArr = (sc, arr) => { if (sc.type === 'list') sc.text = arr.join('\n'); };
  // Posisi sisip "setelah section X" ("start" = paling atas, kosong/"end" = paling bawah).
  const posAfter = (root, after, i, op) => {
    if (after == null || after === 'end') return root.sections.length;
    if (after === 'start') return 0;
    const k = root.sections.findIndex(x => x.id === after);
    if (k < 0) fail(i, op, `"after" = "${after}" tidak dikenal. Section yang ada: ${idList(root)}`);
    return k + 1;
  };

  // Ubah path jadi { parent, key } dan validasi. Legacy "experience.0.bullets" tetap jalan.
  function resolve(root, path, i, op) {
    const a = String(path || '').split('.');
    if (a[0] === 'meta') return null;
    if (a.length === 1 && HEAD_KEYS.includes(a[0])) return { parent: root, key: a[0] };
    if (a.length === 1 && a[0] === 'size') return { parent: root, key: 'size' };
    const sc = findSec(root, a[0], i, op);
    if (a.length === 1) {
      if (sc.type === 'text' || sc.type === 'list') return { parent: sc, key: 'text' };
      fail(i, op, `"${a[0]}" bertipe ${sc.type}, alamat dengan "${a[0]}.N.${FIELDS[sc.type].join('|')}"`);
    }
    if (a.length === 2 && a[1] === 'heading') return { parent: sc, key: 'heading' };
    if (a.length === 2 && a[1] === 'visible') return { parent: sc, key: 'visible', bool: true };
    if (a.length === 3 && FIELDS[sc.type]) {
      const arr = sc.items; let n = +a[1];
      if (!Number.isInteger(n)) fail(i, op, `index "${a[1]}" bukan angka`);
      if (n < 0) n += arr.length;
      if (!arr[n]) fail(i, op, `${a[0]}[${a[1]}] tidak ada (jumlah entri: ${arr.length})`);
      if (!FIELDS[sc.type].includes(a[2])) fail(i, op, `field "${a[2]}" tidak dikenal di ${a[0]}. Field: ${FIELDS[sc.type].join(', ')}`);
      return { parent: arr[n], key: a[2] };
    }
    fail(i, op, `path "${path}" tidak valid`);
  }

  function runOps(data, meta, ops) {
    const log = [];
    ops.forEach((op, i) => {
      const t = op.op;
      if (t === 'set' || t === 'append' || t === 'replace') {
        if (t === 'replace' && !op.path) { // ganti di semua teks
          let n = 0;
          if (!op.find) fail(i, op, 'butuh "find"');
          const swap = s => { n += s.split(op.find).length - 1; return s.split(op.find).join(str(op.with)); };
          HEAD_KEYS.forEach(k => { if (typeof data[k] === 'string') data[k] = swap(data[k]); });
          data.sections.forEach(sc => {
            if (sc.type === 'text' || sc.type === 'list') sc.text = swap(sc.text);
            else sc.items.forEach(e => FIELDS[sc.type].forEach(f => { e[f] = swap(String(e[f] ?? '')); }));
          });
          log.push(`replace "${op.find}" di semua teks (${n}x)`); return;
        }
        const r = resolve(data, op.path, i, op);
        if (!r) { // meta.*
          const k = String(op.path).split('.')[1];
          if (!META.includes(k)) fail(i, op, `meta.${k} tidak dikenal`);
          if (t === 'set') meta[k] = str(op.value);
          else if (t === 'append') meta[k] = (meta[k] ? meta[k] + '\n' : '') + str(op.value);
          else meta[k] = String(meta[k] ?? '').split(op.find).join(str(op.with));
          log.push(`${t} meta.${k}`); return;
        }
        if (r.bool) { // <section>.visible
          if (t !== 'set') fail(i, op, 'visible hanya bisa di-set');
          r.parent.visible = !(op.value === false || /^(false|0|no|tidak)$/i.test(String(op.value)));
          log.push(`set ${op.path}`); return;
        }
        const old = String(r.parent[r.key] ?? '');
        if (t === 'set') r.parent[r.key] = str(op.value);
        else if (t === 'append') r.parent[r.key] = old ? old + '\n' + str(op.value) : str(op.value);
        else {
          if (!op.find) fail(i, op, 'butuh "find"');
          if (!old.includes(op.find)) fail(i, op, `teks "${op.find}" tidak ditemukan di ${op.path}`);
          r.parent[r.key] = old.split(op.find).join(str(op.with));
        }
        log.push(`${t} ${op.path}`);
      } else if (t === 'add') {
        const sc = secFor(data, op, i), arr = getArr(sc, i, op);
        const at = op.index == null ? arr.length : Math.max(0, Math.min(arr.length, op.index < 0 ? arr.length + op.index : op.index));
        arr.splice(at, 0, sc.type === 'list' ? str(op.value) : mkItem(sc.type, op.value));
        putArr(sc, arr); log.push(`add ${sc.id} di posisi ${at}`);
      } else if (t === 'remove') {
        const sc = secFor(data, op, i), arr = getArr(sc, i, op); let n = +op.index; if (n < 0) n += arr.length;
        if (!arr[n]) fail(i, op, `${sc.id}[${op.index}] tidak ada (jumlah: ${arr.length})`);
        arr.splice(n, 1); putArr(sc, arr); log.push(`remove ${sc.id}[${op.index}]`);
      } else if (t === 'move') {
        const sc = secFor(data, op, i), arr = getArr(sc, i, op);
        const from = +op.from, to = +op.to;
        if (!arr[from] || !(to >= 0 && to < arr.length)) fail(i, op, 'from/to di luar jangkauan');
        arr.splice(to, 0, arr.splice(from, 1)[0]); putArr(sc, arr); log.push(`move ${sc.id} ${from} -> ${to}`);
      } else if (t === 'add-section') {
        const type = op.type || 'entries';
        if (!TYPES.includes(type)) fail(i, op, `type "${type}" tidak dikenal. Pilih: ${TYPES.join(', ')}`);
        const heading = String(op.heading || op.id || '').trim();
        if (!heading) fail(i, op, 'butuh "heading" atau "id"');
        const id = op.id != null ? String(op.id) : uniqueSecId(heading, data.sections);
        if (!/^[a-z][a-z0-9-]*$/.test(id)) fail(i, op, `id "${id}" tidak valid: huruf kecil, angka, tanda minus, diawali huruf`);
        if (RESERVED.includes(id) || data.sections.some(x => x.id === id)) fail(i, op, `id "${id}" sudah dipakai atau dicadangkan. Section yang ada: ${idList(data)}`);
        const at = posAfter(data, op.after, i, op);
        const sc = newSection(heading, type, id);
        if (FIELDS[type] && Array.isArray(op.items)) sc.items = op.items.map(v => mkItem(type, v));
        if (!FIELDS[type] && op.text != null) sc.text = str(op.text);
        if (type === 'list' && Array.isArray(op.items)) sc.text = op.items.map(String).join('\n');
        if (op.visible === false) sc.visible = false;
        data.sections.splice(at, 0, sc); log.push(`add-section ${id} (${type}) di posisi ${at}`);
      } else if (t === 'remove-section') {
        const sc = findSec(data, op.id, i, op);
        data.sections.splice(data.sections.indexOf(sc), 1); log.push(`remove-section ${sc.id}`);
      } else if (t === 'move-section') {
        const sc = findSec(data, op.id, i, op);
        if (op.after === sc.id) fail(i, op, '"after" tidak boleh section yang sama');
        data.sections.splice(data.sections.indexOf(sc), 1);
        const at = posAfter(data, op.after, i, op);
        data.sections.splice(at, 0, sc); log.push(`move-section ${sc.id} -> posisi ${at}`);
      } else if (t === 'size') {
        data.size = String(op.value); log.push(`size ${op.value}`);
      } else fail(i, op, 'op tidak dikenal (pakai: set, append, replace, add, remove, move, add-section, remove-section, move-section, size)');
    });
    return log;
  }

  function parse(raw) {
    const clean = String(raw).replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
    let j;
    try { j = JSON.parse(clean); } catch (e) { throw new Error('JSON tidak valid: ' + e.message); }
    if (Array.isArray(j)) j = { ops: j };
    if (!j || !Array.isArray(j.ops) || !j.ops.length) throw new Error('Script harus punya array "ops" yang tidak kosong.');
    return j;
  }

  // dryRun = true: hanya validasi & kembalikan log
  function applyScript(raw, { dryRun = false } = {}) {
    const j = parse(raw);
    const f = cur();
    const data = clone(f.data), meta = { name: f.name, role: f.role, notes: f.notes };
    if (j.name) meta.name = String(j.name);
    if (j.role) meta.role = String(j.role);
    const log = runOps(data, meta, j.ops);
    if (dryRun) return log;
    if (j.target === 'new') { // simpan sebagai file baru, file lama tetap utuh
      const nf = mk(meta.name || f.name + ' (varian)', data, meta.role);
      nf.notes = meta.notes || '';
      DB.files.push(nf); DB.active = nf.id; undoStack = { deleteId: nf.id, back: f.id };
    } else {
      undoStack = { id: f.id, data: clone(f.data), meta: { name: f.name, role: f.role, notes: f.notes } };
      f.data = data; f.name = meta.name; f.role = meta.role; f.notes = meta.notes;
    }
    save(); buildAll();
    return log;
  }

  function undo() {
    if (!undoStack) return false;
    if (undoStack.deleteId) { DB.files = DB.files.filter(x => x.id !== undoStack.deleteId); DB.active = undoStack.back; }
    else { const f = DB.files.find(x => x.id === undoStack.id); if (f) { f.data = undoStack.data; Object.assign(f, undoStack.meta); DB.active = f.id; } }
    undoStack = null; save(); buildAll(); return true;
  }

  window.cvApply = applyScript; // bisa dipanggil dari console: cvApply('{"ops":[...]}')
  window.cvUndo = undo;

  /* ---------- UI ---------- */
  const buildPrompt = () => `Kamu editor CV. Ubah CV saya agar cocok dengan lowongan di bawah. Jangan mengarang pengalaman, angka, atau skill yang tidak ada di CV. Balas HANYA dengan satu blok JSON (tanpa penjelasan).

Format: {"target":"new","name":"CV <Role> - <Perusahaan>","role":"<Role>","ops":[...]}
Op isi: {"op":"set","path":"summary","value":"..."} | {"op":"append","path":"experience.0.bullets","value":"..."} | {"op":"replace","path":"skills.2.value","find":"...","with":"..."} | {"op":"add","section":"projects","index":0,"value":{"title":"","sub":"","dates":"","link":"","bullets":["..."]}} | {"op":"remove","section":"experience","index":3} | {"op":"move","section":"experience","from":2,"to":0}
Op section: {"op":"add-section","id":"projects","heading":"Projects","type":"entries","after":"experience"} | {"op":"remove-section","id":"projects"} | {"op":"move-section","id":"projects","after":"education"} | {"op":"set","path":"projects.visible","value":false}
Type section: entries (title|sub|dates|link|bullets), list (satu poin per baris, path "<id>"), text (path "<id>"), skills (label|value).
Path: <id>.N.<field>, <id> (text/list), <id>.heading, meta.notes. Section yang ada sekarang: ${S.sections.map(x => x.id + ' (' + x.type + ')').join(', ')}.
target "new" = simpan sebagai file baru, "active" = ubah file yang dibuka.

LOWONGAN:
<tempel JD>

CV SAYA (JSON):
<tempel hasil Backup JSON atau isi CV>`;

  const mount = () => {
    const anchor = document.getElementById('filesCard');
    if (!anchor || document.getElementById('scriptCard')) return;
    const c = document.createElement('section');
    c.className = 'card'; c.id = 'scriptCard';
    c.innerHTML = `<h2>Script perubahan</h2>
      <p class="hint">Tempel JSON dari AI untuk mengubah CV otomatis. Dicek dulu sebelum diterapkan, dan bisa di-undo.</p>
      <textarea id="scriptIn" rows="7" spellcheck="false" placeholder='{"target":"new","role":"Data Engineer","ops":[{"op":"set","path":"summary","value":"..."}]}'></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button class="small primary" id="scriptRun">Terapkan</button>
        <button class="small" id="scriptCheck">Cek saja</button>
        <button class="small" id="scriptUndo">Undo</button>
        <button class="small" id="scriptPrompt">Salin prompt template</button>
      </div>
      <p class="hint" id="scriptMsg" style="margin:10px 0 0" role="status"></p>`;
    anchor.after(c);
    const msg = (m, bad) => { const e = c.querySelector('#scriptMsg'); e.textContent = m; e.style.color = bad ? 'var(--danger)' : ''; };
    const go = dry => {
      try {
        const log = applyScript(c.querySelector('#scriptIn').value, { dryRun: dry });
        msg((dry ? 'Valid, belum diterapkan: ' : 'Diterapkan: ') + log.length + ' perubahan. ' + log.join('; '));
      } catch (e) { msg(e.message, true); }
    };
    c.querySelector('#scriptRun').onclick = () => go(false);
    c.querySelector('#scriptCheck').onclick = () => go(true);
    c.querySelector('#scriptUndo').onclick = () => msg(undo() ? 'Perubahan terakhir dibatalkan.' : 'Tidak ada yang bisa di-undo.', !undoStack && false);
    c.querySelector('#scriptPrompt').onclick = async () => {
      try { await navigator.clipboard.writeText(buildPrompt()); msg('Prompt template disalin.'); }
      catch (e) { c.querySelector('#scriptIn').value = buildPrompt(); msg('Clipboard diblokir, prompt ditaruh di kotak teks. Salin dari sana.'); }
    };
  };
  mount();
})();