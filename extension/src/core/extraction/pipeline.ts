import type { EventCandidate, NormalizedDocument, Profile, ProfileLinkMode } from '../../shared/contracts';
import { newId } from '../ids';
import { InferenceError } from '../ports/inference';
import type { InferenceProvider } from '../ports/inference';
import { chunkText } from './chunk';
import { dedupeCandidates } from './dedup';
import { normalizeEvents } from './normalize';
import { attachProfiles } from './profile-match';
import { linkProfilesWithLlm } from './profile-link';
import { buildPrompt, DEFAULT_TIMEZONE, RETRY_SUFFIX } from './prompt';
import { parseRawExtraction } from './schema';
import type { CandidateRunMeta, DedupInput } from './types';

/**
 * Ghép các mảnh thuần của Slice A thành một lần trích hoàn chỉnh:
 * chia đoạn → prompt → provider → parse (retry 1 lần) → normalize → khớp hồ sơ → dedup.
 * Không đọc DOM, không ghi DB, không phụ thuộc Chrome.
 */

export interface ExtractionProgress {
  stage: string;
  chunkIndex: number;
  chunkCount: number;
  /** Giai đoạn ghi DB; mặc định là đang gọi model. */
  phase?: 'running' | 'persisting';
}

export interface ExtractionSettings {
  chunkChars: number;
  maxChunks: number;
  maxTokens: number;
  temperature: number;
}

export interface ExtractRequest {
  document: Pick<NormalizedDocument, 'documentId' | 'source' | 'title' | 'sourceUrl' | 'text'>;
  profiles: Profile[];
  settings: ExtractionSettings;
  provider: InferenceProvider;
  /** Mốc "hôm nay" cố định cho cả lần chạy. */
  now?: Date;
  timezone?: string;
  signal?: AbortSignal;
  /** Sự kiện đã có trong DB, để không sinh trùng khi quét lại. */
  existing?: DedupInput[];
  /**
   * Chế độ tự liên kết hồ sơ; mặc định `'basic'` giữ đúng hành vi cũ
   * (gắn theo từng chunk trước khử trùng). `'llm'` hoãn việc gắn tới sau khử
   * trùng rồi chạy 1-pass; `'off'` bỏ trống `relatedProfiles`.
   */
  profileLinking?: ProfileLinkMode;
  onProgress?: (progress: ExtractionProgress) => void;
}

export interface ExtractedCandidate {
  candidate: EventCandidate;
  run: CandidateRunMeta;
}

export interface ExtractionOutcome {
  runId: string;
  items: ExtractedCandidate[];
  duplicates: EventCandidate[];
  duplicateEventIds?: string[];
  chunkCount: number;
  /** `true` khi tài liệu dài hơn `maxChunks × chunkChars`. */
  truncated: boolean;
  totalChars: number;
  latencyMs: number;
  /** Ghi chú khi chế độ `llm` phải fallback về thuật toán cơ bản. */
  profileLinkNote: string | null;
  /** Thời gian lần gọi liên kết hồ sơ (để đo riêng khỏi `latencyMs`). */
  profileLinkLatencyMs: number;
}

function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new InferenceError('aborted', 'Đã huỷ trích xuất.');
}

export async function extractEvents(request: ExtractRequest): Promise<ExtractionOutcome> {
  const now = request.now ?? new Date();
  const timezone = request.timezone ?? DEFAULT_TIMEZONE;
  const linking = request.profileLinking ?? 'basic';
  const { chunks, truncated, totalChars } = chunkText(request.document.text, {
    chunkChars: request.settings.chunkChars,
    maxChunks: request.settings.maxChunks,
  });

  if (chunks.length === 0) {
    throw new Error('Nội dung này không có chữ để trích xuất.');
  }

  const runId = newId('run');
  const collected: ExtractedCandidate[] = [];
  let latencyMs = 0;

  for (const chunk of chunks) {
    assertNotAborted(request.signal);
    request.onProgress?.({
      stage: `Đang đọc đoạn ${chunk.index + 1}/${chunks.length}…`,
      chunkIndex: chunk.index + 1,
      chunkCount: chunks.length,
    });

    const prompt = buildPrompt({ document: request.document, now, timezone }, chunk);
    const base = {
      system: prompt.system,
      user: prompt.user,
      maxTokens: request.settings.maxTokens,
      temperature: request.settings.temperature,
      signal: request.signal,
    };

    let result = await request.provider.run(base);
    let parsed = parseRawExtraction(result.raw);

    // Chỉ retry khi JSON sai schema; lỗi mạng/timeout đã ném từ provider.
    if (!parsed.ok) {
      assertNotAborted(request.signal);
      result = await request.provider.run({ ...base, user: `${prompt.user}\n\n${RETRY_SUFFIX}` });
      parsed = parseRawExtraction(result.raw);
    }
    if (!parsed.ok) {
      throw new Error(
        `Đoạn ${chunk.index + 1}/${chunks.length}: ${parsed.error}. Không lưu sự kiện nào để tránh dữ liệu rác.`,
      );
    }

    latencyMs += result.latencyMs;
    const run: CandidateRunMeta = {
      runId,
      provider: request.provider.id,
      model: result.model,
      promptVersion: prompt.promptVersion,
      chunkIndex: chunk.index,
      chunkCount: chunks.length,
      latencyMs: result.latencyMs,
    };
    const normalized = normalizeEvents(parsed.value.events, {
      now,
      timezone,
      sourceText: chunk.text,
    });
    const candidates =
      linking === 'basic'
        ? normalized.map((candidate) =>
            attachProfiles(candidate, request.profiles, request.document.title),
          )
        : normalized;
    for (const candidate of candidates) collected.push({ candidate, run });
  }

  const deduped = dedupeCandidates(
    collected.map((item) => item.candidate),
    request.existing ?? [],
  );
  const duplicateSet = new Set(deduped.duplicates);

  let items = collected.filter((item) => !duplicateSet.has(item.candidate));
  let profileLinkNote: string | null = null;
  let profileLinkLatencyMs = 0;

  // Liên kết hồ sơ bằng LLM chạy SAU khử trùng để không tốn token cho bản trùng.
  if (linking === 'llm' && items.length > 0 && request.profiles.length > 0) {
    assertNotAborted(request.signal);
    request.onProgress?.({
      stage: 'Đang liên kết hồ sơ…',
      chunkIndex: chunks.length,
      chunkCount: chunks.length,
    });
    const linked = await linkProfilesWithLlm({
      candidates: items.map((item) => item.candidate),
      profiles: request.profiles,
      documentTitle: request.document.title,
      provider: request.provider,
      maxTokens: request.settings.maxTokens,
      temperature: request.settings.temperature,
      signal: request.signal,
    });
    items = items.map((item, index) => ({
      ...item,
      candidate: linked.candidates[index] ?? item.candidate,
    }));
    profileLinkNote = linked.note;
    profileLinkLatencyMs = linked.latencyMs;
  }

  return {
    runId,
    items,
    duplicates: deduped.duplicates,
    duplicateEventIds: deduped.duplicateMatchedEventIds ?? [],
    chunkCount: chunks.length,
    truncated,
    totalChars,
    latencyMs,
    profileLinkNote,
    profileLinkLatencyMs,
  };
}
