import { countByStatus, eventsForProfile, isOverdue, sortEvents } from '../../core/events';
import { sortProfiles } from '../../core/profiles';
import type { Event } from '../../shared/contracts';
import type { AppState } from '../store';
import {
  emptyState,
  escapeAttr,
  escapeHtml,
  icon,
  primaryButton,
  secondaryButton,
} from '../components';

function statsRow(state: AppState): string {
  const counts = countByStatus(state.events);
  const overdueCount = state.events.filter((e) => isOverdue(e)).length;
  const items = [
    { status: 'overdue', label: 'Đã quá hạn ›', value: overdueCount, tone: 'overdue' },
    { status: 'dang_theo_doi', label: 'Chưa xong ›', value: counts.dang_theo_doi, tone: 'pending' },
    { status: 'hoan_thanh', label: 'Hoàn thành ›', value: counts.hoan_thanh, tone: 'done' },
  ] as const;
  return `<div class="kpi-grid">
    ${items
      .map(
        (item) => `<button type="button" class="kpi-card kpi-card--${item.tone}" data-action="goto-events" data-status="${item.status}">
          <span class="kpi-val">${item.value}</span>
          <span class="kpi-lbl">${escapeHtml(item.label)}</span>
        </button>`,
      )
      .join('')}
  </div>`;
}

function pendingReviewBlock(state: AppState): string {
  const draftsCount = state.events.filter((e) => e.status === 'nhap').length;
  if (draftsCount === 0) return '';
  return `<section class="card card--accent">
    <div class="split">
      <div>
        <h2 class="card__title">${draftsCount} lịch trình mới trích xuất</h2>
        <p class="card__sub">Kiểm tra và bấm Lưu để đưa vào danh sách lịch trình của bạn.</p>
      </div>
      <button type="button" class="btn btn--primary" data-action="goto-events" data-status="nhap">Xem & Lưu (${draftsCount})</button>
    </div>
  </section>`;
}

function missingTimeBlock(state: AppState): string {
  const missingCount = state.events.filter(
    (e) => (e.status === 'nhap' || e.status === 'dang_theo_doi') && !e.start.value && !e.start.date,
  ).length;
  if (missingCount === 0) return '';
  return `<button type="button" class="notice-banner" data-action="goto-events" data-status="all" title="Bổ sung ngày/giờ để bật nhắc việc">
    <span class="notice-banner__body">
      ${icon('alert')}
      <span><strong>${missingCount} lịch trình chưa có ngày/giờ</strong> · Bổ sung để bật nhắc việc</span>
    </span>
    <span class="notice-banner__arrow" aria-hidden="true">→</span>
  </button>`;
}

function profileTabs(state: AppState, todayIso: string, maxIso: string): string {
  if (state.profiles.length === 0) return '';
  const profiles = sortProfiles(state.profiles);
  const current = state.overviewProfileId;
  const countUpcoming = (list: Event[]) =>
    list.filter((e) => isTodayEvent(e, todayIso) || isWithinNext30Days(e, todayIso, maxIso)).length;
  const allUpcomingCount = countUpcoming(state.events);

  const tab = (id: string, label: string, count: number) =>
    `<button type="button" class="profile-tab ${current === (id || null) ? 'profile-tab--active' : ''}" data-action="select-overview-profile" data-profile-id="${escapeAttr(id)}" aria-pressed="${current === (id || null)}"><span>${escapeHtml(label)}</span> <span class="profile-tab__count">(${count})</span></button>`;

  return `<div class="profile-tabs" role="group" aria-label="Kế hoạch theo hồ sơ">
    ${tab('', 'Tất cả', allUpcomingCount)}
    ${profiles
      .map((p) => tab(p.id, p.name, countUpcoming(eventsForProfile(state.events, p.id))))
      .join('')}
  </div>`;
}

function formatTimeRange(event: Event): string {
  const start = event.start.value ?? event.start.date ?? '';
  if (!start) return 'Chưa có thời điểm';
  const datePart = `${start.slice(8, 10)}/${start.slice(5, 7)}`;
  const startTime = event.start.value ? event.start.value.slice(11, 16) : '';
  const endTime = event.end?.value ? event.end.value.slice(11, 16) : '';
  if (startTime && endTime) return `${startTime} – ${endTime}`;
  if (startTime) return `${datePart} · ${startTime}`;
  return `${datePart} · Cả ngày`;
}

