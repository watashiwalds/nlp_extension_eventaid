import { Readability } from '@mozilla/readability';
import { MAX_DOCUMENT_CHARS } from '../../shared/constants';
import { hashText, normalizeWhitespace, truncateText } from '../../core/text';
import { newId } from '../../core/ids';
import type { NormalizedDocument } from '../../shared/contracts';
import type { CapturePayload } from '../../shared/messages';

/** Phần trăm/URL tối thiểu để coi là đọc được. */
const MIN_ARTICLE_CHARS = 120;

export interface ParseResult {
  document: NormalizedDocument;
  usedFallback: boolean;
}

function buildDocument(input: {
  source: NormalizedDocument['source'];
  title: string;
  text: string;
  url?: string;
  method: NormalizedDocument['extractionMethod'];
  selection?: string;
}): NormalizedDocument {
  const normalized = normalizeWhitespace(input.text);
  const limited = truncateText(normalized, MAX_DOCUMENT_CHARS);
  return {
    documentId: newId('doc'),
    source: input.source,
    title: input.title.trim() || 'Không có tiêu đề',
    text: limited.text,
    ...(input.url ? { sourceUrl: input.url } : {}),
    capturedAt: new Date().toISOString(),
    extractionMethod: input.method,
    contentHash: hashText(limited.text),
    truncated: limited.truncated,
    charCount: normalized.length,
    ...(input.selection ? { selection: input.selection } : {}),
  };
}

export interface ParseOptions {
  /** Người dùng chủ động bỏ qua Readability (VĐ-01). */
  forceRaw?: boolean;
}

/** Giữ ranh giới ô (' | ') và hàng ('\n') của bảng dữ liệu để tránh dính chữ (ISSUE-CAP-01). */
function formatTables(doc: Document): void {
  for (const table of doc.querySelectorAll('table')) {
    for (const tr of table.querySelectorAll('tr')) {
      const cells = Array.from(tr.querySelectorAll('th, td'));
      for (const [idx, cell] of cells.entries()) {
        const trimmed = (cell.textContent ?? '').trim();
        cell.textContent = trimmed + (idx < cells.length - 1 ? ' | ' : '\n');
      }
    }
  }
}

function isNavHeader(header: Element): boolean {
  const role = header.getAttribute('role');
  if (role === 'banner' || role === 'navigation') return true;
  if (header.querySelector('nav, [role="navigation"], [role="banner"]')) return true;
  const links = header.querySelectorAll('a');
  const text = (header.textContent ?? '').trim();
  if (text.length === 0) return true;
  let linkTextLen = 0;
  for (const a of links) linkTextLen += (a.textContent ?? '').trim().length;
  if (links.length >= 2 && (linkTextLen / text.length > 0.4 || text.length < 50)) return true;
  return false;
}

/** Chuyển <header> nội dung thành <div> (và đưa vào <main>/<article> nếu nằm ngoài) để Readability không lột bỏ mốc ngày/tiêu đề (ISSUE-CAP-02). */
function preserveContentHeaders(doc: Document): void {
  const mainContainer = doc.querySelector('main, article');
  for (const h of doc.querySelectorAll('header')) {
    if (isNavHeader(h)) {
      h.remove();
    } else {
      const div = doc.createElement('div');
      div.className = 'content-header';
      div.innerHTML = h.innerHTML;
      if (mainContainer && !mainContainer.contains(h)) {
        h.remove();
        mainContainer.prepend(div);
      } else {
        h.replaceWith(div);
      }
    }
  }
}

/** Ghép tiêu đề với nội dung bài viết khi Readability bóc h1 ra làm title (ISSUE-CAP-02). */
function combineTitleAndContent(title: string, content: string): string {
  const t = title.trim();
  const c = content.trim();
  if (!t) return c;
  if (!c) return t;
  const firstLine = c.split('\n')[0]?.trim() ?? '';
  if (firstLine.toLowerCase() === t.toLowerCase() || c.toLowerCase().startsWith(t.toLowerCase())) {
    return c;
  }
  return `${t}\n\n${c}`;
}

/**
 * Chuẩn hoá nội dung trang: ưu tiên Readability, thất bại thì rơi về DOM thô.
 * Vùng bôi đen được ưu tiên hơn Readability (theo AGENTS.md §4).
 * `forceRaw` bỏ qua Readability để lấy toàn bộ DOM theo yêu cầu người dùng.
 */
export function parseCapture(payload: CapturePayload, options: ParseOptions = {}): ParseResult {
  const selection = normalizeWhitespace(payload.selection);
  if (selection.length > 0) {
    return {
      document: buildDocument({
        source: 'selection',
        title: payload.title,
        text: selection,
        url: payload.url,
        method: 'selection',
        selection,
      }),
      usedFallback: false,
    };
  }

  const dom = new DOMParser().parseFromString(payload.html, 'text/html');
  formatTables(dom);
  preserveContentHeaders(dom);

  let text = '';
  let title = payload.title;
  let usedFallback = true;

  if (!options.forceRaw) {
    try {
      const article = new Readability(dom, { charThreshold: MIN_ARTICLE_CHARS }).parse();
      const content = article?.textContent?.trim() ?? '';
      if (content.length >= MIN_ARTICLE_CHARS) {
        title = article?.title || payload.title;
        text = combineTitleAndContent(title, content);
        usedFallback = false;
      }
    } catch (error) {
      console.warn('[capture] Readability thất bại, dùng DOM thô', error);
    }
  }

  if (usedFallback) {
    const rawContent = dom.body?.textContent ?? '';
    text = combineTitleAndContent(title, rawContent);
  }

  return {
    document: buildDocument({
      source: 'web_page',
      title,
      text,
      url: payload.url,
      method: usedFallback ? 'raw_dom' : 'readability',
    }),
    usedFallback,
  };
}

/** Dán văn bản tay — dùng khi trang chặn quyền đọc hoặc chỉ có nội dung trong email/PDF. */
export function parsePastedText(title: string, text: string): NormalizedDocument {
  return buildDocument({
    source: 'paste',
    title: title.trim() || 'Văn bản dán tay',
    text,
    method: 'paste',
  });
}
