// Semua kerja Playwright ada di sini.
// Catatan: LinkedIn sering mengubah tampilan. Kalau ada selector yang gagal, edit bagian SEL di bawah.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const { state, log, waitUser } = require("./state");
const { SECURITY_CHALLENGE, isSecurityChallenge } = require("./linkedin-guard");

const PROFILE_DIR = path.join(__dirname, "../../data/browser-profile");
const DONE_FILE = path.join(__dirname, "../../data/applied.json");
const TMP_DIR = path.join(__dirname, "../../data/tmp");
const SEL = {
  card: 'div[role="button"][componentkey^="job-card-component-ref-"]',
  title: 'a[href*="/jobs/view/"]',
  company: ".job-details-jobs-unified-top-card__company-name",
  place: ".job-details-jobs-unified-top-card__primary-description-container",
  desc: '[componentkey^="JobDetails_AboutTheJob_"]',
  applyBtn: "button.jobs-apply-button, a.jobs-apply-button",
  fields: ".jobs-easy-apply-form-section__grouping, .fb-dash-form-element",
  // kartu resume di modal Easy Apply (dua selector sebagai cadangan)
  resumeCard:
    '.jobs-document-upload-redesign-card__container, [class*="document-upload"]',
};

let ctx = null;
const sleep = (a = 1500, b = 3500) =>
  new Promise((r) => setTimeout(r, a + Math.random() * (b - a)));
const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const loadDone = () => {
  try {
    return JSON.parse(fs.readFileSync(DONE_FILE, "utf8"));
  } catch {
    return {};
  }
};
const saveDone = (d) => fs.writeFileSync(DONE_FILE, JSON.stringify(d, null, 2));

async function getPage() {
  if (!ctx) {
    ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
      headless: false,
      viewport: { width: 1280, height: 850 },
    });
    ctx.on("close", () => {
      ctx = null;
    });
  }
  return ctx.pages()[0] || ctx.newPage();
}

// Berhenti dan tunggu kamu. Kalau kamu tekan Stop, proses berhenti.
async function human(info) {
  log("MENUNGGU KAMU: " + info.text);
  const a = await waitUser(info);
  if (a === "stop") throw new Error("Dihentikan");
  return a;
}
async function guard(p) {
  const challenge = p.getByText(SECURITY_CHALLENGE).first();
  const challengeVisible = await challenge.isVisible().catch(() => false);
  const challengeText = challengeVisible ? await challenge.textContent().catch(() => "") : "";
  if (isSecurityChallenge(p.url(), challengeText || "")) {
    state.stop = true;
    const message = "Proses dihentikan: LinkedIn menampilkan verifikasi keamanan/anti-bot. Ikuti instruksi situs secara manual; otomasi tidak dilanjutkan.";
    log(message);
    const error = new Error(message);
    error.code = "LINKEDIN_SECURITY_CHALLENGE";
    throw error;
  }
  if (/authwall|login/.test(p.url()))
    await human({
      type: "manual",
      text: "LinkedIn meminta login. Login sendiri di jendela browser, lalu klik Lanjut.",
    });
}

async function openLogin() {
  const p = await getPage();
  await p.goto("https://www.linkedin.com/login");
  log(
    "Browser terbuka. Login sendiri di jendela itu. Sesi login tersimpan di folder data/.",
  );
}

