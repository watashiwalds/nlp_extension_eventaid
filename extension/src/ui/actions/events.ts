import type { EventStatus, SourceRef } from '../../shared/contracts';
import { buildGoogleCalendarUrl, checkCalendarExport } from '../../core/calendar-export';
import { buildEventFromForm } from '../../core/forms';
import { joinDateTimeLocal, parseDateDmy, splitDateTimeLocal } from '../../core/dates';
import { setEventStatus } from '../../core/events';
import { pruneDraftSelectionIds } from '../../core/event-review';
import { deleteEvent, listEvents, saveEvent } from '../../platform/storage/db';
import { checkOverdueEvents } from '../../platform/background/overdue';
import { openConfirm, registerConfirmHandler } from './confirm';
import { EMPTY_EVENT_DRAFT, editingEvent, showToast, store } from '../store';
import type { EventDraft } from '../store';
import { focusFirstError, messageOf, sourceFromDocument, valueOf } from './shared';

function splitDraftDates(start: string, end: string): Pick<EventDraft, 'startDate' | 'startTime' | 'endDate' | 'endTime'> {
  const startParts = splitDateTimeLocal(start);
  const endParts = splitDateTimeLocal(end);
  return {
    startDate: startParts.date,
    startTime: startParts.time,
    endDate: endParts.date,
    endTime: endParts.time,
  };
}

export function openEventForm(
  options: { eventId?: string; sourceDocumentId?: string | null } = {},
): void {
  const state = store.get();
  const event = options.eventId ? state.events.find((item) => item.id === options.eventId) ?? null : null;
  const document = options.sourceDocumentId
    ? state.documents.find((item) => item.documentId === options.sourceDocumentId) ?? null
    : null;

  const values: EventDraft = event
    ? {
        title: event.title,
        label: event.label,
        tags: event.tags.join(', '),
        ...splitDraftDates(
          event.start.value ?? event.start.date ?? '',
          event.end?.value ?? event.end?.date ?? '',
        ),
        duration:
          event.end?.value || event.end?.date
            ? ''
            : event.durationMinutes
              ? String(event.durationMinutes)
              : '',
        summary: event.summary.join('\n'),
        profileIds: [...event.relatedProfiles],
        attachSource: false,
      }
    : { ...EMPTY_EVENT_DRAFT, attachSource: Boolean(document) };

  store.set({
    tab: 'events',
    expandedEventId: null,
    profileForm: { ...state.profileForm, open: false },
    eventForm: {
      open: true,
      editingId: event?.id ?? null,
      sourceDocumentId: document?.documentId ?? null,
      values,
      errors: {},
    },
  });
}

export function closeEventForm(): void {
  store.set((state) => ({
    ...state,
    eventForm: {
      open: false,
      editingId: null,
      sourceDocumentId: null,
      values: EMPTY_EVENT_DRAFT,
      errors: {},
    },
  }));
}

