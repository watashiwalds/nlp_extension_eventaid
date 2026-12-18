import { LABEL_TEXT } from '../../shared/constants';
import { LABELS } from '../../shared/contracts';
import { formatDateDmy } from '../../core/dates';
import { editingEvent } from '../store';
import type { AppState } from '../store';
import { escapeAttr, escapeHtml, icon } from '../components';
import { formatCharCount, shorten } from '../format';

/**
 * Ô ngày dd/mm/yyyy (đồng bộ với định dạng hiển thị) + nút mở lịch chọn ngày
 * của trình duyệt. Ô `<input type="date">` gốc ẩn đi nhưng vẫn giữ layout box
 * để `showPicker()` hoạt động.
 */
function dateInputGroup(id: string, name: string, value: string, pickerLabel: string): string {
  return `<div class="date-input">
    <input class="form-input" id="${id}" name="${name}" type="text" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="dd/mm/yyyy" value="${escapeAttr(formatDateDmy(value))}">
    <button type="button" class="date-input__toggle" data-action="open-date-picker" title="${escapeAttr(pickerLabel)}" aria-label="${escapeAttr(pickerLabel)}">${icon('calendar')}</button>
    <input class="date-input__native" type="date" tabindex="-1" aria-hidden="true">
  </div>`;
}

function errorSummary(errors: Record<string, string>): string {
  if (!errors.form) return '';
  return `<div class="alert alert--danger" role="alert">
    ${icon('alert')}
    <div><strong>Chưa lưu được lịch trình.</strong><p>${escapeHtml(errors.form)}</p></div>
  </div>`;
}

