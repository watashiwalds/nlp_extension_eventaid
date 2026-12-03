import type { Event, EventCandidate } from '../../shared/contracts';
import type { DedupInput, DedupResult } from './types';

/**
 * Khoá so trùng tiêu đề: bỏ dấu tiếng Việt, lowercase, bỏ ký tự trang trí.
 * "Họp nhóm đồ án" và "hop nhom do an!" cho cùng một khoá.
 */
export function normalizeTitleKey(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Chỉ coi là trùng khi CHẮC CHẮN:
 * - tiêu đề trùng khít sau khi chuẩn hoá, VÀ
 * - cả hai cùng thiếu thời điểm, hoặc:
 *   + cả hai đều có giờ cụ thể: trùng đúng thời điểm (`09:00` và `09:04` vẫn giữ cả hai)
 *   + ít nhất một bên chỉ có ngày: cùng ngày `YYYY-MM-DD`.
 * Một bên có ngày, bên kia không → giữ cả hai (recall > precision).
 */
export function isLikelyDuplicate(a: DedupInput, b: DedupInput): boolean {
  const titleA = normalizeTitleKey(a.title);
  const titleB = normalizeTitleKey(b.title);
  if (!titleA || titleA !== titleB) return false;

  const startA = a.startValue ?? a.startDate ?? null;
  const startB = b.startValue ?? b.startDate ?? null;
  if (!startA && !startB) return true;
  if (!startA || !startB) return false;

  if (a.startValue && b.startValue) {
    const timeA = Date.parse(a.startValue);
    const timeB = Date.parse(b.startValue);
    if (Number.isNaN(timeA) || Number.isNaN(timeB)) return false;
    return timeA === timeB;
  }

  return startA.slice(0, 10) === startB.slice(0, 10);
}

export function candidateDedupInput(candidate: EventCandidate): DedupInput {
  return {
    title: candidate.title,
    startValue: candidate.start.value,
    startDate: candidate.start.date,
  };
}

export function eventDedupInput(event: Event): DedupInput {
  return {
    title: event.title,
    startValue: event.start.value,
    startDate: event.start.date,
    eventId: event.id,
  };
}

function candidateRichness(c: EventCandidate): number {
  let score = 0;
  if (c.start.value) score += 10;
  else if (c.start.date) score += 5;
  if (c.end?.value) score += 3;
  else if (c.end?.date) score += 1;
  score += Math.min(c.summary.length, 3);
  return score;
}

/**
 * Khử trùng trong cùng lần chạy và với sự kiện đã có trong DB.
 * Nếu cùng sự kiện xuất hiện 2 lần trong batch, giữ bản có đủ ngày/giờ và thông tin hơn.
 */
export function dedupeCandidates(
  candidates: EventCandidate[],
  existing: DedupInput[] = [],
): DedupResult {
  const kept: EventCandidate[] = [];
  const duplicates: EventCandidate[] = [];
  const matchedEventIds = new Set<string>();
  const known = [...existing];

  for (const candidate of candidates) {
    const input = candidateDedupInput(candidate);
    const existingMatch = existing.find((item) => isLikelyDuplicate(input, item));
    if (existingMatch) {
      duplicates.push(candidate);
      if (existingMatch.eventId) matchedEventIds.add(existingMatch.eventId);
      continue;
    }

    const keptIndex = kept.findIndex((item) => isLikelyDuplicate(input, candidateDedupInput(item)));
    if (keptIndex >= 0) {
      const prev = kept[keptIndex]!;
      if (candidateRichness(candidate) > candidateRichness(prev)) {
        kept[keptIndex] = candidate;
        duplicates.push(prev);
      } else {
        duplicates.push(candidate);
      }
      continue;
    }

    kept.push(candidate);
    known.push(input);
  }

  return { kept, duplicates, duplicateMatchedEventIds: [...matchedEventIds] };
}