export async function saveEventFromForm(form: HTMLFormElement): Promise<void> {
  const state = store.get();
  const formData = new FormData(form);
  const attachInput = form.elements.namedItem('attachSource');
  // Ô ngày nhận dd/mm/yyyy (hoặc ISO); đổi về ISO trước khi ghép với giờ.
  const startRaw = valueOf(form, 'startDate');
  const endRaw = valueOf(form, 'endDate');
  const startDateIso = parseDateDmy(startRaw);
  const endDateIso = parseDateDmy(endRaw);
  const start = joinDateTimeLocal(startDateIso ?? '', valueOf(form, 'startTime'));
  const end = joinDateTimeLocal(endDateIso ?? '', valueOf(form, 'endTime'));
  const draft: EventDraft = {
    title: valueOf(form, 'title'),
    label: valueOf(form, 'label'),
    tags: valueOf(form, 'tags'),
    startDate: startRaw,
    startTime: valueOf(form, 'startTime'),
    endDate: endRaw,
    endTime: valueOf(form, 'endTime'),
    duration: valueOf(form, 'duration'),
    summary: valueOf(form, 'summary'),
    profileIds: formData.getAll('profileIds').map(String),
    attachSource: attachInput instanceof HTMLInputElement ? attachInput.checked : false,
  };

  const dateErrors: Record<string, string> = {};
  if (startRaw.trim() && !startDateIso) {
    dateErrors.start = 'Ngày bắt đầu không hợp lệ (dd/mm/yyyy)';
  } else if (start.error) {
    dateErrors.start = start.error;
  }
  if (endRaw.trim() && !endDateIso) {
    dateErrors.end = 'Ngày kết thúc không hợp lệ (dd/mm/yyyy)';
  } else if (end.error) {
    dateErrors.end = end.error;
  }
  if (Object.keys(dateErrors).length > 0) {
    store.set((current) => ({
      ...current,
      eventForm: { ...current.eventForm, values: draft, errors: dateErrors },
    }));
    focusFirstError('event-form');
    showToast('error', 'Kiểm tra lại ngày và giờ.');
    return;
  }

  const editing = editingEvent(state);
  const document = state.eventForm.sourceDocumentId
    ? state.documents.find((item) => item.documentId === state.eventForm.sourceDocumentId) ?? null
    : null;

  const sources: SourceRef[] = editing ? [...editing.sources] : [];
  if (document && draft.attachSource && !sources.some((item) => item.documentId === document.documentId)) {
    sources.push(sourceFromDocument(document));
  }

  const result = buildEventFromForm(
    {
      title: draft.title,
      label: draft.label,
      tags: draft.tags,
      start: start.value,
      startDate: start.date,
      end: end.value,
      endDate: end.date,
      duration: draft.duration,
      summary: draft.summary,
      profileIds: draft.profileIds,
      sources,
    },
    editing,
  );

  if (!result.event) {
    store.set((current) => ({
      ...current,
      eventForm: { ...current.eventForm, values: draft, errors: result.errors },
    }));
    focusFirstError('event-form');
    showToast('error', 'Kiểm tra lại các trường được đánh dấu.');
    return;
  }

  const event = result.event;
  store.set({ busy: editing ? 'Đang lưu thay đổi…' : 'Đang tạo lịch trình…' });
  try {
    await saveEvent(event);
    void checkOverdueEvents();
    const events = editing
      ? store.get().events.map((item) => (item.id === event.id ? event : item))
      : [event, ...store.get().events];
    store.set((current) => ({
      ...current,
      events,
      expandedEventId: event.id,
      eventForm: {
        open: false,
        editingId: null,
        sourceDocumentId: null,
        values: EMPTY_EVENT_DRAFT,
        errors: {},
      },
    }));
    showToast('success', editing ? 'Đã lưu thay đổi.' : 'Đã lưu lịch trình.');
  } catch (error) {
    showToast('error', messageOf(error));
  } finally {
    store.set({ busy: null });
  }
}

const STATUS_LABEL: Record<EventStatus, string> = {
  nhap: 'Chưa lưu',
  dang_theo_doi: 'Chưa hoàn thành',
  hoan_thanh: 'Đã hoàn thành',
  huy: 'Đã huỷ',
};

export function deleteEventAction(id: string): void {
  const event = store.get().events.find((item) => item.id === id);
  if (!event) return;
  openConfirm({
    title: 'Xoá lịch trình',
    message: `Xoá lịch trình “${event.title}”? Thao tác này không thể hoàn tác.`,
    confirmLabel: 'Xoá',
    tone: 'danger',
    onConfirmAction: 'delete-event',
    payload: { id },
  });
}

function performDeleteEvent(id: string): void {
  const deleted = store.get().events.find((item) => item.id === id) ?? null;
  void (async () => {
    try {
      await deleteEvent(id);
      store.set((current) => {
        const events = current.events.filter((item) => item.id !== id);
        return {
          ...current,
          events,
          selectedDraftIds: pruneDraftSelectionIds(current.selectedDraftIds, events),
          expandedEventId: current.expandedEventId === id ? null : current.expandedEventId,
        };
      });
      showToast(
        'info',
        'Đã xoá lịch trình.',
        deleted ? { undoEvent: deleted, durationMs: 5_000 } : undefined,
      );
    } catch (error) {
      showToast('error', messageOf(error));
    }
  })();
}

export function changeStatusAction(id: string, status: EventStatus): void {
  const current = store.get().events.find((item) => item.id === id);
  if (!current) return;
  const next = setEventStatus(current, status);
  if (next === current) return;
  // Optimistic UI update: cập nhật state ngay lập tức
  store.set((state) => {
    const events = state.events.map((item) => (item.id === id ? next : item));
    return {
      ...state,
      events,
      selectedDraftIds: pruneDraftSelectionIds(state.selectedDraftIds, events),
    };
  });
  void (async () => {
    try {
      await saveEvent(next);
      void checkOverdueEvents();
      const statusMsg: Record<EventStatus, string> = {
        dang_theo_doi: 'Đã lưu vào lịch (Chưa hoàn thành)',
        hoan_thanh: 'Đã đánh dấu hoàn thành.',
        huy: 'Đã huỷ lịch trình.',
        nhap: `Đã chuyển về ${STATUS_LABEL.nhap}.`,
      };
      showToast('success', statusMsg[next.status]);
    } catch (error) {
      // Rollback nếu ghi vào IndexedDB thất bại
      store.set((state) => {
        const events = state.events.map((item) => (item.id === id ? current : item));
        return {
          ...state,
          events,
          selectedDraftIds: pruneDraftSelectionIds(state.selectedDraftIds, events),
        };
      });
      showToast('error', `Lưu trạng thái thất bại: ${messageOf(error)}`);
    }
  })();
}

