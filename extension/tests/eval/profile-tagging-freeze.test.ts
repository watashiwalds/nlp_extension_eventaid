import { describe, expect, it } from 'vitest';
import freezeJson from '../testset/profile-tagging/freeze.json';
import { PROFILE_TAGGING_CASES } from '../fixtures/profile-tagging/cases';

/**
 * Meta-test khoá bộ case profile-tagging: đếm, danh sách id và băm từng case.
 * Sửa/thêm/bớt một case đã duyệt mà không mở lại duyệt + bump version sẽ fail
 * tại đây. Quy cách băm ghi trong freeze.json (hash_spec) và README của testset.
 *
 * Bằng Web Crypto (crypto.subtle) thay vì node:crypto vì tsconfig khoá
 * types: ["chrome", "vite/client"] — giữ nguyên cấu hình repo.
 */

interface FreezeFile {
  version: number;
  reviewed_by: string;
  reviewed_at: string;
  case_count: number;
  confirmed_in_chat: boolean;
  hash_spec: string;
  verdict_note: string;
  row_hashes: Record<string, string>;
}

const freeze: FreezeFile = freezeJson;

type Case = (typeof PROFILE_TAGGING_CASES)[number];

/** Object chuẩn để băm — khoá xếp alphabet, khớp convert.py (sort_keys, compact). */
function canonical(c: Case): Record<string, unknown> {
  return {
    document_title: c.input.documentTitle ?? '',
    expected: c.expected,
    profiles: c.profiles.map((p) => ({
      email: p.email,
      id: p.id,
      keywords: p.keywords,
      name: p.name,
      nicknames: p.nicknames,
    })),
    quote: c.input.quote ?? '',
    scoring: 'exact',
    source: 'synthetic',
    source_locator: '',
    summary: c.input.summary,
    title: c.input.title,
  };
}

async function caseHash(c: Case): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(c)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return 'sha256:' + hex;
}

describe('freeze bộ case profile-tagging', () => {
  it('freeze hợp lệ: version ≥ 1, đã xác nhận trong chat', () => {
    expect(freeze.version).toBeGreaterThanOrEqual(1);
    expect(freeze.confirmed_in_chat).toBe(true);
    expect(freeze.reviewed_by).not.toBe('');
    expect(freeze.reviewed_at).not.toBe('');
  });

  it('danh sách id khớp freeze — không thừa, không thiếu, không trùng', () => {
    const ids = PROFILE_TAGGING_CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(Object.keys(freeze.row_hashes).sort());
    expect(ids).toHaveLength(freeze.case_count);
  });

  it('băm từng case khớp freeze — sửa case đã duyệt sẽ fail', async () => {
    for (const c of PROFILE_TAGGING_CASES) {
      expect(
        await caseHash(c),
        `case ${c.id}: hash lệch với freeze — case đã bị sửa sau khi khoá`,
      ).toBe(freeze.row_hashes[c.id]);
    }
  });

  it('expected là mảng id (chuỗi khác rỗng; mảng rỗng hợp lệ với case âm)', () => {
    for (const c of PROFILE_TAGGING_CASES) {
      for (const id of c.expected) {
        expect(id, `case ${c.id}: id hồ sơ rỗng trong expected`).not.toBe('');
      }
    }
  });
});
