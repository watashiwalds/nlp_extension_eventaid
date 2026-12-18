import { describe, expect, it } from 'vitest';
import { MOCK_EXTRACTION, MockProvider } from '../../src/core/extraction/mock-provider';
import type { ExtractionProgress } from '../../src/core/extraction/pipeline';
import { runExtractionJob } from '../../src/platform/offscreen/run-job';
import { DEFAULT_FILTER_SETTINGS } from '../../src/platform/storage/filter-settings';
import { DEFAULT_PROFILE_LINK_SETTINGS } from '../../src/platform/storage/profile-link-settings';
import { LlmSettingsSchema } from '../../src/shared/contracts';
import type {
  Event,
  LlmSettings,
  NormalizedDocument,
  Profile,
  ProfileLinkSettings,
} from '../../src/shared/contracts';

const NOW = new Date(2026, 9, 23, 8, 0, 0);

const document: NormalizedDocument = {
  documentId: 'doc_link_job',
  source: 'web_page',
  title: 'Thông báo lớp',
  text: 'Lớp họp nhóm đồ án lúc 9:00 ngày 2/11/2026 tại phòng B203.',
  sourceUrl: 'https://example.com/thong-bao',
  capturedAt: NOW.toISOString(),
  extractionMethod: 'readability',
  contentHash: 'hash',
  truncated: false,
  charCount: 0,
};

const settings: LlmSettings = LlmSettingsSchema.parse({
  endpoint: 'http://127.0.0.1:8080',
  temperature: 0.1,
  maxTokens: 1200,
  timeoutMs: 120000,
  chunkChars: 5000,
  maxChunks: 4,
});

const an: Profile = {
  id: 'prf_an',
  name: 'Nguyễn Văn An',
  role: 'Sinh viên',
  org: 'Khoa CNTT',
  email: '',
  nicknames: ['An'],
  keywords: ['đồ án'],
  notes: '',
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
};

function deps(
  saved: Event[],
  profileLink: ProfileLinkSettings,
  linkRaw: string,
): Parameters<typeof runExtractionJob>[1] {
  return {
    getDocument: async () => document,
    listProfiles: async () => [an],
    listEvents: async () => [],
    loadLlmSettings: async () => settings,
    loadFilterSettings: async () => ({ ...DEFAULT_FILTER_SETTINGS, mode: 'off' }),
    loadProfileLinkSettings: async () => profileLink,
    createFilter: () => {
      throw new Error('không dùng trong ca này');
    },
    createProvider: () =>
      new MockProvider((request) =>
        request.system.startsWith('Bạn gán hồ sơ') ? linkRaw : MOCK_EXTRACTION,
      ),
    saveEvent: async (event) => {
      saved.push(event);
    },
    now: () => NOW,
  };
}

describe('job trích xuất với chế độ liên kết hồ sơ', () => {
  it('chế độ llm: lưu sự kiện với hồ sơ do model gán, không có ghi chú', async () => {
    const saved: Event[] = [];
    const progress: ExtractionProgress[] = [];
    const result = await runExtractionJob(
      'doc_link_job',
      deps(saved, { mode: 'llm' }, '{"links":[{"event":1,"profileIds":["prf_an"]}]}'),
      (item) => progress.push(item),
    );

    expect(result.savedCount).toBe(2);
    expect(result.profileLinkNote).toBeNull();
    expect(saved[0]?.relatedProfiles).toEqual(['prf_an']);
    // Sự kiện thứ hai model không liệt kê → chỗ trống được lấp (không có bằng chứng → rỗng).
    expect(saved[1]?.relatedProfiles).toEqual([]);
    expect(progress.some((item) => item.stage.startsWith('Đang liên kết hồ sơ'))).toBe(true);
  });

  it('chế độ llm: model hỏng thì fallback cơ bản kèm ghi chú trong kết quả job', async () => {
    const saved: Event[] = [];
    const result = await runExtractionJob(
      'doc_link_job',
      deps(saved, { mode: 'llm' }, 'json hỏng'),
      () => {},
    );

    expect(result.profileLinkNote).toContain('đã dùng thuật toán cơ bản');
    expect(saved[0]?.relatedProfiles).toEqual(['prf_an']);
  });

  it('chế độ off: lưu sự kiện không gán hồ sơ nào', async () => {
    const saved: Event[] = [];
    const result = await runExtractionJob(
      'doc_link_job',
      deps(saved, { mode: 'off' }, '{"links":[{"event":1,"profileIds":["prf_an"]}]}'),
      () => {},
    );

    expect(result.profileLinkNote).toBeNull();
    expect(saved[0]?.relatedProfiles).toEqual([]);
  });

  it('mặc định (basic) gắn theo thuật toán cố định, không gọi bước liên kết', async () => {
    const saved: Event[] = [];
    const result = await runExtractionJob(
      'doc_link_job',
      deps(saved, DEFAULT_PROFILE_LINK_SETTINGS, 'json hỏng — không được gọi'),
      () => {},
    );

    expect(result.profileLinkNote).toBeNull();
    expect(saved[0]?.relatedProfiles).toEqual(['prf_an']);
  });
});
