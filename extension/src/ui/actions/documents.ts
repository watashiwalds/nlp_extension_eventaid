import { activeTab, captureTab } from '../../platform/capture/tab';
import { ensureHostPermission, needsHostPermission } from '../../platform/permissions';
import { parseCapture, parsePastedText } from '../../platform/capture/parse';
import { deleteDocument } from '../../platform/storage/db';
import { unlinkedDocuments } from '../../core/documents';
import { activeDocument, showToast, store } from '../store';
import { formatCharCount } from '../format';
import { documentSummary, messageOf, persistDocument, valueOf } from './shared';

let capturing = false;

export interface CaptureOptions {
  /** Bỏ qua Readability, lấy toàn bộ DOM theo yêu cầu người dùng. */
  forceRaw?: boolean;
  /** Vùng chọn do context menu lưu lại, dùng khi selection trên trang đã mất. */
  selectionFallback?: string;
  /** Menu cấp trang: bỏ qua vùng bôi đen còn sót trên trang. */
  ignoreSelection?: boolean;
}

export async function captureCurrentPage(options: CaptureOptions = {}): Promise<boolean> {
  if (capturing) return false;
  capturing = true;
  store.set({ busy: 'Đang đọc trang…' });
  const started = performance.now();
  try {
    const tab = await activeTab();
    if (!tab?.id) throw new Error('Không tìm thấy tab đang hoạt động.');
    let captured;
    try {
      captured = await captureTab(tab.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isPerm = /cannot access|permission/i.test(msg);
      if (isPerm && tab.url && needsHostPermission(tab.url)) {
        const perm = await ensureHostPermission(tab.url);
        if (perm.granted) captured = await captureTab(tab.id);
        else throw err;
      } else {
        throw err;
      }
    }
    const fallbackSelection = options.ignoreSelection
      ? ''
      : options.selectionFallback?.trim() ?? '';
    const payload = options.ignoreSelection
      ? { ...captured, selection: '' }
      : fallbackSelection && !captured.selection.trim()
        ? { ...captured, selection: fallbackSelection }
        : captured;
    const { document, usedFallback } = parseCapture(payload, { forceRaw: options.forceRaw });
    if (!document.text.trim()) {
      throw new Error(
        'Trang không có nội dung chữ để đọc. Hãy bôi đen phần cần lấy hoặc dùng “Dán văn bản”.',
      );
    }
    const elapsed = Math.round(performance.now() - started);
    const methodNote = options.forceRaw
      ? ' (toàn trang theo yêu cầu)'
      : usedFallback
        ? ' (toàn trang dự phòng)'
        : '';
    const sizeNote = captured.htmlTruncated
      ? ' Trang quá lớn nên chỉ lấy phần nội dung chính.'
      : '';
    const dynamicNote =
      captured.likelyDynamic || document.text.length < 200
        ? ' Nếu thiếu nội dung, hãy cuộn đến phần cần đọc, chờ trang tải xong rồi quét lại — hoặc bôi đen/dán phần đó.'
        : '';
    await persistDocument(
      document,
      `Đã đọc ${formatCharCount(document.charCount)} trong ${elapsed} ms${methodNote}.${sizeNote}${dynamicNote}`,
    );
    return true;
  } catch (error) {
    showToast('error', messageOf(error));
    return false;
  } finally {
    capturing = false;
    store.set({ busy: null });
  }
}

export async function savePastedText(form: HTMLFormElement): Promise<boolean> {
  const text = valueOf(form, 'text');
  if (!text.trim()) {
    showToast('error', 'Nội dung dán vào đang trống.');
    return false;
  }
  store.set({ busy: 'Đang lưu nội dung…' });
  try {
    const document = parsePastedText(valueOf(form, 'title'), text);
    store.set({ pasteDraft: { title: '', text: '' } });
    await persistDocument(document, `Đã lưu ${documentSummary(document)} từ văn bản dán.`);
    return true;
  } catch (error) {
    showToast('error', messageOf(error));
    return false;
  } finally {
    store.set({ busy: null });
  }
}

function confirmDeleteDocument(documentId: string): void {
  const doc = store.get().documents.find((item) => item.documentId === documentId);
  if (!doc) return;
  if (!window.confirm(`Xoá nội dung “${doc.title}”? Các sự kiện đã tạo vẫn được giữ.`)) return;
  void (async () => {
    try {
      await deleteDocument(doc.documentId);
      const currentActive = store.get().activeDocumentId;
      const documents = store.get().documents.filter((item) => item.documentId !== doc.documentId);
      const nextActive =
        currentActive && currentActive !== doc.documentId && documents.some((item) => item.documentId === currentActive)
          ? currentActive
          : documents[0]?.documentId ?? null;
      store.set({ documents, activeDocumentId: nextActive });
      showToast('success', 'Đã xoá nội dung đã đọc.');
    } catch (error) {
      showToast('error', messageOf(error));
    }
  })();
}

export function deleteActiveDocumentAction(): void {
  const doc = activeDocument(store.get());
  if (doc) confirmDeleteDocument(doc.documentId);
}

export function deleteDocumentByIdAction(documentId: string): void {
  confirmDeleteDocument(documentId);
}

export function selectDocument(documentId: string): void {
  const doc = store.get().documents.find((item) => item.documentId === documentId);
  if (!doc) return;
  if (doc.source === 'paste' || doc.source === 'selection') {
    store.set({
      activeDocumentId: documentId,
      captureSourceMode: 'paste',
      pasteDraft: { title: doc.title ?? '', text: doc.text ?? '' },
      expandedDocument: false,
      pasteOpen: true,
    });
    showToast('info', 'Đã nạp văn bản vào khung soạn thảo');
    return;
  }
  store.set({
    activeDocumentId: documentId,
    captureSourceMode: 'active_tab',
    expandedDocument: false,
    pasteOpen: false,
  });
}

/** Xoá các nội dung không còn được sự kiện nào tham chiếu; giữ nguyên sự kiện. */
export function deleteUnlinkedDocumentsAction(): void {
  const state = store.get();
  const targets = unlinkedDocuments(state.documents, state.events);
  if (targets.length === 0) return;
  if (
    !window.confirm(
      `Xoá ${targets.length} nội dung đã quét không liên kết với sự kiện nào? Các sự kiện vẫn được giữ.`,
    )
  ) {
    return;
  }
  void (async () => {
    store.set({ busy: 'Đang xoá nội dung không liên kết…' });
    try {
      const ids = new Set(targets.map((doc) => doc.documentId));
      for (const id of ids) await deleteDocument(id);
      const documents = store.get().documents.filter((doc) => !ids.has(doc.documentId));
      const activeId =
        store.get().activeDocumentId && documents.some((doc) => doc.documentId === store.get().activeDocumentId)
          ? store.get().activeDocumentId
          : documents[0]?.documentId ?? null;
      store.set({ documents, activeDocumentId: activeId, expandedDocument: false });
      showToast('success', `Đã xoá ${targets.length} nội dung không liên kết.`);
    } catch (error) {
      showToast('error', messageOf(error));
    } finally {
      store.set({ busy: null });
    }
  })();
}