function overviewEventCard(event: Event, state: AppState, isToday: boolean): string {
  const profileName = event.relatedProfiles
    .map((id) => state.profiles.find((p) => p.id === id)?.name)
    .filter(Boolean)
    .join(', ');
  const timeText = isToday && event.start.value && event.end?.value
    ? `${event.start.value.slice(11, 16)} – ${event.end.value.slice(11, 16)}`
    : formatTimeRange(event);
  const sub = event.summary[0] ?? '';
  const overdue = isOverdue(event);
  const hasDate = Boolean(event.start.value || event.start.date);

  return `<div class="evt-card ${overdue ? 'evt-card--overdue' : ''}" data-label="${escapeAttr(event.label)}">
    <div class="evt-top">
      <button type="button" class="evt-main-btn" data-action="goto-events" data-event-id="${escapeAttr(event.id)}">
        <div class="evt-time"${overdue ? ' style="color:var(--danger);"' : ''}>${escapeHtml(timeText)}</div>
        <div class="evt-title">${escapeHtml(event.title)}</div>
      </button>
      <div class="quick-actions">
        <button type="button" class="qa-btn" data-action="open-gcal" data-id="${escapeAttr(event.id)}" ${
          hasDate
            ? 'title="Mở Google Calendar"'
            : 'disabled title="Cần bổ sung ngày trước khi mở Google Calendar"'
        }>📅</button>
        <button type="button" class="qa-btn" data-action="set-status" data-status="hoan_thanh" data-id="${escapeAttr(event.id)}" title="Đánh dấu hoàn thành">✓ Xong</button>
      </div>
    </div>
    ${sub ? `<div class="evt-sub">${escapeHtml(sub)}</div>` : ''}
    <div class="evt-footer">
      <div class="evt-footer__left">
        <span class="badge badge--tracked">Chưa hoàn thành</span>
        ${overdue ? '<span class="badge badge--overdue">Đã quá hạn</span>' : ''}
      </div>
      ${profileName ? `<span class="muted small">${escapeHtml(profileName)}</span>` : ''}
    </div>
  </div>`;
}

function isWithinNext30Days(event: Event, todayIso: string, maxIso: string): boolean {
  if (event.status !== 'dang_theo_doi') return false;
  const raw = event.start.value ?? event.start.date ?? '';
  if (!raw) return false;
  const datePart = raw.slice(0, 10);
  return datePart > todayIso && datePart <= maxIso;
}

function isTodayEvent(event: Event, todayIso: string): boolean {
  if (event.status !== 'dang_theo_doi') return false;
  const raw = event.start.value ?? event.start.date ?? '';
  return raw.slice(0, 10) === todayIso;
}

function upcoming(state: AppState): string {
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const maxDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30);
  const maxIso = `${maxDate.getFullYear()}-${String(maxDate.getMonth() + 1).padStart(2, '0')}-${String(maxDate.getDate()).padStart(2, '0')}`;
  const todayLabel = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;
  const profile = state.overviewProfileId
    ? state.profiles.find((item) => item.id === state.overviewProfileId) ?? null
    : null;
  const scoped = eventsForProfile(state.events, profile?.id ?? null);

  const todayEvents = sortEvents(scoped.filter((e) => isTodayEvent(e, todayIso)), now);
  const laterEvents = scoped
    .filter((e) => isWithinNext30Days(e, todayIso, maxIso))
    .sort((a, b) => (a.start.value ?? a.start.date ?? '').localeCompare(b.start.value ?? b.start.date ?? ''));

  return `${profileTabs(state, todayIso, maxIso)}
    <div class="overview-group">
      <div class="group-head"><span>Hôm nay · ${todayLabel}</span><span>${todayEvents.length} lịch trình</span></div>
      ${
        todayEvents.length > 0
          ? `<div class="overview-list">${todayEvents.map((e) => overviewEventCard(e, state, true)).join('')}</div>`
          : `<section class="card card--compact-empty">${emptyState({
              iconName: 'calendar',
              title: 'Hôm nay chưa có lịch nào',
              description: 'Tạo lịch trình mới hoặc quét trang web để thêm lịch cho hôm nay.',
              actions: `${primaryButton('new-event', 'Tạo lịch trình', 'plus')} ${secondaryButton('goto-capture', 'Quét nội dung', 'scan')}`,
            })}</section>`
      }
    </div>
    <div class="overview-group">
      <div class="group-head"><span>Sắp tới · 30 ngày tới</span><span>${laterEvents.length} lịch trình</span></div>
      ${
        laterEvents.length > 0
          ? `<div class="overview-list overview-list--scroll">${laterEvents.map((e) => overviewEventCard(e, state, false)).join('')}</div>`
          : `<section class="card card--compact-empty"><p class="muted small" style="margin:0; text-align:center;">Chưa có lịch trình nào trong 30 ngày tới.</p></section>`
      }
    </div>`;
}

export function overviewView(state: AppState): string {
  return `<div class="stack">
    ${statsRow(state)}
    ${pendingReviewBlock(state)}
    ${missingTimeBlock(state)}
    ${upcoming(state)}
  </div>`;
}
