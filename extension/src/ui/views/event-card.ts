import {
  LABEL_TEXT,
  STATUS_TEXT,
  UNCERTAIN_TEXT,
} from '../../shared/constants';
import type { DateTimeRef, Event } from '../../shared/contracts';
import {
  classifyEventDisplayKind,
  isOngoing,
  isOverdue,
  nextStatusOptions,
} from '../../core/events';
import type { EventDisplayKind } from '../../core/events';
import { formatDate, formatDateDmy, formatDateTimeLong, formatDuration, relativeDayLabel } from '../../core/dates';
import { DUPLICATE_REASON_TEXT, isSummaryRedundant } from '../../core/extraction/similar';
import type { DuplicateSuggestion } from '../../core/extraction/similar';
import type { AppState } from '../store';
import {
  badge,
  chip,
  escapeAttr,
  escapeHtml,
  icon,
} from '../components';
import { shorten } from '../format';

const STATUS_ACTION_LABEL: Record<string, string> = {
  dang_theo_doi: 'Chưa hoàn thành',
  hoan_thanh: '✓ Đã xong',
  nhap: 'Chuyển về chưa lưu',
};

export interface EventCardOptions {
  /** Chế độ Duyệt nháp: hiện checkbox chọn. */
  selectable: boolean;
  selected: boolean;
  /** Gợi ý gần trùng đã lọc theo “Giữ cả hai”. */
  suggestions: DuplicateSuggestion[];
}

function profileNames(event: Event, state: AppState): string[] {
  return event.relatedProfiles
    .map((id) => state.profiles.find((profile) => profile.id === id)?.name)
    .filter((name): name is string => Boolean(name));
}

function dateRefHtml(ref: DateTimeRef | null, fallback = ''): string {
  if (!ref) return escapeHtml(fallback) || '<span class="warn-text">Chưa xác định</span>';
  if (ref.value) return escapeHtml(formatDateTimeLong(ref.value));
  if (ref.date) {
    const source = ref.raw ? ` <span class="muted small">(nguồn: ${escapeHtml(ref.raw)})</span>` : '';
    return `${escapeHtml(formatDate(ref.date))} <span class="muted small">· chưa rõ giờ</span>${source}`;
  }
  if (ref.raw) {
    return `<span class="warn-text">Chưa xác định</span> <span class="muted small">(nguồn: ${escapeHtml(ref.raw)})</span>`;
  }
  return escapeHtml(fallback) || '<span class="warn-text">Chưa xác định</span>';
}

function suggestionDate(event: Event): string {
  const start = event.start.value ?? event.start.date;
  return start ? formatDate(start) : 'chưa có thời điểm';
}

function duplicateBlock(event: Event, suggestions: DuplicateSuggestion[]): string {
  if (suggestions.length === 0) return '';
  return `<div class="detail-block">
    <h4>Có thể trùng</h4>
    <ul class="suggest-list">
      ${suggestions
        .map(
          (suggestion) => `<li>
            <div class="suggest-list__head">
              <strong>${escapeHtml(suggestion.event.title)}</strong>
              <span class="muted small">${escapeHtml(suggestionDate(suggestion.event))}${
                suggestion.event.sources[0] ? ` · ${escapeHtml(shorten(suggestion.event.sources[0].title, 40))}` : ''
              }</span>
            </div>
            <div class="chips">${suggestion.reasons
              .map((reason) => chip(DUPLICATE_REASON_TEXT[reason]))
              .join('')}</div>
            <div class="suggest-list__actions">
              <button type="button" class="btn btn--small btn--secondary" data-action="open-duplicate" data-id="${escapeAttr(
                suggestion.event.id,
              )}">Mở bản kia</button>
              <button type="button" class="btn btn--small btn--secondary" data-action="keep-both-duplicates" data-id="${escapeAttr(
                event.id,
              )}" data-other-id="${escapeAttr(suggestion.event.id)}">Giữ cả hai</button>
              ${
                event.status === 'nhap'
                  ? `<button type="button" class="btn btn--small btn--danger-ghost" data-action="delete-event" data-id="${escapeAttr(
                      event.id,
                    )}">Xoá bản này</button>`
                  : ''
              }
            </div>
          </li>`,
        )
        .join('')}
    </ul>
  </div>`;
}

