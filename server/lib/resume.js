// Memastikan resume yang dipakai di Easy Apply = CV dari CV Builder.
// - Nama file (berisi hash isi) sudah ada di LinkedIn -> pakai, tidak upload.
// - Belum ada -> buat PDF sementara, upload, lalu verifikasi.
const path = require('path');
const { makePdf, resumeName, cleanupTmp } = require('./pdf');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function createResumeManager({ html, size, name }) {
  const fileName = resumeName(html, size, name);
  const nameRe = new RegExp(esc(fileName), 'i');
  let pdfPath = null;

  const getPdf = async () => (pdfPath ||= await makePdf(html, size, name));

  // Kartu resume di modal (kelas LinkedIn bisa berubah; dua selector sebagai cadangan)
  const cards = (modal) => modal
    .locator('.jobs-document-upload-redesign-card__container, [class*="document-upload"]')
    .filter({ hasText: nameRe });

  // Apakah kartu ini yang sedang terpilih?
  async function isSelected(card) {
    return card.first().evaluate((el) => {
      const radio = el.querySelector('input[type=radio],input[type=checkbox]');
      if (radio && radio.checked) return true;
      const sel = el.closest('[aria-checked],[aria-selected]');
      if (sel && (sel.getAttribute('aria-checked') === 'true' || sel.getAttribute('aria-selected') === 'true')) return true;
      return /--selected|is-selected|selected/.test(el.className || '');
    }).catch(() => false);
  }

  // Buka daftar resume kalau modal hanya menampilkan satu kartu + tombol Edit
  async function openResumeList(page, modal) {
    const label = modal.getByText(/^Resume$/).first();
    if (!(await label.count())) return;
    const box = label.locator('xpath=ancestor::*[.//button][1]');
    const btn = box.getByRole('button', { name: /edit|show more resumes|ganti|ubah/i }).first();
    if (await btn.count()) { await btn.click().catch(() => {}); await page.waitForTimeout(600); }
  }

  async function upload(page, modal) {
    const file = await getPdf();
    let input = modal.locator('input[type="file"]').first();
    if (!(await input.count())) await openResumeList(page, modal);
    input = modal.locator('input[type="file"]').first();

    if (await input.count()) {
      await input.setInputFiles(file);
    } else {
      // cadangan: klik tombol upload dan tangkap file chooser
      const btn = modal.getByRole('button', { name: /upload resume|unggah/i }).first();
      if (!(await btn.count())) throw new Error('Tombol/input upload resume tidak ditemukan');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 8000 }), btn.click()]);
      await chooser.setFiles(file);
    }
    await cards(modal).first().waitFor({ timeout: 20000 });
  }

  /**
   * Panggil saat modal Easy Apply berada di langkah Resume.
   * @returns {{ok:boolean, action:'reused'|'uploaded', fileName:string, note?:string}}
   */
  async function ensureResume(page, modal) {
    let action = 'reused';
    if (!(await cards(modal).count())) await openResumeList(page, modal);
    if (!(await cards(modal).count())) { await upload(page, modal); action = 'uploaded'; }

    const card = cards(modal);
    if (!(await isSelected(card))) {
      await card.first().click().catch(() => {});
      await page.waitForTimeout(400);
    }
    const ok = await isSelected(card);
    return { ok, action, fileName, note: ok ? undefined : 'Resume tidak terkonfirmasi terpilih di LinkedIn' };
  }

  return { fileName, ensureResume, cleanup: cleanupTmp };
}

module.exports = { createResumeManager };