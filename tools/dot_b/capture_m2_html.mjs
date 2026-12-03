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

function normalizeWhitespace(input) {
  return input.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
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
  if (textLen < 200 && rootName !== 'body') {
    const bodyClone = cleanClone(doc.body);
    if ((bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim().length > textLen) {
      cleaned = bodyClone;
      rootName = 'body';
    }
  }
  const snapshotHtml = `<!DOCTYPE html>\n${cleaned.outerHTML}`;
  const parseDom = new JSDOM(snapshotHtml, { url });
  const article = new Readability(parseDom.window.document, { charThreshold: 120 }).parse();
  const content = article?.textContent?.trim() ?? '';
  const usedFallback = content.length < 120;
  const extractedRaw = usedFallback ? (parseDom.window.document.body?.textContent ?? '') : content;
  return { rootName, usedFallback, extractionMethod: usedFallback ? 'raw_dom' : 'readability', extensionText: normalizeWhitespace(extractedRaw) };
}

const fixtures = [
  { key: 'M2-DEV-HTML-MAINT', fixture_rel: 'tools/dot_b/fixtures/m2_dev_table_maintenance.html', url: 'https://constructed.local/dot-b/m2-dev-maint' },
  { key: 'M2-TF-HTML-GRAD', fixture_rel: 'tools/dot_b/fixtures/m2_tf_table_grading.html', url: 'https://constructed.local/dot-b/m2-tf-grad' },
  { key: 'M2-TF-HTML-VISIT', fixture_rel: 'tools/dot_b/fixtures/m2_tf_header_lost_visit.html', url: 'https://constructed.local/dot-b/m2-tf-visit' },
  { key: 'M2-TF-HTML-LAB', fixture_rel: 'tools/dot_b/fixtures/m2_tf_header_lost_lab.html', url: 'https://constructed.local/dot-b/m2-tf-lab' },
];

const results = {};
for (const item of fixtures) {
  const html = readFileSync(resolve(rootDir, item.fixture_rel), 'utf8');
  results[item.key] = { fixture: item.fixture_rel, fixtureSha256: sha256Text(html), url: item.url, ...simulateExtensionCapture(html, item.url) };
}

const outPath = resolve(__dirname, 'data', 'm2_html_captures.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(results, null, 2), 'utf8');
console.log('Saved M2 HTML captures:', Object.keys(results));
