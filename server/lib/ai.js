// "Otak" pencarian. Pakai Groq kalau ada API key, kalau tidak pakai mode lokal.
// .env: GROQ_API_KEY=...   (opsional: GROQ_MODEL=llama-3.3-70b-versatile)
const MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const hasAI = () => !!process.env.GROQ_API_KEY;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function groq(prompt, options = {}) {
  const maxAttempts = options.maxAttempts || 3;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const remaining = options.deadline ? options.deadline - Date.now() : Infinity;
    if (remaining <= 0) throw new Error('Batas waktu AI terlampaui.');
    const controller = options.deadline ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), remaining) : null;
    try {
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.GROQ_API_KEY },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.2,
          max_tokens: 3000,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You are a precise assistant. Reply with a single valid JSON object only.' },
            { role: 'user', content: prompt }
          ]
        }),
        ...(controller ? { signal: controller.signal } : {})
      });
      if (r.status === 429 && attempt < maxAttempts - 1) {
        const retriesLeft = options.retryBudget ? options.retryBudget.remaining : maxAttempts - attempt - 1;
        if (retriesLeft > 0) {
          if (options.retryBudget) options.retryBudget.remaining--;
          const remainingAfterRequest = options.deadline ? options.deadline - Date.now() : Infinity;
          const wait = Math.min((+r.headers.get('retry-after') || 5) * 1000, options.maxRetryWait || 30000, remainingAfterRequest);
          if (wait > 0) {
            await sleep(wait);
            continue;
          }
        }
      }
      if (!r.ok) {
        const detail = await r.text().catch(() => '');
        throw new Error('Groq API error ' + r.status + ' ' + detail.slice(0, 200));
      }
      const j = await r.json();
      const t = j.choices?.[0]?.message?.content || '';
      return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

// ---- Mode lokal (tanpa AI): kamus role yang sering beda nama tapi isinya mirip
const SYN = {
  'data engineer': ['Data Engineer', 'Analytics Engineer', 'ETL Developer', 'Big Data Engineer', 'Data Platform Engineer', 'BI Developer'],
  'data analyst': ['Data Analyst', 'Business Analyst', 'BI Analyst', 'Reporting Analyst', 'Insights Analyst'],
  'software engineer': ['Software Engineer', 'Backend Developer', 'Fullstack Developer', 'Web Developer', 'Application Developer'],
  'frontend': ['Frontend Developer', 'Web Developer', 'React Developer', 'UI Engineer'],
  'mobile': ['Mobile Developer', 'Android Developer', 'Kotlin Developer', 'Mobile Engineer'],
  'machine learning': ['Machine Learning Engineer', 'AI Engineer', 'Data Scientist', 'ML Ops Engineer'],
  'project manager': ['Project Manager', 'Program Coordinator', 'Project Coordinator', 'Delivery Manager'],
  'class manager': ['Class Manager', 'Learning Operations', 'Program Operations', 'Bootcamp Coordinator', 'Education Program Manager'],
  'product': ['Product Manager', 'Associate Product Manager', 'Product Owner', 'Product Analyst'],
  'devops': ['DevOps Engineer', 'Site Reliability Engineer', 'Platform Engineer', 'Cloud Engineer', 'IT Operations']
};
const STOP = new Set('the and for with you our will are this that from have your their was has not but can all any who how what when where which about into over more than also been being such other these those they them then there here out use using used per via etc yang dan untuk dengan dari pada atau dalam akan dapat para kami anda kamu adalah ini itu sebagai oleh juga lebih serta'.split(' '));
const tok = t => (String(t).toLowerCase().match(/[a-z0-9+#.]{3,}/g) || []).filter(w => !STOP.has(w));

function localExpand(role) {
  const r = role.toLowerCase();
  const out = new Set([role]);
  for (const k in SYN) if (r.includes(k) || k.includes(r)) SYN[k].forEach(x => out.add(x));
  return [...out].map(title => ({ title, why: title === role ? 'Role yang kamu tulis' : 'Nama lain yang sering dipakai perusahaan' }));
}

async function expandRoles(role, cvText) {
  if (!hasAI()) return { mode: 'lokal', titles: localExpand(role) };
  let j;
  try {
    j = await groq(
`The candidate wants this role: "${role}".
Candidate CV summary:
${cvText}

List 10 to 12 job titles that companies use for work that is actually similar, including titles that sound different but have overlapping duties. Include English and Indonesian titles that appear on LinkedIn Indonesia.
Return ONLY JSON: {"titles":[{"title":"...","why":"max 12 simple Indonesian words"}]}. The first item must be the original role.`);
  } catch (e) {
    if (e instanceof SyntaxError) return { mode: 'lokal', titles: localExpand(role) };
    throw e;
  }
  return { mode: 'ai', titles: j.titles };
}

function localScore(job, cvText) {
  const cv = new Set(tok(cvText));
  const freq = {};
  tok(job.title + ' ' + job.title + ' ' + job.desc).forEach(w => { freq[w] = (freq[w] || 0) + 1; });
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 40).map(x => x[0]);
  const hit = top.filter(w => cv.has(w));
  return { score: top.length ? Math.round(100 * hit.length / top.length) : 0, reason: hit.length ? 'Kata yang cocok: ' + hit.slice(0, 5).join(', ') : 'Sedikit kata yang cocok dengan CV' };
}

async function scoreJobsDetailed(jobs, cvText, role, preferences = {}) {
  let usedAI = false;
  let usedLocal = false;
  if (!hasAI()) {
    jobs.forEach(j => Object.assign(j, localScore(j, cvText)));
    usedLocal = true;
  } else {
    const deadline = Date.now() + 5000;
    const retryBudget = { remaining: 1 };
    for (let i = 0; i < jobs.length; i += 5) {
      const batch = jobs.slice(i, i + 5);
      if (Date.now() >= deadline) {
        batch.forEach(b => Object.assign(b, localScore(b, cvText)));
        usedLocal = true;
        continue;
      }
      try {
        const j = await groq(
`Target role: "${role}".
Candidate preferences (consider these as fit preferences, not proof of qualifications):
${JSON.stringify(preferences)}
CV:
${cvText}

Score each job 0-100 for how well it fits this CV and the stated preferences. Judge by the real duties and requirements in the description, NOT by the job title. Do not infer location, work arrangement, level, or employment type when the description does not state them.
Return ONLY JSON: {"scores":[{"id":"...","score":0,"reason":"max 20 simple Indonesian words"}]}
Jobs:
${JSON.stringify(batch.map(b => ({ id: b.id, title: b.title, company: b.company, desc: b.desc.slice(0, 1200) })))}`,
          { maxAttempts: 2, maxRetryWait: 5000, deadline, retryBudget }
        );
        j.scores.forEach(s => { const x = batch.find(b => b.id === s.id); if (x) { x.score = s.score; x.reason = s.reason; } });
        usedAI = true;
      } catch (e) {
        batch.forEach(b => Object.assign(b, localScore(b, cvText)));
        usedLocal = true;
      }
    }
  }
  const mode = usedAI ? (usedLocal ? 'mixed' : 'ai') : 'local';
  return { jobs: jobs.sort((a, b) => (b.score || 0) - (a.score || 0)), mode };
}
async function scoreJobs(jobs, cvText, role, preferences = {}) {
  return (await scoreJobsDetailed(jobs, cvText, role, preferences)).jobs;
}
module.exports = { expandRoles, scoreJobs, scoreJobsDetailed, hasAI };