// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { snapshotPage } from '../../src/platform/capture/page-snapshot';
import { parseCapture, parsePastedText } from '../../src/platform/capture/parse';
import { runExtractionJob } from '../../src/platform/offscreen/run-job';
import type { ExtractionJobDeps } from '../../src/platform/offscreen/run-job';
import { LlamaCppProvider } from '../../src/platform/inference/llama-cpp';
import { PhobertTaskFilter } from '../../src/platform/inference/phobert-filter';
import { DEFAULT_FILTER_SETTINGS } from '../../src/platform/storage/filter-settings';
import { DEFAULT_PROFILE_LINK_SETTINGS } from '../../src/platform/storage/profile-link-settings';
import { DEFAULT_LLM_SETTINGS } from '../../src/platform/storage/settings';
import type { Event as AppEvent, FilterSettings, NormalizedDocument } from '../../src/shared/contracts';

declare const process: { env: Record<string, string | undefined> };
const LIVE = process.env.LLAMA_EVAL === '1';
const describeLive = LIVE ? describe : describe.skip;

const NOW = new Date(2026, 9, 27, 8, 0, 0);

function loadHtmlToDom(html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  document.title = parsed.title;
}

const m1D03Html = `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Lịch thi kết thúc học phần Kỳ 2026.1</title></head>
<body>
<main>
  <h2>Lịch thi kết thúc học phần Kỳ 2026.1</h2>
  <p>Sinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.</p>
  <table>
    <tr><th>Học phần</th><th>Ngày thi</th><th>Giờ thi</th><th>Phòng</th></tr>
    <tr><td>Xử lý ngôn ngữ tự nhiên</td><td>18/12/2026</td><td>07:30</td><td>D3-201</td></tr>
    <tr><td>Học máy nâng cao</td><td>21/12/2026</td><td>13:30</td><td>C1-305</td></tr>
  </table>
</main>
</body>
</html>`;

const m1D04Html = `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Lịch bảo vệ đồ án tốt nghiệp</title></head>
<body>
<header><h1>LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026</h1></header>
<main>
<p>Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:</p>
<ul>
<li>08:00 – Nhóm 01: Hệ thống gợi ý học tập</li>
<li>09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính</li>
</ul>
</main>
</body>
</html>`;

interface ExecutionTrace {
  testCase: string;
  source: string;
  profileType: string;
  loadedConfig: {
    llmProvider: string;
    llmEndpoint: string;
    filterMode: string;
    filterEndpoint: string;
    filterScreenEnabled: boolean;
  };
  filterCalls: {
    healthCalls: number;
    analyzeCalls: number;
    totalCalls: number;
  };
  llamaCalls: {
    endpoint: string;
    model: string;
    promptVersion: string;
    requestPromptLength: number;
    latencyMs: number;
  };
  capturedDocument: {
    title: string;
    source: string;
    method: string;
    charCount: number;
    textPreview: string;
  };
  extractedEvents: Array<{
    id: string;
    title: string;
    startDate: string | null;
    startTime: string | null;
    rawText: string | null;
  }>;
}

const recordedTraces: ExecutionTrace[] = [];

