// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { snapshotPage } from '../../src/platform/capture/page-snapshot';
import { parseCapture, parsePastedText } from '../../src/platform/capture/parse';
import { runExtractionJob } from '../../src/platform/offscreen/run-job';
import type { ExtractionJobDeps } from '../../src/platform/offscreen/run-job';
import { extractEventsAction } from '../../src/ui/actions/extract';
import { store } from '../../src/ui/store';
import { DEFAULT_FILTER_SETTINGS } from '../../src/platform/storage/filter-settings';
import { DEFAULT_PROFILE_LINK_SETTINGS } from '../../src/platform/storage/profile-link-settings';
import { DEFAULT_LLM_SETTINGS } from '../../src/platform/storage/settings';
import type { FilterSettings, NormalizedDocument } from '../../src/shared/contracts';
import { MockContentFilter, mockAnalysis } from '../../src/core/extraction/mock-filter';
import { MOCK_EXTRACTION } from '../../src/core/extraction/mock-provider';
import type { InferenceProvider, InferenceRequest } from '../../src/core/ports/inference';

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

const m1sD01Html = `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Lịch seminar chuyên đề Khoa CNTT</title></head>
<body>
<main>
  <h2>Lịch báo cáo chuyên đề Nghiên cứu khoa học sinh viên</h2>
  <p>Các nhóm tham dự đầy đủ đúng giờ tại giảng đường Tạ Quang Bửu và gửi slide cho ban thư ký trước buổi báo cáo.</p>
  <table>
    <tr><th>Chuyên đề</th><th>Ngày báo cáo</th><th>Khung giờ</th><th>Địa điểm</th></tr>
    <tr><td>Phân tích cảm xúc bình luận tiếng Việt</td><td>12/12/2026</td><td>09:00 - 10:30</td><td>B1-402</td></tr>
    <tr><td>Tóm tắt văn bản đa nguồn</td><td>14/12/2026</td><td>14:00 - 15:30</td><td>B1-402</td></tr>
  </table>
</main>
</body>
</html>`;

const navAndContentHeaderHtml = `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Tin tức đào tạo Bách Khoa</title></head>
<body>
<header role="banner" class="site-header">
  <div class="logo">Trường Đại học Bách Khoa</div>
  <nav role="navigation">
    <a href="/">Trang chủ</a>
    <a href="/dao-tao">Đào tạo</a>
    <a href="/tuyen-sinh">Tuyển sinh</a>
    <a href="/lien-he">Liên hệ</a>
  </nav>
</header>
<main>
  <header class="post-header">
    <h1>Thông báo thi học kỳ II ngày 10/12/2026</h1>
  </header>
  <p>Sinh viên chú ý lịch thi các môn sau để chuẩn bị kỹ càng trước khi vào phòng thi:</p>
  <ul>
    <li>08:00 – Toán cao cấp: Giảng đường B1-201</li>
    <li>14:00 – Vật lý đại cương: Giảng đường C2-301</li>
  </ul>
</main>
</body>
</html>`;