export function toggleEventAction(id: string): void {
  store.set((state) => ({
    ...state,
    expandedEventId: state.expandedEventId === id ? null : id,
  }));
}

function openUrlSafe(url: string): boolean {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url });
      return true;
    }
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      showToast('error', 'Trình duyệt đã chặn mở tab mới. Vui lòng cho phép popup để mở Google Calendar.');
      return false;
    }
    return true;
  } catch {
    showToast('error', 'Không thể mở tab Google Calendar. Hãy kiểm tra cài đặt trình duyệt.');
    return false;
  }
}

export function executeCalendarExport(id: string, options: { forceAllDay?: boolean } = {}): void {
  const event = store.get().events.find((item) => item.id === id);
  if (!event) return;
  const result = buildGoogleCalendarUrl(event, { forceAllDay: options.forceAllDay });
  if (result) {
    const success = openUrlSafe(result.url);
    if (success) {
      store.set({ exportDialog: null });
      if (result.truncated) {
        showToast('info', 'Đã mở Google Calendar (phần mô tả quá dài đã được rút gọn để bảo đảm an toàn URL).');
      }
    }
  }
}

export function cancelExportDialog(): void {
  store.set({ exportDialog: null });
}

export function openGoogleCalendarAction(id: string): void {
  const event = store.get().events.find((item) => item.id === id);
  if (!event) return;
  const check = checkCalendarExport(event);
  if (!check.canExport) {
    showToast('error', check.error ?? 'Không thể xuất lịch do thiếu hoặc sai ngày giờ.');
    return;
  }

  // BUG-01: Có ngày nhưng chưa rõ giờ -> bắt buộc hiển thị dialog xác nhận, không tự ý xuất
  if (check.needsClarification) {
    store.set({
      exportDialog: {
        eventId: id,
        kind: 'uncertain_time',
        title: event.title || 'Sự kiện chưa rõ giờ',
        startDate: event.start.date ?? '',
      },
    });
    return;
  }

  // BUG-02: Có giờ bắt đầu nhưng thiếu giờ kết thúc -> bắt buộc hiển thị dialog xác nhận gợi ý 60 phút
  if (check.needsDurationNotice) {
    const startTime = event.start.value ? event.start.value.slice(11, 16) : '';
    let suggestedEndTime = '';
    if (event.start.value) {
      const start = new Date(event.start.value);
      if (!Number.isNaN(start.getTime())) {
        const end = new Date(start.getTime() + 60 * 60_000);
        suggestedEndTime = `${end.getHours().toString().padStart(2, '0')}:${end.getMinutes().toString().padStart(2, '0')}`;
      }
    }
    store.set({
      exportDialog: {
        eventId: id,
        kind: 'suggested_duration',
        title: event.title || 'Sự kiện thiếu giờ kết thúc',
        startDate: event.start.value?.slice(0, 10) ?? '',
        startTime,
        suggestedEndTime,
      },
    });
    return;
  }

  // Sự kiện đầy đủ thông tin hợp lệ -> mở trực tiếp 1-click
  executeCalendarExport(id);
}

export function filterByProfileAction(profileId: string): void {
  store.set((state) => ({
    ...state,
    tab: 'events',
    reviewMode: false,
    eventFilter: {
      status: 'all',
      label: 'all',
      tag: 'all',
      profileId,
      query: '',
    },
  }));
}

export async function setQuickStartTimeAction(id: string, time: string): Promise<void> {
  const current = store.get().events.find((item) => item.id === id);
  if (!current || !current.start.date || !/^\d{2}:\d{2}$/.test(time)) return;

  const updated = {
    ...current,
    start: { ...current.start, value: `${current.start.date}T${time}` },
    validation: {
      ...current.validation,
      uncertain: current.validation.uncertain.filter((code) => code !== 'gio_chua_ro'),
    },
    updatedAt: new Date().toISOString(),
  };
  try {
    await saveEvent(updated);
    const events = await listEvents();
    store.set({ events });
    showToast('success', `Đã cập nhật giờ: ${time}`);
  } catch (error) {
    showToast('error', `Không cập nhật được giờ: ${messageOf(error)}`);
  }
}

