import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  aggregateDecision,
  resolveFilterMode,
  summarizeFilter,
} from '../../src/core/extraction/prefilter';
import {
  MockContentFilter,
  mockAnalysis,
  mockTaskAnalysis,
} from '../../src/core/extraction/mock-filter';
import { MOCK_EXTRACTION } from '../../src/core/extraction/mock-provider';
import type { FilterWindow, WindowAnalysis } from '../../src/core/extraction/filter-types';
import {
  PhobertTaskFilter,
} from '../../src/platform/inference/phobert-filter';
import { FilterError, isFilterAborted } from '../../src/core/ports/content-filter';
import type { ContentFilter } from '../../src/core/ports/content-filter';
import type { InferenceProvider, InferenceRequest } from '../../src/core/ports/inference';
import { runExtractionJob } from '../../src/platform/offscreen/run-job';
import type { ExtractionJobDeps } from '../../src/platform/offscreen/run-job';
import { DEFAULT_FILTER_SETTINGS } from '../../src/platform/storage/filter-settings';
import { DEFAULT_PROFILE_LINK_SETTINGS } from '../../src/platform/storage/profile-link-settings';
import { FILTER_FAIL_OPEN_NOTE, FILTER_REPORT_NOTE } from '../../src/shared/constants';
import { LlmSettingsSchema } from '../../src/shared/contracts';
import type {
  Event,
  FilterMode,
  FilterSettings,
  LlmSettings,
  NormalizedDocument,
} from '../../src/shared/contracts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeWindow(index: number, text = `cửa sổ ${index}`): FilterWindow {
  return { index, text, charStart: index * 100, charEnd: index * 100 + text.length };
}

function ok(window: FilterWindow, analysis = mockAnalysis()): WindowAnalysis {
  return { ok: true, window, analysis };
}

function failed(window: FilterWindow, reason = 'network'): WindowAnalysis {
  return { ok: false, window, reason };
}

const SETTINGS = { skipConfidence: 0.85, minSentencesToSkip: 3 };

const NOW = new Date(2026, 9, 27, 8, 0, 0);

const llmSettings: LlmSettings = LlmSettingsSchema.parse({
  endpoint: 'http://127.0.0.1:8080',
  temperature: 0.1,
  maxTokens: 1200,
  timeoutMs: 120000,
  chunkChars: 5000,
  maxChunks: 4,
});

function makeDocument(overrides: Partial<NormalizedDocument> = {}): NormalizedDocument {
  return {
    documentId: 'doc_regression',
    source: 'web_page',
    title: 'Thông báo sự kiện',
    text: [
      'Lớp họp nhóm đồ án lúc 9:00 ngày 2/11/2026 tại phòng B203.',
      'Hạn nộp báo cáo giữa kỳ là 20/11.',
      'Mọi người xác nhận tham dự trước thứ Sáu.',
    ].join('\n'),
    sourceUrl: 'https://example.com/thong-bao',
    capturedAt: NOW.toISOString(),
    extractionMethod: 'readability',
    contentHash: 'hash',
    truncated: false,
    charCount: 0,
    ...overrides,
  };
}

interface JobHarness {
  deps: ExtractionJobDeps;
  doc: NormalizedDocument;
  saved: Event[];
  requests: InferenceRequest[];
  counters: { provider: number; filter: number };
}

