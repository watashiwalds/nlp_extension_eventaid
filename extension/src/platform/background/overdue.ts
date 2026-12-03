import { formatDateTime, formatTime, isSameDay } from '../../core/dates';
import { isOverdue, setEventStatus } from '../../core/events';
import type { Event } from '../../shared/contracts';
import { PENDING_OPEN_KEY } from '../../shared/constants';
import type { PendingOpen } from '../../shared/messages';
import { listEvents, saveEvent } from '../storage/db';

export const OVERDUE_ALARM_NAME = 'eventaid_overdue_check';
export const OVERDUE_NOTIFIED_KEY = 'eventaid_overdue_notified_ids';
export const OVERDUE_NOTIF_PREFIX = 'eventaid-overdue:';

function formatOverdueTime(event: Event, now: Date): string {
  const raw = event.start.value ?? event.start.date;
  if (!raw) return 'đã quá hạn';
  if (event.start.value) {
    return isSameDay(raw, now.toISOString())
      ? `${formatTime(raw)} hôm nay`
      : formatDateTime(raw);
  }
  return formatDateTime(raw);
}

async function readNotifiedIds(): Promise<string[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return [];
  try {
    const data = await chrome.storage.local.get(OVERDUE_NOTIFIED_KEY);
    const raw = data?.[OVERDUE_NOTIFIED_KEY];
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function writeNotifiedIds(ids: string[]): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  try {
    await chrome.storage.local.set({ [OVERDUE_NOTIFIED_KEY]: ids });
  } catch {
    // ignore storage errors
  }
}

export async function updateOverdueBadge(overdueCount: number): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.action) return;
  try {
    if (overdueCount > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
      await chrome.action.setBadgeText({ text: String(overdueCount) });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch {
    // ignore in non-extension contexts
  }
}

export async function checkOverdueEvents(now: Date = new Date()): Promise<number> {
  let events: Event[] = [];
  try {
    events = await listEvents();
  } catch {
    return 0;
  }

  const overdueEvents = events.filter((event) => isOverdue(event, now));
  await updateOverdueBadge(overdueEvents.length);

  if (typeof chrome === 'undefined' || !chrome.notifications) {
    return overdueEvents.length;
  }

  const overdueIds = new Set(overdueEvents.map((e) => e.id));
  const prevNotified = (await readNotifiedIds()).filter((id) => overdueIds.has(id));
  const notifiedSet = new Set(prevNotified);

  for (const event of overdueEvents) {
    if (notifiedSet.has(event.id)) continue;
    try {
      await chrome.notifications.create(`${OVERDUE_NOTIF_PREFIX}${event.id}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: '⏰ Sự kiện đã quá hạn!',
        message: `${event.title} (${formatOverdueTime(event, now)})`,
        priority: 2,
        buttons: [{ title: '✓ Đánh dấu đã xong' }, { title: 'Xem chi tiết' }],
      });
      notifiedSet.add(event.id);
    } catch (error) {
      console.warn('[overdue] Không tạo được thông báo quá hạn', error);
    }
  }

  await writeNotifiedIds([...notifiedSet]);
  return overdueEvents.length;
}

export async function openOverdueEventsPanel(): Promise<void> {
  const pending: PendingOpen = {
    tab: 'events',
    status: 'overdue',
    requestedAt: Date.now(),
  };
  void chrome.storage?.session?.set({ [PENDING_OPEN_KEY]: pending });
  try {
    await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  } catch (error) {
    console.warn('[overdue] Không mở được side panel từ thông báo quá hạn', error);
  }
}

export async function handleOverdueNotificationAction(
  notificationId: string,
  buttonIndex?: number,
): Promise<boolean> {
  if (!notificationId.startsWith(OVERDUE_NOTIF_PREFIX)) return false;
  const eventId = notificationId.slice(OVERDUE_NOTIF_PREFIX.length);
  void chrome.notifications?.clear(notificationId);

  if (buttonIndex === 0) {
    const existing = (await listEvents()).find((e) => e.id === eventId);
    if (existing && existing.status !== 'hoan_thanh') {
      await saveEvent(setEventStatus(existing, 'hoan_thanh'));
    }
    await checkOverdueEvents();
    return true;
  }

  await openOverdueEventsPanel();
  return true;
}
