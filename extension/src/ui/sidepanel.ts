import { EXTRACTION_JOB_KEY, PENDING_CAPTURE_KEY, PENDING_OPEN_KEY } from '../shared/constants';
import type { EventStatus } from '../shared/contracts';
import { formatDateDmy, parseDateDmy, toDateOnly } from '../core/dates';
import { parseStoredJob } from '../platform/background/jobs';
import { refreshTabReadState, requestWebReadPermissionIfNeeded } from '../platform/permissions';
import { activeDocument, hideToast, loadAll, showToast, store } from './store';
import { acceptConfirm, closeConfirm, secondaryConfirm } from './actions/confirm';
import type { Tab } from './store';
import { renderApp } from './render';
import { handleProviderChange, syncProviderPanels } from './provider-panels';
import { applyGeminiPreset } from './actions/settings';
import { clearFilterHealth } from './actions/filter-settings';
import { checkSettingsHealth, submitSettingsForm } from './settings-wiring';
import * as actions from './actions';

const THEME_KEY = 'eventaid_theme';
const savedTheme = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
if (savedTheme === 'light' || savedTheme === 'dark') {
  document.documentElement.dataset.theme = savedTheme;
}

const rootElement = document.getElementById('app');
if (!rootElement) throw new Error('Thiếu phần tử #app');
const root: HTMLElement = rootElement;

const STATUSES: EventStatus[] = ['nhap', 'dang_theo_doi', 'hoan_thanh', 'huy'];

let scrollTop = 0;

function render(): void {
  const currentView = root.querySelector('#view');
  if (currentView instanceof HTMLElement) scrollTop = currentView.scrollTop;
  root.innerHTML = renderApp(store.get());
  syncProviderPanels(root);
  actions.syncReviewSelectionUi(root);
  const nextView = root.querySelector('#view');
  if (nextView instanceof HTMLElement) nextView.scrollTop = scrollTop;
}

function isStatus(value: string | undefined): value is EventStatus {
  return value !== undefined && (STATUSES as string[]).includes(value);
}

function isFilterStatus(value: string | undefined): value is EventStatus | 'overdue' | 'all' {
  return value === 'all' || value === 'overdue' || isStatus(value);
}

function handleClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const trigger = target.closest<HTMLElement>('[data-action]');
  if (!trigger) return;

  const id = trigger.dataset.id ?? '';
  const action = trigger.dataset.action ?? '';

  switch (action) {
    case 'tab':
      if (trigger.dataset.tab) store.set({ tab: trigger.dataset.tab as Tab, pasteOpen: false });
      break;
    case 'goto-events':
    case 'goto-profiles': {
      const tab: Tab = action === 'goto-events' ? 'events' : 'profiles';
      const status = trigger.dataset.status;
      const eventId = trigger.dataset.eventId;
      const profileId = trigger.dataset.profileId ?? (action === 'goto-events' && store.get().overviewProfileId ? store.get().overviewProfileId : 'all');
      store.set((state) => ({
        ...state,
        tab,
        pasteOpen: false,
        eventForm: { ...state.eventForm, open: false },
        profileForm: { ...state.profileForm, open: false },
        eventFilter: {
          ...state.eventFilter,
          ...(isFilterStatus(status) ? { status } : {}),
          profileId: profileId ?? state.eventFilter.profileId ?? 'all',
        },
        expandedEventId: eventId ?? state.expandedEventId,
      }));
      break;
    }
    case 'goto-capture':
      store.set({ tab: 'capture', pasteOpen: false });
      break;
    case 'toggle-theme': {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
      render();
      break;
    }
    case 'toggle-quick-time':
      if (id) {
        const pop = root.querySelector(`#quick-time-${CSS.escape(id)}`);
        if (pop) {
          const wasOpen = pop.classList.contains('open');
          root.querySelectorAll('.popover.open, .popover.is-open').forEach((el) => {
            el.classList.remove('open', 'is-open');
          });
          if (!wasOpen) pop.classList.add('open');
        }
      }
      break;
    case 'pick-quick-time': {
      const time = trigger.dataset.time;
      if (id && time) void actions.setQuickStartTimeAction(id, time);
      break;
    }
    case 'save-all-unsaved':
      void actions.saveAllUnsavedAction(trigger.dataset.docId);
      break;
    case 'delete-all-unsaved':
      void actions.deleteAllUnsavedAction();
      break;
    case 'dismiss-unsaved':
      if (id) void actions.dismissUnsavedEventAction(id);
      break;
    case 'undo-delete':
      void actions.undoDeleteEventAction();
      break;
    case 'pick-quick-datetime': {
      const date = trigger.dataset.date;
      const time = trigger.dataset.time ?? null;
      if (id && date) void actions.setQuickStartDateTimeAction(id, date, time);
      break;
    }
    case 'apply-custom-datetime': {
      if (!id) break;
      const pop = root.querySelector(`#quick-time-${CSS.escape(id)}`);
      const dateRaw = pop?.querySelector<HTMLInputElement>('input[name="quickDate"]')?.value ?? '';
      const timeInput = pop?.querySelector<HTMLInputElement>('input[name="quickTime"]')?.value ?? '';
      const dateIso = parseDateDmy(dateRaw);
      if (dateRaw.trim() && !dateIso) {
        showToast('error', 'Ngày không hợp lệ. Hãy nhập theo định dạng dd/mm/yyyy.');
        break;
      }
      if (dateIso) void actions.setQuickStartDateTimeAction(id, dateIso, timeInput || null);
      break;
    }
    case 'edit-title-inline': {
      if (!id) break;
      const card = root.querySelector(`#event-${CSS.escape(id)}`);
      const titleEl = card?.querySelector<HTMLElement>('.evt-title, .event-card__title');
      if (!titleEl || titleEl.querySelector('input')) break;
      const currentTitle = titleEl.textContent?.trim() ?? '';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-title-input';
      input.value = currentTitle;
      input.maxLength = 120;
      titleEl.textContent = '';
      titleEl.appendChild(input);
      input.focus();
      input.select();
      const commit = () => {
        const next = input.value.trim();
        if (next && next !== currentTitle) void actions.updateEventTitleInlineAction(id, next);
        else render();
      };
      input.addEventListener('blur', commit, { once: true });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
        if (ev.key === 'Escape') { input.value = currentTitle; input.blur(); }
      });
      break;
    }
    case 'capture-page':
      void requestWebReadPermissionIfNeeded().then(() => actions.captureCurrentPage());
      break;
    case 'scan-and-extract':
      void requestWebReadPermissionIfNeeded().then(() => actions.scanAndExtractAction());
      break;
    case 'capture-raw':
      void requestWebReadPermissionIfNeeded().then(() => actions.captureCurrentPage({ forceRaw: true }));
      break;
    case 'extract-events':
    case 'extract-events-all':
      void actions.extractEventsAction(action === 'extract-events-all' ? 'off' : undefined);
      break;
    case 'cancel-extraction':
      actions.cancelExtractionAction();
      break;
    case 'check-llm':
    case 'check-filter':
      checkSettingsHealth(action, trigger);
      break;
    case 'preset-gemini':
      applyGeminiPreset(root);
      break;
    case 'preset-filter-phobert':
    case 'preset-filter-nb': {
      const form = root.querySelector<HTMLFormElement>('#filter-settings-form');
      const input = root.querySelector<HTMLInputElement>('#filter-endpoint');
      if (input) {
        input.value =
          action === 'preset-filter-nb' ? 'http://127.0.0.1:8082' : 'http://127.0.0.1:8081';
        clearFilterHealth();
      }
      if (form) {
        const checked = form.querySelector<HTMLInputElement>('input[name="filterMode"]:checked');
        if (!checked || checked.value === 'off') {
          const screenRadio = form.querySelector<HTMLInputElement>('input[name="filterMode"][value="screen"]');
          if (screenRadio) screenRadio.checked = true;
        }
        void actions.saveFilterSettingsFromForm(form);
      }
      break;
    }
    case 'revoke-consent':
      void actions.revokeLlmConsentAction(trigger.dataset.origin ?? '');
      break;
    case 'delete-llm-key':
      void actions.deleteLlmApiKeyAction();
      break;
    case 'open-paste': {
      const willOpen = !store.get().pasteOpen;
      store.set({ tab: 'capture', pasteOpen: willOpen });
      if (willOpen) {
        root.querySelector<HTMLElement>('#paste-form')?.scrollIntoView({ block: 'nearest' });
        root.querySelector<HTMLTextAreaElement>('#paste-text')?.focus();
      }
      break;
    }
    case 'select-document-item':
      if (id) {
        actions.selectDocument(id);
        if (store.get().captureSourceMode === 'paste') {
          root.querySelector<HTMLTextAreaElement>('#paste-text')?.focus();
        }
        root.querySelector('#view')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
      break;
    case 'delete-document-item':
      if (id) actions.deleteDocumentByIdAction(id);
      break;
    case 'close-paste':
      store.set({ pasteOpen: false });
      break;
    case 'save-paste-only': {
      const pasteForm = root.querySelector<HTMLFormElement>('#paste-form');
      if (pasteForm) void actions.savePastedText(pasteForm);
      break;
    }
    case 'toggle-document':
      store.set((state) => ({ ...state, expandedDocument: !state.expandedDocument }));
      break;
    case 'delete-document':
      actions.deleteActiveDocumentAction();
      break;
    case 'delete-unlinked-documents':
      actions.deleteUnlinkedDocumentsAction();
      break;
    case 'new-event': {
      const current = store.get();
      const sourceDocumentId =
        trigger.dataset.docId ??
        (current.tab === 'capture' ? activeDocument(current)?.documentId ?? null : null);
      actions.openEventForm({ sourceDocumentId });
      break;
    }
    case 'edit-event':
      if (id) actions.openEventForm({ eventId: id });
      break;
    case 'cancel-event-form':
      if (trigger.dataset.backdrop === 'true' && target !== trigger) break;
      actions.closeEventForm();
      break;
    case 'open-date-picker': {
      const field = trigger.closest('.date-input');
      const native = field?.querySelector<HTMLInputElement>('input[type="date"]');
      if (!native) break;
      const text = field?.querySelector<HTMLInputElement>('input[type="text"]');
      // Lấy ngày đã nhập để lịch mở đúng tháng; nhập sai/rỗng thì để lịch mở ở hôm nay.
      native.value = parseDateDmy(text?.value ?? '') ?? '';
      try {
        native.showPicker();
      } catch {
        text?.focus(); // trình duyệt chặn showPicker — người dùng gõ trực tiếp dd/mm/yyyy
      }
      break;
    }
    case 'quick-fill-start-date': {
      const offset = Number(trigger.dataset.offset ?? '0');
      const d = new Date();
      d.setDate(d.getDate() + (Number.isFinite(offset) ? offset : 0));
      const iso = toDateOnly(d);
      const dateInput = root.querySelector<HTMLInputElement>('#event-start-date');
      if (dateInput) dateInput.value = formatDateDmy(iso);
      store.setSilent((current) => ({
        ...current,
        eventForm: {
          ...current.eventForm,
          values: { ...current.eventForm.values, startDate: iso },
        },
      }));
      break;
    }
    case 'delete-event':
      if (id) actions.deleteEventAction(id);
      break;
    case 'toggle-event':
      if (id) actions.toggleEventAction(id);
      break;
    case 'enter-review': actions.enterReviewMode(); break;
    case 'exit-review': actions.exitReviewMode(); break;
    case 'approve-selected-drafts': void actions.bulkApproveDrafts(); break;
    case 'delete-selected-drafts': void actions.deleteSelectedDrafts(); break;
    case 'keep-both-duplicates': actions.keepBothDuplicates(id, trigger.dataset.otherId ?? ''); break;
    case 'open-duplicate': if (id) actions.openDuplicateEvent(id); break;
    case 'set-status': {
      const status = trigger.dataset.status;
      if (id && isStatus(status)) actions.changeStatusAction(id, status);
      break;
    }
    case 'set-status-filter': {
      const status = trigger.dataset.status;
      if (isFilterStatus(status)) {
        store.set((state) => ({ ...state, eventFilter: { ...state.eventFilter, status } }));
      }
      break;
    }
    case 'set-capture-source': {
      const src = trigger.dataset.source;
      if (src === 'active_tab' || src === 'paste') store.set({ captureSourceMode: src });
      break;
    }
    case 'toggle-advanced-options':
      store.set((state) => ({ ...state, advancedOptionsOpen: !state.advancedOptionsOpen }));
      break;
    case 'open-gcal': if (id) actions.openGoogleCalendarAction(id); break;
    case 'cancel-export-dialog':
      if (trigger.dataset.backdrop === 'true' && target !== trigger) break;
      actions.cancelExportDialog();
      break;
    case 'confirm-export-all-day': if (id) actions.executeCalendarExport(id, { forceAllDay: true }); break;
    case 'confirm-export-with-duration': if (id) actions.executeCalendarExport(id); break;
    case 'edit-event-from-export':
      actions.cancelExportDialog();
      if (id) actions.openEventForm({ eventId: id });
      break;
    case 'goto-events-profile': actions.filterByProfileAction(trigger.dataset.profileId ?? 'all'); break;
    case 'new-profile': actions.openProfileForm(); break;
    case 'edit-profile': if (id) actions.openProfileForm(id); break;
    case 'cancel-profile-form':
      if (trigger.dataset.backdrop === 'true' && target !== trigger) break;
      actions.closeProfileForm();
      break;
    case 'delete-profile': if (id) actions.deleteProfileAction(id); break;
    case 'select-overview-profile': store.set({ overviewProfileId: trigger.dataset.profileId || null }); break;
    case 'clear-filter': actions.clearFilter(); break;
    case 'export-data': void actions.exportData(); break;
    case 'import-data': root.querySelector<HTMLInputElement>('#import-file')?.click(); break;
    case 'clear-all': actions.clearAllData(); break;
    case 'hide-toast': hideToast(); break;
    case 'confirm-close':
      // Backdrop chỉ đóng khi bấm đúng nền mờ, không phải nội dung hộp thoại.
      if (trigger.dataset.backdrop === 'true' && target !== trigger) break;
      closeConfirm();
      break;
    case 'confirm-accept': void acceptConfirm(); break;
    case 'confirm-secondary': void secondaryConfirm(); break;
    case 'reload': void loadAll(); break;
    default:
      break;
  }
}