describe('Sửa hai lỗi HTML Capture', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
  });

  describe('ISSUE-CAP-01: M1-D03 — nội dung các ô bảng bị dính', () => {
    it('extension_text giữ ranh giới ô (" | ") và hàng đủ để xác định hoạt động đi với ngày giờ', () => {
      loadHtmlToDom(m1D03Html);
      const snapshot = snapshotPage();
      const parseResult = parseCapture(snapshot);
      const text = parseResult.document.text;

      // Assertion: không bị dính chữ giữa tên môn và ngày/giờ
      expect(text).not.toContain('tự nhiên18/12/2026');
      expect(text).not.toContain('nhiên18/12/202607:30');
      expect(text).not.toContain('cao21/12/2026');

      // Assertion: giữ ranh giới ô bằng phân cách rõ ràng và các dòng tách biệt
      expect(text).toContain('Xử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201');
      expect(text).toContain('Học máy nâng cao | 21/12/2026 | 13:30 | C1-305');
      expect(text).toContain('Học phần | Ngày thi | Giờ thi | Phòng');
    });

    it('kiểm tra thêm bảng có ít nhất hai hàng lịch khác nhau để phát hiện ghép nhầm (M1S-D01)', () => {
      loadHtmlToDom(m1sD01Html);
      const snapshot = snapshotPage();
      const parseResult = parseCapture(snapshot);
      const text = parseResult.document.text;

      // Hàng 1
      expect(text).toContain(
        'Phân tích cảm xúc bình luận tiếng Việt | 12/12/2026 | 09:00 - 10:30 | B1-402',
      );
      // Hàng 2
      expect(text).toContain('Tóm tắt văn bản đa nguồn | 14/12/2026 | 14:00 - 15:30 | B1-402');

      // Xác nhận hai hàng không bị nối dính thành một cụm
      expect(text).not.toContain('B1-402Tóm tắt văn bản');
    });
  });

  describe('ISSUE-CAP-02: M1-D04 — mất mốc ngày trong <header>', () => {
    it('extension_text giữ mốc 10/12/2026 cùng nội dung lịch tương ứng', () => {
      loadHtmlToDom(m1D04Html);
      const snapshot = snapshotPage();
      const parseResult = parseCapture(snapshot);
      const text = parseResult.document.text;

      // Mốc ngày 10/12/2026 từ <header> phải có trong extension_text
      expect(text).toContain('10/12/2026');
      expect(text).toContain('LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026');

      // Nội dung lịch tương ứng
      expect(text).toContain('08:00 – Nhóm 01: Hệ thống gợi ý học tập');
      expect(text).toContain('09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính');
    });

    it('kiểm tra thêm trang có header điều hướng để tránh kéo menu chung vào văn bản bài viết', () => {
      loadHtmlToDom(navAndContentHeaderHtml);
      const snapshot = snapshotPage();
      const parseResult = parseCapture(snapshot);
      const text = parseResult.document.text;

      // Giữ mốc ngày và tiêu đề bài viết
      expect(text).toContain('10/12/2026');
      expect(text).toContain('Thông báo thi học kỳ II ngày 10/12/2026');
      expect(text).toContain('Toán cao cấp: Giảng đường B1-201');

      // Không kéo menu điều hướng chung vào extension_text
      expect(text).not.toContain('Trang chủ');
      expect(text).not.toContain('Tuyển sinh');
      expect(text).not.toContain('Liên hệ');
    });
  });

  describe('Kiểm tra hồi quy capture', () => {
    it('hồi quy: bài viết thông thường không có header/table vẫn trích xuất nguyên vẹn', () => {
      const normalArticle = `<!DOCTYPE html><html><body><main>
        <h1>Thông báo nghỉ lễ</h1>
        <p>Toàn thể cán bộ nhân viên nghỉ lễ ngày 02/09/2026.</p>
        <p>Lịch làm việc trở lại từ ngày 04/09/2026.</p>
      </main></body></html>`;
      loadHtmlToDom(normalArticle);
      const parseResult = parseCapture(snapshotPage());
      expect(parseResult.document.text).toContain('Thông báo nghỉ lễ');
      expect(parseResult.document.text).toContain('nghỉ lễ ngày 02/09/2026');
      expect(parseResult.document.extractionMethod).toBe('readability');
    });

    it('hồi quy: nguồn vùng chọn (selection) bảo toàn đúng văn bản chọn', () => {
      loadHtmlToDom('<p>Đoạn văn trang web chứa nhiều nội dung.</p>');
      const selectedText = 'Họp khẩn 14h ngày 05/12/2026';
      const parseResult = parseCapture({
        html: document.documentElement.outerHTML,
        url: 'https://example.com',
        title: 'Trang mẫu',
        selection: selectedText,
      });

      expect(parseResult.document.source).toBe('selection');
      expect(parseResult.document.extractionMethod).toBe('selection');
      expect(parseResult.document.text).toBe(selectedText);
    });

    it('hồi quy: nguồn dán văn bản (paste) bảo toàn đúng văn bản dán', () => {
      const pasted = parsePastedText('Kế hoạch tuần', 'Thứ Hai 9:00 họp giao ban.');
      expect(pasted.source).toBe('paste');
      expect(pasted.extractionMethod).toBe('paste');
      expect(pasted.title).toBe('Kế hoạch tuần');
      expect(pasted.text).toBe('Thứ Hai 9:00 họp giao ban.');
    });
  });
});

