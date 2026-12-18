import { ProfileLinkSettingsSchema } from '../../shared/contracts';
import { saveProfileLinkSettings } from '../../platform/storage/profile-link-settings';
import { showToast, store } from '../store';
import { messageOf, valueOf } from './shared';

/** Lưu cài đặt "Tự động liên kết hồ sơ"; không gọi mạng. */
export async function saveProfileLinkSettingsFromForm(form: HTMLFormElement): Promise<void> {
  const parsed = ProfileLinkSettingsSchema.safeParse({
    mode: valueOf(form, 'profileLinkMode'),
  });
  if (!parsed.success) {
    const message = 'Chế độ liên kết hồ sơ không hợp lệ.';
    showToast('error', message);
    return;
  }

  try {
    const saved = await saveProfileLinkSettings(parsed.data);
    store.set({ profileLink: saved });
    showToast('success', 'Đã lưu cài đặt tự động liên kết hồ sơ.');
  } catch (error) {
    showToast('error', messageOf(error));
  }
}
