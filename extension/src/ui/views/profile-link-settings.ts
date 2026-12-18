import { PROFILE_LINK_MODES } from '../../shared/contracts';
import type { ProfileLinkMode, ProfileLinkSettings } from '../../shared/contracts';
import { PROFILE_LINK_MODE_TEXT } from '../../shared/constants';
import { badge, escapeHtml, icon, sectionHeader } from '../components';

const MODE_HINT: Record<ProfileLinkMode, string> = {
  basic: 'Gắn theo tên, biệt danh, email hoặc từ khoá khớp trong sự kiện — chạy tức thì, không gọi AI.',
  llm: 'Gửi danh sách sự kiện và hồ sơ cho AI đang dùng để trích xuất, nhờ AI gán chính xác hơn. AI lỗi thì quay về thuật toán cơ bản.',
  off: 'Không tự gán hồ sơ; bạn tự chọn hồ sơ khi xem từng sự kiện.',
};

function modeOption(mode: ProfileLinkMode, current: ProfileLinkMode): string {
  return `<label class="provider-option">
    <input class="provider-option__input" type="radio" name="profileLinkMode" value="${mode}" ${
      mode === current ? 'checked' : ''
    }>
    <span class="provider-option__body">
      <span class="provider-option__title">${escapeHtml(PROFILE_LINK_MODE_TEXT[mode])}${
        mode === 'basic' ? badge('Mặc định', 'success') : ''
      }</span>
      <span class="muted small">${escapeHtml(MODE_HINT[mode])}</span>
    </span>
  </label>`;
}

/** Card cài đặt "Tự động liên kết hồ sơ" — 3 chế độ, không có cấu hình mạng riêng. */
export function profileLinkSettingsCard(settings: ProfileLinkSettings): string {
  return `<section class="card">
    ${sectionHeader('Tự động liên kết hồ sơ')}
    <p class="muted small">Cách gán hồ sơ người dùng vào các lịch trình vừa trích xuất.</p>

    <form id="profile-link-settings-form" class="form" novalidate>
      <fieldset class="provider-choices">
        <legend class="provider-choices__legend">Chế độ</legend>
        ${PROFILE_LINK_MODES.map((mode) => modeOption(mode, settings.mode)).join('')}
      </fieldset>

      <div class="form__actions">
        <button type="submit" class="btn btn--primary">${icon('check')}<span>Lưu cài đặt</span></button>
      </div>
    </form>
  </section>`;
}
