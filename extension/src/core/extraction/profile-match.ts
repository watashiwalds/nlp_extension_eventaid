import { EventCandidateSchema } from '../../shared/contracts';
import type { EventCandidate, Profile } from '../../shared/contracts';

/**
 * Khớp hồ sơ SAU khi model đã trích xong sự kiện.
 *
 * Trước đây danh sách hồ sơ nằm trong prompt và model phải vừa trích vừa chọn
 * `profileIds`; với từ 2 hồ sơ, hồ sơ tạo sau thường bị bỏ sót. Cách khớp dưới
 * đây chạy trên toàn bộ hồ sơ, không phụ thuộc thứ tự hay việc model có để ý hay không.
 *
 * Nguyên tắc: chỉ dùng bằng chứng nằm trong chính sự kiện (`quote`, `title`,
 * `summary`, tiêu đề tài liệu). Không quét toàn văn để tránh gán mọi hồ sơ trong
 * một thông báo nhóm.
 */

export interface ProfileMatchInput {
  title: string;
  summary: string[];
  quote?: string;
  /** Dùng cho trường hợp tài liệu là lịch/công tác của một người. */
  documentTitle?: string;
}

type MatchKind = 'name' | 'nickname' | 'email' | 'givenName' | 'keyword';
type SourceKind = 'quote' | 'title' | 'summary' | 'documentTitle';

interface MatchTerm {
  /** Chuẩn hoá bỏ dấu, dùng cho cụm từ nhiều token. */
  text: string;
  /** Giữ dấu, dùng cho token đơn ngắn để tránh "An" khớp "án". */
  raw: string;
  singleToken: boolean;
  kind: MatchKind;
  weight: number;
}

interface MatchSource {
  kind: SourceKind;
  text: string;
  raw: string;
  /** Các từ gốc giữ nguyên hoa/thường để nhận diện tên riêng viết hoa hoặc sau danh xưng. */
  originalWords: string[];
  weight: number;
}

interface ScoredProfile {
  profile: Profile;
  score: number;
}

const NAME_WEIGHT = 100;
const EMAIL_WEIGHT = 100;
const NICKNAME_WEIGHT = 80;
const LAST_TWO_NAME_WEIGHT = 75;
const GIVEN_NAME_WEIGHT = 65;
const KEYWORD_WEIGHT = 40;

const HONORIFICS = new Set([
  'anh',
  'chi',
  'em',
  'ban',
  'thay',
  'co',
  'sep',
  'ong',
  'ba',
  'chu',
  'bac',
  'mr',
  'ms',
  'mrs',
  'dr',
]);

const SOURCE_WEIGHTS: Record<SourceKind, number> = {
  quote: 3,
  title: 2,
  summary: 2,
  documentTitle: 1,
};

/** Bỏ dấu tiếng Việt, lowercase, chỉ giữ chữ/số và gom khoảng trắng. */
function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Giữ dấu tiếng Việt, chỉ bỏ ký tự trang trí — dùng cho token đơn. */
function normalizeWordsKeepDiacritics(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsPhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

function termText(text: string, minSingleTokenLength: number): string | null {
  const normalized = normalizeForMatch(text);
  if (!normalized) return null;
  const tokens = normalized.split(' ');
  if (tokens.length === 1 && (tokens[0]?.length ?? 0) < minSingleTokenLength) return null;
  return normalized;
}

function splitOriginalWords(text: string): string[] {
  const words = text.match(/[\p{L}\p{N}]+/gu);
  return words ?? [];
}

function isCapitalized(word: string): boolean {
  const first = word.charAt(0);
  return first !== '' && first === first.toUpperCase() && first !== first.toLowerCase();
}

function containsGivenName(source: MatchSource, term: MatchTerm): boolean {
  const words = source.originalWords;
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const keepDiacritics = word.toLowerCase();
    const matched =
      keepDiacritics === term.raw ||
      (term.text.length >= 3 && normalizeForMatch(word) === term.text);
    if (!matched) continue;
    // Chữ cái đầu của `title` luôn viết hoa theo quy tắc tiêu đề (vd "Sơn nhà"),
    // không tự coi đó là tên riêng nếu không có danh xưng.
    if (isCapitalized(word) && !(source.kind === 'title' && i === 0)) return true;
    const prev = i > 0 ? normalizeForMatch(words[i - 1] ?? '') : '';
    if (prev && HONORIFICS.has(prev)) return true;
  }
  return false;
}

