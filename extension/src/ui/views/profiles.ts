import type { AppState } from '../store';
import { editingProfile } from '../store';
import { profileInitials, profileSubtitle, sortProfiles } from '../../core/profiles';
import {
  badge,
  emptyState,
  escapeAttr,
  escapeHtml,
  icon,
  primaryButton,
  sectionHeader,
} from '../components';

export function profileFormView(state: AppState): string {
  const form = state.profileForm;
  const values = form.values;
  const errors = form.errors;
  const editing = editingProfile(state);
  const errorList = [...new Set(Object.values(errors))];
  const openExtra = Boolean(
    errors.email || errors.nicknames || errors.notes || values.email || values.nicknames || values.notes,
  );

  return `<div class="modal-backdrop open" data-action="cancel-profile-form" data-backdrop="true">
    <div class="modal-dialog active" role="dialog" aria-modal="true" aria-labelledby="profile-form-title">
      <div class="modal-head">
        <div>
          <div class="modal-title" id="profile-form-title">${editing ? 'Sửa hồ sơ' : 'Thêm hồ sơ liên quan'}</div>
          <div class="muted small">Hồ sơ mô tả một người để tự động gắn vào lịch trình.</div>
        </div>
        <button type="button" class="toast-close" data-action="cancel-profile-form" aria-label="Đóng">×</button>
      </div>
      ${
        errorList.length > 0
          ? `<div class="alert alert--danger" role="alert">${icon('alert')}<div><strong>Chưa lưu được hồ sơ.</strong><ul>${errorList
              .map((message) => `<li>${escapeHtml(message)}</li>`)
              .join('')}</ul></div></div>`
          : ''
      }
      <form id="profile-form" class="form" novalidate>
        <div class="form-field ${errors.name ? 'field--error' : ''}">
          <label class="form-label" for="profile-name">Tên hồ sơ <span class="required">*</span></label>
          <input class="form-input" id="profile-name" name="name" value="${escapeAttr(values.name)}" maxlength="80" placeholder="Ví dụ: Nguyễn Minh An">
          ${errors.name ? `<p class="field__error">${escapeHtml(errors.name)}</p>` : ''}
        </div>
        <div class="form-grid-2">
          <div class="form-field ${errors.role ? 'field--error' : ''}">
            <label class="form-label" for="profile-role">Vai trò</label>
            <input class="form-input" id="profile-role" name="role" value="${escapeAttr(values.role)}" maxlength="80" placeholder="Sinh viên">
            ${errors.role ? `<p class="field__error">${escapeHtml(errors.role)}</p>` : ''}
          </div>
          <div class="form-field ${errors.org ? 'field--error' : ''}">
            <label class="form-label" for="profile-org">Đơn vị / Lớp</label>
            <input class="form-input" id="profile-org" name="org" value="${escapeAttr(values.org)}" maxlength="120" placeholder="Trường / công ty">
            ${errors.org ? `<p class="field__error">${escapeHtml(errors.org)}</p>` : ''}
          </div>
        </div>
        <div class="form-field ${errors.keywords ? 'field--error' : ''}">
          <label class="form-label" for="profile-keywords">Từ khoá tự động gắn hồ sơ</label>
          <input class="form-input" id="profile-keywords" name="keywords" value="${escapeAttr(values.keywords)}" placeholder="đồ án, lớp CNTT, câu lạc bộ…">
          ${errors.keywords ? `<p class="field__error">${escapeHtml(errors.keywords)}</p>` : ''}
        </div>

        <details class="about" ${openExtra ? 'open' : ''}>
          <summary>Tuỳ chọn thêm (email, biệt danh, ghi chú)</summary>
          <div class="form-field ${errors.email ? 'field--error' : ''}">
            <label class="form-label" for="profile-email">Email</label>
            <input class="form-input" id="profile-email" name="email" type="email" value="${escapeAttr(values.email)}" placeholder="ban@example.com">
            ${errors.email ? `<p class="field__error">${escapeHtml(errors.email)}</p>` : ''}
          </div>
          <div class="form-field ${errors.nicknames ? 'field--error' : ''}">
            <label class="form-label" for="profile-nicknames">Biệt danh</label>
            <input class="form-input" id="profile-nicknames" name="nicknames" value="${escapeAttr(values.nicknames)}" placeholder="Cách nhau bằng dấu phẩy">
            <p class="field__hint">Dùng để nhận ra hồ sơ khi tên xuất hiện khác đi trong văn bản.</p>
            ${errors.nicknames ? `<p class="field__error">${escapeHtml(errors.nicknames)}</p>` : ''}
          </div>
          <div class="form-field ${errors.notes ? 'field--error' : ''}">
            <label class="form-label" for="profile-notes">Ghi chú</label>
            <textarea class="form-input" id="profile-notes" name="notes" rows="2" maxlength="500">${escapeHtml(values.notes)}</textarea>
            ${errors.notes ? `<p class="field__error">${escapeHtml(errors.notes)}</p>` : ''}
          </div>
        </details>

        <div class="modal-actions">
          <button type="button" class="btn" data-action="cancel-profile-form">Huỷ</button>
          <button type="submit" class="btn btn--primary">${editing ? 'Lưu thay đổi' : 'Lưu hồ sơ'}</button>
        </div>
      </form>
    </div>
  </div>`;
}

