import { describe, expect, it } from 'vitest';
import { matchProfileIds } from '../../src/core/extraction/profile-match';
import { PROFILE_TAGGING_CASES } from '../fixtures/profile-tagging/cases';

/**
 * Eval data-driven cho hàm gán hồ sơ tự động — bộ case đã qua cổng duyệt
 * (tests/testset/profile-tagging/, freeze v1 trong freeze.json).
 *
 * Scoring `exact`: mảng id trả về phải bằng `expected` từng phần tử, kể cả
 * thứ tự (hàm xếp theo điểm rồi theo tên `vi`). Điểm tổng hợp: accuracy =
 * số case pass / 10. Data là nguồn duy nhất của đáp án — không hardcode ở đây.
 */
describe('eval gán hồ sơ tự động (profile tagging) — freeze v1', () => {
  for (const c of PROFILE_TAGGING_CASES) {
    it(`case ${c.id} (${c.category}): ${c.scenario}`, () => {
      const got = matchProfileIds(c.input, c.profiles);
      expect(
        got,
        `case ${c.id}: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(got)}`,
      ).toEqual(c.expected);
    });
  }
});
