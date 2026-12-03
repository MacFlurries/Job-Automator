const { hasAI } = require('./ai');
const li = require('./linkedin');
const { makePdf } = require('./pdf');
const { state, log, answer } = require('./state');

const safe = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  log('Error: ' + e.message);
  res.status(500).json({ error: e.message });
});

function registerRoutes(app) {
  app.get('/api/status', (req, res) => res.json({
    log: state.log.slice(-80), busy: state.busy, waiting: state.waiting, ai: hasAI(),
    jobs: state.jobs.map(({ desc, ...rest }) => rest)
  }));

  app.post('/api/login', safe(async (req, res) => { await li.openLogin(); res.json({ ok: true }); }));

  app.post('/api/search', (req, res) => {
    try {
      if (state.busy) throw new Error('Masih ada proses jalan: ' + state.busy);
      state.busy = 'Cari lowongan';
      state.stop = false;
      res.json({ ok: true });
      (async () => {
        const body = req.body || {};
        const role = typeof body.role === 'string' ? body.role.slice(0, 200) : '';
        const cvText = typeof body.cvText === 'string' ? body.cvText.slice(0, 5000) : '';
        const filters = body.filters;
        const posted = filters && filters.posted || body.posted;
        const titles = Array.isArray(body.titles)
          ? body.titles.filter(t => typeof t === 'string').map(t => t.slice(0, 200))
          : [];
        state.jobs = [];
        let jobs = await li.search({
          titles: titles.length ? titles : [role], location: body.location, posted,
          limit: Math.min(+body.limit || 15, 40), filters
        });
        log('Menilai kecocokan dengan CV kamu...');
        jobs = await scoreJobs(jobs, cvText, role);
        state.jobs = jobs;
        log(`Selesai menilai ${jobs.length} lowongan.`);
      })().catch(e => log('Error: ' + e.message)).finally(() => {
        state.busy = false;
        state.waiting = null;
        log('Selesai: Cari lowongan');
      });
    } catch (e) { res.status(409).json({ error: e.message }); }
  });

  app.post('/api/apply', (req, res) => {
    try {
      if (state.busy) throw new Error('Masih ada proses jalan: ' + state.busy);
      state.busy = 'Easy Apply';
      state.stop = false;
      res.json({ ok: true });
      (async () => {
        const { ids, profile, mode, cvHtml, cvSize, max } = req.body || {};
        const pdf = cvHtml ? await makePdf(cvHtml, cvSize) : null;
        const isEasy = job => !job.applyType || /easy/i.test(job.applyType);
        const picked = state.jobs.filter(job => (ids || []).includes(job.id));
        const jobs = picked.filter(isEasy);
        picked.filter(job => !isEasy(job)).forEach(job => log('Dilewati (bukan Easy Apply, lamar manual): ' + job.title));
        if (!jobs.length) { log('Tidak ada lowongan Easy Apply yang dipilih.'); return; }
        await li.applyMany({ jobs, profile, mode, pdf, max: Math.min(+max || 5, 25) });
      })().catch(e => log('Error: ' + e.message)).finally(() => {
        state.busy = false;
        state.waiting = null;
        log('Selesai: Easy Apply');
      });
    } catch (e) { res.status(409).json({ error: e.message }); }
  });

  app.post('/api/confirm', (req, res) => { answer(req.body.action); res.json({ ok: true }); });
  app.post('/api/stop', (req, res) => { state.stop = true; answer('stop'); res.json({ ok: true }); });
}

module.exports = { registerRoutes };
