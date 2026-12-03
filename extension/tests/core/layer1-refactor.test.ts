import { describe, expect, it } from 'vitest';
import { classifyEventDisplayKind, makeEvent } from '../../src/core/events';
import { dedupeCandidates } from '../../src/core/extraction/dedup';
import { normalizeEvent } from '../../src/core/extraction/normalize';
import { buildSystemPrompt } from '../../src/core/extraction/prompt';
import { RawEventSchema } from '../../src/core/extraction/schema';
import { isSummaryRedundant } from '../../src/core/extraction/similar';
import type { EventCandidate } from '../../src/shared/contracts';

const NOW = new Date(2026, 10, 2, 8, 0, 0); // 2026-11-02

function raw(patch: Record<string, unknown> = {}) {
  return RawEventSchema.parse({
    title: 'Họp nhóm đồ án',
    label: 'công_vụ',
    start: '2026-11-02T09:00',
    end: null,
    startRaw: '9:00 ngày 2/11/2026',
    endRaw: '',
    summary: ['Chốt đề cương'],
    confidence: 0.85,
    uncertain: [],
    quote: 'Họp nhóm lúc 9:00 ngày 2/11/2026.',
    ...patch,
  });
}

function makeCandidate(patch: Partial<EventCandidate> = {}): EventCandidate {
  return {
    title: 'Họp nhóm đồ án',
    label: 'công_vụ',
    start: { value: '2026-11-02T09:00', date: null, raw: '9:00 ngày 2/11/2026' },
    end: null,
    durationMinutes: null,
    summary: [],
    relatedProfiles: [],
    confidence: 0.8,
    uncertain: [],
    ...patch,
  };
}

