import { ProfileLinkSettingsSchema } from '../../shared/contracts';
import type { ProfileLinkSettings } from '../../shared/contracts';
import { PROFILE_LINK_SETTINGS_KEY } from '../../shared/constants';
import { getSetting, setSetting } from './db';

/** Giá trị mặc định lấy từ Zod để không lệch với hợp đồng. */
export const DEFAULT_PROFILE_LINK_SETTINGS: ProfileLinkSettings =
  ProfileLinkSettingsSchema.parse({});

/**
 * Đọc cài đặt và LUÔN validate. Bản ghi hỏng/thiếu trường được thay bằng mặc định
 * thay vì làm sập trang cài đặt hay gửi request sai.
 */
export async function loadProfileLinkSettings(): Promise<ProfileLinkSettings> {
  try {
    const raw = await getSetting<unknown>(PROFILE_LINK_SETTINGS_KEY);
    const parsed = ProfileLinkSettingsSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : DEFAULT_PROFILE_LINK_SETTINGS;
  } catch (error) {
    console.warn('[profile-link-settings] Không đọc được cài đặt liên kết hồ sơ', error);
    return DEFAULT_PROFILE_LINK_SETTINGS;
  }
}

/** Validate trước khi ghi; ném lỗi để form hiển thị thông điệp cụ thể. */
export async function saveProfileLinkSettings(
  input: unknown,
): Promise<ProfileLinkSettings> {
  const parsed = ProfileLinkSettingsSchema.parse(input);
  await setSetting(PROFILE_LINK_SETTINGS_KEY, parsed);
  return parsed;
}