function quoteSection(event: Event): string {
  const withQuote = event.sources.filter((s) => Boolean(s.quote?.trim()));
  const withUrl = event.sources.filter((s) => Boolean(s.url));
  if (withQuote.length === 0 && withUrl.length === 0) return '';

  const quotes = withQuote
    .map((source) => {
      const quote = source.quote!.trim();
      const body =
        quote.length > 220
          ? `<details class="source-quote">
              <summary>Xem trích dẫn đầy đủ (${quote.length} ký tự)</summary>
              <blockquote>${escapeHtml(quote)}</blockquote>
            </details>`
          : `<blockquote class="event-quote">${escapeHtml(quote)}</blockquote>`;
      const link = source.url
        ? `<div class="source-ref__head">${icon('link')}<a href="${escapeAttr(source.url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(shorten(source.title, 60))}</a></div>`
        : '';
      return `${link}${body}`;
    })
    .join('');

  if (quotes) return quotes;
  return withUrl
    .map(
      (source) =>
        `<div class="source-ref__head">${icon('link')}<a href="${escapeAttr(source.url!)}" target="_blank" rel="noreferrer noopener">${escapeHtml(shorten(source.title, 60))}</a></div>`,
    )
    .join('');
}

function eventDetail(event: Event, state: AppState, suggestions: DuplicateSuggestion[]): string {
  const names = profileNames(event, state);
  const hasEnd = Boolean(
    event.end?.value || event.end?.date || event.end?.raw || event.durationMinutes,
  );
  const endText =
    event.end?.value || event.end?.date || event.end?.raw
      ? dateRefHtml(event.end)
      : event.durationMinutes
        ? escapeHtml(`Kéo dài ${formatDuration(event.durationMinutes)}`)
        : '';
  const isClosed = event.status === 'hoan_thanh' || event.status === 'huy';
  const uncertain = isClosed ? [] : event.validation.uncertain;
  const visibleSummary = event.summary.filter((line) => !isSummaryRedundant(event.title, line));
  const quotesHtml = quoteSection(event);
  const kindInfo = KIND_BADGE[classifyEventDisplayKind(event)];
  const metaChips = [
    `<span class="badge badge--sub ${kindInfo.cls}">${kindInfo.label}</span>`,
    chip(LABEL_TEXT[event.label], 'label'),
    ...event.tags.map((tag) => chip(tag, 'label')),
    ...names.map((name) => chip(name)),
  ].join('');

  return `<div class="event-detail">
    <dl class="detail-grid">
      <div><dt>Bắt đầu</dt><dd>${dateRefHtml(event.start)}</dd></div>
      ${hasEnd ? `<div><dt>Kết thúc</dt><dd>${endText}</dd></div>` : ''}
    </dl>

    ${quotesHtml ? `<div class="detail-block">${quotesHtml}</div>` : ''}

    ${metaChips ? `<div class="detail-block"><div class="chips">${metaChips}</div></div>` : ''}

    ${
      visibleSummary.length > 0
        ? `<div class="detail-block">
            <h4>Tóm tắt</h4>
            <ul class="bullets">${visibleSummary.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
          </div>`
        : ''
    }

    ${
      uncertain.length > 0
        ? `<div class="detail-block">
            <h4>Cần kiểm tra</h4>
            <div class="chips">${uncertain
              .map((code) => badge(UNCERTAIN_TEXT[code] ?? code, 'warning'))
              .join('')}</div>
          </div>`
        : ''
    }

    ${event.status === 'nhap' ? duplicateBlock(event, suggestions) : ''}

    <div class="event-detail__actions">
      ${nextStatusOptions(event)
        .filter((status) => (event.status === 'hoan_thanh' || event.status === 'huy') && status === 'dang_theo_doi')
        .map(
          (status) =>
            `<button type="button" class="btn btn--small btn--secondary" data-action="set-status" data-status="${status}" data-id="${escapeAttr(event.id)}">Mở lại (${escapeHtml(
              STATUS_ACTION_LABEL[status] ?? STATUS_TEXT[status],
            )})</button>`,
        )
        .join('')}
      <button type="button" class="btn btn--small btn--secondary" data-action="open-gcal" data-id="${escapeAttr(event.id)}" ${
        event.start.value || event.start.date
          ? 'title="Mở biểu mẫu tạo sự kiện trên Google Calendar (cần xác nhận lưu trên Google)"'
          : 'disabled title="Cần bổ sung ngày trước khi mở Google Calendar"'
      }>${icon('link')}<span>Mở trong Google Calendar</span></button>
      <span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="edit-event" data-id="${escapeAttr(
        event.id,
      )}" title="Sửa sự kiện" aria-label="Sửa sự kiện">${icon('edit')}</button>
      <button type="button" class="icon-btn icon-btn--danger" data-action="delete-event" data-id="${escapeAttr(
        event.id,
      )}" title="Xoá sự kiện" aria-label="Xoá sự kiện">${icon('trash')}</button>
    </div>
  </div>`;
}

const KIND_BADGE: Record<EventDisplayKind, { label: string; cls: string }> = {
  event: { label: 'Sự kiện', cls: 'badge--info' },
  deadline: { label: 'Hạn chót', cls: 'badge--deadline' },
  task: { label: 'Công việc', cls: 'badge--task' },
};

function isoForOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function statusBadgeInfo(event: Event): { label: string; cls: string } {
  if (event.status === 'nhap') return { label: 'Chưa lưu', cls: 'badge--draft' };
  if (event.status === 'dang_theo_doi') return { label: 'Chưa hoàn thành', cls: 'badge--tracked' };
  if (event.status === 'hoan_thanh') return { label: '✓ Đã hoàn thành', cls: 'badge--done' };
  return { label: 'Chưa hoàn thành', cls: 'badge--tracked' };
}

const PROTOTYPE_LABEL: Record<string, string> = {
  công_vụ: 'work',
  cá_nhân: 'personal',
  giải_trí: 'fun',
  kỷ_niệm: 'anniv',
};

function quickTimePopover(event: Event): string {
  if (event.start.value) return '';
  const hasDate = Boolean(event.start.date);
  const todayIso = isoForOffset(0);
  const tomorrowIso = isoForOffset(1);
  const idAttr = escapeAttr(event.id);

  const presets = hasDate
    ? ['08:00', '09:00', '13:30', '14:00', '19:00']
        .map(
          (t) =>
            `<button type="button" class="time-chip" data-action="pick-quick-time" data-id="${idAttr}" data-time="${t}">${t}</button>`,
        )
        .join('')
    : `<button type="button" class="time-chip" data-action="pick-quick-datetime" data-id="${idAttr}" data-date="${todayIso}" data-time="17:00">Hôm nay 17:00</button>
       <button type="button" class="time-chip" data-action="pick-quick-datetime" data-id="${idAttr}" data-date="${tomorrowIso}" data-time="09:00">Sáng mai 09:00</button>
       <button type="button" class="time-chip" data-action="pick-quick-datetime" data-id="${idAttr}" data-date="${tomorrowIso}" data-time="14:00">Chiều mai 14:00</button>`;

  return `<div class="popover" id="quick-time-${idAttr}">
    <div class="time-chips">${presets}</div>
    <div class="quick-custom-row">
      <div class="date-input date-input--sm" ${hasDate ? 'hidden' : ''}>
        <input type="text" name="quickDate" class="input input--sm" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="dd/mm/yyyy" value="${escapeAttr(formatDateDmy(event.start.date ?? todayIso))}">
        <button type="button" class="date-input__toggle" data-action="open-date-picker" title="Chọn ngày" aria-label="Chọn ngày">${icon('calendar', 13)}</button>
        <input class="date-input__native" type="date" tabindex="-1" aria-hidden="true">
      </div>
      <input type="time" name="quickTime" class="input input--sm" value="09:00">
      <button type="button" class="btn btn--small btn--primary" data-action="apply-custom-datetime" data-id="${idAttr}">Áp dụng</button>
    </div>
  </div>`;
}

function formatEvtTimeLine(event: Event, ongoing: boolean): string {
  if (event.start.value) {
    const d = event.start.value;
    const dateShort = `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const startTime = d.slice(11, 16);
    const endTime =
      event.end?.value && event.end.value.slice(0, 10) === d.slice(0, 10)
        ? event.end.value.slice(11, 16)
        : '';
    const range = endTime ? `${startTime} – ${endTime}` : startTime;
    const rel = relativeDayLabel(d.slice(0, 10));
    return [`${dateShort} · ${range}`, rel, ongoing ? 'Đang diễn ra' : ''].filter(Boolean).join(' · ');
  }
  if (event.start.date) {
    return `${formatDate(event.start.date)} · Chưa rõ giờ · ${relativeDayLabel(event.start.date)}`;
  }
  return 'Chưa có ngày giờ';
}

export function eventCard(event: Event, state: AppState, options: EventCardOptions): string {
  const expanded = state.expandedEventId === event.id;
  const ongoing = isOngoing(event);
  const overdue = isOverdue(event);
  const isClosed = event.status === 'hoan_thanh' || event.status === 'huy';
  const names = profileNames(event, state);
  const firstSummary = event.summary[0];
  const visibleSummary =
    firstSummary && !isSummaryRedundant(event.title, firstSummary) ? firstSummary : '';
  const hasDuplicate = !isClosed && options.suggestions.length > 0;
  const statusInfo = statusBadgeInfo(event);
  const timeDisplay = formatEvtTimeLine(event, ongoing);
  const protoLabel = PROTOTYPE_LABEL[event.label] ?? 'other';
  const idAttr = escapeAttr(event.id);
  const hasDate = Boolean(event.start.value || event.start.date);

  const quickAction = options.selectable
    ? ''
    : event.status === 'nhap'
      ? `<button type="button" class="qa-btn qa-btn--approve" data-action="set-status" data-status="dang_theo_doi" data-id="${idAttr}" title="Lưu vào lịch">✓ Lưu</button>
         <button type="button" class="qa-btn" data-action="dismiss-unsaved" data-id="${idAttr}" title="Bỏ qua">✕</button>`
      : event.status === 'dang_theo_doi'
        ? `<button type="button" class="qa-btn" data-action="open-gcal" data-id="${idAttr}" ${
            hasDate
              ? 'title="Mở Google Calendar"'
              : 'disabled title="Cần bổ sung ngày trước khi mở Google Calendar"'
          }>📅</button>
           <button type="button" class="qa-btn" data-action="set-status" data-status="hoan_thanh" data-id="${idAttr}" title="Đánh dấu hoàn thành">✓ Xong</button>`
        : '';

  const showQuickTimeWarn = !isClosed && !event.start.value;

  return `<article id="event-${idAttr}" data-label="${protoLabel}" class="evt-card ${
    expanded ? 'event-card--expanded' : ''
  } ${overdue ? 'evt-card--overdue' : ''} ${event.status === 'hoan_thanh' ? 'evt-card--done' : ''} ${ongoing ? 'event-card--ongoing' : ''}">
    <div class="evt-top">
      <div class="evt-top__left">
        ${options.selectable ? `<label class="draft-check"><input type="checkbox" class="checkbox" data-action="toggle-draft" data-id="${idAttr}" ${options.selected ? 'checked' : ''} aria-label="Chọn ${escapeAttr(event.title)}"></label>` : ''}
        <div class="evt-top__main">
          <div class="evt-time"${overdue ? ' style="color:var(--danger);"' : ''}>${escapeHtml(timeDisplay)}</div>
          <div class="evt-title" data-action="edit-title-inline" data-id="${idAttr}" title="Bấm để sửa nhanh tiêu đề">${escapeHtml(event.title)}</div>
        </div>
      </div>
      <div class="quick-actions">
        ${quickAction}
        <button type="button" class="icon-btn chevron ${expanded ? 'chevron--open' : ''}" data-action="toggle-event" data-id="${idAttr}" aria-expanded="${expanded}" title="Xem chi tiết & trích dẫn">${icon('chevron')}</button>
      </div>
    </div>
    ${visibleSummary ? `<div class="evt-sub">${escapeHtml(shorten(visibleSummary, 96))}</div>` : ''}
    <div class="evt-footer">
      <div class="evt-footer__left">
        <span class="badge ${statusInfo.cls}">${statusInfo.label}</span>
        ${overdue ? '<span class="badge badge--overdue">Đã quá hạn</span>' : ''}
        ${hasDuplicate ? '<span class="chip chip--warning">Có thể trùng</span>' : ''}
      </div>
      <div class="evt-footer__right">
        ${names.length > 0 ? `<span class="muted small">${escapeHtml(names.join(', '))}</span>` : ''}
        ${
          showQuickTimeWarn
            ? `<div class="quick-time-wrap">
                <button type="button" class="badge badge--warn" data-action="toggle-quick-time" data-id="${idAttr}">${
                  event.start.date ? '⚠ Bổ sung giờ nhanh' : '⚠ + Thêm ngày giờ'
                }</button>
                ${quickTimePopover(event)}
              </div>`
            : ''
        }
      </div>
    </div>
    ${expanded ? eventDetail(event, state, options.suggestions) : ''}
  </article>`;
}
