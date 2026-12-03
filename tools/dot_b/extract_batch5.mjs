import { readFileSync, writeFileSync } from 'node:fs';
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
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractExtensionText(html, url) {
  const dom = new JSDOM(html, { url });
  const doc = dom.window.document;

  const cleanClone = (source) => {
    const clone = source.cloneNode(true);
    for (const noisy of clone.querySelectorAll(NOISE_SELECTOR)) noisy.remove();
    return clone;
  };

  let rootEl = doc.body;
  let rootName = 'body';
  if (!rootEl) return { rootName: 'empty', extractionMethod: 'raw_dom', extensionText: '' };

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
    const bodyLen = (bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim().length;
    if (bodyLen > textLen) {
      cleaned = bodyClone;
      rootName = 'body';
    }
  }

  const snapshotHtml = `<!DOCTYPE html>\n${cleaned.outerHTML}`;
  const parseDom = new JSDOM(snapshotHtml, { url });
  let content = '';
  try {
    const article = new Readability(parseDom.window.document, { charThreshold: 120 }).parse();
    content = article?.textContent?.trim() ?? '';
  } catch {
    content = '';
  }
  const usedFallback = content.length < 120;
  const extractedRaw = usedFallback ? (parseDom.window.document.body?.textContent ?? '') : content;
  return {
    title: doc.title?.trim() ?? '',
    rootName,
    extractionMethod: usedFallback ? 'raw_dom' : 'readability',
    extensionText: normalizeWhitespace(extractedRaw),
  };
}

const batchName = process.argv[2] || 'batch5';
const manifest = JSON.parse(readFileSync(resolve(__dirname, `raw_sources/${batchName}_manifest.json`), 'utf8'));
const extracted = [];
for (const entry of manifest) {
  const html = readFileSync(entry.html_file, 'utf8');
  const res = extractExtensionText(html, entry.url);
  if (res.extensionText.length < 80) {
    console.log(`SKIP SHORT [${entry.id}] (${res.extensionText.length} chars) ${entry.url}`);
    continue;
  }
  extracted.push({
    id: entry.id,
    url: entry.url,
    title: res.title,
    rootName: res.rootName,
    extractionMethod: res.extractionMethod,
    charCount: res.extensionText.length,
    extensionText: res.extensionText,
  });
}

const outJson = resolve(__dirname, `raw_sources/${batchName}_extracted.json`);
writeFileSync(outJson, JSON.stringify(extracted, null, 2), 'utf8');
const summaryTxt = extracted.map(e => `=== ${e.id} | ${e.url} | ${e.extractionMethod}/${e.rootName} | len=${e.charCount} ===\n${e.extensionText.slice(0, 2200)}\n`).join('\n');
writeFileSync(resolve(__dirname, `raw_sources/${batchName}_snippets.txt`), summaryTxt, 'utf8');
console.log(`Extracted ${extracted.length} ${batchName} pages.`);