// ---- Pencarian berlapis: judul x lokasi, selalu remote + level entry/internship/associate.
// Easy Apply BUKAN syarat: tiap hasil diberi label "Easy Apply" atau "Situs perusahaan".
const LOCS = [
  "Worldwide",
  "Asia Pacific",
  "Singapore",
  "Australia",
  "Indonesia",
  "",
];
const TPR = { day: "r86400", week: "r604800", month: "r2592000" };
const POS = [
  [/worldwide|world-wide/i, "worldwide"],
  [/anywhere/i, "anywhere"],
  [/\bAPAC\b/i, "APAC"],
  [/\bAsia\b/i, "Asia"],
  [/contractor/i, "contractor"],
  [/\bB2B\b/i, "B2B"],
  [/\bEOR\b|employer of record/i, "EOR"],
  [/\bDeel\b/i, "Deel"],
  [/remote\.com/i, "Remote.com"],
  [/\bOyster\b/i, "Oyster"],
  [/\basync/i, "async"],
  [/remote[- ]first/i, "remote-first"],
  [/global team/i, "global team"],
];
const NEG = [
  [/\b(US|U\.S\.|USA|United States)[- ]only\b/i, "US only"],
  [/must reside in/i, "must reside in"],
  [/\bcitizens?\s+only\b|\bcitizenship required/i, "citizens only"],
  [/security clearance/i, "security clearance"],
  [
    /work authori[sz]ation (is )?required|must be (legally )?authori[sz]ed to work|authori[sz]ed to work in the (US|U\.S\.|United States)/i,
    "work authorization required",
  ],
  [/\bW-?2\b/i, "W2"],
  [/\bon-?site\b/i, "on-site"],
  [/\bhybrid\b/i, "hybrid"],
];
function eligibility(text) {
  const pos = POS.filter(([re]) => re.test(text)).map((x) => x[1]);
  const neg = NEG.filter(([re]) => re.test(text)).map((x) => x[1]);
  if (neg.length && !pos.length)
    return {
      elig: "Dikecualikan",
      eligWhy: "Ada batasan: " + neg.slice(0, 3).join(", "),
    };
  if (neg.length)
    return {
      elig: "Belum jelas",
      eligWhy:
        "Campuran. Positif: " +
        pos.slice(0, 3).join(", ") +
        ". Batasan: " +
        neg.slice(0, 3).join(", "),
    };
  if (pos.length)
    return {
      elig: "Layak",
      eligWhy: "Menyebut: " + pos.slice(0, 4).join(", "),
    };
  return { elig: "Belum jelas", eligWhy: "Tidak menyebut batasan negara" };
}
const words = (s) =>
  String(s)
    .toLowerCase()
    .match(/[a-z0-9+#]{2,}/g) || [];
// Judul cocok sebagian: seluruh frasa ada di judul, atau minimal 60% kata query ada di judul.
function titleMatches(title, queries) {
  const t = String(title).toLowerCase(),
    tw = new Set(words(title));
  return queries.some((q) => {
    const ql = String(q).toLowerCase().trim(),
      qw = words(q);
    if (!ql || !qw.length) return false;
    return (
      t.includes(ql) ||
      qw.filter((w) => tw.has(w)).length >= Math.ceil(qw.length * 0.6)
    );
  });
}
// ---- Filter pencarian (dari panel filter di /apply). Semua opsional; default = perilaku lama.
// Kode parameter URL LinkedIn:
//   f_E  level: 1 Internship, 2 Entry, 3 Associate, 4 Mid-Senior, 5 Director, 6 Executive
//   f_WT tempat kerja: 1 On-site, 2 Remote, 3 Hybrid
//   f_JT jenis kerja: F full-time, P part-time, C kontrak, T sementara, I magang, V sukarela, O lainnya
//   f_SB2 gaji minimum (1 = $40rb+ ... 9 = $200rb+), f_TPR periode, f_AL Easy Apply
const TPRX = { hour: "r3600", ...TPR };
const DEF_FILTERS = {
  posted: "month",
  levels: [1, 2, 3],
  workTypes: [2],
  jobTypes: [],
  easyOnly: true,
  salary: "",
  sortBy: "",
  distance: "",
  useDefaultLocs: true,
  locations: [],
  titleExclude: "",
  companyExclude: "",
  descInclude: "",
  descExclude: "",
  hideExcluded: false,
  onlyEligible: false,
};
const csv = (s) =>
  String(s || "")
    .split(/[,\n]/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
function normFilters(f, legacy = {}) {
  const base = { ...DEF_FILTERS };
  if (legacy.posted) base.posted = legacy.posted;
  if (legacy.easyOnly !== undefined) base.easyOnly = legacy.easyOnly !== false;
  const F = { ...base, ...(f || {}) };
  F.levels = [].concat(F.levels || []).map(Number).filter(Boolean);
  F.workTypes = [].concat(F.workTypes || []).map(Number).filter(Boolean);
  F.jobTypes = [].concat(F.jobTypes || []).map(String).filter(Boolean);
  F.locations = [].concat(F.locations || []).map((x) => String(x).trim()).filter(Boolean);
  F.easyOnly = F.easyOnly !== false;
  return F;
}
function buildLocs(F, location) {
  const u0 = (location || "").trim();
  const list = [...F.locations];
  if (u0 && !list.some((l) => l.toLowerCase() === u0.toLowerCase())) list.unshift(u0);
  if (F.useDefaultLocs)
    for (const l of LOCS)
      if (!list.some((x) => x.toLowerCase() === l.toLowerCase())) list.push(l);
  return list.length ? list : [""];
}
function searchUrl(t, loc, F) {
  const q = ["keywords=" + encodeURIComponent(t)];
  if (loc) q.push("location=" + encodeURIComponent(loc));
  if (F.distance) q.push("distance=" + F.distance);
  if (F.easyOnly) q.push("f_AL=true");
  if (F.workTypes.length) q.push("f_WT=" + F.workTypes.join("%2C"));
  if (F.levels.length) q.push("f_E=" + F.levels.join("%2C"));
  if (F.jobTypes.length) q.push("f_JT=" + F.jobTypes.join("%2C"));
  if (F.salary) q.push("f_SB2=" + F.salary);
  if (TPRX[F.posted]) q.push("f_TPR=" + TPRX[F.posted]);
  if (F.sortBy) q.push("sortBy=" + F.sortBy);
  return "https://www.linkedin.com/jobs/search/?" + q.join("&");
}
// Filter sisi klien (tidak ada di URL LinkedIn). Mengembalikan alasan dibuang, atau "".
function clientReject(j, F, el) {
  const t = (j.title || "").toLowerCase(),
    c = (j.company || "").toLowerCase(),
    d = (j.desc || "").toLowerCase();
  let w;
  if ((w = csv(F.titleExclude).find((x) => t.includes(x)))) return `judul memuat "${w}"`;
  if ((w = csv(F.companyExclude).find((x) => c.includes(x)))) return `perusahaan "${w}" dikecualikan`;
  if ((w = csv(F.descExclude).find((x) => d.includes(x)))) return `deskripsi memuat "${w}"`;
  const inc = csv(F.descInclude);
  if (inc.length && !inc.some((x) => d.includes(x))) return "deskripsi tidak memuat kata wajib";
  if (F.hideExcluded && el.elig === "Dikecualikan") return "dikecualikan: " + el.eligWhy;
  if (F.onlyEligible && el.elig !== "Layak") return `bukan "Layak" (${el.elig})`;
  return "";
}

function zeroReason(t) {
  const r = [];
  if (t.loggedOut)
    r.push(
      "Sesi LinkedIn belum login. Login di jendela browser lalu cari lagi.",
    );
  if (t.linksNoCards)
    r.push(
      "Ada tautan lowongan tapi 0 kartu: selector SEL.card di linkedin.js sudah usang. Perbarui SEL.",
    );
  if (t.zero === t.combos && !t.linksNoCards && !t.loggedOut)
    r.push(
      "Semua kombinasi 0 kartu: filter terlalu rapat untuk saat ini, atau halaman tidak memuat daftar. Buka salah satu URL di atas manual untuk memastikan.",
    );
  if (t.noTitle)
    r.push(
      t.noTitle +
        " kartu dibuang karena judul tidak cocok. Coba judul lebih umum.",
    );
  if (t.unreadable)
    r.push(
      t.unreadable +
        " lowongan gagal dibaca detailnya: selector detail (SEL.title/desc) mungkin usang.",
    );
  if (t.errors) r.push(t.errors + " error. Lihat baris ERROR di atas.");
  return r.length
    ? r
    : ["Tidak ada penyebab pasti terdeteksi. Cek URL di log."];
}

async function search({ titles, location, posted: postedIn, limit, easyOnly, filters }) {
  const F = normFilters(filters, { posted: postedIn, easyOnly });
  const easy = F.easyOnly;
  const posted = F.posted;
  const p = await getPage();
  const seen = new Map(),
    rej = new Set();
  const locs = buildLocs(F, location);
  log("Filter: " + JSON.stringify(F));
  const perTitle = Math.max(1, Math.ceil(limit / titles.length));
  const T = {
    combos: 0,
    zero: 0,
    cards: 0,
    dup: 0,
    noTitle: 0,
    unreadable: 0,
    excluded: 0,
    loggedOut: 0,
    linksNoCards: 0,
    errors: 0,
    filtered: 0,
  };
  log(
    `Mulai: ${titles.length} judul x ${locs.length} lokasi | remote (f_WT=2) | ${easy ? "Easy Apply saja (f_AL=true)" : "semua tipe lamaran"} | entry/internship/associate | periode ${posted || "month"} | maks ${limit}`,
  );
  for (const t of titles) {
    let got = 0,
      dry = 0;
    for (const loc of locs) {
      if (state.stop || seen.size >= limit) break;
      if (got >= perTitle) break;
      T.combos++;
      const tag = `[${t} | ${loc || "tanpa lokasi"}]`,
        u = searchUrl(t, loc, F);
      log(`${tag} URL: ${u}`);
      try {
        await p.goto(u, { waitUntil: "domcontentloaded" });
        await sleep(2500, 4000);
        await guard(p);
        const cards = p.locator(SEL.card);
        await cards
          .first()
          .waitFor({ timeout: 15000 })
          .catch(() => {});
        let cnt = await cards.count();
        const loggedOut =
          /\/(login|authwall|uas\/login)/.test(p.url()) ||
          (await p
            .locator('input[name="session_key"]')
            .first()
            .isVisible()
            .catch(() => false));
        if (!cnt && loggedOut) {
          T.loggedOut++;
          const a = await human({
            type: "manual",
            text: "Belum login di LinkedIn (daftar lowongan tidak tampil). Login sendiri di jendela browser, lalu klik Lanjut.",
          });
          if (a === "skip") continue;
          await p.goto(u, { waitUntil: "domcontentloaded" });
          await sleep(2500, 4000);
          await guard(p);
          await cards
            .first()
            .waitFor({ timeout: 15000 })
            .catch(() => {});
          cnt = await cards.count();
        }
        if (!cnt) {
          T.zero++;
          const links = await p.locator('a[href*="/jobs/view/"]').count();
          const empty = await p
            .getByText(/no matching jobs found|tidak ada (pekerjaan|lowongan)/i)
            .first()
            .isVisible()
            .catch(() => false);
          if (links) {
            T.linksNoCards++;
            log(
              `${tag} 0 kartu TAPI ada ${links} tautan lowongan: selector SEL.card kemungkinan usang.`,
            );
          } else if (empty)
            log(
              `${tag} 0 kartu: LinkedIn menjawab tidak ada lowongan untuk kombinasi ini.`,
            );
          else
            log(
              `${tag} 0 kartu dan 0 tautan: halaman tidak memuat daftar (URL akhir: ${p.url()}).`,
            );
          continue;
        }
        T.cards += cnt;
        const n = Math.min(cnt, 25);
        let nNew = 0,
          nMatch = 0,
          nExcl = 0,
          nUnread = 0;
        for (
          let i = 0;
          i < n && got < perTitle && seen.size < limit && !state.stop;
          i++
        ) {
          const c = cards.nth(i);
          const id = ((await c.getAttribute("componentkey")) || "").replace("job-card-component-ref-", "");
          if (!id || rej.has(id)) continue;
          if (seen.has(id)) {
            T.dup++;
            continue;
          }
          nNew++;
          await c.scrollIntoViewIfNeeded();
          const cardText = await c.innerText().catch(() => "");
          await c.click();
          await p.waitForSelector('[componentkey="JobDetails_AboutTheJob_' + id + '"]', { timeout: 8000 }).catch(() => {});
          await sleep(1200, 2200);
          const j = await p.evaluate((S) => {
            const q = (s) =>
              (s ? document.querySelector(s)?.innerText || "" : "").trim();
            const sel =
              (S.applyBtn ? S.applyBtn + ", " : "") +
              '[aria-label*="Easy Apply" i]';
            const btns = [...document.querySelectorAll(sel)]
              .map((x) =>
                (
                  (x.innerText || "") +
                  " " +
                  (x.getAttribute("aria-label") || "")
                ).toLowerCase(),
              )
              .join(" | ");
            return {
              title: q(S.title) || q("h1"),
              company: q(S.company),
              place: q(S.place),
              desc: q(S.desc).slice(0, 3500),
              btns,
            };
          }, SEL);
          j.place = cardText.replace(/\s+/g, " ").trim();
          if (!j.company) j.company = (cardText.split("\n").map((s) => s.trim()).filter(Boolean)[2]) || "";
          j.btns = (j.btns + " " + cardText).toLowerCase();
          if (!j.title || !j.desc) {
            T.unreadable++;
            nUnread++;
          }
          if (j.title && !titleMatches(j.title, titles)) {
            T.noTitle++;
            rej.add(id);
            continue;
          }
          const el = eligibility(j.desc + " " + j.place);
          const why = clientReject(j, F, el);
          if (why) {
            T.filtered++;
            rej.add(id);
            log(`${tag} dibuang: ${j.title} (${why})`);
            continue;
          }
          nMatch++;
          if (el.elig === "Dikecualikan") {
            T.excluded++;
            nExcl++;
          }
          seen.set(id, {
            id,
            url: `https://www.linkedin.com/jobs/view/${id}/`,
            query: t,
            title: j.title || "(judul tidak terbaca)",
            company: j.company,
            location: j.place.split("·")[0].trim(),
            desc: j.desc,
            applyType: easy || /easy apply|lamaran mudah|lamar mudah/.test(j.btns)
              ? "Easy Apply"
              : "Situs perusahaan",
            ...el,
          });
          got++;
        }
        log(
          `${tag} kartu ${cnt} (dibaca ${n}) | baru ${nNew} | judul cocok ${nMatch} | dikecualikan ${nExcl} | tidak terbaca ${nUnread} | total ${seen.size}`,
        );
        dry = nNew === 0 ? dry + 1 : 0;
        if (dry >= 2) {
          log(`[${t}] 2 lokasi berturut-turut tanpa lowongan baru, lanjut ke judul berikutnya.`);
          break;
        }
      } catch (e) {
        if (state.stop || e.message === "Dihentikan") throw e;
        T.errors++;
        log(`${tag} ERROR: ${e.message}`);
      }
    }
    if (state.stop || seen.size >= limit) break;
  }
  log(
    `Ringkasan: ${T.combos} kombinasi | ${T.zero} kosong | ${T.cards} kartu | ${T.dup} duplikat | ${T.noTitle} judul tidak cocok | ${T.excluded} dikecualikan | ${T.filtered} dibuang filter | ${seen.size} hasil`,
  );
  if (!seen.size)
    zeroReason(T).forEach((r) => log("HASIL 0, kemungkinan: " + r));
  return [...seen.values()];
}

// ---- Jawaban otomatis untuk form
function answerFor(q, P) {
  q = q.toLowerCase().replace(/\s+/g, " ");
  if (/country code|kode negara/.test(q)) return null; // dropdown kode negara biarkan default LinkedIn
  for (const line of (P.qa || "").split("\n")) {
    // bank Q&A kamu dicek paling dulu: "kata kunci = jawaban"
    const [k, ...v] = line.split("=");
    if (v.length && k.trim() && q.includes(k.trim().toLowerCase()))
      return v.join("=").trim();
  }
  // Pertanyaan izin kerja yang menyebut Indonesia: jawabannya Yes (domisili kamu).
  if (/authori[sz]ed|legally|right to work|eligible to work/.test(q) && /indonesia/.test(q))
    return "Yes";
  const rules = [
    [/phone|mobile|telepon/, P.phone],
    [/e-?mail/, P.email],
    [/city|kota|location/, P.city],
    [/year.*experience|years of|tahun pengalaman/, P.years],
    [/salary|gaji|compensation/, P.salary],
    [/notice|start date|availab/, P.notice],
    [/sponsor|visa/, P.sponsor],
    [/authori[sz]ed|legally|right to work/, P.authorized],
    [/linkedin/, P.linkedin],
    [/portfolio|website|github/, P.portfolio],
    [/english|proficien/, P.english],
  ];
  for (const [re, v] of rules) if (re.test(q) && v) return String(v);
  return null; // tidak tahu -> tidak menebak, minta kamu isi
}

// Isi satu langkah form. Mengembalikan daftar peringatan (mis. email tidak ada di dropdown).
async function fillStep(modal, P) {
  const warn = [];
  const groups = modal.locator(SEL.fields);
  const n = await groups.count();
  for (let i = 0; i < n; i++) {
    const g = groups.nth(i);
    try {
      const q = (
        await g.locator("label, legend").first().innerText({ timeout: 1000 })
      ).trim();
      const a = answerFor(q, P);
      if (!a) continue;
      const sel = g.locator("select"),
        radios = g.locator("input[type=radio]");
      const txt = g.locator(
        "input[type=text],input[type=number],input:not([type]),textarea",
      );
      if (await sel.count()) {
        const opts = await sel.locator("option").allInnerTexts();
        const m =
          opts.find((o) => o.trim().toLowerCase() === a.toLowerCase()) ||
          opts.find((o) => o.toLowerCase().includes(a.toLowerCase()));
        if (m) await sel.selectOption({ label: m });
        else {
          const cur = await sel
            .evaluate((s) => s.options[s.selectedIndex]?.text || "")
            .catch(() => "");
          warn.push(`"${q}": "${a}" tidak ada di pilihan, terpakai: "${cur.trim()}"`);
        }
      } else if (await radios.count()) {
        const lab = g
          .locator("label")
          .filter({ hasText: new RegExp("^\\s*" + rx(a) + "\\s*$", "i") });
        if (await lab.count()) await lab.first().click();
        else warn.push(`"${q}": pilihan "${a}" tidak ditemukan`);
      } else if (await txt.count()) {
        const t = txt.first();
        const cur = await t.inputValue();
        if (!cur) await t.fill(a);
        else if (/e-?mail/i.test(q) && cur.trim().toLowerCase() !== a.toLowerCase())
          warn.push(`"${q}": terisi "${cur}", bukan "${a}"`);
      }
    } catch {
      /* lewati field yang aneh */
    }
  }
  return warn;
}

// ---- Resume: pastikan yang dipakai = PDF dari CV Builder (nama file memuat hash isi CV).
const resumeCards = (modal, fileName) =>
  modal.locator(SEL.resumeCard).filter({ hasText: fileName });

async function isSelected(card) {
  return card
    .first()
    .evaluate((el) => {
      const r = el.querySelector("input[type=radio],input[type=checkbox]");
      if (r && r.checked) return true;
      const s = el.closest("[aria-checked],[aria-selected]");
      if (
        s &&
        (s.getAttribute("aria-checked") === "true" ||
          s.getAttribute("aria-selected") === "true")
      )
        return true;
      return /selected/.test(el.className || "");
    })
    .catch(() => false);
}

async function openResumeList(p, modal) {
  const btn = modal
    .getByRole("button", { name: /show more resumes|edit|ganti|ubah/i })
    .first();
  if (await btn.count()) {
    await btn.click().catch(() => {});
    await sleep(500, 900);
  }
}

// return { ok, action: 'dipakai ulang' | 'diunggah', fileName, note }
async function ensureResume(p, modal, pdf) {
  const fileName = path.basename(pdf);
  let action = "dipakai ulang";
  if (!(await resumeCards(modal, fileName).count()))
    await openResumeList(p, modal);
  if (!(await resumeCards(modal, fileName).count())) {
    let input = modal.locator('input[type="file"]').first();
    if (await input.count()) {
      await input.setInputFiles(pdf);
    } else {
      const btn = modal
        .getByRole("button", { name: /upload resume|unggah/i })
        .first();
      if (!(await btn.count()))
        return { ok: false, action: "gagal", fileName, note: "Tombol/input upload resume tidak ditemukan" };
      const [fc] = await Promise.all([
        p.waitForEvent("filechooser", { timeout: 8000 }),
        btn.click(),
      ]);
      await fc.setFiles(pdf);
    }
    await resumeCards(modal, fileName)
      .first()
      .waitFor({ timeout: 20000 })
      .catch(() => {});
    action = "diunggah";
  }
  const card = resumeCards(modal, fileName);
  if (!(await card.count()))
    return { ok: false, action, fileName, note: "Resume tidak muncul di LinkedIn setelah upload" };
  if (!(await isSelected(card))) {
    await card.first().click().catch(() => {});
    await sleep(400, 800);
  }
  const total = await modal.locator(SEL.resumeCard).count();
  const ok = (await isSelected(card)) || total === 1;
  return { ok, action, fileName, note: ok ? "" : "Tidak terkonfirmasi terpilih" };
}

async function discard(p, modal) {
  await modal
    .getByRole("button", { name: /dismiss|close/i })
    .first()
    .click()
    .catch(() => {});
  await p
    .getByRole("button", { name: /discard/i })
    .first()
    .click({ timeout: 3000 })
    .catch(() => {});
}

async function applyOne(p, job, P, pdf, mode) {
  await p.goto(job.url, { waitUntil: "domcontentloaded" });
  await sleep(2500, 4000);
  await guard(p);
  const btn = p
    .locator(SEL.applyBtn)
    .filter({ hasText: /easy apply/i })
    .or(p.getByRole("button", { name: /easy apply/i }))
    .or(p.getByRole("link", { name: /easy apply/i }))
    .first();
  await btn.waitFor({ timeout: 8000 }).catch(() => {});
  if (!(await btn.count())) return "Bukan Easy Apply / sudah dilamar";
  await btn.click();
  await sleep(1500, 2500);
  const dlg = p.locator('[role="dialog"], dialog').first();
  const modal = (await dlg.count()) ? dlg : p.locator("body"); // cadangan kalau form tampil sebagai halaman

  let resumeInfo = pdf ? "belum diperiksa" : "tanpa PDF (resume bawaan LinkedIn)";
  let resumeDone = !pdf;
  const warnings = [];

  for (let step = 0; step < 10; step++) {
    if (state.stop) return "Dihentikan";
    await guard(p);

    // Langkah Resume: ada kartu dokumen atau input file
    if (!resumeDone && ((await modal.locator(SEL.resumeCard).count()) || (await modal.locator('input[type="file"]').count()))) {
      const r = await ensureResume(p, modal, pdf);
      resumeDone = true;
      resumeInfo = `${r.fileName} (${r.action}${r.ok ? ", terverifikasi" : ", BELUM TERVERIFIKASI"})`;
      log("Resume: " + resumeInfo + (r.note ? " | " + r.note : ""));
      if (!r.ok) {
        const a = await human({
          type: "manual",
          text: `Resume ${r.fileName} tidak terkonfirmasi di LinkedIn (${r.note}). Pilih/unggah manual di browser, lalu klik Lanjut.`,
        });
        if (a === "skip") {
          await discard(p, modal);
          return "Dilewati (resume tidak sesuai)";
        }
        resumeInfo = r.fileName + " (dipastikan manual)";
      }
    }

    warnings.push(...(await fillStep(modal, P)));
    await sleep();
    const submit = modal.getByRole("button", { name: /submit application/i });
    if (await submit.count()) {
      const follow = modal.locator('input[id*="follow-company"]');
      if (
        (await follow.count()) &&
        (await follow.isChecked().catch(() => false))
      )
        await modal
          .locator('label[for*="follow-company"]')
          .click()
          .catch(() => {});
      if (mode === "review") {
        const s = (state.jobs || []).find((x) => x.id === job.id);
        if (s) {
          s.resume = resumeInfo;
          s.warnings = warnings;
        }
        const a = await human({
          type: "submit",
          jobId: job.id,
          text:
            `Siap kirim: ${job.title} di ${job.company}. Resume di LinkedIn: ${resumeInfo}.` +
            (warnings.length ? " PERINGATAN: " + warnings.join(" | ") : "") +
            " Cek isian di browser dulu.",
        });
        if (a !== "submit") {
          await discard(p, modal);
          return "Dilewati oleh kamu";
        }
      }
      await submit.click();
      await sleep(2000, 3000);
      await p
        .getByRole("button", { name: /^done$|dismiss/i })
        .first()
        .click({ timeout: 3000 })
        .catch(() => {});
      return "TERKIRIM";
    }
    const next = modal
      .getByRole("button", { name: /^(next|review|continue to next step)/i })
      .first();
    if (!(await next.count())) {
      await discard(p, modal);
      return "Tombol lanjut tidak ketemu";
    }
    await next.click();
    await sleep(1200, 2200);
    if (await modal.locator(".artdeco-inline-feedback--error").count()) {
      const a = await human({
        type: "manual",
        text: "Ada isian wajib yang belum terisi. Isi sendiri di browser, lalu klik Lanjut.",
      });
      if (a === "skip") {
        await discard(p, modal);
        return "Dilewati (butuh isi manual)";
      }
    }
  }
  await discard(p, modal);
  return "Terlalu banyak langkah";
}

async function applyMany({ jobs, profile, mode, pdf, max }) {
  const p = await getPage();
  const done = loadDone();
  let sent = 0;
  if (pdf) log("Resume target: " + path.basename(pdf));
  const manual = jobs.filter((j) => j.applyType === "Situs perusahaan"),
    auto = jobs.filter((j) => j.applyType !== "Situs perusahaan");
  manual.forEach((j) => {
    const s = (state.jobs || []).find((x) => x.id === j.id);
    if (s) s.result = "Situs perusahaan: lamar manual (Salin tautan)";
    log("Dilewati (situs perusahaan, lamar manual): " + j.title);
  });
  try {
    for (const j of auto.slice(0, max)) {
      if (state.stop) break;
      if (done[j.id]) {
        log("Lewati (sudah pernah dilamar): " + j.title);
        continue;
      }
      log(`Mulai: ${j.title} - ${j.company}`);
      let res;
      try {
        res = await applyOne(p, j, profile, pdf, mode);
      } catch (e) {
        if (state.stop || e.message === "Dihentikan" || e.code === "LINKEDIN_SECURITY_CHALLENGE") {
          res = e.message;
          const s = state.jobs.find((x) => x.id === j.id);
          if (s) s.result = res;
          log(res);
          break;
        }
        res = "Gagal: " + e.message;
      }
      log("Hasil: " + res);
      const s = state.jobs.find((x) => x.id === j.id);
      if (s) s.result = res;
      if (res === "TERKIRIM") {
        done[j.id] = {
          title: j.title,
          company: j.company,
          at: new Date().toISOString(),
        };
        saveDone(done);
        sent++;
      }
      await sleep(8000, 15000); // jeda antar lamaran, jangan dipercepat
    }
  } finally {
    // hapus PDF sementara (hanya kalau memang di data/tmp)
    if (pdf && path.resolve(pdf).startsWith(path.resolve(TMP_DIR))) {
      try { fs.rmSync(pdf, { force: true }); } catch {}
    }
  }
  log(`Total terkirim di sesi ini: ${sent}`);
}
module.exports = { openLogin, search, applyMany };