function createJobHarness(options: {
  mode?: FilterMode;
  filter?: ContentFilter;
  document?: NormalizedDocument;
} = {}): JobHarness {
  const doc = options.document ?? makeDocument();
  const saved: Event[] = [];
  const requests: InferenceRequest[] = [];
  const counters = { provider: 0, filter: 0 };

  const filterSettings: FilterSettings = {
    ...DEFAULT_FILTER_SETTINGS,
    mode: options.mode ?? 'screen',
  };
  const filter = options.filter ?? new MockContentFilter([mockAnalysis()]);

  const provider: InferenceProvider = {
    id: 'mock',
    health: async () => ({ ok: true }),
    run: async (request) => {
      requests.push(request);
      return { raw: JSON.stringify(MOCK_EXTRACTION), latencyMs: 0, model: 'mock' };
    },
  };

  const deps: ExtractionJobDeps = {
    getDocument: async () => doc,
    listProfiles: async () => [],
    listEvents: async () => [],
    loadLlmSettings: async () => llmSettings,
    loadFilterSettings: async () => filterSettings,
    loadProfileLinkSettings: async () => DEFAULT_PROFILE_LINK_SETTINGS,
    saveEvent: async (event) => {
      saved.push(event);
    },
    createProvider: () => {
      counters.provider += 1;
      return provider;
    },
    createFilter: () => {
      counters.filter += 1;
      return filter;
    },
    now: () => NOW,
  };

  return { deps, doc, saved, requests, counters };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('EVENTAID ĐỢT A — BỘ KIỂM THỬ HỒI QUY TOÀN DIỆN (TIÊU CHÍ 1 - 7)', () => {
  // =========================================================================
  // TIÊU CHÍ 1: Xác thực Checkpoint & Từ chối Fallback
  // =========================================================================
  describe('Tiêu chí 1: Checkpoint validation & rejection', () => {
    it('TC-C1-01: /health trả 200 với device và model chuẩn Schedule Gate', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          status: 'ok',
          model: 'PhoBERT Schedule Gate (schedule_label)',
          device: 'cpu',
          threshold: 0.20,
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const filter = new PhobertTaskFilter();
      const health = await filter.health();
      expect(health).toEqual({ ok: true, device: 'cpu' });
    });

    it('TC-C1-02: /health trả 503 khi model chưa nạp hoặc sai nhãn bài toán', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(
          {
            status: 'error',
            model: null,
            error: 'Checkpoint sai nhãn bài toán Schedule Gate!',
          },
          503,
        ),
      );
      vi.stubGlobal('fetch', fetchMock);

      const filter = new PhobertTaskFilter();
      const health = await filter.health();
      expect(health.ok).toBe(false);
      if (!health.ok) {
        expect(health.reason).toContain('đang tải model hoặc checkpoint không hợp lệ');
      }
    });

    it('TC-C1-03: /health trả 200 nhưng status error được phát hiện và báo lỗi', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          status: 'error',
          error: 'Không tìm thấy model tại đường dẫn chỉ định.',
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const filter = new PhobertTaskFilter();
      const health = await filter.health();
      expect(health.ok).toBe(false);
      if (!health.ok) {
        expect(health.reason).toContain('Không tìm thấy model');
      }
    });
  });

  // =========================================================================
  // TIÊU CHÍ 2: Sửa luật xã giao & Phản ánh scored_sentences & Sửa lỗi QA Audit
  // =========================================================================
  describe('Tiêu chí 2: Courtesy rule, scored_sentences contract & QA audit fixes', () => {
    it('TC-C2-01: Đoạn chỉ có câu xã giao thuần túy trả scored_sentences = 0 và confidence = 0.0', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          has_task: false,
          confidence: 0.0,
          needs_review: false,
          evidence: [],
          total_sentences: 2,
          scored_sentences: 0,
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const filter = new PhobertTaskFilter();
      const analysis = await filter.analyze('Cảm ơn mọi người. Thanks.');

      expect(analysis.hasTask).toBe(false);
      expect(analysis.confidence).toBe(0.0);
      expect(analysis.totalSentences).toBe(2);
      expect(analysis.scoredSentences).toBe(0);
      expect(analysis.evidence).toHaveLength(0);
    });

    it('TC-C2-02: Câu chứa lịch có tiền tố cảm ơn được đưa vào PhoBERT và tính scored_sentences = 1', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse({
          has_task: true,
          confidence: 0.88,
          needs_review: false,
          evidence: [
            {
              sentence_index: 1,
              sentence: 'Cảm ơn mọi người, cuộc họp chuyển sang 14:00 thứ Sáu.',
              task_confidence: 0.88,
            },
          ],
          total_sentences: 1,
          scored_sentences: 1,
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const filter = new PhobertTaskFilter();
      const analysis = await filter.analyze(
        'Cảm ơn mọi người, cuộc họp chuyển sang 14:00 thứ Sáu.',
      );

      expect(analysis.hasTask).toBe(true);
      expect(analysis.confidence).toBe(0.88);
      expect(analysis.scoredSentences).toBe(1);
      expect(analysis.evidence[0]?.sentence).toContain('14:00 thứ Sáu');
    });

    it('TC-C2-03 (QA Case 1): Phản hồi âm đời cũ thiếu scored_sentences, total=3, conf=0.99 ⇒ uncertain (KHÔNG bỏ qua)', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.99,
        totalSentences: 3,
        scoredSentences: undefined, // Mô phỏng API đời cũ thiếu trường scored_sentences
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('uncertain');
    });

    it('TC-C2-04 (QA Case 2): Phản hồi âm có scored=4 > total=1, conf=0.99 ⇒ uncertain (KHÔNG bỏ qua)', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.99,
        totalSentences: 1,
        scoredSentences: 4, // Sai quan hệ: scored_sentences > total_sentences
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('uncertain');
    });

    it('TC-C2-05: HTTP Client từ chối response khi scored_sentences > total_sentences (invalid-response)', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          jsonResponse({
            has_task: false,
            confidence: 0.99,
            needs_review: false,
            evidence: [],
            total_sentences: 1,
            scored_sentences: 4, // Sai quan hệ
          }),
        ),
      );

      const filter = new PhobertTaskFilter();
      await expect(filter.analyze('test')).rejects.toMatchObject({
        kind: 'invalid-response',
      });
    });

    it('TC-C2-06: HTTP Client không tự điền total_sentences khi response thiếu scored_sentences', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          jsonResponse({
            has_task: false,
            confidence: 0.99,
            needs_review: false,
            evidence: [],
            total_sentences: 5,
            // không có scored_sentences
          }),
        ),
      );

      const filter = new PhobertTaskFilter();
      const res = await filter.analyze('test');
      expect(res.scoredSentences).toBeUndefined();
    });
  });

  // =========================================================================
  // TIÊU CHÍ 3: Gộp điểm âm min(1 - p_schedule) & Kiểm thử biên
  // =========================================================================
  describe('Tiêu chí 3: Negative aggregation & threshold boundaries', () => {
    it('TC-C3-01: Điểm câu nghi vấn p_task=0.19 tạo p_non_task=0.81 < 0.85 ⇒ uncertain (không bị skip)', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.81, // min(0.81, 0.94, 0.99)
        totalSentences: 3,
        scoredSentences: 3,
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('uncertain');
    });

    it('TC-C3-02: Điểm âm biên đúng 0.85 với đủ câu ⇒ no_event (được phép skip)', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.85,
        totalSentences: 3,
        scoredSentences: 3,
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('no_event');
    });

    it('TC-C3-03: Câu có p_task=0.20 đúng ngưỡng kích hoạt được ghi nhận has_task = true', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: true,
        confidence: 0.20,
        evidence: [{ sentence: 'Lịch họp lúc 10h', taskConfidence: 0.20 }],
        totalSentences: 3,
        scoredSentences: 3,
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('has_event');
    });
  });

  // =========================================================================
  // TIÊU CHÍ 4: Xử lý tài liệu không đủ bằng chứng
  // =========================================================================
  describe('Tiêu chí 4: Insufficient evidence handling', () => {
    it('TC-C4-01: Văn bản chỉ có câu xã giao (scoredSentences=0, confidence=0.0) ⇒ uncertain', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.0,
        totalSentences: 2,
        scoredSentences: 0,
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('uncertain');
    });

    it('TC-C4-02: Tài liệu có 2 câu chấm điểm + 1 câu xã giao (< 3 câu được chấm) ⇒ uncertain', () => {
      const window = makeWindow(0);
      const analysis = mockAnalysis({
        hasTask: false,
        confidence: 0.95,
        totalSentences: 3,
        scoredSentences: 2,
      });

      const decision = aggregateDecision([window], [ok(window, analysis)], SETTINGS);
      expect(decision).toBe('uncertain');
    });
  });

  // =========================================================================
  // TIÊU CHÍ 5: Phân định screen vs report ở cấp tài liệu
  // =========================================================================
  describe('Tiêu chí 5: Document-level decision in screen vs report', () => {
    it('TC-C5-01: resolveFilterMode giữ nguyên cấu hình screen / report cho web_page', () => {
      expect(resolveFilterMode('screen', undefined, 'web_page')).toBe('screen');
      expect(resolveFilterMode('report', undefined, 'web_page')).toBe('report');
      expect(resolveFilterMode('off', undefined, 'web_page')).toBe('off');
    });

    it('TC-C5-02: summarizeFilter ghi nhận đầy đủ thống kê và decision no_event khi đạt ngưỡng', () => {
      const [w1, w2] = [makeWindow(0), makeWindow(1)];
      const a1 = mockAnalysis({ confidence: 0.90, totalSentences: 2, scoredSentences: 2, latencyMs: 150 });
      const a2 = mockAnalysis({ confidence: 0.88, totalSentences: 2, scoredSentences: 2, latencyMs: 200 });

      const report = summarizeFilter([w1!, w2!], [ok(w1!, a1), ok(w2!, a2)], SETTINGS);
      expect(report.applied).toBe(true);
      expect(report.decision).toBe('no_event');
      expect(report.confidence).toBe(0.88);
      expect(report.totalSentences).toBe(4);
      expect(report.latencyMs).toBe(350);
      expect(report.evidenceCount).toBe(0);
    });

    it('TC-C5-03: Cửa sổ có has_task kéo toàn bộ quyết định thành has_event', () => {
      const [w1, w2] = [makeWindow(0), makeWindow(1)];
      const a1 = mockAnalysis({ confidence: 0.95, totalSentences: 3, scoredSentences: 3 });
      const a2 = mockTaskAnalysis({ confidence: 0.75, totalSentences: 2, scoredSentences: 2 });

      const report = summarizeFilter([w1!, w2!], [ok(w1!, a1), ok(w2!, a2)], SETTINGS);
      expect(report.decision).toBe('has_event');
      expect(report.confidence).toBe(0.75);
      expect(report.evidenceCount).toBe(1);
    });
  });

  // =========================================================================
  // TIÊU CHÍ 6: Đường chạy an toàn Fail-Open & Tôn trọng Abort
  // =========================================================================
  describe('Tiêu chí 6: Fail-open path and abort handling', () => {
    it('TC-C6-01: Một cửa sổ lỗi mạng ⇒ decision rơi về uncertain (fail-open)', () => {
      const [w1, w2] = [makeWindow(0), makeWindow(1)];
      const a1 = mockAnalysis({ confidence: 0.95 });

      const decision = aggregateDecision([w1!, w2!], [ok(w1!, a1), failed(w2!, 'HTTP 500')], SETTINGS);
      expect(decision).toBe('uncertain');
    });

    it('TC-C6-02: PhoBERT service trả 500 ném FilterError loại http', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Model failed', { status: 500 })));
      const filter = new PhobertTaskFilter();

      const error = await filter.analyze('test').catch((e) => e);
      expect(error).toBeInstanceOf(FilterError);
      expect((error as FilterError).kind).toBe('http');
      expect((error as FilterError).status).toBe(500);
    });

    it('TC-C6-03: Người dùng huỷ via AbortSignal ném aborted', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: unknown, init?: RequestInit) =>
            new Promise((_res, rej) => {
              init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
            }),
        ),
      );

      const controller = new AbortController();
      const filter = new PhobertTaskFilter();
      const promise = filter.analyze('test', { signal: controller.signal });
      controller.abort();

      const error = await promise.catch((e) => e);
      expect(isFilterAborted(error)).toBe(true);
    });
  });

  // =========================================================================
  // TIÊU CHÍ 6b: Kiểm thử Cấp Job với Provider Stub (Yêu cầu QA 2)
  // =========================================================================
  describe('Tiêu chí 6b: Job-level harness tests with Provider Stub', () => {
    it('TC-JOB-01: API cũ thiếu scored_sentences ⇒ job fail-open và thực sự gọi provider stub', async () => {
      const filter = new MockContentFilter([
        mockAnalysis({
          hasTask: false,
          confidence: 0.99,
          totalSentences: 3,
          scoredSentences: undefined,
        }),
      ]);

      const h = createJobHarness({ mode: 'screen', filter });
      const result = await runExtractionJob('doc_regression', h.deps, () => {});

      expect(result.filterDecision).toBe('uncertain');
      expect(h.counters.provider).toBe(1); // Provider stub THỰC SỰ được gọi!
      expect(h.saved.length).toBeGreaterThan(0);
    });

    it('TC-JOB-02: Số câu bất hợp lệ (scored=4 > total=1) ⇒ job fail-open và thực sự gọi provider stub', async () => {
      const filter = new MockContentFilter([
        mockAnalysis({
          hasTask: false,
          confidence: 0.99,
          totalSentences: 1,
          scoredSentences: 4,
        }),
      ]);

      const h = createJobHarness({ mode: 'screen', filter });
      const result = await runExtractionJob('doc_regression', h.deps, () => {});

      expect(result.filterDecision).toBe('uncertain');
      expect(h.counters.provider).toBe(1); // Provider stub THỰC SỰ được gọi!
      expect(h.saved.length).toBeGreaterThan(0);
    });

    it('TC-JOB-03: Timeout ở bước sàng lọc ⇒ job fail-open và thực sự gọi provider stub', async () => {
      const filter = new MockContentFilter([
        new FilterError('timeout', 'Dịch vụ sàng lọc không phản hồi sau 15 giây.'),
      ]);

      const h = createJobHarness({ mode: 'screen', filter });
      const result = await runExtractionJob('doc_regression', h.deps, () => {});

      expect(result.filterApplied).toBe(false);
      expect(result.filterNote).toContain(FILTER_FAIL_OPEN_NOTE);
      expect(result.filterNote).toContain('không phản hồi');
      expect(h.counters.provider).toBe(1); // Provider stub THỰC SỰ được gọi!
      expect(h.saved.length).toBeGreaterThan(0);
    });

    it('TC-JOB-04: Lỗi HTTP 503 từ dịch vụ sàng lọc ⇒ job fail-open và thực sự gọi provider stub', async () => {
      const filter = new MockContentFilter([
        new FilterError('http', 'Dịch vụ sàng lọc trả lỗi 503.', 503),
      ]);

      const h = createJobHarness({ mode: 'screen', filter });
      const result = await runExtractionJob('doc_regression', h.deps, () => {});

      expect(result.filterApplied).toBe(false);
      expect(result.filterNote).toContain('503');
      expect(h.counters.provider).toBe(1); // Provider stub THỰC SỰ được gọi!
    });

    it('TC-JOB-05: Sai schema (invalid-response) ⇒ job fail-open và thực sự gọi provider stub', async () => {
      const filter = new MockContentFilter([
        new FilterError('invalid-response', 'Dịch vụ sàng lọc trả về nội dung rỗng hoặc sai cấu trúc.'),
      ]);

      const h = createJobHarness({ mode: 'screen', filter });
      const result = await runExtractionJob('doc_regression', h.deps, () => {});

      expect(result.filterApplied).toBe(false);
      expect(result.filterNote).toContain('sai cấu trúc');
      expect(h.counters.provider).toBe(1); // Provider stub THỰC SỰ được gọi!
    });

    it('TC-JOB-06: Người dùng huỷ ngang bằng AbortSignal ⇒ job dừng, KHÔNG gọi provider stub', async () => {
      const filter = new MockContentFilter([mockAnalysis()]);
      const h = createJobHarness({ mode: 'screen', filter });

      const controller = new AbortController();
      controller.abort(); // Huỷ trước khi chạy

      await expect(
        runExtractionJob('doc_regression', h.deps, () => {}, controller.signal),
      ).rejects.toThrow('Đã huỷ');

      expect(h.counters.provider).toBe(0); // Provider stub KHÔNG BAO GIỜ được gọi khi huỷ!
      expect(h.saved).toHaveLength(0);
    });

    it('TC-JOB-07: Đối chứng trên cùng tài liệu âm hợp lệ: screen KHÔNG gọi provider, report VẪN gọi provider', async () => {
      const validNegativeAnalysis = mockAnalysis({
        hasTask: false,
        confidence: 0.95,
        totalSentences: 10,
        scoredSentences: 10,
      });

      // Nhánh 1: Chế độ screen -> KHÔNG gọi provider
      const hScreen = createJobHarness({
        mode: 'screen',
        filter: new MockContentFilter([validNegativeAnalysis]),
      });
      const resScreen = await runExtractionJob('doc_regression', hScreen.deps, () => {});

      expect(resScreen.filterDecision).toBe('no_event');
      expect(hScreen.counters.provider).toBe(0); // KHÔNG gọi provider
      expect(resScreen.savedCount).toBe(0);

      // Nhánh 2: Chế độ report -> VẪN gọi provider
      const hReport = createJobHarness({
        mode: 'report',
        filter: new MockContentFilter([validNegativeAnalysis]),
      });
      const resReport = await runExtractionJob('doc_regression', hReport.deps, () => {});

      expect(resReport.filterDecision).toBe('no_event');
      expect(resReport.filterNote).toBe(FILTER_REPORT_NOTE);
      expect(hReport.counters.provider).toBe(1); // VẪN gọi provider
      expect(resReport.savedCount).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // TIÊU CHÍ 7: Miễn trừ vùng chọn & Tính toàn vẹn hệ thống
  // =========================================================================
  describe('Tiêu chí 7: Selection/paste bypass & system integrity', () => {
    it('TC-C7-01: Vùng chọn (selection) luôn trả về filterMode off kể cả khi force', () => {
      expect(resolveFilterMode('screen', undefined, 'selection')).toBe('off');
      expect(resolveFilterMode('screen', 'force', 'selection')).toBe('off');
      expect(resolveFilterMode('report', 'force', 'selection')).toBe('off');
    });

    it('TC-C7-02: Văn bản dán (paste) luôn trả về filterMode off', () => {
      expect(resolveFilterMode('screen', undefined, 'paste')).toBe('off');
      expect(resolveFilterMode('screen', 'force', 'paste')).toBe('off');
    });
  });
});