function handleSubmit(event: SubmitEvent): void {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();

  if (form.id === 'paste-form') {
    void actions.saveAndExtractPasteAction(form);
    return;
  }
  if (form.id === 'event-form') {
    void actions.saveEventFromForm(form);
    return;
  }
  if (form.id === 'profile-form') {
    void actions.saveProfileFromForm(form);
    return;
  }
  // `submitSettingsForm` tự nhận diện form Cài đặt (LLM + sàng lọc + liên kết hồ sơ);
  // thêm form mới chỉ cần sửa `settings-wiring.ts`.
  if (submitSettingsForm(form)) {
    return;
  }
  if (form.id === 'filter-form') {
    actions.applyFilterFromForm(form);
  }
}

function handleChange(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;

  if (target instanceof HTMLInputElement && target.classList.contains('date-input__native')) {
    applyNativeDatePick(target);
    return;
  }

  if (target instanceof HTMLInputElement && target.id === 'import-file') {
    const file = target.files?.[0];
    target.value = '';
    if (file) void actions.importData(file);
    return;
  }

  if (target.dataset.action === 'select-document') {
    actions.selectDocument(target.value);
    return;
  }

  if (target.dataset.action === 'toggle-filter-screen') {
    store.set({ filterScreenEnabled: target instanceof HTMLInputElement && target.checked });
    return;
  }

  if (handleProviderChange(root, target)) return;

  if (target instanceof HTMLInputElement && target.name === 'filterMode') {
    const filterSettingsForm = target.closest<HTMLFormElement>('#filter-settings-form');
    if (filterSettingsForm) void actions.saveFilterSettingsFromForm(filterSettingsForm);
    return;
  }

  if (target.dataset.action === 'toggle-draft') {
    actions.toggleDraftSelection(target.dataset.id ?? '');
    return;
  }

  if (target.dataset.action === 'select-all-drafts') {
    actions.selectAllVisibleDrafts(target instanceof HTMLInputElement && target.checked);
    return;
  }

  const filterForm = target.closest<HTMLFormElement>('#filter-form');
  if (filterForm) actions.applyFilterFromForm(filterForm);
}