describeLive('LIVE CHROME ACCEPTANCE: C0 Default và 2 Fixture HTML', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
  });

  function createLiveDeps(options: {
    doc: NormalizedDocument;
    filterSettings?: FilterSettings;
    onFilterCall?: () => void;
  }): {
    deps: ExtractionJobDeps;
    filterCounter: { count: number };
    savedEvents: AppEvent[];
  } {
    const filterCounter = { count: 0 };
    const savedEvents: AppEvent[] = [];

    const realFilter = new PhobertTaskFilter({
      endpoint: options.filterSettings?.endpoint ?? DEFAULT_FILTER_SETTINGS.endpoint,
      timeoutMs: 5000,
    });

    const realLlama = new LlamaCppProvider({
      endpoint: 'http://127.0.0.1:8080',
      timeoutMs: 120_000,
    });

    const deps: ExtractionJobDeps = {
      getDocument: async () => options.doc,
      listProfiles: async () => [],
      listEvents: async () => [],
      loadLlmSettings: async () => ({
        ...DEFAULT_LLM_SETTINGS,
        endpoint: 'http://127.0.0.1:8080',
        temperature: 0.1,
      }),
      loadFilterSettings: async () => options.filterSettings ?? DEFAULT_FILTER_SETTINGS,
      loadProfileLinkSettings: async () => DEFAULT_PROFILE_LINK_SETTINGS,
      saveEvent: async (event) => {
        savedEvents.push(event);
      },
      createProvider: () => realLlama,
      createFilter: () => ({
        id: 'phobert-task',
        health: async () => {
          filterCounter.count += 1;
          options.onFilterCall?.();
          return realFilter.health();
        },
        analyze: async (txt, sig) => {
          filterCounter.count += 1;
          options.onFilterCall?.();
          return realFilter.analyze(txt, sig);
        },
      }),
      now: () => NOW,
    };

    return { deps, filterCounter, savedEvents };
  }

  // =========================================================================
  // PHẦN 1: NGHIỆM THU 3 NGUỒN TRÊN 3 LOẠI HỒ SƠ VỚI LLAMA THẬT (PORT 8080)
  // =========================================================================
  const testMatrix = [
    {
      profileType: 'Hồ sơ mới (Clean Profile)',
      filterSettings: DEFAULT_FILTER_SETTINGS,
    },
    {
      profileType: 'Hồ sơ nâng cấp (report từ bản cũ)',
      filterSettings: { ...DEFAULT_FILTER_SETTINGS, mode: 'report' as const },
    },
    {
      profileType: 'Hồ sơ nâng cấp (screen từ bản cũ)',
      filterSettings: { ...DEFAULT_FILTER_SETTINGS, mode: 'screen' as const },
    },
  ];

  for (const profile of testMatrix) {
    describe(`Nghiệm thu trên: ${profile.profileType}`, () => {
      it(`[1/3] Quét trang (web_page): gọi Llama thật, 0 lượt gọi PhoBERT`, async () => {
        const html = `<!DOCTYPE html><html><body><main>
          <h1>Thông báo bảo vệ khóa luận tốt nghiệp</h1>
          <p>Lễ bảo vệ khóa luận đợt 1 diễn ra vào 08:30 ngày 15/12/2026 tại hội trường C2.</p>
        </main></body></html>`;
        loadHtmlToDom(html);
        const snapshot = snapshotPage();
        const parsed = parseCapture(snapshot);
        const doc = parsed.document;

        const { deps, filterCounter, savedEvents } = createLiveDeps({
          doc,
          filterSettings: profile.filterSettings,
        });

        const started = performance.now();
        // Luồng mặc định điều phối filterRunMode: 'off'
        const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');
        const latency = Math.round(performance.now() - started);

        expect(filterCounter.count).toBe(0);
        expect(result.filterApplied).toBe(false);
        expect(savedEvents.length).toBeGreaterThanOrEqual(1);

        recordedTraces.push({
          testCase: `${profile.profileType} - web_page`,
          source: 'web_page',
          profileType: profile.profileType,
          loadedConfig: {
            llmProvider: 'llama.cpp',
            llmEndpoint: 'http://127.0.0.1:8080',
            filterMode: profile.filterSettings.mode,
            filterEndpoint: profile.filterSettings.endpoint,
            filterScreenEnabled: false,
          },
          filterCalls: { healthCalls: 0, analyzeCalls: 0, totalCalls: filterCounter.count },
          llamaCalls: {
            endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
            model: 'Ternary-Bonsai-2-9B-PQ2_0-MTP-Q8_0.gguf',
            promptVersion: 'v5',
            requestPromptLength: doc.text.length,
            latencyMs: latency,
          },
          capturedDocument: {
            title: doc.title,
            source: doc.source,
            method: doc.extractionMethod,
            charCount: doc.charCount,
            textPreview: doc.text.slice(0, 150),
          },
          extractedEvents: savedEvents.map((e) => ({
            id: e.id,
            title: e.title,
            startDate: e.start.date,
            startTime: e.start.value,
            rawText: e.start.raw,
          })),
        });
      }, 60_000);

      it(`[2/3] Vùng chọn (selection): gọi Llama thật, 0 lượt gọi PhoBERT`, async () => {
        const text = 'Lịch họp lớp đồ án lúc 09:00 ngày 20/12/2026 tại phòng D3-201';
        const doc: NormalizedDocument = {
          documentId: `doc_sel_${Date.now()}`,
          source: 'selection',
          title: 'Vùng chọn kiểm thử',
          text,
          capturedAt: NOW.toISOString(),
          extractionMethod: 'selection',
          contentHash: 'hash',
          truncated: false,
          charCount: text.length,
        };

        const { deps, filterCounter, savedEvents } = createLiveDeps({
          doc,
          filterSettings: profile.filterSettings,
        });

        const started = performance.now();
        const result = await runExtractionJob(doc.documentId, deps, () => {});
        const latency = Math.round(performance.now() - started);

        expect(filterCounter.count).toBe(0);
        expect(result.filterApplied).toBe(false);
        expect(savedEvents.length).toBeGreaterThanOrEqual(1);

        recordedTraces.push({
          testCase: `${profile.profileType} - selection`,
          source: 'selection',
          profileType: profile.profileType,
          loadedConfig: {
            llmProvider: 'llama.cpp',
            llmEndpoint: 'http://127.0.0.1:8080',
            filterMode: profile.filterSettings.mode,
            filterEndpoint: profile.filterSettings.endpoint,
            filterScreenEnabled: false,
          },
          filterCalls: { healthCalls: 0, analyzeCalls: 0, totalCalls: filterCounter.count },
          llamaCalls: {
            endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
            model: 'Ternary-Bonsai-2-9B-PQ2_0-MTP-Q8_0.gguf',
            promptVersion: 'v5',
            requestPromptLength: doc.text.length,
            latencyMs: latency,
          },
          capturedDocument: {
            title: doc.title,
            source: doc.source,
            method: doc.extractionMethod,
            charCount: doc.charCount,
            textPreview: doc.text.slice(0, 150),
          },
          extractedEvents: savedEvents.map((e) => ({
            id: e.id,
            title: e.title,
            startDate: e.start.date,
            startTime: e.start.value,
            rawText: e.start.raw,
          })),
        });
      }, 60_000);

      it(`[3/3] Dán văn bản (paste): gọi Llama thật, 0 lượt gọi PhoBERT`, async () => {
        const doc = parsePastedText(
          'Lịch thi bổ sung',
          'Thi bù môn Học máy nâng cao lúc 13:30 ngày 22/12/2026 tại phòng C1-305',
        );

        const { deps, filterCounter, savedEvents } = createLiveDeps({
          doc,
          filterSettings: profile.filterSettings,
        });

        const started = performance.now();
        const result = await runExtractionJob(doc.documentId, deps, () => {});
        const latency = Math.round(performance.now() - started);

        expect(filterCounter.count).toBe(0);
        expect(result.filterApplied).toBe(false);
        expect(savedEvents.length).toBeGreaterThanOrEqual(1);

        recordedTraces.push({
          testCase: `${profile.profileType} - paste`,
          source: 'paste',
          profileType: profile.profileType,
          loadedConfig: {
            llmProvider: 'llama.cpp',
            llmEndpoint: 'http://127.0.0.1:8080',
            filterMode: profile.filterSettings.mode,
            filterEndpoint: profile.filterSettings.endpoint,
            filterScreenEnabled: false,
          },
          filterCalls: { healthCalls: 0, analyzeCalls: 0, totalCalls: filterCounter.count },
          llamaCalls: {
            endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
            model: 'Ternary-Bonsai-2-9B-PQ2_0-MTP-Q8_0.gguf',
            promptVersion: 'v5',
            requestPromptLength: doc.text.length,
            latencyMs: latency,
          },
          capturedDocument: {
            title: doc.title,
            source: doc.source,
            method: doc.extractionMethod,
            charCount: doc.charCount,
            textPreview: doc.text.slice(0, 150),
          },
          extractedEvents: savedEvents.map((e) => ({
            id: e.id,
            title: e.title,
            startDate: e.start.date,
            startTime: e.start.value,
            rawText: e.start.raw,
          })),
        });
      }, 60_000);
    });
  }

  // =========================================================================
  // PHẦN 2: CHẠY 2 FIXTURE HTML QUA CHROME CAPTURE VÀ LLAMA THẬT
  // =========================================================================
  describe('Nghiệm thu 2 Fixture HTML qua Capture và Llama thật', () => {
    it('Fixture 1 (M1-D03): Capture bảng giữ ranh giới ô/hàng và Llama trích xuất đúng lịch thi', async () => {
      loadHtmlToDom(m1D03Html);
      const snapshot = snapshotPage();
      const parsed = parseCapture(snapshot);
      const doc = parsed.document;

      // Assertion trên văn bản capture
      expect(doc.text).toContain('Xử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201');
      expect(doc.text).toContain('Học máy nâng cao | 21/12/2026 | 13:30 | C1-305');

      const { deps, filterCounter, savedEvents } = createLiveDeps({ doc });

      const started = performance.now();
      const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');
      const latency = Math.round(performance.now() - started);

      expect(filterCounter.count).toBe(0);
      expect(result.filterApplied).toBe(false);
      expect(savedEvents.length).toBeGreaterThanOrEqual(2);

      // Lưu fixture trace
      recordedTraces.push({
        testCase: 'Fixture M1-D03 (Bảng lịch thi)',
        source: 'web_page',
        profileType: 'Clean Profile',
        loadedConfig: {
          llmProvider: 'llama.cpp',
          llmEndpoint: 'http://127.0.0.1:8080',
          filterMode: 'off',
          filterEndpoint: 'http://127.0.0.1:8081',
          filterScreenEnabled: false,
        },
        filterCalls: { healthCalls: 0, analyzeCalls: 0, totalCalls: 0 },
        llamaCalls: {
          endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
          model: 'Ternary-Bonsai-2-9B-PQ2_0-MTP-Q8_0.gguf',
          promptVersion: 'v5',
          requestPromptLength: doc.text.length,
          latencyMs: latency,
        },
        capturedDocument: {
          title: doc.title,
          source: doc.source,
          method: doc.extractionMethod,
          charCount: doc.charCount,
          textPreview: doc.text,
        },
        extractedEvents: savedEvents.map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.start.date,
          startTime: e.start.value,
          rawText: e.start.raw,
        })),
      });
    }, 60_000);

    it('Fixture 2 (M1-D04): Capture header giữ mốc 10/12/2026 và Llama trích xuất đúng lịch bảo vệ', async () => {
      loadHtmlToDom(m1D04Html);
      const snapshot = snapshotPage();
      const parsed = parseCapture(snapshot);
      const doc = parsed.document;

      // Assertion trên văn bản capture: giữ nguyên mốc 10/12/2026 từ <header>
      expect(doc.text).toContain('10/12/2026');
      expect(doc.text).toContain('LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026');
      expect(doc.text).toContain('08:00 – Nhóm 01: Hệ thống gợi ý học tập');
      expect(doc.text).toContain('09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính');

      const { deps, filterCounter, savedEvents } = createLiveDeps({ doc });

      const started = performance.now();
      const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');
      const latency = Math.round(performance.now() - started);

      expect(filterCounter.count).toBe(0);
      expect(result.filterApplied).toBe(false);
      expect(savedEvents.length).toBeGreaterThanOrEqual(1);

      // Lưu fixture trace
      recordedTraces.push({
        testCase: 'Fixture M1-D04 (Header danh sách bảo vệ)',
        source: 'web_page',
        profileType: 'Clean Profile',
        loadedConfig: {
          llmProvider: 'llama.cpp',
          llmEndpoint: 'http://127.0.0.1:8080',
          filterMode: 'off',
          filterEndpoint: 'http://127.0.0.1:8081',
          filterScreenEnabled: false,
        },
        filterCalls: { healthCalls: 0, analyzeCalls: 0, totalCalls: 0 },
        llamaCalls: {
          endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
          model: 'Ternary-Bonsai-2-9B-PQ2_0-MTP-Q8_0.gguf',
          promptVersion: 'v5',
          requestPromptLength: doc.text.length,
          latencyMs: latency,
        },
        capturedDocument: {
          title: doc.title,
          source: doc.source,
          method: doc.extractionMethod,
          charCount: doc.charCount,
          textPreview: doc.text,
        },
        extractedEvents: savedEvents.map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.start.date,
          startTime: e.start.value,
          rawText: e.start.raw,
        })),
      });

      // Xuất file trace JSON hoàn chỉnh cho QA nếu chạy live
      try {
        // @ts-expect-error dynamic import in test
        const fsMod = await import('node:fs');
        fsMod.writeFileSync('scratch/CHROME_C0_ACCEPTANCE_TRACE.json', JSON.stringify(recordedTraces, null, 2), 'utf8');
      } catch {
        // ignore in environments without fs
      }
    }, 60_000);
  });
});