function containsTerm(source: MatchSource, term: MatchTerm): boolean {
  if (term.kind === 'givenName') return containsGivenName(source, term);
  if (!term.singleToken) return containsPhrase(source.text, term.text);

  // Token đơn như "An" phải khớp nguyên dạng có dấu, tránh "án" → "an".
  if (containsPhrase(source.raw, term.raw)) return true;

  // Vẫn cho phép "Bình" khớp "binh" khi token đủ dài; token 2 ký tự thì không.
  return term.text.length >= 3 && containsPhrase(source.text, term.text);
}

interface UniquenessChecks {
  namePartIsUnique: (part: string) => boolean;
  keywordIsUnique: (keyword: string) => boolean;
}

function splitNameParts(name: string): { lastTwo?: string; lastOne?: string } {
  const tokens = normalizeWordsKeepDiacritics(name).split(' ').filter(Boolean);
  if (tokens.length < 2) return {};
  return {
    lastTwo: tokens.slice(-2).join(' '),
    lastOne: tokens[tokens.length - 1],
  };
}

function profileTerms(profile: Profile, checks: UniquenessChecks): MatchTerm[] {
  const terms: MatchTerm[] = [];
  const add = (text: string, kind: MatchKind, weight: number, minSingleTokenLength: number) => {
    const normalized = termText(text, minSingleTokenLength);
    if (!normalized) return;
    terms.push({
      text: normalized,
      raw: normalizeWordsKeepDiacritics(text),
      singleToken: normalized.split(' ').length === 1,
      kind,
      weight,
    });
  };

  add(profile.name, 'name', NAME_WEIGHT, 2);
  const { lastTwo, lastOne } = splitNameParts(profile.name);
  if (lastTwo && checks.namePartIsUnique(normalizeForMatch(lastTwo))) {
    add(lastTwo, 'nickname', LAST_TWO_NAME_WEIGHT, 2);
  }
  if (lastOne && checks.namePartIsUnique(normalizeForMatch(lastOne))) {
    add(lastOne, 'givenName', GIVEN_NAME_WEIGHT, 2);
  }
  for (const nickname of profile.nicknames) add(nickname, 'nickname', NICKNAME_WEIGHT, 2);
  if (profile.email) add(profile.email, 'email', EMAIL_WEIGHT, 2);

  const weakTexts = [...profile.keywords, profile.role, profile.org].filter(Boolean);
  for (const rawText of weakTexts) {
    const normalized = termText(rawText, 3);
    if (normalized && checks.keywordIsUnique(normalized)) {
      terms.push({
        text: normalized,
        raw: normalizeWordsKeepDiacritics(rawText),
        singleToken: normalized.split(' ').length === 1,
        kind: 'keyword',
        weight: KEYWORD_WEIGHT,
      });
    }
  }
  return terms;
}

function makeSource(kind: SourceKind, rawInput: string): MatchSource {
  return {
    kind,
    text: normalizeForMatch(rawInput),
    raw: normalizeWordsKeepDiacritics(rawInput),
    originalWords: splitOriginalWords(rawInput),
    weight: SOURCE_WEIGHTS[kind],
  };
}

function buildSources(input: ProfileMatchInput): MatchSource[] {
  return [
    makeSource('quote', input.quote ?? ''),
    makeSource('title', input.title),
    makeSource('summary', input.summary.join(' ')),
    makeSource('documentTitle', input.documentTitle ?? ''),
  ];
}

