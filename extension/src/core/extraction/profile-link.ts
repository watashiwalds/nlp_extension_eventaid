import { z } from 'zod';
import { EventCandidateSchema } from '../../shared/contracts';
import type { EventCandidate, Profile } from '../../shared/contracts';
import { isAbortedError } from '../ports/inference';
import type { InferenceProvider } from '../ports/inference';
import { attachProfiles } from './profile-match';
import { RETRY_SUFFIX } from './prompt';

/**
 * Liên kết hồ sơ bằng LLM — phương thức 2 của "Tự động liên kết hồ sơ".
 *
 * Một lần gọi duy nhất (1-pass) sau khi đã khử trùng: toàn bộ sự kiện sống sót +
 * toàn bộ hồ sơ hiện có, ở định dạng nén một dòng mỗi đối tượng. Model chỉ được
 * chọn id trong danh sách; đầu ra được hậu kiểm trước khi gắn vào candidate.
 *
 * Chiến lược dự phòng đã chốt: LLM quyết định trước; sự kiện nào cuối cùng không
 * có liên kết hợp lệ từ LLM (không được liệt kê, hoặc id không có thật) thì chạy
 * thuật toán cơ bản cho riêng sự kiện đó; LLM sập hoàn toàn (lỗi mạng, JSON sai
 * 2 lần, vượt trần ngữ cảnh) thì cả lô fallback về thuật toán cơ bản kèm ghi chú.
 */

export const PROFILE_LINK_PROMPT_VERSION = 'pl-v1';

/** Trần cứng của 1-pass; vượt trần thì không gọi LLM, dùng thuật toán cơ bản. */
export const PROFILE_LINK_MAX_EVENTS = 40;
export const PROFILE_LINK_MAX_PROFILES = 60;
/** Trích dẫn tối đa đưa vào prompt — đủ làm bằng chứng tên người, không phình ngữ cảnh. */
export const PROFILE_LINK_QUOTE_CHARS = 150;

export const PROFILE_LINK_FAIL_NOTE = (reason: string): string =>
  `Liên kết hồ sơ bằng AI không thành công (${reason}); đã dùng thuật toán cơ bản.`;
export const PROFILE_LINK_OVER_BUDGET_NOTE =
  'Sự kiện hoặc hồ sơ nhiều hơn mức gửi được cho AI; đã dùng thuật toán cơ bản.';

export interface ProfileLinkOutcome {
  /** Cùng thứ tự và cùng độ dài với danh sách đầu vào. */
  candidates: EventCandidate[];
  /** Ghi chú cho người dùng khi đã phải fallback; `null` khi LLM chạy tốt. */
  note: string | null;
  latencyMs: number;
  usedLlm: boolean;
}

export interface ProfileLinkRequest {
  candidates: EventCandidate[];
  profiles: Profile[];
  documentTitle?: string;
  provider: InferenceProvider;
  maxTokens: number;
  temperature: number;
  signal?: AbortSignal;
}

export interface BuiltProfileLinkPrompt {
  system: string;
  user: string;
}

/** Bỏ ký tự phá định dạng một dòng trước khi đưa vào prompt. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function clip(text: string, max: number): string {
  return oneLine(text).slice(0, max);
}

/** Một dòng/hồ sơ: `#id | Tên | biệt danh: … | Chức vị @ Đơn vị | email | từ khoá: …`. */
export function formatProfileLine(profile: Profile): string {
  const parts = [`#${profile.id}`, profile.name];
  if (profile.nicknames.length > 0) parts.push(`biệt danh: ${profile.nicknames.join(', ')}`);
  const position = [profile.role, profile.org].filter(Boolean).join(' @ ');
  if (position) parts.push(position);
  if (profile.email) parts.push(profile.email);
  if (profile.keywords.length > 0) parts.push(`từ khoá: ${profile.keywords.join(', ')}`);
  return clip(parts.join(' | '), 240);
}

/** Một dòng/sự kiện: `#1 | Tiêu đề | nhãn | thời điểm | trích: "…"`. */
export function formatCandidateLine(candidate: EventCandidate): string {
  const parts = [candidate.title, candidate.label];
  const when = candidate.start.value ?? candidate.start.date ?? '';
  if (when) parts.push(when);
  if (candidate.quote) parts.push(`trích: "${clip(candidate.quote, PROFILE_LINK_QUOTE_CHARS)}"`);
  return parts.map((part) => clip(part, 200)).join(' | ');
}

export function buildProfileLinkPrompt(input: {
  candidates: EventCandidate[];
  profiles: Profile[];
}): BuiltProfileLinkPrompt {
  const system =
    'Bạn gán hồ sơ người dùng cho sự kiện lịch trình. Chỉ trả JSON, không giải thích, không markdown.';
  const user = [
    'Gắn mỗi sự kiện với các hồ sơ liên quan.',
    '',
    'Hồ sơ hiện có:',
    ...input.profiles.map(formatProfileLine),
    '',
    'Sự kiện vừa trích:',
    ...input.candidates.map((candidate, index) => `#${index + 1} | ${formatCandidateLine(candidate)}`),
    '',
    [
      'Quy tắc:',
      '1. `event` là số thứ tự của sự kiện trong danh sách trên (bắt đầu từ 1).',
      '2. Chỉ dùng id hồ sơ xuất hiện trong danh sách; không bịa id mới.',
      '3. Chỉ gán khi có bằng chứng trong tiêu đề hoặc trích dẫn: tên đầy đủ, biệt danh, email, hoặc chức vụ/đơn vị khớp rõ.',
      '4. Không chắc hoặc sự kiện không liên quan tới ai thì trả mảng `profileIds` rỗng.',
      '5. Một sự kiện có thể gán nhiều hồ sơ (tối đa 10) khi văn bản nhắc tới nhiều người.',
      '6. Chỉ trả JSON đúng schema: {"links":[{"event":1,"profileIds":["<id>"]}]}',
    ].join('\n'),
  ].join('\n');
  return { system, user };
}