export async function saveAllUnsavedAction(docId?: string): Promise<void> {
  const state = store.get();
  const lastIds =
    docId && state.lastExtraction?.documentId === docId && state.lastExtraction.eventIds
      ? new Set(state.lastExtraction.eventIds)
      : null;
  const unsaved = state.events.filter((item) => {
    if (item.status !== 'nhap') return false;
    if (!docId) return true;
    if (lastIds) return lastIds.has(item.id);
    return item.sources.some((s) => s.documentId === docId);
  });
  if (unsaved.length === 0) return;
  const now = new Date();
  try {
    for (const item of unsaved) {
      await saveEvent(setEventStatus(item, 'dang_theo_doi', now));
    }
    const events = await listEvents();
    store.set({ events });
    showToast('success', `Đã lưu ${unsaved.length} lịch trình vào lịch.`);
  } catch (error) {
    showToast('error', `Không lưu được: ${messageOf(error)}`);
  }
}

export async function setQuickStartDateTimeAction(
  id: string,
  date: string,
  time: string | null,
): Promise<void> {
  const current = store.get().events.find((item) => item.id === id);
  if (!current || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const cleanTime = time && /^\d{2}:\d{2}$/.test(time) ? time : null;

  const updated = {
    ...current,
    start: {
      ...current.start,
      date: cleanTime ? null : date,
      value: cleanTime ? `${date}T${cleanTime}` : null,
    },
    validation: {
      ...current.validation,
      uncertain: current.validation.uncertain.filter(
        (code) =>
          code !== 'chua_ro_thoi_diem' &&
          code !== 'nam_chua_ro' &&
          code !== 'ngay_suy_doan' &&
          (!cleanTime || code !== 'gio_chua_ro'),
      ),
    },
    updatedAt: new Date().toISOString(),
  };
  try {
    await saveEvent(updated);
    const events = await listEvents();
    store.set({ events });
    showToast('success', cleanTime ? `Đã cập nhật: ${date} ${cleanTime}` : `Đã cập nhật ngày: ${date}`);
  } catch (error) {
    showToast('error', `Không cập nhật được: ${messageOf(error)}`);
  }
}

export async function updateEventTitleInlineAction(id: string, title: string): Promise<void> {
  const trimmed = title.trim();
  const current = store.get().events.find((item) => item.id === id);
  if (!current || !trimmed || trimmed === current.title) return;
  try {
    await saveEvent({ ...current, title: trimmed, updatedAt: new Date().toISOString() });
    const events = await listEvents();
    store.set({ events });
    showToast('success', 'Đã cập nhật tiêu đề.');
  } catch (error) {
    showToast('error', `Không lưu được tiêu đề: ${messageOf(error)}`);
  }
}

export async function dismissUnsavedEventAction(id: string): Promise<void> {
  const target = store.get().events.find((item) => item.id === id);
  if (!target) return;
  try {
    await deleteEvent(id);
    const events = await listEvents();
    store.set((current) => ({
      ...current,
      events,
      selectedDraftIds: pruneDraftSelectionIds(current.selectedDraftIds, events),
    }));
    showToast('info', `Đã bỏ qua “${target.title}”.`, { undoEvent: target, durationMs: 5_000 });
  } catch (error) {
    showToast('error', `Không bỏ qua được: ${messageOf(error)}`);
  }
}

export async function undoDeleteEventAction(): Promise<void> {
  const undoEvent = store.get().toast?.undoEvent;
  if (!undoEvent) return;
  try {
    await saveEvent(undoEvent);
    const events = await listEvents();
    store.set({ events, toast: null });
    showToast('success', `Đã khôi phục “${undoEvent.title}”.`);
  } catch (error) {
    showToast('error', `Không khôi phục được: ${messageOf(error)}`);
  }
}

export function deleteAllUnsavedAction(): void {
  const unsaved = store.get().events.filter((item) => item.status === 'nhap');
  if (unsaved.length === 0) return;
  openConfirm({
    title: 'Xoá tất cả lịch trình chưa lưu',
    message: `Xoá ${unsaved.length} lịch trình chưa lưu? Thao tác này không thể hoàn tác.`,
    confirmLabel: 'Xoá tất cả',
    tone: 'danger',
    onConfirmAction: 'delete-all-unsaved',
  });
}

async function performDeleteAllUnsaved(): Promise<void> {
  const unsaved = store.get().events.filter((item) => item.status === 'nhap');
  if (unsaved.length === 0) return;
  try {
    for (const item of unsaved) {
      await deleteEvent(item.id);
    }
    const events = await listEvents();
    store.set({ events });
    showToast('info', `Đã xoá ${unsaved.length} lịch trình chưa lưu.`);
  } catch (error) {
    showToast('error', `Không xoá được: ${messageOf(error)}`);
  }
}

registerConfirmHandler('delete-event', (payload) => performDeleteEvent(payload.id ?? ''));
registerConfirmHandler('delete-all-unsaved', () => performDeleteAllUnsaved());
