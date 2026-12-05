const assert = require('node:assert/strict');
const { test } = require('node:test');
const { canonicalSectionId, extractDocx, extractPdf, findSection, parseResumeText } = require('../public/cv-import');

const sample = `ALEX EXAMPLE
alex@example.test | +1 555 010 2020 | linkedin.com/in/alex-example | github.com/alex-example
Computer science graduate focused on building reliable data and AI products.

EDUCATION
Example University, Bachelor of Computer Science  Sep 2021 - Feb 2026
GPA: 3.41 / 4.00

WORKING EXPERIENCE
Forward Deployed Engineer, Example AI  Jul 2025 - Sep 2025
Built LLM-powered applications for customer workflows.
Improved one client's conversion through product optimization.

PROJECTS
Agentic RAG Copilot
Built a retrieval application with grounded answers.
Medical Information Assistant
Added voice and image understanding.

ORGANIZATIONAL EXPERIENCE
Volunteer, Example Student Group  Mar 2022 - Mar 2023
Designed the organization website.

SKILLS
Languages: Indonesian, English
Technical Skills: Python, SQL, TypeScript`;

test('normalizes common CV heading variants and preserves imported content', () => {
  const parsed = parseResumeText(sample);
  const data = parsed.data;
  assert.equal(data.name, 'ALEX EXAMPLE');
  assert.equal(data.email, 'alex@example.test');
  assert.match(data.summary, /Computer science graduate/);
  assert.equal(data.sections.find(section => section.id === 'experience').heading, 'WORKING EXPERIENCE');
  assert.equal(data.experience[0].title, 'Forward Deployed Engineer');
  assert.equal(data.experience[0].sub, 'Example AI');
  assert.equal(data.experience[0].dates, 'Jul 2025 - Sep 2025');
  assert.match(data.experience[0].bullets, /Built LLM-powered applications/);
  assert.equal(data.education[0].title, 'Bachelor of Computer Science');
  assert.equal(data.education[0].sub, 'Example University');
  assert.equal(data.projects.length, 2);
  assert.match(data.projects[0].bullets, /grounded answers/);
  assert.equal(data.skills.length, 2);
  assert.equal(data.skills[0].label, 'Languages');
  assert.equal(data.skills[1].value, 'Python, SQL, TypeScript');
  assert.equal(parsed.warnings.length, 0);
});

test('resolves script references by stable id or displayed heading without ambiguity', () => {
  const sections = [
    { id: 'experience', heading: 'WORKING EXPERIENCE' },
    { id: 'projects', heading: 'Selected Projects' }
  ];
  assert.equal(canonicalSectionId('Professional Experience'), 'experience');
  assert.equal(findSection(sections, 'WORK HISTORY'), sections[0]);
  assert.equal(findSection(sections, 'Selected Projects'), sections[1]);
  assert.equal(findSection(sections, 'projects'), sections[1]);
  assert.equal(findSection(sections, 'unknown'), null);
  assert.throws(() => findSection([
    { id: 'experience', heading: 'Experience' },
    { id: 'work-history', heading: 'Work History' }
  ], 'Professional Experience'), /several section|beberapa section/i);
});

test('preserves unrecognized uppercase headings as editable custom sections', () => {
  const parsed = parseResumeText(`ALEX EXAMPLE

RESEARCH EXPERIENCE
Conducted research on responsible AI systems.`);
  const custom = parsed.data.sections.find(section => section.id === 'research-experience');
  assert.ok(custom);
  assert.equal(parsed.data[custom.id], 'Conducted research on responsible AI systems.');
  assert.match(parsed.warnings[0], /section teks kustom/);
});

test('extracts PDF lines by visual position and rejects image-only documents', async () => {
  const pdfjs = {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 1,
        getPage: async () => ({
          getTextContent: async () => ({
            items: [
              { str: 'World', transform: [1, 0, 0, 1, 40, 20], width: 30 },
              { str: 'Hello', transform: [1, 0, 0, 1, 0, 20], width: 30 },
              { str: 'Next line', transform: [1, 0, 0, 1, 0, 10], width: 40 }
            ]
          })
        })
      })
    })
  };
  assert.equal(await extractPdf(new ArrayBuffer(1), pdfjs), 'Hello World\nNext line');
  const emptyPdf = { getDocument: () => ({ promise: Promise.resolve({ numPages: 0 }) }) };
  await assert.rejects(extractPdf(new ArrayBuffer(1), emptyPdf), /scan|teks/i);
});

test('extracts DOCX text and rejects empty results', async () => {
  const mammoth = { extractRawText: async () => ({ value: 'Example heading\nExample content' }) };
  assert.equal(await extractDocx(new ArrayBuffer(1), mammoth), 'Example heading\nExample content');
  await assert.rejects(extractDocx(new ArrayBuffer(1), { extractRawText: async () => ({ value: '' }) }), /tidak berisi teks/i);
});