function matchStrong(
  terms: MatchTerm[],
  profile: Profile,
  sources: MatchSource[],
): ScoredProfile | null {
  let best = 0;
  for (const term of terms) {
    if (term.kind === 'keyword') continue;
    for (const source of sources) {
      if (containsTerm(source, term)) {
        best = Math.max(best, term.weight * source.weight);
      }
    }
  }
  return best > 0 ? { profile, score: best } : null;
}

function matchWeak(
  terms: MatchTerm[],
  profile: Profile,
  sources: MatchSource[],
): ScoredProfile | null {
  const eventSources = sources.filter((source) => source.kind !== 'documentTitle');
  let best = 0;
  for (const term of terms) {
    if (term.kind !== 'keyword') continue;
    for (const source of eventSources) {
      if (containsTerm(source, term)) {
        best = Math.max(best, term.weight * source.weight);
      }
    }
  }
  return best > 0 ? { profile, score: best } : null;
}

function sortAndLimit(matches: ScoredProfile[]): string[] {
  return matches
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      return left.profile.name.localeCompare(right.profile.name, 'vi');
    })
    .slice(0, 10)
    .map((match) => match.profile.id);
}

/**
 * Trả về id các hồ sơ khớp với một sự kiện.
 *
 * Tín hiệu mạnh (tên đầy đủ, biệt danh, email) thắng tín hiệu yếu (từ khoá).
 * Từ khoá chỉ được dùng khi không có tín hiệu mạnh, chỉ xét trong `quote`, và
 * phải là từ khoá duy nhất của đúng một hồ sơ.
 */
export function matchProfileIds(input: ProfileMatchInput, profiles: Profile[]): string[] {
  if (profiles.length === 0) return [];

  const keywordOwners = new Map<string, Set<string>>();
  const namePartOwners = new Map<string, Set<string>>();
  const addOwner = (map: Map<string, Set<string>>, raw: string, profileId: string) => {
    const normalized = normalizeForMatch(raw);
    if (!normalized) return;
    const owners = map.get(normalized) ?? new Set<string>();
    owners.add(profileId);
    map.set(normalized, owners);
  };

  for (const profile of profiles) {
    for (const keyword of profile.keywords) addOwner(keywordOwners, keyword, profile.id);
    if (profile.role) addOwner(keywordOwners, profile.role, profile.id);
    if (profile.org) addOwner(keywordOwners, profile.org, profile.id);
    const { lastTwo, lastOne } = splitNameParts(profile.name);
    if (lastTwo) addOwner(namePartOwners, lastTwo, profile.id);
    if (lastOne) addOwner(namePartOwners, lastOne, profile.id);
  }

  const checks: UniquenessChecks = {
    namePartIsUnique: (part) => (namePartOwners.get(part)?.size ?? 0) === 1,
    keywordIsUnique: (keyword) => (keywordOwners.get(keyword)?.size ?? 0) === 1,
  };

  const sources = buildSources(input);
  const termsByProfile = new Map(
    profiles.map((profile) => [profile.id, profileTerms(profile, checks)] as const),
  );

  const strong: ScoredProfile[] = [];
  for (const profile of profiles) {
    const match = matchStrong(termsByProfile.get(profile.id) ?? [], profile, sources);
    if (match) strong.push(match);
  }
  if (strong.length > 0) return sortAndLimit(strong);

  const weak: ScoredProfile[] = [];
  for (const profile of profiles) {
    const match = matchWeak(termsByProfile.get(profile.id) ?? [], profile, sources);
    if (match) weak.push(match);
  }
  return sortAndLimit(weak);
}

/** Gắn `relatedProfiles` đã khớp vào candidate; giữ candidate hợp lệ theo schema. */
export function attachProfiles(
  candidate: EventCandidate,
  profiles: Profile[],
  documentTitle?: string,
): EventCandidate {
  const relatedProfiles = matchProfileIds(
    {
      title: candidate.title,
      summary: candidate.summary,
      ...(candidate.quote ? { quote: candidate.quote } : {}),
      ...(documentTitle ? { documentTitle } : {}),
    },
    profiles,
  );

  return EventCandidateSchema.parse({ ...candidate, relatedProfiles });
}
