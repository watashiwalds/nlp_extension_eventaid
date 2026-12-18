import { describe, expect, it } from 'vitest';
import { EventCandidateSchema } from '../../src/shared/contracts';
import type { EventCandidate, Profile } from '../../src/shared/contracts';
import { InferenceError } from '../../src/core/ports/inference';
import type { InferenceProvider, InferenceRequest } from '../../src/core/ports/inference';
import {
  PROFILE_LINK_OVER_BUDGET_NOTE,
  PROFILE_LINK_MAX_EVENTS,
  applyProfileLinks,
  buildProfileLinkPrompt,
  formatCandidateLine,
  formatProfileLine,
  linkProfilesWithLlm,
  parseProfileLinkResponse,
} from '../../src/core/extraction/profile-link';
import { MOCK_EXTRACTION, MockProvider } from '../../src/core/extraction/mock-provider';

const NOW = new Date(2026, 9, 22, 8, 0, 0);

const an: Profile = {
  id: 'prf_an',
  name: 'Nguyễn Văn An',
  role: 'Sinh viên',
  org: 'Khoa CNTT',
  email: 'an@example.com',
  nicknames: ['An'],
  keywords: ['đồ án'],
  notes: 'Ghi chú riêng tư không được vào prompt',
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
};

function candidate(overrides: Partial<EventCandidate> = {}): EventCandidate {
  return EventCandidateSchema.parse({
    title: 'Họp nhóm đồ án',
    label: 'công_vụ',
    start: { value: '2026-11-02T09:00', date: null, raw: '9:00 ngày 2/11/2026' },
    end: null,
    durationMinutes: null,
    summary: ['Chốt đề cương'],
    relatedProfiles: [],
    confidence: 0.9,
    uncertain: [],
    quote: 'Nguyễn Văn An chủ trì họp nhóm đồ án lúc 9:00.',
    ...overrides,
  });
}

/** Đếm lượt gọi provider để assert số lần gọi LLM. */
function counting(provider: InferenceProvider): InferenceProvider & { calls: InferenceRequest[] } {
  const calls: InferenceRequest[] = [];
  return {
    id: provider.id,
    calls,
    health: () => provider.health(),
    run: async (request) => {
      calls.push(request);
      return provider.run(request);
    },
  };
}

/** Provider trả JSON liên kết khi được hỏi gán hồ sơ, còn lại trả fixture trích xuất. */
function linkProvider(linkRaw: string | (() => string)): MockProvider {
  return new MockProvider((request) =>
    request.system.startsWith('Bạn gán hồ sơ')
      ? typeof linkRaw === 'function'
        ? linkRaw()
        : linkRaw
      : MOCK_EXTRACTION,
  );
}

describe('định dạng prompt liên kết hồ sơ', () => {
  it('mỗi hồ sơ/sự kiện một dòng nén và không rò ghi chú riêng tư', () => {
    const line = formatProfileLine(an);
    expect(line).toContain('#prf_an');
    expect(line).toContain('Nguyễn Văn An');
    expect(line).toContain('biệt danh: An');
    expect(line).toContain('an@example.com');
    expect(line).not.toContain(an.notes);

    const eventLine = formatCandidateLine(candidate());
    expect(eventLine).toContain('2026-11-02T09:00');
    expect(eventLine).toContain('trích:');
  });

  it('prompt chứa danh sách hồ sơ, sự kiện và quy tắc id đóng', () => {
    const prompt = buildProfileLinkPrompt({ candidates: [candidate()], profiles: [an] });
    expect(prompt.system).toContain('Chỉ trả JSON');
    expect(prompt.user).toContain('#prf_an');
    expect(prompt.user).toContain('#1 |');
    expect(prompt.user).toContain('{"links"');
  });
});

describe('hậu kiểm phản hồi của model', () => {
  const validIds = new Set(['prf_an', 'prf_binh']);

  it('nhận JSON thuần và JSON có rào markdown', () => {
    const plain = parseProfileLinkResponse(
      '{"links":[{"event":1,"profileIds":["prf_an"]}]}',
      2,
      validIds,
    );
    expect(plain.get(1)).toEqual(['prf_an']);

    const fenced = parseProfileLinkResponse(
      '```json\n{"links":[{"event":2,"profileIds":["prf_binh"]}]}\n```',
      2,
      validIds,
    );
    expect(fenced.get(2)).toEqual(['prf_binh']);
  });

  it('loại id không có thật, mục ngoài phạm vi và id trùng', () => {
    const links = parseProfileLinkResponse(
      '{"links":[{"event":1,"profileIds":["prf_bịa","prf_an","prf_an"]},{"event":99,"profileIds":["prf_an"]}]}',
      2,
      validIds,
    );
    expect(links.get(1)).toEqual(['prf_an']);
    expect(links.has(99)).toBe(false);
  });

  it('JSON sai schema hoặc hỏng thì ném lỗi để retry', () => {
    expect(() => parseProfileLinkResponse('không phải json', 2, validIds)).toThrow();
    expect(() => parseProfileLinkResponse('{"events":[]}', 2, validIds)).toThrow();
  });
});

