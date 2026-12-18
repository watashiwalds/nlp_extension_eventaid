import { describe, expect, it } from 'vitest';
import { extractEvents } from '../../src/core/extraction/pipeline';
import { MOCK_EXTRACTION, MockProvider } from '../../src/core/extraction/mock-provider';
import type { NormalizedDocument, Profile } from '../../src/shared/contracts';

const NOW = new Date(2026, 9, 22, 8, 0, 0);

const document: NormalizedDocument = {
  documentId: 'doc_link',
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

const an: Profile = {
  id: 'prf_an',
  name: 'Nguyễn Văn An',
  role: 'Sinh viên',
  org: 'Khoa CNTT',
  email: '',
  nicknames: ['An'],
  // Từ khoá duy nhất khớp trích dẫn của fixture → thuật toán cơ bản lấp được chỗ trống.
  keywords: ['đồ án'],
  notes: '',
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
};

const settings = { chunkChars: 5_000, maxChunks: 4, maxTokens: 1_200, temperature: 0.1 };

function linkProvider(linkRaw: string): MockProvider {
  return new MockProvider((request) =>
    request.system.startsWith('Bạn gán hồ sơ') ? linkRaw : MOCK_EXTRACTION,
  );
}

describe('pipeline với các chế độ liên kết hồ sơ', () => {
  it('chế độ llm: gắn theo quyết định của model sau khử trùng, ghi nhận độ trễ riêng', async () => {
    const provider = linkProvider('{"links":[{"event":1,"profileIds":["prf_an"]}]}');
    const calls: string[] = [];
    const wrapped = new Proxy(provider, {
      get(target, prop, receiver) {
        if (prop === 'run') {
          return async (request: Parameters<typeof target.run>[0]) => {
            calls.push(request.system.slice(0, 20));
            return target.run(request);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const outcome = await extractEvents({
      document,
      profiles: [an],
      settings,
      provider: wrapped,
      now: NOW,
      profileLinking: 'llm',
    });

    expect(calls).toHaveLength(2);
    expect(outcome.items[0]?.candidate.relatedProfiles).toEqual(['prf_an']);
    expect(outcome.profileLinkNote).toBeNull();
    expect(outcome.profileLinkLatencyMs).toBe(0);
  });

  it('chế độ llm: model bỏ trống thì thuật toán cơ bản lấp chỗ trống', async () => {
    const outcome = await extractEvents({
      document,
      profiles: [an],
      settings,
      provider: linkProvider('{"links":[]}'),
      now: NOW,
      profileLinking: 'llm',
    });

    expect(outcome.items[0]?.candidate.relatedProfiles).toEqual(['prf_an']);
  });

  it('chế độ off: không gán hồ sơ nào và chỉ gọi LLM trích xuất', async () => {
    const provider = linkProvider('{"links":[{"event":1,"profileIds":["prf_an"]}]}');
    const outcome = await extractEvents({
      document,
      profiles: [an],
      settings,
      provider,
      now: NOW,
      profileLinking: 'off',
    });

    expect(outcome.items[0]?.candidate.relatedProfiles).toEqual([]);
    expect(outcome.profileLinkNote).toBeNull();
  });

  it('mặc định (basic) giữ hành vi cũ: gắn theo chunk trước khử trùng', async () => {
    const outcome = await extractEvents({
      document,
      profiles: [an],
      settings,
      provider: linkProvider('{"links":[]}'),
      now: NOW,
    });

    expect(outcome.items[0]?.candidate.relatedProfiles).toEqual(['prf_an']);
  });
});
