import type { ExtractionJob, FilterRunMode } from '../../shared/contracts';
import type { RuntimeResponse } from '../../shared/messages';
import {
  activeEndpoint,
  providerAccessProblem,
} from '../../core/inference/provider-choice';
import { readJob } from '../../platform/background/jobs';
import { ensureHostPermission, needsHostPermission } from '../../platform/permissions';
import { activeDocument, loadAll, showToast, store } from '../store';
import type { ExtractionSummary } from '../store';
import { captureCurrentPage, savePastedText } from './documents';
import { messageOf } from './shared';

/**
 * Slice C: side panel chỉ gửi yêu cầu; job chạy trong offscreen document.
 * Side panel có thể đóng/mở lại mà không làm mất tiến trình.
 */

let sending = false;
let handledJobId: string | null = null;

const ACTIVE_STATUSES: ExtractionJob['status'][] = ['queued', 'running', 'persisting'];

function activeJob(job: ExtractionJob | null): boolean {
  return job !== null && ACTIVE_STATUSES.includes(job.status);
}

/** Bước sàng lọc đã chắc chắn không có việc nên job dừng trước khi gọi LLM. */
function skippedByFilter(job: ExtractionJob): boolean {
  return job.filterDecision === 'no_event' && job.savedCount === 0 && job.filterNote === null;
}

function summaryOf(job: ExtractionJob): ExtractionSummary {
  return {
    documentId: job.documentId,
    savedCount: job.savedCount,
    duplicateCount: job.duplicateCount,
    eventIds: job.eventIds ?? [],
    filterApplied: job.filterApplied,
    filterDecision: job.filterDecision,
    filterEvidenceCount: job.filterEvidenceCount,
    filterTotalSentences: job.filterTotalSentences,
    filterConfidence: job.filterConfidence,
    filterLatencyMs: job.filterLatencyMs,
    filterNote: job.filterNote,
    profileLinkNote: job.profileLinkNote,
  };
}

function doneMessage(job: ExtractionJob): string {
  if (skippedByFilter(job)) {
    return 'Bước sàng lọc cho thấy không có nội dung lịch trình. Bạn có thể trích xuất toàn bộ nếu cần.';
  }
  const parts =
    job.savedCount > 0
      ? [`Tìm thấy ${job.savedCount} lịch trình mới. Bấm ✓ Lưu để đưa vào lịch.`]
      : ['Không tìm thấy lịch trình mới nào.'];
  if (job.duplicateCount > 0) parts.push(`Bỏ qua ${job.duplicateCount} lịch trình trùng.`);
  if (job.truncated) parts.push('Tài liệu dài nên chỉ xử lý phần đầu.');
  if (job.profileLinkNote) parts.push(job.profileLinkNote);
  return parts.join(' ');
}

/** Áp trạng thái job vào store; chỉ báo toast khi job kết thúc trong lúc panel mở. */
export function applyJob(job: ExtractionJob, notify = true): void {
  if (activeJob(job)) {
    store.set({
      extraction: {
        jobId: job.jobId,
        stage: job.stage,
        chunkIndex: job.chunkIndex,
        chunkCount: job.chunkCount,
      },
    });
    return;
  }

  store.set({ extraction: null });
  if (handledJobId === job.jobId) return;
  handledJobId = job.jobId;

  // Giữ kết luận sàng lọc để mở lại panel vẫn thấy (kể cả khi không báo toast).
  if (job.status === 'done') store.set({ lastExtraction: summaryOf(job) });

  if (!notify) return;
  if (job.status === 'done') {
    showToast(job.savedCount > 0 ? 'success' : 'warning', doneMessage(job));
    // Phase 2 TO-BE (AC-01): Tuyệt đối KHÔNG ép chuyển tab. Người dùng ở nguyên tab hiện tại,
    // dữ liệu sự kiện vừa trích xuất hiển thị inline ngay trên màn hình Quét.
    void loadAll().then(() => {
      // Đảm bảo activeDocumentId trỏ đúng vào document của job vừa chạy
      store.set((state) => ({
        ...state,
        activeDocumentId: job.documentId,
      }));
      if (job.savedCount > 0) {
        queueMicrotask(() => {
          document.getElementById('inline-extraction-results')?.scrollIntoView?.({
            behavior: 'smooth',
            block: 'nearest',
          });
        });
      }
    });
  } else if (job.status === 'failed') {
    store.set({ lastExtraction: null });
    showToast('error', job.error ?? 'Trích xuất thất bại.');
    void loadAll();
  } else if (job.status === 'cancelled') {
    store.set({ lastExtraction: null });
    showToast('info', 'Đã huỷ trích xuất. Dữ liệu cũ vẫn giữ nguyên.');
    void loadAll();
  }
}

