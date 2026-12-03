import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarUrl,
  canExportToCalendar,
  checkCalendarExport,
} from '../../src/core/calendar-export';
import { makeEvent } from '../../src/core/events';
import type { EventInput } from '../../src/core/events';

const NOW = new Date('2026-11-27T10:00:00Z');

function input(patch: Partial<EventInput> = {}): EventInput {
  return {
    title: 'Họp đồ án',
    label: 'công_vụ',
    startValue: '2026-11-28T09:00',
    endValue: '2026-11-28T10:00',
    durationMinutesInput: null,
    summary: ['Thảo luận kiến trúc', 'Chốt tiến độ'],
    relatedProfiles: [],
    sources: [],
    ...patch,
  };
}

describe('calendar-export module (Phase 1.1)', () => {
  it('TC-11: từ chối sự kiện không có thời điểm bắt đầu', () => {
    const event = makeEvent(input({ startValue: null, startDate: null }), NOW);
    const check = checkCalendarExport(event);
    expect(check.canExport).toBe(false);
    expect(canExportToCalendar(event)).toBe(false);
    expect(buildGoogleCalendarUrl(event)).toBeNull();
    expect(check.error).toContain('thiếu thời điểm bắt đầu');
  });

  it('TC-12: từ chối ngày bắt đầu không tồn tại trong lịch (ví dụ 2026-02-30)', () => {
    const event = makeEvent(input({ startValue: null, startDate: '2026-02-30' }), NOW);
    const check = checkCalendarExport(event);
    expect(check.canExport).toBe(false);
    expect(check.error).toContain('không hợp lệ');
  });

  it('TC-13: từ chối khi thời điểm kết thúc trước hoặc bằng thời điểm bắt đầu', () => {
    const invalidTimed = makeEvent(
      input({ startValue: '2026-11-28T10:00', endValue: '2026-11-28T09:00' }),
      NOW,
    );
    const checkTimed = checkCalendarExport(invalidTimed);
    expect(checkTimed.canExport).toBe(false);
    expect(checkTimed.error).toContain('kết thúc phải sau thời điểm bắt đầu');

    const invalidDateOnly = makeEvent(
      input({ startValue: null, startDate: '2026-11-29', endValue: null, endDate: '2026-11-28' }),
      NOW,
    );
    const checkDate = checkCalendarExport(invalidDateOnly);
    expect(checkDate.canExport).toBe(false);
    expect(checkDate.error).toContain('không được trước ngày bắt đầu');
  });

  it('TC-14: sự kiện có ngày nhưng chưa rõ giờ: cho phép xuất nhưng đánh dấu needsClarification', () => {
    const event = makeEvent(
      input({
        startValue: null,
        startDate: '2026-11-28',
        endValue: null,
        endDate: null,
        extraUncertain: ['gio_chua_ro'],
      }),
      NOW,
    );
    const check = checkCalendarExport(event);
    expect(check.canExport).toBe(true);
    expect(check.needsClarification).toBe(true);
  });

  it('TC-15: sự kiện cả ngày: xuất đúng định dạng và ngày kết thúc exclusive (+1 ngày theo lịch)', () => {
    const event = makeEvent(
      input({
        title: 'Ngày hội AI',
        startValue: null,
        startDate: '2026-11-28',
        endValue: null,
        endDate: '2026-11-28',
      }),
      NOW,
    );
    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('dates')).toBe('20261128/20261129');
  });

  it('TC-16: sự kiện nhiều ngày: giữ đúng khoảng thời gian theo lịch (+1 ngày exclusive cho end date)', () => {
    const event = makeEvent(
      input({
        title: 'Hội thảo khoa học 3 ngày',
        startValue: null,
        startDate: '2026-11-28',
        endValue: null,
        endDate: '2026-11-30',
      }),
      NOW,
    );
    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('dates')).toBe('20261128/20261201');
  });

  it('TC-17: sự kiện qua nửa đêm: giữ đúng ngày kết thúc', () => {
    const event = makeEvent(
      input({
        title: 'Hackathon qua đêm',
        startValue: '2026-11-28T22:00',
        endValue: '2026-11-29T06:00',
      }),
      NOW,
    );
    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('dates')).toBe('20261128T220000/20261129T060000');
  });

  it('TC-18: thiếu giờ kết thúc: gợi ý thời lượng 60 phút và bật cờ needsDurationNotice', () => {
    const event = makeEvent(
      input({
        startValue: '2026-11-28T14:00',
        endValue: null,
        durationMinutesInput: null,
      }),
      NOW,
    );
    const check = checkCalendarExport(event);
    expect(check.canExport).toBe(true);
    expect(check.needsDurationNotice).toBe(true);
    expect(check.suggestedDurationMinutes).toBe(60);

    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('dates')).toBe('20261128T140000/20261128T150000');
  });

  it('TC-19: truyền múi giờ sự kiện qua tham số ctz (mặc định Asia/Ho_Chi_Minh)', () => {
    const event = makeEvent(input(), NOW);
    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('ctz')).toBe('Asia/Ho_Chi_Minh');

    const customRes = buildGoogleCalendarUrl(event, { timezone: 'Asia/Tokyo' });
    expect(new URL(customRes!.url).searchParams.get('ctz')).toBe('Asia/Tokyo');
  });

  it('TC-20: hỗ trợ Unicode tiếng Việt, ký tự đặc biệt và URL nguồn an toàn', () => {
    const event = makeEvent(
      input({
        title: 'Họp “Chiến lược” & Đào tạo: 100%!',
        summary: ['Mục tiêu: Đạt 10/10 điểm! & Tăng trưởng #1'],
        sources: [
          {
            documentId: 'doc_1',
            kind: 'web_page',
            title: 'Trang thông báo: Lịch làm việc & Trao đổi',
            url: 'https://example.com/view?id=123&ref=home#section',
            quote: 'Họp lúc 9h',
          },
        ],
      }),
      NOW,
    );
    const res = buildGoogleCalendarUrl(event);
    expect(res).not.toBeNull();
    const parsed = new URL(res!.url);
    expect(parsed.searchParams.get('text')).toBe('Họp “Chiến lược” & Đào tạo: 100%!');
    expect(parsed.searchParams.get('details')).toContain('https://example.com/view?id=123&ref=home#section');
  });

  it('TC-21: rút gọn an toàn phần mô tả khi URL vượt quá giới hạn an toàn, bảo toàn nguồn trích', () => {
    const summaryLines = Array.from({ length: 5 }, (_, i) => `Ghi chú tóm tắt số ${i + 1} của sự kiện quan trọng.`);
    const event = makeEvent(
      input({
        summary: summaryLines,
        sources: [
          {
            documentId: 'doc_2',
            kind: 'web_page',
            title: 'Nguồn bắt buộc giữ',
            url: 'https://example.com/source',
          },
        ],
      }),
      NOW,
    );
    const res = buildGoogleCalendarUrl(event, { maxUrlLength: 320 });
    expect(res).not.toBeNull();
    expect(res!.truncated).toBe(true);
    // URLSearchParams encode url thành https%3A%2F%2Fexample.com%2Fsource hoặc decodeURIComponent chứa URL gốc
    expect(decodeURIComponent(res!.url)).toContain('https://example.com/source');
  });

  it('TC-22: không làm thay đổi (mutate) object sự kiện khi xuất lịch', () => {
    const original = makeEvent(input(), NOW);
    const snapshot = JSON.stringify(original);
    buildGoogleCalendarUrl(original);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(original.status).toBe('nhap');
  });
});
