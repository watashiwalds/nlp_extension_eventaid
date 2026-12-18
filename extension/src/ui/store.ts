import type {
  Event,
  EventStatus,
  FilterDecision,
  FilterSettings,
  Label,
  LlmSettings,
  NormalizedDocument,
  Profile,
  ProfileLinkSettings,
} from '../shared/contracts';
import type { EventFilter, EventSortMode } from '../core/events';
import type { FormErrors } from '../core/forms';
import { pruneDraftSelectionIds } from '../core/event-review';
import { listDocuments, listEvents, listProfiles } from '../platform/storage/db';
import { DEFAULT_LLM_SETTINGS, loadLlmSettings } from '../platform/storage/settings';
import {
  DEFAULT_FILTER_SETTINGS,
  loadFilterSettings,
} from '../platform/storage/filter-settings';
import {
  DEFAULT_PROFILE_LINK_SETTINGS,
  loadProfileLinkSettings,
} from '../platform/storage/profile-link-settings';

/** Store pub/sub tối giản — không dùng Redux/Zustand. */
export function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<(state: T) => void>();

  return {
    get(): T {
      return state;
    },
    set(patch: Partial<T> | ((current: T) => T)): void {
      state = typeof patch === 'function' ? patch(state) : { ...state, ...patch };
      for (const listener of listeners) listener(state);
    },
    /** Cập nhật state âm thầm (không kích hoạt re-render) để giữ nguyên con trỏ đang gõ. */
    setSilent(patch: Partial<T> | ((current: T) => T)): void {
      state = typeof patch === 'function' ? patch(state) : { ...state, ...patch };
    },
    subscribe(listener: (state: T) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type Tab = 'overview' | 'capture' | 'events' | 'profiles' | 'settings';
export type ToastTone = 'success' | 'error' | 'warning' | 'info';

/** Hộp thoại xác nhận tuỳ biến thay cho `window.confirm` (theo prototype_redesign.html). */
export interface ConfirmModalState {
  title: string;
  message: string;
  alertText?: string;
  confirmLabel: string;
  secondaryLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirmAction: string;
  onSecondaryAction?: string;
  payload?: Record<string, string>;
}

export interface Toast {
  tone: ToastTone;
  message: string;
  undoEvent?: Event;
}

export function toCoreEventFilter(filter: EventFilterState): EventFilter {
  return { ...filter, status: filter.status === 'overdue' ? 'dang_theo_doi' : filter.status };
}

export interface EventFilterState {
  status: EventStatus | 'overdue' | 'all';
  label: Label | 'all';
  /** Nhãn tuỳ chỉnh đang lọc; `'all'` = mọi nhãn. */
  tag: string | 'all';
  /** Hồ sơ đang lọc; `'all'` = mọi hồ sơ, `'unassigned'` = chưa gán hồ sơ. */
  profileId?: string | 'all' | 'unassigned';
  /** Kiểu sắp xếp trên tab Lịch trình; mặc định `'time'`. */
  sortMode?: EventSortMode;
  query: string;
}

/** Giá trị thô của form sự kiện (chuỗi từ DOM), giữ lại khi validate lỗi. */
export interface EventDraft {
  title: string;
  label: string;
  /** Nhãn tuỳ chỉnh, chuỗi thô cách nhau bằng dấu phẩy. */
  tags: string;
  /** Ngày và giờ tách riêng để form không tràn khi side panel hẹp. */
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  duration: string;
  summary: string;
  profileIds: string[];
  attachSource: boolean;
}

export interface ProfileDraft {
  name: string;
  role: string;
  org: string;
  email: string;
  nicknames: string;
  keywords: string;
  notes: string;
}

export interface EventFormState {
  open: boolean;
  editingId: string | null;
  sourceDocumentId: string | null;
  values: EventDraft;
  errors: FormErrors;
}

export interface ProfileFormState {
  open: boolean;
  editingId: string | null;
  values: ProfileDraft;
  errors: FormErrors;
}

/** Tiến trình một lần trích, hiển thị ở tab Quét nội dung. */
export interface ExtractionState {
  /** ID job trong `chrome.storage.session`; `'pending'` khi vừa gửi yêu cầu. */
  jobId?: string;
  stage: string;
  chunkIndex: number;
  chunkCount: number;
}

/**
 * Tóm tắt lần trích đã kết thúc — đủ để hiện dòng kết luận sàng lọc và nút
 * "Trích xuất toàn bộ" mà không cần đọc lại job từ `chrome.storage.session`.
 */
export interface ExtractionSummary {
  documentId: string;
  savedCount: number;
  duplicateCount?: number;
  eventIds?: string[];
  filterApplied: boolean;
  filterDecision: FilterDecision | null;
  filterEvidenceCount: number;
  filterTotalSentences: number;
  filterConfidence: number | null;
  filterLatencyMs: number;
  filterNote: string | null;
  /** Ghi chú khi liên kết hồ sơ bằng AI phải fallback về thuật toán cơ bản. */
  profileLinkNote?: string | null;
}

export interface ExportDialogState {
  eventId: string;
  kind: 'uncertain_time' | 'suggested_duration';
  title: string;
  startDate: string;
  startTime?: string;
  suggestedEndTime?: string;
}

export interface AppState {
  tab: Tab;
  status: 'loading' | 'ready' | 'error';
  loadError: string | null;
  documents: NormalizedDocument[];
  activeDocumentId: string | null;
  profiles: Profile[];
  events: Event[];
  eventFilter: EventFilterState;
  /** Chế độ Duyệt nháp — chỉ UI state, không lưu DB. */
  reviewMode: boolean;
  /** Trạng thái cần khôi phục khi thoát chế độ duyệt. */
  reviewReturnStatus: EventStatus | 'overdue' | 'all';
  /** Id nháp đang được chọn để duyệt/xoá hàng loạt (chỉ UI state). */
  selectedDraftIds: string[];
  /** Cặp gợi ý trùng người dùng đã chọn “Giữ cả hai” (chỉ UI state). */
  dismissedSuggestionKeys: string[];
  /** Hồ sơ đang xem ở tab Tổng quan; `null` = tất cả. */
  overviewProfileId: string | null;
  eventForm: EventFormState;
  profileForm: ProfileFormState;
  expandedEventId: string | null;
  expandedDocument: boolean;
  pasteOpen: boolean;
  /** Nguồn chọn trên tab Quét: 'active_tab' (trang hiện tại) hoặc 'paste' (dán văn bản). */
  captureSourceMode: 'active_tab' | 'paste';
  /** Bản nháp tiêu đề & nội dung khi chọn lại tài liệu dán tay từ lịch sử. */
  pasteDraft?: { title: string; text: string };
  /** Khối Tuỳ chọn nâng cao ở tab Quét: mặc định đóng theo chỉ đạo BA. */
  advancedOptionsOpen: boolean;
  llm: LlmSettings;
  /** Cấu hình bước sàng lọc nội dung (Slice F). */
  contentFilter: FilterSettings;
  /** Cách tự gán hồ sơ cho sự kiện vừa trích (thuật toán cơ bản / LLM / tắt). */
  profileLink: ProfileLinkSettings;
  /** Người dùng có bật sàng lọc cho lần trích tới hay không (chỉ UI state). */
  filterScreenEnabled: boolean;
  extraction: ExtractionState | null;
  /** Kết quả lần trích gần nhất, dùng cho dòng kết luận sàng lọc. */
  lastExtraction: ExtractionSummary | null;
  /** Dialog xác nhận trước khi mở Google Calendar khi thiếu giờ / thiếu giờ kết thúc. */
  exportDialog: ExportDialogState | null;
  confirmModal: ConfirmModalState | null;
  toast: Toast | null;
  busy: string | null;
}

export const EMPTY_EVENT_DRAFT: EventDraft = {
  title: '',
  label: 'công_vụ',
  tags: '',
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
  duration: '',
  summary: '',
  profileIds: [],
  attachSource: true,
};

export const EMPTY_PROFILE_DRAFT: ProfileDraft = {
  name: '',
  role: '',
  org: '',
  email: '',
  nicknames: '',
  keywords: '',
  notes: '',
};

export const store = createStore<AppState>({
  tab: 'overview',
  status: 'loading',
  loadError: null,
  documents: [],
  activeDocumentId: null,
  profiles: [],
  events: [],
  eventFilter: { status: 'all', label: 'all', tag: 'all', profileId: 'all', sortMode: 'time', query: '' },
  reviewMode: false,
  reviewReturnStatus: 'all',
  selectedDraftIds: [],
  dismissedSuggestionKeys: [],
  overviewProfileId: null,
  eventForm: {
    open: false,
    editingId: null,
    sourceDocumentId: null,
    values: EMPTY_EVENT_DRAFT,
    errors: {},
  },
  profileForm: { open: false, editingId: null, values: EMPTY_PROFILE_DRAFT, errors: {} },
  expandedEventId: null,
  expandedDocument: false,
  pasteOpen: false,
  captureSourceMode: 'active_tab',
  advancedOptionsOpen: false,
  llm: DEFAULT_LLM_SETTINGS,
  contentFilter: DEFAULT_FILTER_SETTINGS,
  profileLink: DEFAULT_PROFILE_LINK_SETTINGS,
  filterScreenEnabled: true,
  extraction: null,
  lastExtraction: null,
  exportDialog: null,
  confirmModal: null,
  toast: null,
  busy: null,
});

export function activeDocument(state: AppState): NormalizedDocument | null {
  const id = state.activeDocumentId;
  if (!id) return state.documents[0] ?? null;
  return state.documents.find((doc) => doc.documentId === id) ?? null;
}

export function editingEvent(state: AppState): Event | null {
  const id = state.eventForm.editingId;
  return id ? state.events.find((event) => event.id === id) ?? null : null;
}

export function editingProfile(state: AppState): Profile | null {
  const id = state.profileForm.editingId;
  return id ? state.profiles.find((profile) => profile.id === id) ?? null : null;
}

export async function loadAll(): Promise<void> {
  try {
    const [documents, profiles, events, llm, contentFilter, profileLink] = await Promise.all([
      listDocuments(),
      listProfiles(),
      listEvents(),
      loadLlmSettings(),
      loadFilterSettings(),
      loadProfileLinkSettings(),
    ]);
    const current = store.get();
    const mergedDocuments = mergeById(documents, current.documents, (doc) => doc.documentId).sort(
      (a, b) => b.capturedAt.localeCompare(a.capturedAt),
    );
    const mergedProfiles = mergeById(profiles, current.profiles, (profile) => profile.id);
    const mergedEvents = mergeById(events, current.events, (event) => event.id);
    const activeId =
      current.activeDocumentId &&
      mergedDocuments.some((doc) => doc.documentId === current.activeDocumentId)
        ? current.activeDocumentId
        : mergedDocuments[0]?.documentId ?? null;

    store.set({
      documents: mergedDocuments,
      profiles: mergedProfiles,
      events: mergedEvents,
      selectedDraftIds: pruneDraftSelectionIds(current.selectedDraftIds, mergedEvents),
      llm,
      contentFilter,
      profileLink,
      activeDocumentId: activeId,
      overviewProfileId:
        current.overviewProfileId &&
        mergedProfiles.some((profile) => profile.id === current.overviewProfileId)
          ? current.overviewProfileId
          : null,
      status: 'ready',
      loadError: null,
    });
  } catch (error) {
    store.set({
      status: 'error',
      loadError: error instanceof Error ? error.message : 'Không đọc được dữ liệu cục bộ',
    });
  }
}

/** Giữ bản ghi vừa tạo trong bộ nhớ nếu lần đọc DB chạy trước khi ghi xong. */
function mergeById<T>(persisted: T[], current: T[], keyOf: (item: T) => string): T[] {
  const map = new Map(persisted.map((item) => [keyOf(item), item]));
  for (const item of current) map.set(keyOf(item), item);
  return [...map.values()];
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(
  tone: ToastTone,
  message: string,
  options?: { undoEvent?: Event; durationMs?: number },
): void {
  if (toastTimer) clearTimeout(toastTimer);
  store.set({ toast: { tone, message, undoEvent: options?.undoEvent } });
  const duration = options?.durationMs ?? (options?.undoEvent ? 5_000 : tone === 'error' ? 12_000 : 8_000);
  toastTimer = setTimeout(() => {
    store.set({ toast: null });
  }, duration);
}

export function hideToast(): void {
  if (toastTimer) clearTimeout(toastTimer);
  store.set({ toast: null });
}

export function isoNow(): string {
  return new Date().toISOString();
}