export function eventFormView(state: AppState): string {
  const form = state.eventForm;
  const values = form.values;
  const errors = form.errors;
  const editing = editingEvent(state);
  const source = form.sourceDocumentId
    ? state.documents.find((doc) => doc.documentId === form.sourceDocumentId) ?? null
    : null;
  const openExtra = Boolean(
    errors.end ||
      errors.duration ||
      errors.tags ||
      values.endDate ||
      values.endTime ||
      values.duration ||
      values.tags,
  );

  const profileOptions =
    state.profiles.length === 0
      ? `<p class="muted small">Chưa có hồ sơ. <button type="button" class="link-btn" data-action="goto-profiles">Tạo hồ sơ</button> để gắn vào lịch trình.</p>`
      : `<div class="check-list">
          ${state.profiles
            .map(
              (profile) => `<label class="check">
                <input type="checkbox" name="profileIds" value="${escapeAttr(profile.id)}" ${
                  values.profileIds.includes(profile.id) ? 'checked' : ''
                }>
                <span><strong>${escapeHtml(profile.name)}</strong>${
                  profile.role || profile.org
                    ? `<span class="muted"> · ${escapeHtml([profile.role, profile.org].filter(Boolean).join(' · '))}</span>`
                    : ''
                }</span>
              </label>`,
            )
            .join('')}
        </div>`;

  return `<div class="modal-backdrop open" data-action="cancel-event-form" data-backdrop="true">
    <div class="modal-dialog active" role="dialog" aria-modal="true" aria-labelledby="event-form-title">
      <div class="modal-head">
        <div>
          <div class="modal-title" id="event-form-title">${editing ? 'Chỉnh sửa lịch trình' : 'Tạo lịch trình mới'}</div>
          <div class="muted small">${
            editing
              ? 'Cập nhật thông tin lịch trình.'
              : 'Lưu trực tiếp vào danh sách lịch trình của bạn.'
          }</div>
        </div>
        <button type="button" class="toast-close" data-action="cancel-event-form" aria-label="Đóng">×</button>
      </div>
      ${errorSummary(errors)}
      <form id="event-form" class="form" novalidate>
        <div class="form-field ${errors.title ? 'field--error' : ''}">
          <label class="form-label" for="event-title">Tiêu đề <span class="required">*</span></label>
          <input class="form-input" id="event-title" name="title" value="${escapeAttr(values.title)}" maxlength="120" placeholder="Ví dụ: Họp nhóm đồ án tại thư viện">
          ${errors.title ? `<p class="field__error">${escapeHtml(errors.title)}</p>` : ''}
        </div>

        <div class="form-grid-2">
          <div class="form-field ${errors.start ? 'field--error' : ''}">
            <label class="form-label" for="event-start-date">Ngày bắt đầu</label>
            ${dateInputGroup('event-start-date', 'startDate', values.startDate, 'Chọn ngày bắt đầu')}
          </div>
          <div class="form-field ${errors.start ? 'field--error' : ''}">
            <label class="form-label" for="event-start-time">Giờ bắt đầu</label>
            <input class="form-input" id="event-start-time" name="startTime" type="time" value="${escapeAttr(values.startTime)}">
          </div>
        </div>
        <div class="time-chips">
          <button type="button" class="time-chip" data-action="quick-fill-start-date" data-offset="0">Hôm nay</button>
          <button type="button" class="time-chip" data-action="quick-fill-start-date" data-offset="1">Ngày mai</button>
        </div>
        ${errors.start ? `<p class="field__error">${escapeHtml(errors.start)}</p>` : ''}

        <div class="form-field">
          <label class="form-label" for="event-label">Nhãn</label>
          <select class="form-input" id="event-label" name="label">
            ${LABELS.map(
              (label) =>
                `<option value="${label}" ${values.label === label ? 'selected' : ''}>${LABEL_TEXT[label]}</option>`,
            ).join('')}
          </select>
          ${errors.label ? `<p class="field__error">${escapeHtml(errors.label)}</p>` : ''}
        </div>

        <div class="form-field ${errors.summary ? 'field--error' : ''}">
          <label class="form-label" for="event-summary">Tóm tắt / Địa điểm</label>
          <textarea class="form-input" id="event-summary" name="summary" rows="2" placeholder="Mỗi dòng một ý: chủ đề, yêu cầu, địa điểm…">${escapeHtml(values.summary)}</textarea>
          ${errors.summary ? `<p class="field__error">${escapeHtml(errors.summary)}</p>` : ''}
        </div>

        <div class="form-field">
          <span class="form-label">Hồ sơ liên quan</span>
          ${profileOptions}
        </div>

        <details class="about" ${openExtra ? 'open' : ''}>
          <summary>Tuỳ chọn thêm (kết thúc, thời lượng, nhãn tuỳ chỉnh)</summary>
          <div class="form-grid-2">
            <div class="form-field ${errors.end ? 'field--error' : ''}">
              <label class="form-label" for="event-end-date">Ngày kết thúc</label>
              ${dateInputGroup('event-end-date', 'endDate', values.endDate, 'Chọn ngày kết thúc')}
            </div>
            <div class="form-field ${errors.end ? 'field--error' : ''}">
              <label class="form-label" for="event-end-time">Giờ kết thúc</label>
              <input class="form-input" id="event-end-time" name="endTime" type="time" value="${escapeAttr(values.endTime)}">
            </div>
          </div>
          ${errors.end ? `<p class="field__error">${escapeHtml(errors.end)}</p>` : ''}

          <div class="form-field ${errors.duration ? 'field--error' : ''}">
            <label class="form-label" for="event-duration">Thời lượng (phút)</label>
            <input class="form-input" id="event-duration" name="duration" type="number" min="1" step="5" value="${escapeAttr(values.duration)}" placeholder="Ví dụ: 90">
            ${errors.duration ? `<p class="field__error">${escapeHtml(errors.duration)}</p>` : ''}
          </div>

          <div class="form-field ${errors.tags ? 'field--error' : ''}">
            <label class="form-label" for="event-tags">Nhãn tuỳ chỉnh</label>
            <input class="form-input" id="event-tags" name="tags" value="${escapeAttr(values.tags)}" placeholder="Ví dụ: đồ án, họp nhóm">
            <p class="field__hint">Tối đa 5 nhãn, cách nhau bằng dấu phẩy; mỗi nhãn tối đa 24 ký tự.</p>
            ${errors.tags ? `<p class="field__error">${escapeHtml(errors.tags)}</p>` : ''}
          </div>
        </details>

        ${
          source
            ? `<div class="form-field">
                <span class="form-label">Nguồn trích</span>
                <label class="check check--source">
                  <input type="checkbox" name="attachSource" ${values.attachSource ? 'checked' : ''}>
                  <span>
                    <strong>${escapeHtml(shorten(source.title, 70))}</strong>
                    <span class="muted"> · ${escapeHtml(formatCharCount(source.charCount))}</span>
                  </span>
                </label>
              </div>`
            : ''
        }

        ${
          editing && editing.sources.length > 0
            ? `<p class="muted small">${icon('link')} Lịch trình này đang giữ ${editing.sources.length} nguồn trích đã lưu.</p>`
            : ''
        }

        <div class="modal-actions">
          <button type="button" class="btn" data-action="cancel-event-form">Huỷ</button>
          <button type="submit" class="btn btn--primary">${editing ? 'Lưu thay đổi' : 'Lưu lịch trình'}</button>
        </div>
      </form>
    </div>
  </div>`;
}
