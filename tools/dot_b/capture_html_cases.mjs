import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..', '..');

const jsdomUrl = pathToFileURL(resolve(rootDir, 'extension/node_modules/jsdom/lib/api.js')).href;
const readabilityUrl = pathToFileURL(resolve(rootDir, 'extension/node_modules/@mozilla/readability/index.js')).href;

const { JSDOM } = await import(jsdomUrl);
const readMod = await import(readabilityUrl);
const Readability = readMod.Readability || readMod.default;

const NOISE_SELECTOR = [
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe',
  'nav', 'header', 'footer', 'aside',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
  '[aria-hidden="true"]', '[hidden]',
].join(',');

const MIN_PRIMARY_CHARS = 200;
const MIN_ARTICLE_CHARS = 120;

function normalizeWhitespace(input) {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function sha256Text(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function simulateExtensionCapture(html, url) {
  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const cleanClone = (source) => {
    const clone = source.cloneNode(true);
    for (const noisy of clone.querySelectorAll(NOISE_SELECTOR)) noisy.remove();
    return clone;
  };

  let rootEl = doc.body;
  let rootName = 'body';
  for (const selector of ['main', '[role="main"]', 'article', '[role="article"]']) {
    const candidate = doc.querySelector(selector);
    if (!candidate) continue;
    rootEl = candidate;
    rootName = candidate.tagName.toLowerCase();
    break;
  }

  let cleaned = cleanClone(rootEl);
  let textLen = (cleaned.textContent ?? '').replace(/\s+/g, ' ').trim().length;
  if (textLen < MIN_PRIMARY_CHARS && rootName !== 'body') {
    const bodyClone = cleanClone(doc.body);
    const bodyLen = (bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim().length;
    if (bodyLen > textLen) {
      cleaned = bodyClone;
      rootName = 'body';
    }
  }

  const snapshotHtml = `<!DOCTYPE html>\n${cleaned.outerHTML}`;
  const parseDom = new JSDOM(snapshotHtml, { url });
  const article = new Readability(parseDom.window.document, { charThreshold: MIN_ARTICLE_CHARS }).parse();
  const content = article?.textContent?.trim() ?? '';
  const usedFallback = content.length < MIN_ARTICLE_CHARS;
  const extractedRaw = usedFallback ? (parseDom.window.document.body?.textContent ?? '') : content;

  return {
    rootName,
    usedFallback,
    extractionMethod: usedFallback ? 'raw_dom' : 'readability',
    extensionText: normalizeWhitespace(extractedRaw),
  };
}

const fixtures = [
  {
    doc_id: 'M1-D03',
    fixture_rel: 'tools/dot_b/fixtures/m1_d03_exam_table.html',
    url: 'https://constructed.local/dot-b/m1-d03-exam-table',
  },
  {
    doc_id: 'M1-D04',
    fixture_rel: 'tools/dot_b/fixtures/m1_d04_header_list.html',
    url: 'https://constructed.local/dot-b/m1-d04-header-list',
  },
  {
    doc_id: 'M1S-D01',
    fixture_rel: 'tools/dot_b/fixtures/m1s_d01_seminar_table.html',
    url: 'https://constructed.local/dot-b/m1s-d01-seminar-table',
  },
  {
    doc_id: 'M1S-D02',
    fixture_rel: 'tools/dot_b/fixtures/m1s_d02_lost_credit_header.html',
    url: 'https://constructed.local/dot-b/m1s-d02-lost-credit-header',
  },
];

const results = {};
for (const item of fixtures) {
  const html = readFileSync(resolve(rootDir, item.fixture_rel), 'utf8');
  results[item.doc_id] = {
    fixture: item.fixture_rel,
    fixtureSha256: sha256Text(html),
    url: item.url,
    html,
    ...simulateExtensionCapture(html, item.url),
  };
}

const outPath = resolve(__dirname, 'data', 'm1_html_captures.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
console.log('Saved HTML captures to:', outPath);
for (const [k, v] of Object.entries(results)) {
  console.log(`- ${k} (${v.extractionMethod}, root=${v.rootName}):`, JSON.stringify(v.extensionText));
}
