import { filterEvents, isOverdue, sortEventsByMode } from '../../core/events';
import { countDrafts, sortDraftsForReview } from '../../core/event-review';
import { duplicateSuggestionKey, suggestDuplicates } from '../../core/extraction/similar';
import type { DuplicateSuggestion } from '../../core/extraction/similar';
import { toCoreEventFilter } from '../store';
import type { AppState } from '../store';
import {
  emptyState,
  escapeAttr,
  escapeHtml,
  icon,
  primaryButton,
  secondaryButton,
} from '../components';
import { eventCard } from './event-card';
import { reviewBar } from './event-review';

function filterBar(state: AppState): string {
  const filter = state.eventFilter;
  const draftCount = countDrafts(state.events);
  const statusChips = [
    { key: 'all', label: 'Tất cả' },
    { key: 'nhap', label: draftCount > 0 ? `Chưa lưu (${draftCount})` : 'Chưa lưu' },
    { key: 'dang_theo_doi', label: 'Chưa hoàn thành' },
    { key: 'overdue', label: 'Đã quá hạn' },
    { key: 'hoan_thanh', label: 'Đã hoàn thành' },
  ] as const;

  return `<form id="filter-form" class="filters">
    <div class="search-toolbar">
      <div class="search-box">
        ${icon('search')}
        <input class="input input--search" type="search" name="query" value="${escapeAttr(
          filter.query,
        )}" placeholder="Tìm lịch trình, địa điểm…">
      </div>
      ${
        state.profiles.length > 0
          ? `<select class="profile-select" name="profileId" aria-label="Lọc theo người liên quan">
              <option value="all" ${!filter.profileId || filter.profileId === 'all' ? 'selected' : ''}>Tất cả hồ sơ</option>
              <option value="unassigned" ${filter.profileId === 'unassigned' ? 'selected' : ''}>Chưa gán</option>
              ${state.profiles
                .map(
                  (p) => `<option value="${escapeAttr(p.id)}" ${filter.profileId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`,
                )
                .join('')}
            </select>`
          : ''
      }
      ${
        state.reviewMode
          ? ''
          : `<select class="profile-select" name="sortMode" aria-label="Sắp xếp lịch trình">
              <option value="time" ${!filter.sortMode || filter.sortMode === 'time' ? 'selected' : ''}>Theo thời gian</option>
              <option value="oldest" ${filter.sortMode === 'oldest' ? 'selected' : ''}>Ngày tăng dần</option>
              <option value="newest" ${filter.sortMode === 'newest' ? 'selected' : ''}>Mới thêm gần đây</option>
            </select>`
      }
    </div>
    ${
      state.reviewMode
        ? ''
        : `<div class="filter-row" role="group" aria-label="Lọc theo trạng thái">
            ${statusChips
              .map(
                (chipItem) => `<button type="button" class="filter-chip ${
                  filter.status === chipItem.key ? 'active filter-chip--active' : ''
                }" data-action="set-status-filter" data-status="${chipItem.key}">${chipItem.label}</button>`,
              )
              .join('')}
          </div>`
    }
  </form>`;
}

function suggestionsFor(
  eventId: string,
  suggestions: Map<string, DuplicateSuggestion[]>,
  dismissed: string[],
): DuplicateSuggestion[] {
  return (suggestions.get(eventId) ?? []).filter(
    (suggestion) => !dismissed.includes(duplicateSuggestionKey(eventId, suggestion.event.id)),
  );
}

function reviewEmpty(): string {
  return emptyState({
    iconName: 'check',
    title: 'Đã duyệt hết nháp',
    description: 'Không còn lịch trình nháp nào khớp bộ lọc hiện tại. Quay lại danh sách để xem toàn bộ lịch.',
    actions: secondaryButton('exit-review', 'Quay lại danh sách', 'chevron'),
  });
}

export function eventsView(state: AppState): string {
  const draftCount = countDrafts(state.events);
  const rawFiltered = filterEvents(state.events, toCoreEventFilter(state.eventFilter));
  const filtered =
    state.eventFilter.status === 'overdue'
      ? rawFiltered.filter((e) => isOverdue(e))
      : state.eventFilter.status === 'dang_theo_doi'
        ? rawFiltered.filter((e) => !isOverdue(e))
        : rawFiltered;
  const visible = state.reviewMode
    ? sortDraftsForReview(filtered)
    : sortEventsByMode(filtered, state.eventFilter.sortMode ?? 'time');
  const suggestions = suggestDuplicates(state.events);
  const selectedVisible = state.reviewMode
    ? visible.filter((event) => state.selectedDraftIds.includes(event.id))
    : [];
  const filtering =
    state.eventFilter.status !== 'all' ||
    state.eventFilter.label !== 'all' ||
    state.eventFilter.tag !== 'all' ||
    Boolean(state.eventFilter.profileId && state.eventFilter.profileId !== 'all') ||
    state.eventFilter.query.trim() !== '';

  return `<div class="stack">
    <div class="view-head">
      <div>
        <h2>${state.reviewMode ? 'Duyệt nháp' : 'Lịch trình'}</h2>
        <p class="muted small">${
          state.reviewMode
            ? `${visible.length} nháp đang hiển thị · ${selectedVisible.length} đã chọn`
            : `${state.events.length} lịch trình · lưu trên thiết bị này`
        }</p>
      </div>
      <div class="view-head__actions">
        ${
          !state.reviewMode && state.eventFilter.status === 'nhap' && visible.length > 0
            ? `<button type="button" class="btn btn--small btn--primary" data-action="save-all-unsaved">${icon('check')}<span>Lưu tất cả</span></button>
               <button type="button" class="btn btn--small btn--danger-ghost" data-action="delete-all-unsaved">${icon('trash')}<span>Xoá tất cả</span></button>`
            : !state.reviewMode && draftCount > 0
              ? secondaryButton('enter-review', `Chưa lưu (${draftCount})`, 'check')
              : ''
        }
        ${state.reviewMode || state.events.length === 0 ? '' : primaryButton('new-event', 'Tạo lịch trình', 'plus')}
      </div>
    </div>
    ${state.events.length > 0 && !(state.reviewMode && draftCount === 0) ? filterBar(state) : ''}
    ${
      state.reviewMode && visible.length > 0
        ? reviewBar(visible.length, selectedVisible.length)
        : ''
    }
    ${
      visible.length === 0
        ? state.reviewMode
          ? reviewEmpty()
          : emptyState({
              iconName: 'calendar',
              title: filtering ? 'Không có lịch trình phù hợp' : 'Chưa có lịch trình',
              description: filtering
                ? 'Thử bỏ bộ lọc hoặc đổi từ khoá tìm kiếm.'
                : 'Tạo lịch trình thủ công từ nội dung đã đọc, hoặc nhập tay hoàn toàn.',
              actions: filtering
                ? secondaryButton('clear-filter', 'Xoá bộ lọc')
                : primaryButton('new-event', 'Tạo lịch trình đầu tiên', 'plus'),
            })
        : `<div class="event-list">${visible
            .map((event) =>
              eventCard(event, state, {
                selectable: state.reviewMode,
                selected: state.selectedDraftIds.includes(event.id),
                suggestions:
                  event.status === 'nhap'
                    ? suggestionsFor(event.id, suggestions, state.dismissedSuggestionKeys)
                    : [],
              }),
            )
            .join('')}</div>`
    }
  </div>`;
}