describe('Nghiệm thu C0 mặc định trên 3 nguồn đầu vào (Spy / Trace)', () => {
  let filterSpy: { analyzeCount: number; healthCount: number };
  let llamaSpy: { runCount: number; requests: InferenceRequest[] };

  function buildTestDeps(options: {
    doc: NormalizedDocument;
    filterSettings?: FilterSettings;
  }): ExtractionJobDeps {
    filterSpy = { analyzeCount: 0, healthCount: 0 };
    llamaSpy = { runCount: 0, requests: [] };

    const mockFilter = new MockContentFilter([mockAnalysis()]);
    const mockProvider: InferenceProvider = {
      id: 'llama.cpp',
      health: async () => ({ ok: true }),
      run: async (req) => {
        llamaSpy.runCount += 1;
        llamaSpy.requests.push(req);
        return { raw: JSON.stringify(MOCK_EXTRACTION), latencyMs: 15, model: 'llama-local' };
      },
    };

    return {
      getDocument: async () => options.doc,
      listProfiles: async () => [],
      listEvents: async () => [],
      loadLlmSettings: async () => DEFAULT_LLM_SETTINGS,
      loadFilterSettings: async () => options.filterSettings ?? DEFAULT_FILTER_SETTINGS,
      loadProfileLinkSettings: async () => DEFAULT_PROFILE_LINK_SETTINGS,
      saveEvent: async () => {},
      createProvider: () => mockProvider,
      createFilter: () => ({
        id: 'phobert-task',
        health: async () => {
          filterSpy.healthCount += 1;
          return mockFilter.health();
        },
        analyze: async (txt, sig) => {
          filterSpy.analyzeCount += 1;
          return mockFilter.analyze(txt, sig);
        },
      }),
      now: () => NOW,
    };
  }

  function makeDoc(source: NormalizedDocument['source'], text: string): NormalizedDocument {
    return {
      documentId: `doc_${source}`,
      source,
      title: 'Tài liệu kiểm thử',
      text,
      capturedAt: NOW.toISOString(),
      extractionMethod: source === 'selection' ? 'selection' : source === 'paste' ? 'paste' : 'readability',
      contentHash: 'hash',
      truncated: false,
      charCount: text.length,
    };
  }

  describe('1. Hồ sơ mới (clean profile, default settings)', () => {
    it('Nguồn Quét trang (web_page) trong luồng mặc định: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('web_page', 'Hội thảo AI ngày 15/12/2026 lúc 09:00 tại hội trường C2.');
      const deps = buildTestDeps({ doc });

      // In the default UI flow, filterRunMode is 'off'
      const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');

      expect(filterSpy.analyzeCount).toBe(0);
      expect(filterSpy.healthCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
      expect(result.candidateCount).toBeGreaterThan(0);
      expect(result.filterApplied).toBe(false);
    });

    it('Nguồn Vùng chọn (selection) trong luồng mặc định: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('selection', 'Lịch thi môn NLP lúc 07:30 ngày 18/12/2026 phòng D3-201');
      const deps = buildTestDeps({ doc });

      const result = await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(filterSpy.healthCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
      expect(result.candidateCount).toBeGreaterThan(0);
      expect(result.filterApplied).toBe(false);
    });

    it('Nguồn Dán văn bản (paste) trong luồng mặc định: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('paste', 'Họp bảo vệ đồ án 08:00 ngày 10/12/2026 phòng B1-204');
      const deps = buildTestDeps({ doc });

      const result = await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(filterSpy.healthCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
      expect(result.candidateCount).toBeGreaterThan(0);
      expect(result.filterApplied).toBe(false);
    });
  });

  describe('2. Hồ sơ nâng cấp có cấu hình report từ bản cũ', () => {
    const legacyReportSettings: FilterSettings = {
      ...DEFAULT_FILTER_SETTINGS,
      mode: 'report',
    };

    it('Quét trang: luồng mặc định gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('web_page', 'Lễ tốt nghiệp đợt 1 năm 2027 ngày 15/01/2027 lúc 8h sáng.');
      const deps = buildTestDeps({ doc, filterSettings: legacyReportSettings });

      const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');

      expect(filterSpy.analyzeCount).toBe(0);
      expect(filterSpy.healthCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
      expect(result.filterApplied).toBe(false);
    });

    it('Vùng chọn: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('selection', 'Gặp cố vấn học tập 14h ngày 02/12/2026 phòng C1-101');
      const deps = buildTestDeps({ doc, filterSettings: legacyReportSettings });

      await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
    });

    it('Dán văn bản: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('paste', 'Hạn nộp học phí kỳ 2026.1 trước 17h ngày 20/12/2026');
      const deps = buildTestDeps({ doc, filterSettings: legacyReportSettings });

      await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe('3. Hồ sơ nâng cấp có cấu hình screen từ bản cũ', () => {
    const legacyScreenSettings: FilterSettings = {
      ...DEFAULT_FILTER_SETTINGS,
      mode: 'screen',
    };

    it('Quét trang: luồng mặc định gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('web_page', 'Thông báo bảo trì máy chủ ngày 01/12/2026 lúc 22:00.');
      const deps = buildTestDeps({ doc, filterSettings: legacyScreenSettings });

      const result = await runExtractionJob(doc.documentId, deps, () => {}, undefined, 'off');

      expect(filterSpy.analyzeCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
      expect(result.filterApplied).toBe(false);
    });

    it('Vùng chọn: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('selection', 'Seminar nghiên cứu 10:00 ngày 25/12/2026');
      const deps = buildTestDeps({ doc, filterSettings: legacyScreenSettings });

      await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
    });

    it('Dán văn bản: gọi Llama, KHÔNG gọi bộ lọc', async () => {
      const doc = makeDoc('paste', 'Họp hội đồng thẩm định giáo trình ngày 28/12/2026');
      const deps = buildTestDeps({ doc, filterSettings: legacyScreenSettings });

      await runExtractionJob(doc.documentId, deps, () => {});

      expect(filterSpy.analyzeCount).toBe(0);
      expect(llamaSpy.runCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe('4. Xác minh UI Action dispatch đúng luồng C0', () => {
    it('extractEventsAction() trong luồng mặc định luôn gửi filterRunMode: "off"', async () => {
      const sendMessage = vi.fn().mockResolvedValue({ ok: true });
      vi.stubGlobal('chrome', {
        runtime: { sendMessage },
        permissions: { request: vi.fn().mockResolvedValue(true) },
        storage: { session: { get: vi.fn().mockResolvedValue({}) } },
      });

      const doc = makeDoc('web_page', 'Nội dung trang web');
      store.set({
        status: 'ready',
        tab: 'capture',
        documents: [doc],
        activeDocumentId: doc.documentId,
        profiles: [],
        events: [],
        llm: DEFAULT_LLM_SETTINGS,
        contentFilter: DEFAULT_FILTER_SETTINGS,
        filterScreenEnabled: false, // C0 default
        extraction: null,
        toast: null,
        busy: null,
      });

      await extractEventsAction();

      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'background',
          type: 'RUN_EXTRACTION',
          documentId: doc.documentId,
          filterRunMode: 'off',
        }),
      );
    });
  });
});
