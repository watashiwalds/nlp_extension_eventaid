import { escapeHtml } from './components';

/**
 * Modal xin đồng ý gửi nội dung tới một origin ngoài (KS-14).
 *
 * Cố ý không đưa vào store: mở modal không được render lại form Cài đặt,
 * nếu không người dùng sẽ mất endpoint/key vừa nhập.
 */

let closeActive: ((accepted: boolean) => void) | null = null;

export function askConsent(origin: string): Promise<boolean> {
  // Chỉ một modal tại một thời điểm; modal cũ (nếu có) coi như Huỷ.
  closeActive?.(false);

  return new Promise((resolve) => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'modal-backdrop open';
    overlay.innerHTML = `<div class="modal-dialog active" role="dialog" aria-modal="true" aria-labelledby="consent-title">
      <div class="modal-head">
        <div class="modal-title" id="consent-title">Xác nhận gửi dữ liệu ra ngoài</div>
        <button type="button" class="toast-close" data-consent="cancel" aria-label="Đóng">×</button>
      </div>
      <div class="alert-box">
        Bạn đang chọn xử lý AI qua máy chủ ngoài:<br>
        <strong>${escapeHtml(origin)}</strong>
      </div>
      <div class="modal-desc">
        Nội dung trang web hoặc văn bản bạn chọn quét sẽ được gửi tới địa chỉ trên để trích xuất lịch trình. API key chỉ lưu cục bộ trên máy này, không có trong tệp xuất JSON và bạn có thể thu hồi quyền bất cứ lúc nào.
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-consent="cancel">Từ chối</button>
        <button type="button" class="btn btn--primary" data-consent="accept">Đồng ý &amp; Tiếp tục</button>
      </div>
    </div>`;

    const dialog = overlay.querySelector<HTMLElement>('.modal-dialog');
    if (!dialog) {
      resolve(false);
      return;
    }

    const finish = (accepted: boolean): void => {
      document.removeEventListener('keydown', onKeydown, true);
      overlay.remove();
      closeActive = null;
      previousFocus?.focus();
      resolve(accepted);
    };

    const onKeydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('button')];
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };

    closeActive = finish;
    overlay.addEventListener('click', (event) => {
      const target = event.target;
      const button = target instanceof Element ? target.closest<HTMLElement>('[data-consent]') : null;
      if (!button) return;
      finish(button.dataset.consent === 'accept');
    });
    document.addEventListener('keydown', onKeydown, true);
    document.body.append(overlay);
    overlay.querySelector<HTMLElement>('[data-consent="accept"]')?.focus();
  });
}
