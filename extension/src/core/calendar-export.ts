import type { Event } from '../shared/contracts';
import { addDays, isValidDateOnly, parseDateOnly, parseLocalDateTime } from './dates';
import { eventEndValue } from './events';

export interface CalendarExportCheck {
  canExport: boolean;
  needsClarification: boolean;
  needsDurationNotice: boolean;
  error?: string;
  suggestedDurationMinutes?: number;
}

function formatGCalDateTime(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  return `${year}${month}${day}T${hours}${minutes}${seconds}`;
}

function formatGCalDateOnly(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}${month}${day}`;
}

/**
 * Kiểm tra tính hợp lệ và các lưu ý trước khi mở Google Calendar.
 */
export function checkCalendarExport(event: Event): CalendarExportCheck {
  // 1. Phải có ngày hoặc giờ bắt đầu hợp lệ
  if (!event.start.value && !event.start.date) {
    if (event.start.raw && !isValidDateOnly(event.start.raw)) {
      return {
        canExport: false,
        needsClarification: false,
        needsDurationNotice: false,
        error: 'Ngày hoặc giờ bắt đầu không hợp lệ (không tồn tại trong lịch).',
      };
    }
    return {
      canExport: false,
      needsClarification: false,
      needsDurationNotice: false,
      error: 'Sự kiện thiếu thời điểm bắt đầu. Hãy bổ sung ngày giờ trước khi mở Google Calendar.',
    };
  }

  // 2. Trường hợp có giờ bắt đầu cụ thể
  if (event.start.value) {
    const startDate = parseLocalDateTime(event.start.value);
    if (!startDate) {
      return {
        canExport: false,
        needsClarification: false,
        needsDurationNotice: false,
        error: 'Ngày hoặc giờ bắt đầu không hợp lệ (không tồn tại trong lịch).',
      };
    }

    const rawEnd = event.end?.value ?? eventEndValue(event);
    if (rawEnd) {
      const endDate = parseLocalDateTime(rawEnd);
      if (!endDate) {
        return {
          canExport: false,
          needsClarification: false,
          needsDurationNotice: false,
          error: 'Thời điểm kết thúc không hợp lệ.',
        };
      }
      if (endDate.getTime() <= startDate.getTime()) {
        return {
          canExport: false,
          needsClarification: false,
          needsDurationNotice: false,
          error: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.',
        };
      }
      return { canExport: true, needsClarification: false, needsDurationNotice: false };
    }

    // Có giờ bắt đầu nhưng thiếu giờ kết thúc -> gợi ý 60 phút
    return {
      canExport: true,
      needsClarification: false,
      needsDurationNotice: true,
      suggestedDurationMinutes: 60,
    };
  }

  // 3. Trường hợp chỉ có ngày (chưa có giờ cụ thể)
  if (event.start.date) {
    if (!isValidDateOnly(event.start.date)) {
      return {
        canExport: false,
        needsClarification: false,
        needsDurationNotice: false,
        error: 'Ngày bắt đầu không hợp lệ (không tồn tại trong lịch).',
      };
    }

    const endDateStr = event.end?.date ?? (event.end?.raw && isValidDateOnly(event.end.raw) ? event.end.raw : (event.end?.raw ?? null));
    if (endDateStr) {
      if (!isValidDateOnly(endDateStr)) {
        return {
          canExport: false,
          needsClarification: false,
          needsDurationNotice: false,
          error: 'Ngày kết thúc không hợp lệ.',
        };
      }
      if (endDateStr < event.start.date) {
        return {
          canExport: false,
          needsClarification: false,
          needsDurationNotice: false,
          error: 'Ngày kết thúc không được trước ngày bắt đầu.',
        };
      }
    }

    // Sự kiện có ngày nhưng chưa rõ giờ: đánh dấu để người dùng biết
    const isUncertainTime = event.validation.uncertain.includes('gio_chua_ro');
    return {
      canExport: true,
      needsClarification: isUncertainTime,
      needsDurationNotice: false,
    };
  }

  return { canExport: false, needsClarification: false, needsDurationNotice: false };
}

/** Tương thích ngược: kiểm tra tối thiểu xem có thể xuất không. */
export function canExportToCalendar(event: Event): boolean {
  return checkCalendarExport(event).canExport;
}

export interface BuildGCalOptions {
  /** Múi giờ sự kiện; mặc định 'Asia/Ho_Chi_Minh' theo yêu cầu BA. */
  timezone?: string;
  /** Giới hạn độ dài URL an toàn do sản phẩm quy định. Mặc định 2000. */
  maxUrlLength?: number;
  /** Xuất dưới dạng sự kiện cả ngày ngay cả khi đối tượng có giờ. */
  forceAllDay?: boolean;
}

/**
 * Sinh liên kết URL để mở trang tạo sự kiện trên Google Calendar với dữ liệu điền sẵn.
 * Trả về `null` nếu dữ liệu ngày giờ không hợp lệ.
 */
export function buildGoogleCalendarUrl(
  event: Event,
  options: BuildGCalOptions = {},
): { url: string; truncated: boolean } | null {
  const check = checkCalendarExport(event);
  if (!check.canExport) return null;

  const timezone = options.timezone ?? 'Asia/Ho_Chi_Minh';
  const maxUrlLength = options.maxUrlLength ?? 2000;

  const isAllDay = Boolean(options.forceAllDay || (!event.start.value && event.start.date));
  let datesParam = '';

  if (!isAllDay && event.start.value) {
    const startDate = parseLocalDateTime(event.start.value);
    if (!startDate) return null;

    let endDate: Date;
    const endStr = eventEndValue(event);
    if (endStr) {
      endDate = parseLocalDateTime(endStr) ?? new Date(startDate.getTime() + 60 * 60_000);
    } else if (event.durationMinutes && event.durationMinutes > 0) {
      endDate = new Date(startDate.getTime() + event.durationMinutes * 60_000);
    } else {
      endDate = new Date(startDate.getTime() + 60 * 60_000);
    }

    datesParam = `${formatGCalDateTime(startDate)}/${formatGCalDateTime(endDate)}`;
  } else {
    const dateStr = event.start.date ?? (event.start.value ? event.start.value.slice(0, 10) : null);
    if (!dateStr) return null;
    const startDate = parseDateOnly(dateStr);
    if (!startDate) return null;

    let endDate: Date;
    const endDateStr = event.end?.date ?? (event.end?.value ? event.end.value.slice(0, 10) : null);
    if (endDateStr) {
      const parsedEnd = parseDateOnly(endDateStr);
      // Trên Google Calendar, sự kiện cả ngày có ngày kết thúc là độc quyền (exclusive), nên cộng thêm 1 ngày theo lịch
      endDate = parsedEnd ? addDays(parsedEnd, 1) : addDays(startDate, 1);
    } else {
      endDate = addDays(startDate, 1);
    }

    datesParam = `${formatGCalDateOnly(startDate)}/${formatGCalDateOnly(endDate)}`;
  }

  const detailsParts: string[] = [];
  if (event.summary.length > 0) {
    detailsParts.push(event.summary.join('\n'));
  }
  if (event.sources.length > 0) {
    const sourceLines = event.sources.map((s) => `• ${s.title}${s.url ? ` (${s.url})` : ''}`);
    detailsParts.push(`Nguồn trích:\n${sourceLines.join('\n')}`);
  }

  let fullDetails = detailsParts.join('\n\n');
  let truncated = false;

  const makeUrl = (detailsText: string) => {
    const url = new URL('https://calendar.google.com/calendar/render');
    url.searchParams.set('action', 'TEMPLATE');
    url.searchParams.set('text', event.title || 'Sự kiện');
    url.searchParams.set('dates', datesParam);
    if (!isAllDay) {
      // Truyền múi giờ chỉ định rõ ràng qua tham số ctz cho sự kiện có giờ
      url.searchParams.set('ctz', timezone);
    }
    if (detailsText) {
      url.searchParams.set('details', detailsText);
    }
    return url.toString();
  };

  let candidateUrl = makeUrl(fullDetails);

  // Nếu vượt ngưỡng an toàn URL, ưu tiên giữ nguồn và rút gọn phần summary
  if (candidateUrl.length > maxUrlLength && fullDetails.length > 0) {
    truncated = true;
    const sourcesBlock = event.sources.length > 0
      ? `\n\nNguồn trích:\n${event.sources.map((s) => `• ${s.title}${s.url ? ` (${s.url})` : ''}`).join('\n')}`
      : '';
    const safeSummaryLength = Math.max(0, maxUrlLength - makeUrl('').length - sourcesBlock.length - 100);
    const trimmedSummary = event.summary.join('\n').slice(0, safeSummaryLength);
    fullDetails = `${trimmedSummary}… (nội dung đã được rút gọn)${sourcesBlock}`;
    candidateUrl = makeUrl(fullDetails);
  }

  return { url: candidateUrl, truncated };
}
