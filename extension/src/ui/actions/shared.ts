import type { NormalizedDocument, SourceRef } from '../../shared/contracts';
import { deleteDocument, saveDocument } from '../../platform/storage/db';
import { showToast, store } from '../store';
import { formatCharCount } from '../format';

const MAX_SAVED_DOCUMENTS = 10;

export function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return 'Đã xảy ra lỗi không xác định.';
  if (/cannot access|missing host permission|chrome:\/\//i.test(error.message)) {
    return 'Không đọc được trang này (trang hệ thống hoặc chưa được cấp quyền). Hãy mở một trang web thường rồi thử lại.';
  }
  return error.message;
}

export function valueOf(form: HTMLFormElement, name: string): string {
  const data = new FormData(form).get(name);
  return typeof data === 'string' ? data : '';
}

/**
 * Form đã render lại sau khi validate lỗi: đưa focus về ô sai đầu tiên.
 * Thay cho `autofocus` (VĐ-08) để không nhảy focus khi mở form.
 */
export function focusFirstError(formId: string): void {
  const field = document.querySelector<HTMLElement>(
    `#${formId} .field--error input, #${formId} .field--error select, #${formId} .field--error textarea`,
  );
  field?.focus();
}

export async function persistDocument(
  document: NormalizedDocument,
  successMessage: string,
): Promise<void> {
  const existing = store.get().documents.find(
    (item) =>
      item.text === document.text &&
      ((item.sourceUrl && item.sourceUrl === document.sourceUrl) ||
        (!item.sourceUrl && item.title === document.title)),
  );
  const target: NormalizedDocument = existing
    ? { ...document, documentId: existing.documentId }
    : document;
  await saveDocument(target);
  const others = store.get().documents.filter((item) => item.documentId !== target.documentId);
  const merged = [target, ...others];
  const kept = merged.slice(0, MAX_SAVED_DOCUMENTS);
  const overflow = merged.slice(MAX_SAVED_DOCUMENTS);
  for (const old of overflow) {
    await deleteDocument(old.documentId).catch(() => undefined);
  }
  store.set({
    documents: kept,
    activeDocumentId: target.documentId,
    tab: 'capture',
    pasteOpen: false,
    expandedDocument: false,
  });
  showToast('success', successMessage);
}

export function documentSummary(document: NormalizedDocument): string {
  return formatCharCount(document.charCount);
}

export function sourceFromDocument(document: NormalizedDocument): SourceRef {
  const quote = document.text.slice(0, 240).trim();
  return {
    documentId: document.documentId,
    kind: document.source,
    title: document.title,
    ...(document.sourceUrl ? { url: document.sourceUrl } : {}),
    ...(quote ? { quote } : {}),
  };
}
