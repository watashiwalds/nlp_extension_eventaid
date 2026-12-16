import { DOCUMENT_PREVIEW_CHARS, FILTER_DECISION_TEXT, METHOD_TEXT } from '../../shared/constants';
import type { FilterMode, NormalizedDocument } from '../../shared/contracts';
import { unlinkedDocuments } from '../../core/documents';
import { sortEvents } from '../../core/events';
import { endpointOrigin } from '../../core/inference/provider-choice';
import type { AppState } from '../store';
import { activeDocument } from '../store';
import {
  badge,
  emptyState,
  escapeAttr,
  escapeHtml,
  icon,
  primaryButton,
  secondaryButton,
  sectionHeader,
} from '../components';
import { formatCharCount, hostnameOf, paragraphs } from '../format';
import { eventCard } from './event-card';

const SCREENING_HINT: Record<Exclude<FilterMode, 'off'>, string> = {
  report: 'Chế độ chỉ báo cáo: vẫn trích xuất toàn bộ, chỉ ghi nhận kết luận.',
  screen: 'Bỏ qua lần gọi LLM khi chắc chắn không có nội dung công việc.',
};

function formatLatency(ms: number): string {
  if (ms <= 0) return '';
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1).replace('.', ',')} s`;
}

/** Checkbox sàng lọc: ẩn khi chế độ `off` hoặc nguồn là vùng chọn/văn bản dán (Q2). */
function screeningToggle(state: AppState, doc: NormalizedDocument): string {
  const mode = state.contentFilter.mode;
  if (mode === 'off') return '';
  if (doc.source === 'selection' || doc.source === 'paste') return '';
  return `<label class="check screening-toggle">
      <input type="checkbox" data-action="toggle-filter-screen" ${
        state.filterScreenEnabled ? 'checked' : ''
      }>
      <span>Sàng lọc nội dung trước khi trích xuất</span>
    </label>
    <p class="field__hint">${escapeHtml(SCREENING_HINT[mode])} Bước sàng lọc chạy trên máy bạn; LLM vẫn nhận toàn văn.</p>`;
}

/** Dòng kết luận của lần trích gần nhất + nút chạy lại toàn bộ khi đã bị bỏ qua. */
function screeningResult(state: AppState, doc: NormalizedDocument): string {
  const summary = state.lastExtraction;
  if (!summary || summary.documentId !== doc.documentId || !summary.filterDecision) return '';
  const decision = summary.filterDecision;
  const latency = formatLatency(summary.filterLatencyMs);
  const skipped = decision === 'no_event' && summary.savedCount === 0 && !summary.filterNote;

  if (!summary.filterApplied && summary.filterNote) {
    return `<p class="alert alert--warning">${icon('alert')} ${escapeHtml(summary.filterNote)}${
      latency ? ` · ${escapeHtml(latency)}` : ''
    }</p>`;
  }

  const details: string[] = [];
  if (decision === 'has_event') {
    details.push(`${summary.filterEvidenceCount}/${summary.filterTotalSentences} câu giao việc`);
  } else if (decision === 'no_event' && summary.filterConfidence !== null) {
    details.push(`chắc chắn ${Math.round(summary.filterConfidence * 100)}%`);
  }
  if (summary.filterNote) details.push(summary.filterNote);
  else if (skipped) details.push('đã bỏ qua lần gọi LLM');
  else details.push('đã trích xuất toàn bộ');
  if (latency) details.push(latency);

  const action = skipped
    ? secondaryButton(
        'extract-events-all',
        'Trích xuất toàn bộ',
        'scan',
        state.extraction ? 'disabled' : '',
      )
    : '';

  return `<div class="screening-result">
      <p class="muted small"><strong>Sàng lọc:</strong> ${escapeHtml(
        FILTER_DECISION_TEXT[decision].toLowerCase(),
      )} · ${escapeHtml(details.join(' · '))}</p>
      ${action}
    </div>`;
}

function formatCapturedAt(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function advancedStatusStrip(state: AppState): string {
  const origin = endpointOrigin(state.llm.endpoint) ?? '';
  const aiLabel =
    state.llm.provider === 'openai-compatible'
      ? origin.includes('googleapis.com')
        ? 'AI: Google Gemini'
        : `AI: ${origin.replace(/^https?:\/\//, '') || 'Từ xa'}`
      : 'AI: Máy cá nhân (llama-server 8080)';
  const filterName = state.contentFilter.endpoint.includes(':8082') ? 'TF-IDF + NB' : 'PhoBERT';
  const filterLabel =
    state.contentFilter.mode === 'off'
      ? `${filterName}: Tắt`
      : state.contentFilter.mode === 'screen'
        ? `${filterName}: Sàng lọc tự động (skip)`
        : `${filterName}: Báo cáo (report)`;
  return `<div class="status-strip" style="cursor: default;">
    <span class="status-strip__items">
      <span class="status-strip__pill">${escapeHtml(aiLabel)}</span>
      <span class="status-strip__pill">${escapeHtml(filterLabel)}</span>
    </span>
    <button type="button" class="link-btn" data-action="tab" data-tab="settings">Đổi Cài đặt ${icon('chevron')}</button>
  </div>`;
}

/** Nút chọn nguồn: Trang hiện tại hoặc Dán văn bản */
function sourcePicker(state: AppState): string {
  const mode = state.captureSourceMode;
  return `<div class="source-picker" role="tablist" aria-label="Chọn nguồn nội dung">
    <button type="button" class="source-picker__btn ${mode === 'active_tab' ? 'source-picker__btn--active' : ''}" data-action="set-capture-source" data-source="active_tab">
      ${icon('link')}
      <span>Trang web hiện tại</span>
    </button>
    <button type="button" class="source-picker__btn ${mode === 'paste' ? 'source-picker__btn--active' : ''}" data-action="set-capture-source" data-source="paste">
      ${icon('document')}
      <span>Dán văn bản thủ công</span>
    </button>
  </div>`;
}

function pageInitial(doc: NonNullable<ReturnType<typeof activeDocument>>): string {
  const source = doc.sourceUrl ? hostnameOf(doc.sourceUrl) : doc.title;
  const char = source.replace(/^www\./i, '').trim().charAt(0).toUpperCase();
  return char || 'E';
}

/** Thẻ nguồn nội dung trang hiện tại */
function activeTabSourceCard(state: AppState): string {
  const rawDoc = activeDocument(state);
  const doc =
    rawDoc && rawDoc.source !== 'paste' && rawDoc.source !== 'selection' ? rawDoc : null;
  const busy = Boolean(state.extraction);
  const host = doc?.sourceUrl
    ? `${icon('link')} <span class="source-card__url" title="${escapeAttr(doc.sourceUrl)}">${escapeHtml(doc.sourceUrl)}</span>`
    : 'Trang nội bộ';

  return `<div class="source-card">
    <div class="source-card__info">
      ${doc ? `
        <div class="page-preview">
          <div class="favicon">${escapeHtml(pageInitial(doc))}</div>
          <div style="min-width:0; flex:1;">
            <h3 class="source-card__title">${escapeHtml(doc.title || 'Trang không có tiêu đề')}</h3>
            <p class="source-card__meta">${host}</p>
          </div>
        </div>
        <div class="source-card__badges">
          ${badge(METHOD_TEXT[doc.extractionMethod], doc.extractionMethod === 'raw_dom' ? 'warning' : 'info')}
          <span class="muted small">${formatCharCount(doc.charCount)}</span>
          ${doc.capturedAt ? `<span class="muted small">· Đọc lúc ${formatCapturedAt(doc.capturedAt)}</span>` : ''}
        </div>
        ${screeningToggle(state, doc)}
        ${screeningResult(state, doc)}
      ` : `
        <div class="page-preview">
          <div class="favicon">✦</div>
          <div style="min-width:0; flex:1;">
            <h3 class="source-card__title">Sẵn sàng đọc tab đang mở</h3>
            <p class="source-card__meta">Hệ thống sẽ dùng Mozilla Readability để trích xuất nội dung bài viết và tìm sự kiện.</p>
          </div>
        </div>
      `}
    </div>
    <div class="source-card__cta">
      <button type="button" class="btn btn--primary btn--large" data-action="scan-and-extract" ${busy ? 'disabled' : ''}>
        ${icon('scan')}
        <span>${doc ? 'Quét lại trang & Tìm lịch trình' : 'Quét trang & Tìm lịch trình'}</span>
      </button>
    </div>
  </div>`;
}

/** Form dán văn bản thủ công */
function pasteSourceCard(state: AppState): string {
  const busy = Boolean(state.extraction);
  const draftTitle = state.pasteDraft?.title ?? '';
  const draftText = state.pasteDraft?.text ?? '';
  return `<div class="source-card">
    <form id="paste-form" class="form" novalidate>
      <div class="field">
        <label class="field__label" for="paste-title">Tiêu đề (tùy chọn)</label>
        <input class="input" id="paste-title" name="title" value="${escapeAttr(draftTitle)}" placeholder="Ví dụ: Email thông báo bảo vệ đồ án" maxlength="120">
      </div>
      <div class="field">
        <label class="field__label" for="paste-text">Nội dung văn bản <span class="required">*</span></label>
        <textarea class="input input--textarea" id="paste-text" name="text" rows="6" placeholder="Dán nội dung email, thông báo hoặc tài liệu cần tìm sự kiện vào đây…" required>${escapeHtml(draftText)}</textarea>
      </div>
      <div class="form__actions">
        <button type="submit" class="btn btn--primary btn--large" ${busy ? 'disabled' : ''}>
          ${icon('scan')} <span>Phân tích văn bản này</span>
        </button>
        <button type="button" class="btn btn--secondary" data-action="save-paste-only" ${busy ? 'disabled' : ''}>
          ${icon('check')} <span>Chỉ lưu văn bản</span>
        </button>
      </div>
    </form>
  </div>`;
}

/** Khối tiến trình 3 bước + skeleton (State 2) */
function extractionProgressCard(state: AppState): string {
  const progress = state.extraction;
  if (!progress) return '';
  const counter = progress.chunkCount ? `<span class="muted small">Đoạn ${progress.chunkIndex}/${progress.chunkCount}</span>` : '';
  const isFilter = progress.stage.toLowerCase().includes('sàng lọc');
  const isLlm = progress.chunkCount > 0 || progress.stage.toLowerCase().includes('trích');
  return `<section class="card extraction-card" role="status" aria-live="polite">
    <div class="steps-bar">
      <div class="step-item step-item--done"><span>1. Đọc trang</span><div class="step-line"></div></div>
      <div class="step-item ${isFilter ? 'step-item--active' : isLlm ? 'step-item--done' : ''}"><span>2. Sàng lọc</span><div class="step-line"></div></div>
      <div class="step-item ${isLlm ? 'step-item--active' : ''}"><span>3. Trích lịch</span><div class="step-line"></div></div>
    </div>
    <div class="extraction-card__head">
      <span class="spinner"></span>
      <div><strong>${escapeHtml(progress.stage)}</strong> ${counter}</div>
      <button type="button" class="btn btn--small btn--danger-ghost" data-action="cancel-extraction">Huỷ</button>
    </div>
    <div class="skeleton"></div>
  </section>`;
}

/** Danh sách sự kiện thuộc tài liệu vừa trích xuất (State 3 - Inline results) */
function inlineResultsBlock(state: AppState): string {
  const doc = activeDocument(state);
  const summary = state.lastExtraction;
  if (!doc || !summary || summary.documentId !== doc.documentId) return '';

  // Chỉ hiển thị kết quả của lượt trích xuất hiện tại; sự kiện chưa lưu ở phiên cũ xem ở tab Sự kiện -> Chưa lưu
  const docEvents =
    summary.eventIds && summary.eventIds.length > 0
      ? sortEvents(state.events.filter((e) => summary.eventIds!.includes(e.id)))
      : [];

  if (summary && summary.documentId === doc.documentId && summary.savedCount === 0 && !state.extraction) {
    if (summary.filterDecision === 'no_event' && summary.filterApplied) {
      return `<section id="inline-extraction-results" class="card">${emptyState({
        iconName: 'check',
        title: 'Nội dung không chứa lịch trình',
        description: `Mô hình PhoBERT sàng lọc cho thấy tài liệu này không liên quan đến công việc hay sự kiện (${summary.filterEvidenceCount}/${summary.filterTotalSentences} câu).`,
        actions: secondaryButton('extract-events-all', 'Vẫn phân tích bằng LLM', 'scan'),
      })}</section>`;
    }

    if (summary.duplicateCount && summary.duplicateCount > 0) {
      return `<section id="inline-extraction-results" class="card">${emptyState({
        iconName: 'check',
        title: 'Tất cả sự kiện đã được lưu trước đó',
        description: `Đã phát hiện ${summary.duplicateCount} sự kiện trong tài liệu nhưng tất cả đều trùng lặp với danh sách đã có trong hệ thống.`,
        actions: secondaryButton('goto-events', 'Xem danh sách Sự kiện', 'calendar'),
      })}</section>`;
    }

    return `<section id="inline-extraction-results" class="card">${emptyState({
      iconName: 'calendar',
      title: 'Không phát hiện thấy sự kiện nào',
      description: 'Mô hình AI đã phân tích toàn bộ văn bản nhưng không tìm thấy thông tin lịch trình hay thời hạn nào.',
      actions: primaryButton('new-event', 'Tạo sự kiện thủ công', 'plus'),
    })}</section>`;
  }

  if (docEvents.length === 0) return '';

  const pendingCount = docEvents.filter((e) => e.status === 'nhap').length;
  const approvedCount = docEvents.filter((e) => e.status === 'dang_theo_doi').length;

  return `<section id="inline-extraction-results" class="card">
    <div class="section-header">
      <div>
        <h2 class="card__title">Sự kiện vừa trích xuất (${docEvents.length})</h2>
        <p class="card__sub">${pendingCount > 0 ? `${pendingCount} chờ lưu vào lịch · ` : ''}${approvedCount} chưa hoàn thành</p>
      </div>
      <div class="section-header__actions">
        ${
          pendingCount >= 2
            ? `<button type="button" class="btn btn--small btn--primary" data-action="save-all-unsaved" data-doc-id="${escapeAttr(doc.documentId)}">${icon('check')}<span>Lưu tất cả (${pendingCount})</span></button>`
            : ''
        }
        <button type="button" class="link-btn" data-action="new-event" data-doc-id="${escapeAttr(doc.documentId)}">+ Tạo thủ công</button>
      </div>
    </div>
    <div class="event-list">
      ${docEvents.map((event) => eventCard(event, state, { selectable: false, selected: false, suggestions: [] })).join('')}
    </div>
  </section>`;
}

/** Export khối Tùy chọn nâng cao để hiển thị trong Cài đặt */
export function advancedOptionsSection(state: AppState): string {
  const doc = activeDocument(state);
  const isOpen = state.advancedOptionsOpen;
  const busy = Boolean(state.extraction);
  const summary = state.lastExtraction;
  const filterInfo = summary && doc && summary.documentId === doc.documentId
    ? `<div class="callout callout--info">
        <p class="small"><strong>PhoBERT Sàng lọc:</strong> Quyết định <code>${escapeHtml(summary.filterDecision ?? 'none')}</code> · ${summary.filterEvidenceCount}/${summary.filterTotalSentences} câu TASK · Độ trễ: ${formatLatency(summary.filterLatencyMs)} ${summary.filterNote ? `(${escapeHtml(summary.filterNote)})` : ''}</p>
      </div>`
    : '';

  return `<section class="card accordion-card">
    <button type="button" class="accordion-header" data-action="toggle-advanced-options" aria-expanded="${isOpen}">
      <span class="accordion-title">${icon('chevron')} Tùy chọn nâng cao & Kỹ thuật (Debug)</span>
      <span class="muted small">${isOpen ? 'Đóng' : 'Mở rộng'}</span>
    </button>
    ${isOpen ? `<div class="accordion-body">
      ${advancedStatusStrip(state)}
      ${filterInfo}
      ${doc ? `
        ${doc.extractionMethod === 'raw_dom' ? `<p class="alert alert--warning">${icon('alert')} Nội dung đang lấy toàn bộ phần chữ trên trang (tự động dự phòng hoặc do bạn chọn), nên có thể kèm menu và quảng cáo. Nếu bị nhiễu, hãy bôi đen phần cần lấy rồi quét lại; nếu phần nội dung chính bị bỏ sót, dùng nút “Quét lại toàn trang (Raw DOM)”.</p>` : ''}
        <div class="field">
          <label class="field__label">Nội dung văn bản đã đọc (${formatCharCount(doc.charCount)})</label>
          <div class="doc-text ${state.expandedDocument ? 'doc-text--expanded' : ''}">${paragraphs(doc.text.slice(0, state.expandedDocument ? undefined : DOCUMENT_PREVIEW_CHARS))}</div>
          <button type="button" class="link-btn" data-action="toggle-document">${state.expandedDocument ? 'Thu gọn văn bản' : 'Xem toàn bộ văn bản'}</button>
        </div>
        <div class="form__actions">
          <button type="button" class="btn btn--small btn--ghost" data-action="capture-raw" ${busy ? 'disabled' : ''}>
            ${icon('layers')} <span>Quét lại toàn trang (Raw DOM)</span>
          </button>
          <button type="button" class="btn btn--small btn--ghost" data-action="extract-events" ${busy ? 'disabled' : ''}>
            ${icon('scan')} <span>Chỉ chạy AI (không quét lại)</span>
          </button>
          <button type="button" class="btn btn--small btn--danger-ghost" data-action="delete-document" ${busy ? 'disabled' : ''}>
            ${icon('trash')} <span>Xóa tài liệu này</span>
          </button>
        </div>
      ` : '<p class="muted small">Chưa có tài liệu nào được nạp.</p>'}
    </div>` : ''}
  </section>`;
}

function cleanupRow(state: AppState): string {
  const unlinked = unlinkedDocuments(state.documents, state.events);
  if (unlinked.length === 0) return '';
  return `<section id="unlinked-documents-list" class="card">
    <div class="section-header">
      <div>
        <h2 class="card__title">Nội dung đã quét chưa dùng (${unlinked.length})</h2>
        <p class="card__sub">Bấm vào để trích xuất lại hoặc xoá bớt.</p>
      </div>
      <button type="button" class="btn btn--small btn--danger-ghost" data-action="delete-unlinked-documents">
        ${icon('trash')}<span>Xoá tất cả</span>
      </button>
    </div>
    <div class="doc-history-list">
      ${unlinked
        .map(
          (doc) => `<div class="doc-history-row ${doc.documentId === state.activeDocumentId ? 'doc-history-row--active' : ''}">
            <button type="button" class="doc-history-row__main" data-action="select-document-item" data-id="${escapeAttr(doc.documentId)}">
              <span class="doc-history-row__title">${escapeHtml(doc.title || 'Trang không có tiêu đề')}</span>
              <span class="muted small">${formatCharCount(doc.charCount)} · ${escapeHtml(METHOD_TEXT[doc.extractionMethod])}</span>
            </button>
            <button type="button" class="icon-btn icon-btn--danger" data-action="delete-document-item" data-id="${escapeAttr(doc.documentId)}" title="Xoá nội dung này" aria-label="Xoá nội dung này">${icon('trash')}</button>
          </div>`,
        )
        .join('')}
    </div>
  </section>`;
}

export function captureView(state: AppState): string {
  return `<div class="stack">
    <section class="card">
      ${sectionHeader('Tìm lịch trình')}
      ${sourcePicker(state)}
      ${state.captureSourceMode === 'paste' ? pasteSourceCard(state) : activeTabSourceCard(state)}
    </section>
    ${extractionProgressCard(state)}
    ${inlineResultsBlock(state)}
    ${cleanupRow(state)}
  </div>`;
}