describe('Layer 1 guardrails: slang, afternoon +12h, fake midnight, day-only', () => {
  it('chuyển tiếng lóng "9r" thành :30 khi model trả :00', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-03T09:00',
        startRaw: '9r sáng ngày 3/11/2026',
      }),
      { now: NOW, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Mai 9r sáng ngày 3/11/2026 họp.' },
    );
    expect(c.start.value).toBe('2026-11-03T09:30');
  });

  it('cộng +12h cho giờ 1h-6h khi ngữ cảnh là buổi chiều/tối nhưng model trả sáng', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-03T04:00',
        startRaw: '4h hơn ngày 3/11/2026',
      }),
      {
        now: NOW,
        timezone: 'Asia/Ho_Chi_Minh',
        sourceText: 'Chiều ngày 3/11/2026 tầm 4h hơn họp nhóm nhé.',
      },
    );
    expect(c.start.value).toBe('2026-11-03T16:00');
  });

  it('cắt bỏ T00:00 giả thành date-only khi nguồn không nhắc nửa đêm', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-12T00:00',
        startRaw: 'ngày 12/11/2026',
      }),
      { now: NOW, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Báo bug trước ngày 12/11/2026.' },
    );
    expect(c.start.value).toBeNull();
    expect(c.start.date).toBe('2026-11-12');
    expect(c.uncertain).toContain('gio_chua_ro');
  });

  it('nhận suy tháng/năm với "trước ngày 12" và gắn cờ ngay_suy_doan', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-12',
        startRaw: 'trước ngày 12',
      }),
      { now: NOW, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Nhớ báo bug trước ngày 12 nhé.' },
    );
    expect(c.start.date).toBe('2026-11-12');
    expect(c.uncertain).toContain('ngay_suy_doan');
  });

  it('nhận khoảng ngày cuối tháng không có chữ "ngày" (vd "tầm 28 hoặc 29")', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-28',
        startRaw: 'tầm 28 hoặc 29',
      }),
      { now: NOW, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Cuối tháng này (tầm 28 hoặc 29) sẽ chạy bản beta.' },
    );
    expect(c.start.date).toBe('2026-11-28');
    expect(c.uncertain).toContain('ngay_suy_doan');
  });

  it('giữ ngày tương đối dạng date-only cho "thứ 3 tuần sau"', () => {
    const c = normalizeEvent(
      raw({
        start: '2026-11-10',
        startRaw: 'thứ 3 tuần sau',
      }),
      { now: NOW, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Chốt giao diện màn hình Home: thứ 3 tuần sau.' },
    );
    expect(c.start.date).toBe('2026-11-10');
    expect(c.uncertain).toContain('ngay_tuong_doi');
    expect(c.uncertain).toContain('gio_chua_ro');
  });

  it('buildSystemPrompt tạo lịch tham chiếu 14 ngày kèm cả "tuần sau" và "tuần tới"', () => {
    const sys = buildSystemPrompt({
      now: new Date(2026, 11, 3, 20, 0, 0),
      timezone: 'Asia/Ho_Chi_Minh',
      document: { title: 'Test' },
    });
    expect(sys).toContain('Thứ 3 tuần sau / Thứ ba tuần tới = 2026-12-08');
  });

  it('hậu kiểm tự tính YYYY-MM-DD khi LLM trả start=null cho "thứ 3 tuần sau" và "tầm 28 hoặc 29"', () => {
    const dec3 = new Date(2026, 11, 3, 20, 0, 0);
    const tuesday = normalizeEvent(
      raw({
        start: null,
        startRaw: 'thứ 3 tuần sau',
        quote: 'Chốt giao diện màn hình Home: thứ 3 tuần sau.',
      }),
      { now: dec3, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Chốt giao diện màn hình Home: thứ 3 tuần sau.' },
    );
    expect(tuesday.start.date).toBe('2026-12-08');
    expect(tuesday.uncertain).toContain('ngay_suy_doan');

    const beta = normalizeEvent(
      raw({
        start: null,
        startRaw: '',
        quote: 'Cuối tháng này (tầm 28 hoặc 29) sẽ chạy bản beta nội bộ.',
      }),
      { now: dec3, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Cuối tháng này (tầm 28 hoặc 29) sẽ chạy bản beta nội bộ.' },
    );
    expect(beta.start.date).toBe('2026-12-28');
    expect(beta.uncertain).toContain('ngay_suy_doan');

    const fromSummary = normalizeEvent(
      raw({
        title: 'Chốt giao diện màn hình Home',
        start: null,
        startRaw: '',
        summary: ['Chốt bản cuối vào thứ 3 tuần sau'],
        quote: 'Chốt giao diện màn hình Home.',
      }),
      { now: dec3, timezone: 'Asia/Ho_Chi_Minh', sourceText: 'Chốt giao diện màn hình Home.' },
    );
    expect(fromSummary.start.date).toBe('2026-12-08');
    expect(fromSummary.uncertain).toContain('ngay_suy_doan');
  });
});

describe('Layer 1 dedup & summary redundancy & display kind', () => {
  it('dedupeCandidates giữ bản ghi đầy đủ thông tin hơn thay vì luôn giữ phần tử đầu', () => {
    const sparse = makeCandidate({
      title: 'Họp chốt giao diện Home',
      start: { value: null, date: '2026-11-10', raw: '10/11/2026' },
      summary: [],
    });
    const rich = makeCandidate({
      title: 'Họp chốt giao diện Home',
      start: { value: '2026-11-10T14:00', date: null, raw: '14:00 10/11/2026' },
      end: { value: '2026-11-10T15:00', date: null, raw: '15:00' },
      summary: ['Phòng họp B203'],
    });
    const result = dedupeCandidates([sparse, rich], []);
    expect(result.kept).toHaveLength(1);
    expect(result.kept[0]?.start.value).toBe('2026-11-10T14:00');
    expect(result.kept[0]?.summary).toEqual(['Phòng họp B203']);
  });

  it('isSummaryRedundant phát hiện dòng tóm tắt lặp lại tiêu đề nhưng giữ thông tin mới', () => {
    expect(isSummaryRedundant('Họp nhóm đồ án tốt nghiệp', 'Họp nhóm đồ án')).toBe(true);
    expect(isSummaryRedundant('Nộp báo cáo cuối kỳ', 'Phòng 302 nhà C1, mang theo bản in')).toBe(false);
  });

  it('classifyEventDisplayKind phân biệt Sự kiện / Hạn chót / Công việc', () => {
    const deadline = makeEvent(
      {
        title: 'Hạn nộp báo cáo đồ án',
        label: 'công_vụ',
        startValue: '2026-11-12T17:00',
        endValue: null,
        durationMinutesInput: null,
        summary: [],
        relatedProfiles: [],
        sources: [],
      },
      NOW,
    );
    const task = makeEvent(
      {
        title: 'Chuẩn bị slide thuyết trình',
        label: 'công_vụ',
        startValue: null,
        startDate: null,
        endValue: null,
        durationMinutesInput: null,
        summary: [],
        relatedProfiles: [],
        sources: [],
      },
      NOW,
    );
    const meeting = makeEvent(
      {
        title: 'Họp nhóm tuần',
        label: 'công_vụ',
        startValue: '2026-11-05T09:00',
        endValue: null,
        durationMinutesInput: 60,
        summary: [],
        relatedProfiles: [],
        sources: [],
      },
      NOW,
    );

    expect(classifyEventDisplayKind(deadline)).toBe('deadline');
    expect(classifyEventDisplayKind(task)).toBe('task');
    expect(classifyEventDisplayKind(meeting)).toBe('event');
  });
});