describe('gắn kết quả và lấp chỗ trống bằng thuật toán cơ bản', () => {
  it('sự kiện có liên kết hợp lệ giữ nguyên quyết định LLM', () => {
    const links = new Map([[1, ['prf_binh']]]);
    const [first] = applyProfileLinks([candidate()], links, [an]);
    expect(first?.relatedProfiles).toEqual(['prf_binh']);
  });

  it('sự kiện không được LLM liệt kê được thuật toán cơ bản lấp chỗ trống', () => {
    const links = new Map([[2, ['prf_binh']]]);
    const [first] = applyProfileLinks([candidate()], links, [an]);
    expect(first?.relatedProfiles).toEqual(['prf_an']);
  });
});

describe('chạy 1-pass liên kết hồ sơ', () => {
  it('gọi LLM đúng một lần và gán id đã hậu kiểm', async () => {
    const provider = counting(
      linkProvider('{"links":[{"event":1,"profileIds":["prf_an"]}]}'),
    );
    const outcome = await linkProfilesWithLlm({
      candidates: [candidate()],
      profiles: [an],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });

    expect(provider.calls).toHaveLength(1);
    expect(outcome.usedLlm).toBe(true);
    expect(outcome.note).toBeNull();
    expect(outcome.candidates[0]?.relatedProfiles).toEqual(['prf_an']);
  });

  it('JSON hỏng lần đầu thì retry đúng một lần rồi thành công', async () => {
    let attempt = 0;
    const provider = counting(
      linkProvider(() => {
        attempt += 1;
        return attempt === 1 ? 'hỏng' : '{"links":[{"event":1,"profileIds":["prf_an"]}]}';
      }),
    );
    const outcome = await linkProfilesWithLlm({
      candidates: [candidate()],
      profiles: [an],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });

    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]?.user.endsWith('không markdown.')).toBe(true);
    expect(outcome.candidates[0]?.relatedProfiles).toEqual(['prf_an']);
  });

  it('JSON hỏng hai lần thì cả lô fallback về thuật toán cơ bản kèm ghi chú', async () => {
    const provider = counting(linkProvider('vẫn hỏng'));
    const outcome = await linkProfilesWithLlm({
      candidates: [candidate()],
      profiles: [an],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });

    expect(provider.calls).toHaveLength(2);
    expect(outcome.usedLlm).toBe(false);
    expect(outcome.note).toContain('Liên kết hồ sơ bằng AI không thành công');
    expect(outcome.note).toContain('đã dùng thuật toán cơ bản');
    expect(outcome.candidates[0]?.relatedProfiles).toEqual(['prf_an']);
  });

  it('lỗi mạng fallback về thuật toán cơ bản; lỗi huỷ được ném ra ngoài', async () => {
    const network: InferenceProvider = {
      id: 'mock',
      health: async () => ({ ok: true }),
      run: async () => {
        throw new InferenceError('network', 'máy chủ không phản hồi');
      },
    };
    const failed = await linkProfilesWithLlm({
      candidates: [candidate()],
      profiles: [an],
      provider: network,
      maxTokens: 1200,
      temperature: 0.1,
    });
    expect(failed.note).toContain('đã dùng thuật toán cơ bản');
    expect(failed.candidates[0]?.relatedProfiles).toEqual(['prf_an']);

    const aborted: InferenceProvider = {
      id: 'mock',
      health: async () => ({ ok: true }),
      run: async () => {
        throw new InferenceError('aborted', 'đã huỷ');
      },
    };
    await expect(
      linkProfilesWithLlm({
        candidates: [candidate()],
        profiles: [an],
        provider: aborted,
        maxTokens: 1200,
        temperature: 0.1,
      }),
    ).rejects.toThrow();
  });

  it('vượt trần sự kiện thì không gọi LLM và báo ghi chú', async () => {
    const many = Array.from({ length: PROFILE_LINK_MAX_EVENTS + 1 }, (_, index) =>
      candidate({ title: `Việc ${index + 1}`, quote: undefined }),
    );
    const provider = counting(linkProvider('{"links":[]}'));
    const outcome = await linkProfilesWithLlm({
      candidates: many,
      profiles: [an],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });

    expect(provider.calls).toHaveLength(0);
    expect(outcome.usedLlm).toBe(false);
    expect(outcome.note).toBe(PROFILE_LINK_OVER_BUDGET_NOTE);
  });

  it('không có hồ sơ hoặc không có sự kiện thì bỏ qua im lặng', async () => {
    const provider = counting(linkProvider('{"links":[]}'));
    const noProfiles = await linkProfilesWithLlm({
      candidates: [candidate()],
      profiles: [],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });
    const noCandidates = await linkProfilesWithLlm({
      candidates: [],
      profiles: [an],
      provider,
      maxTokens: 1200,
      temperature: 0.1,
    });

    expect(provider.calls).toHaveLength(0);
    expect(noProfiles.candidates[0]?.relatedProfiles).toEqual([]);
    expect(noCandidates.candidates).toEqual([]);
  });
});
