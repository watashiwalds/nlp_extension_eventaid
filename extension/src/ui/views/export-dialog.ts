import type { ExportDialogState } from '../store';
import { escapeAttr, escapeHtml } from '../components';

export function exportDialogView(dialog: ExportDialogState): string {
  const idAttr = escapeAttr(dialog.eventId);
  if (dialog.kind === 'uncertain_time') {
    return `<div class="modal-backdrop open" data-action="cancel-export-dialog" data-backdrop="true">
      <div class="modal-dialog active" role="dialog" aria-modal="true" aria-labelledby="export-dialog-title">
        <div class="modal-head">
          <div>
            <div class="modal-title" id="export-dialog-title">Sự kiện chưa rõ giờ bắt đầu</div>
            <div class="muted small">${escapeHtml(dialog.title)}</div>
          </div>
          <button type="button" class="toast-close" data-action="cancel-export-dialog" aria-label="Đóng">×</button>
        </div>
        <div class="alert-box">
          Sự kiện <strong>${escapeHtml(dialog.title)}</strong> mới có ngày (<strong>${escapeHtml(dialog.startDate)}</strong>) nhưng chưa có giờ cụ thể. Bạn muốn xử lý thế nào?
        </div>
        <div class="modal-actions">
          <button type="button" class="btn" data-action="cancel-export-dialog">Huỷ</button>
          <button type="button" class="btn" data-action="edit-event-from-export" data-id="${idAttr}">Bổ sung giờ</button>
          <button type="button" class="btn btn--primary" data-action="confirm-export-all-day" data-id="${idAttr}">Xuất cả ngày</button>
        </div>
      </div>
    </div>`;
  }

  return `<div class="modal-backdrop open" data-action="cancel-export-dialog" data-backdrop="true">
    <div class="modal-dialog active" role="dialog" aria-modal="true" aria-labelledby="export-dialog-title">
      <div class="modal-head">
        <div>
          <div class="modal-title" id="export-dialog-title">Kiểm tra thời gian sự kiện</div>
          <div class="muted small">${escapeHtml(dialog.title)}</div>
        </div>
        <button type="button" class="toast-close" data-action="cancel-export-dialog" aria-label="Đóng">×</button>
      </div>
      <div class="time-preview">
        <div class="time-preview__col">
          <span class="time-preview__label">Bắt đầu</span>
          <span class="time-preview__value">${escapeHtml(dialog.startTime ?? '—')}</span>
          <span class="time-preview__tag">AI trích xuất</span>
        </div>
        <div class="time-preview__arrow">→</div>
        <div class="time-preview__col">
          <span class="time-preview__label">Kết thúc</span>
          <span class="time-preview__value">${escapeHtml(dialog.suggestedEndTime ?? '—')}</span>
          <span class="time-preview__tag time-preview__tag--suggested">Giá trị gợi ý</span>
        </div>
      </div>
      <div class="callout callout--info">
        <p class="small">Không tìm thấy giờ kết thúc trong văn bản gốc. Hệ thống đề xuất thời lượng 60 phút khi xuất lịch (giá trị này không lưu vào hệ thống).</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-action="cancel-export-dialog">Huỷ</button>
        <button type="button" class="btn" data-action="edit-event-from-export" data-id="${idAttr}">Chỉnh sửa</button>
        <button type="button" class="btn btn--primary" data-action="confirm-export-with-duration" data-id="${idAttr}">Mở Google Calendar</button>
      </div>
    </div>
  </div>`;
}