function profileCard(profile: AppState['profiles'][number], state: AppState): string {
  const eventCount = state.events.filter((event) => event.relatedProfiles.includes(profile.id)).length;
  return `<article class="profile-card">
    <span class="avatar">${escapeHtml(profileInitials(profile.name))}</span>
    <div class="profile-card__body">
      <div class="profile-card__head">
        <h3>${escapeHtml(profile.name)}</h3>
        ${
          eventCount > 0
            ? `<button type="button" class="link-btn" data-action="goto-events-profile" data-profile-id="${escapeAttr(profile.id)}" title="Xem lịch trình của hồ sơ này">${badge(`${eventCount} lịch trình`, 'primary')}</button>`
            : badge(`${eventCount} lịch trình`, 'muted')
        }
      </div>
      ${profileSubtitle(profile) ? `<p class="muted small">${escapeHtml(profileSubtitle(profile))}</p>` : ''}
      ${profile.email ? `<p class="muted small">${escapeHtml(profile.email)}</p>` : ''}
      ${
        profile.nicknames.length + profile.keywords.length > 0
          ? `<div class="chips">${[...profile.nicknames, ...profile.keywords]
              .map((item) => `<span class="chip">${escapeHtml(item)}</span>`)
              .join('')}</div>`
          : ''
      }
      ${profile.notes ? `<p class="profile-card__notes">${escapeHtml(profile.notes)}</p>` : ''}
    </div>
    <div class="profile-card__actions">
      <button type="button" class="icon-btn" data-action="edit-profile" data-id="${escapeAttr(profile.id)}" title="Sửa hồ sơ" aria-label="Sửa hồ sơ">${icon('edit')}</button>
      <button type="button" class="icon-btn icon-btn--danger" data-action="delete-profile" data-id="${escapeAttr(profile.id)}" title="Xoá hồ sơ" aria-label="Xoá hồ sơ">${icon('trash')}</button>
    </div>
  </article>`;
}

export function profilesView(state: AppState): string {
  const profiles = sortProfiles(state.profiles);
  return `<div class="stack">
    <div class="view-head">
      <div>
        <h2>Hồ sơ</h2>
        <p class="muted small">${profiles.length} hồ sơ · dùng để gắn lịch trình với người liên quan</p>
      </div>
      ${profiles.length === 0 ? '' : primaryButton('new-profile', 'Tạo hồ sơ', 'plus')}
    </div>
    ${
      profiles.length === 0
        ? `${emptyState({
            iconName: 'user',
            title: 'Chưa có hồ sơ',
            description:
              'Tạo hồ sơ cho bản thân (và người thân, đồng nghiệp) để mỗi lịch trình biết liên quan đến ai.',
            actions: primaryButton('new-profile', 'Tạo hồ sơ đầu tiên', 'plus'),
          })}
          <section class="card card--muted">
            ${sectionHeader('Vì sao cần hồ sơ?')}
            <p class="small muted">Hồ sơ là danh sách tên, biệt danh và từ khoá của những người liên quan —
            giúp gắn lịch trình đúng người và tránh nhầm lẫn khi có nhiều kế hoạch.</p>
          </section>`
        : `<div class="profile-list">${profiles.map((profile) => profileCard(profile, state)).join('')}</div>`
    }
  </div>`;
}