/** Đọc job từ session khi mở side panel; không báo lại toast của job cũ. */
export async function syncExtractionJob(): Promise<void> {
  try {
    const job = await readJob();
    if (job) applyJob(job, false);
    else store.set({ extraction: null });
  } catch (error) {
    console.warn('[extract] Không đọc được job trích xuất', error);
  }
}

export async function extractEventsAction(filterRunMode?: FilterRunMode): Promise<void> {
  if (sending || store.get().extraction) return;

  const document = activeDocument(store.get());
  if (!document) {
    showToast('error', 'Chưa có nội dung để trích xuất. Hãy quét trang hoặc dán văn bản trước.');
    return;
  }

  // Người dùng chọn trích xuất nội dung đang xem -> tự động đóng form dán văn bản
  if (store.get().pasteOpen) {
    store.set({ pasteOpen: false });
  }

  sending = true;
  try {
    // Chặn trước khi mở job: chưa đồng ý origin remote thì không gửi nội dung.
    const llm = store.get().llm;
    const problem = providerAccessProblem(llm);
    if (problem) {
      showToast('error', problem);
      store.set({ tab: 'settings' });
      return;
    }

    // Quyền host có thể bị thu hồi trong Chrome; xin lại ngay trong cú click này.
    const endpoint = activeEndpoint(llm);
    if (needsHostPermission(endpoint)) {
      const permission = await ensureHostPermission(endpoint);
      if (!permission.granted) {
        showToast('error', permission.reason ?? 'Chưa được cấp quyền truy cập endpoint.');
        store.set({ tab: 'settings' });
        return;
      }
    }

    store.set({
      extraction: {
        jobId: 'pending',
        stage: 'Đang chuẩn bị trích xuất…',
        chunkIndex: 0,
        chunkCount: 0,
      },
      lastExtraction: null,
    });

    // Checkbox ở tab Quét nội dung: bật = theo cài đặt (`auto`), tắt = bỏ qua sàng lọc.
    const runMode: FilterRunMode | undefined =
      filterRunMode ?? (store.get().filterScreenEnabled ? undefined : 'off');
    const response = (await chrome.runtime.sendMessage({
      to: 'background',
      type: 'RUN_EXTRACTION',
      documentId: document.documentId,
      ...(runMode ? { filterRunMode: runMode } : {}),
    })) as RuntimeResponse | undefined;

    if (!response?.ok) {
      await syncExtractionJob();
      showToast('error', response?.error ?? 'Không bắt đầu được lần trích xuất.');
    }
  } catch (error) {
    await syncExtractionJob();
    showToast('error', messageOf(error));
  } finally {
    sending = false;
  }
}

export async function cancelExtractionAction(): Promise<void> {
  const jobId = store.get().extraction?.jobId;
  if (!jobId || jobId === 'pending') return;

  try {
    const response = (await chrome.runtime.sendMessage({
      to: 'background',
      type: 'CANCEL_EXTRACTION',
      jobId,
    })) as RuntimeResponse | undefined;
    if (response && !response.ok) showToast('error', response.error);
  } catch (error) {
    showToast('error', messageOf(error));
  }
}

export async function scanAndExtractAction(): Promise<void> {
  if (store.get().extraction) return;
  const ok = await captureCurrentPage();
  if (ok) await extractEventsAction();
}

export async function saveAndExtractPasteAction(form: HTMLFormElement): Promise<void> {
  if (store.get().extraction) return;
  const ok = await savePastedText(form);
  if (ok) await extractEventsAction();
}