/**
 * Ngày chọn từ lịch gốc: điền vào ô văn bản theo dd/mm/yyyy; nếu là ô của
 * form sự kiện thì đồng bộ luôn giá trị ISO vào store (như chip Hôm nay/Ngày mai)
 * để lần render lại không mất lựa chọn.
 */
function applyNativeDatePick(native: HTMLInputElement): void {
  if (!native.value) return;
  const field = native.closest('.date-input');
  const text = field?.querySelector<HTMLInputElement>('input[type="text"]');
  if (!text) return;
  text.value = formatDateDmy(native.value);
  if (!native.closest('#event-form')) return;
  store.setSilent((current) => ({
    ...current,
    eventForm: {
      ...current.eventForm,
      values: { ...current.eventForm.values, [text.name]: native.value },
    },
  }));
}

function closeAllPopovers(): void {
  document.querySelectorAll('.popover.open, .popover.is-open').forEach((el) => {
    el.classList.remove('open', 'is-open');
  });
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (store.get().confirmModal) {
    closeConfirm();
    return;
  }
  if (store.get().exportDialog) {
    actions.cancelExportDialog();
    return;
  }
  if (document.querySelectorAll('.popover.open, .popover.is-open').length > 0) {
    closeAllPopovers();
    return;
  }
  const state = store.get();
  if (state.eventForm.open) {
    actions.closeEventForm();
  } else if (state.profileForm.open) {
    actions.closeProfileForm();
  } else if (state.pasteOpen) {
    store.set({ pasteOpen: false });
  } else if (state.reviewMode) {
    actions.exitReviewMode();
  }
}

function handleOutsidePopoverClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) {
    closeAllPopovers();
    return;
  }
  if (!target.closest('.popover') && !target.closest('[data-action="toggle-quick-time"]')) {
    closeAllPopovers();
  }
}

function handleInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (target.id !== 'paste-title' && target.id !== 'paste-text') return;
  const title = root.querySelector<HTMLInputElement>('#paste-title')?.value ?? '';
  const text = root.querySelector<HTMLTextAreaElement>('#paste-text')?.value ?? '';
  store.setSilent({ pasteDraft: { title, text } });
}

root.addEventListener('click', handleClick);
root.addEventListener('submit', handleSubmit);
root.addEventListener('change', handleChange);
root.addEventListener('input', handleInput);
document.addEventListener('click', handleOutsidePopoverClick);
document.addEventListener('keydown', handleKeydown);

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'session') return;
  if (changes[PENDING_CAPTURE_KEY]?.newValue) void actions.consumePendingCapture();
  if (changes[PENDING_OPEN_KEY]?.newValue) void actions.consumePendingOpen();

  const jobChange = changes[EXTRACTION_JOB_KEY];
  if (jobChange) {
    const job = parseStoredJob(jobChange.newValue);
    if (job) actions.applyJob(job);
    else store.set({ extraction: null });
  }
});

store.subscribe(render);
render();
void loadAll();
void actions.consumePendingCapture();
void actions.consumePendingOpen();
void actions.syncExtractionJob();
void refreshTabReadState();

chrome.tabs?.onActivated?.addListener(() => {
  void refreshTabReadState();
});
chrome.tabs?.onUpdated?.addListener((_tabId, info) => {
  if (info.status === 'complete' || info.url) void refreshTabReadState();
});

/**
 * Nhãn thời gian ("đang diễn ra", "còn N ngày"…) được tính tại thời điểm render,
 * nên cần render lại định kỳ để không bị "đóng băng" theo mốc cũ.
 */
const CLOCK_REFRESH_MS = 30_000;

function hasFocusedField(): boolean {
  const active = document.activeElement;
  return (
    active instanceof Element &&
    active.closest('input, textarea, select, [contenteditable="true"]') !== null
  );
}

function refreshClock(): void {
  const state = store.get();
  if (state.status !== 'ready') return;
  if (state.eventForm.open || state.profileForm.open || state.pasteOpen) return;
  if (hasFocusedField()) return;
  store.set((current) => ({ ...current }));
}

window.setInterval(refreshClock, CLOCK_REFRESH_MS);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshClock();
});