/** Schema thô của phản hồi; trần 10 id/sự kiện do hậu kiểm tự làm sạch. */
export const ProfileLinkResponseSchema = z.object({
  links: z.array(
    z.object({
      event: z.number().int().min(1),
      profileIds: z.array(z.string()),
    }),
  ),
});

/**
 * Đọc và hậu kiểm phản hồi của model: JSON sai schema ném lỗi (để retry),
 * id không có thật / mục ngoài phạm vi bị loại im lặng. Trả về map
 * `số thứ tự (1-based) -> mảng id đã làm sạch`.
 */
export function parseProfileLinkResponse(
  raw: string,
  candidateCount: number,
  validIds: ReadonlySet<string>,
): Map<number, string[]> {
  const text = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  const parsed = ProfileLinkResponseSchema.safeParse(JSON.parse(fenced?.[1] ?? text));
  if (!parsed.success) {
    throw new Error(`Phản hồi không đúng schema liên kết hồ sơ: ${parsed.error.issues[0]?.message ?? 'không đọc được'}`);
  }

  const links = new Map<number, string[]>();
  for (const link of parsed.data.links) {
    if (link.event < 1 || link.event > candidateCount) continue;
    const cleaned = [...new Set(link.profileIds)].filter((id) => validIds.has(id)).slice(0, 10);
    if (cleaned.length > 0) links.set(link.event, cleaned);
  }
  return links;
}

/**
 * Gắn kết quả LLM vào candidates; sự kiện không có liên kết hợp lệ nào từ LLM
 * được thuật toán cơ bản lấp chỗ trống (nguyên tắc đã chốt với người dùng).
 */
export function applyProfileLinks(
  candidates: EventCandidate[],
  links: Map<number, string[]>,
  profiles: Profile[],
  documentTitle?: string,
): EventCandidate[] {
  return candidates.map((candidate, index) => {
    const llmIds = links.get(index + 1);
    if (llmIds && llmIds.length > 0) {
      return EventCandidateSchema.parse({ ...candidate, relatedProfiles: llmIds });
    }
    return attachProfiles(candidate, profiles, documentTitle);
  });
}

/** Thuật toán cơ bản cho toàn lô — dùng khi tắt LLM (off không chạy, nhưng fallback cần). */
function basicForAll(
  candidates: EventCandidate[],
  profiles: Profile[],
  documentTitle?: string,
): EventCandidate[] {
  return applyProfileLinks(candidates, new Map(), profiles, documentTitle);
}

/**
 * Chạy 1-pass liên kết hồ sơ bằng LLM. Không bao giờ làm hỏng job trích xuất:
 * ngoài lỗi huỷ, mọi thất bại đều kết thúc bằng thuật toán cơ bản kèm ghi chú.
 */
export async function linkProfilesWithLlm(request: ProfileLinkRequest): Promise<ProfileLinkOutcome> {
  const { candidates, profiles, provider, signal } = request;
  if (candidates.length === 0 || profiles.length === 0) {
    return { candidates: [...candidates], note: null, latencyMs: 0, usedLlm: false };
  }

  if (candidates.length > PROFILE_LINK_MAX_EVENTS || profiles.length > PROFILE_LINK_MAX_PROFILES) {
    return {
      candidates: basicForAll(candidates, profiles, request.documentTitle),
      note: PROFILE_LINK_OVER_BUDGET_NOTE,
      latencyMs: 0,
      usedLlm: false,
    };
  }

  const validIds = new Set(profiles.map((profile) => profile.id));
  const prompt = buildProfileLinkPrompt({ candidates, profiles });
  const base = {
    system: prompt.system,
    user: prompt.user,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
    signal,
  };

  let latencyMs = 0;
  try {
    let result = await provider.run(base);
    latencyMs += result.latencyMs;
    let links: Map<number, string[]>;
    try {
      links = parseProfileLinkResponse(result.raw, candidates.length, validIds);
    } catch {
      // Chỉ retry khi JSON sai schema; lỗi mạng/timeout đã ném từ provider.
      result = await provider.run({ ...base, user: `${prompt.user}\n\n${RETRY_SUFFIX}` });
      latencyMs += result.latencyMs;
      links = parseProfileLinkResponse(result.raw, candidates.length, validIds);
    }
    return {
      candidates: applyProfileLinks(candidates, links, profiles, request.documentTitle),
      note: null,
      latencyMs,
      usedLlm: true,
    };
  } catch (error) {
    if (signal?.aborted || isAbortedError(error)) throw error;
    const reason = error instanceof Error ? error.message : 'lỗi không xác định';
    return {
      candidates: basicForAll(candidates, profiles, request.documentTitle),
      note: PROFILE_LINK_FAIL_NOTE(reason),
      latencyMs,
      usedLlm: false,
    };
  }
}
