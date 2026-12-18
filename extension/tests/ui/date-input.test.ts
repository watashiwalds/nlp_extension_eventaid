// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_EVENT_DRAFT, store } from '../../src/ui/store';
import { clearAll } from '../../src/platform/storage/db';
import { saveEventFromForm } from '../../src/ui/actions';

beforeEach(async () => {
  await clearAll();
  store.set({
    status: 'ready',
    tab: 'events',
    documents: [],
    activeDocumentId: null,
    profiles: [],
    events: [],
    eventFilter: { status: 'all', label: 'all', tag: 'all', query: '' },
    eventForm: { open: false, editingId: null, sourceDocumentId: null, values: EMPTY_EVENT_DRAFT, errors: {} },
    expandedEventId: null,
    toast: null,
    busy: null,
  });
});

function buildForm(startDate: string): HTMLFormElement {
  document.body.innerHTML = `<form id="event-form">
    <input name="title" value="Họp nhóm">
    <select name="label"><option value="công_vụ" selected>công_vụ</option></select>
    <input name="startDate" value="${startDate}">
    <input name="startTime" value="09:00">
    <input name="endDate" value="">
    <input name="endTime" value="">
    <input name="duration" value="">
    <textarea name="summary"></textarea>
  </form>`;
  const form = document.querySelector('form');
  if (!(form instanceof HTMLFormElement)) throw new Error('thiếu form');
  return form;
}

function openEventForm(): void {
  store.set({
    tab: 'events',
    eventForm: {
      open: true,
      editingId: null,
      sourceDocumentId: null,
      values: EMPTY_EVENT_DRAFT,
      errors: {},
    },
  });
}

describe('ô nhập ngày dd/mm/yyyy của form sự kiện', () => {
  it('lưu sự kiện khi nhập ngày theo dd/mm/yyyy', async () => {
    openEventForm();
    await saveEventFromForm(buildForm('02/11/2026'));
    const state = store.get();
    expect(state.eventForm.open).toBe(false);
    expect(state.events[0]?.start.value).toBe('2026-11-02T09:00');
  });

  it('chấp nhận cả giá trị ISO (tương thích dữ liệu cũ)', async () => {
    openEventForm();
    await saveEventFromForm(buildForm('2026-11-02'));
    const state = store.get();
    expect(state.eventForm.open).toBe(false);
    expect(state.events[0]?.start.value).toBe('2026-11-02T09:00');
  });

  it('báo lỗi khi nhập ngày không có thật và giữ nguyên bản nháp', async () => {
    openEventForm();
    await saveEventFromForm(buildForm('31/02/2026'));
    const state = store.get();
    expect(state.eventForm.open).toBe(true);
    expect(state.eventForm.errors.start).toContain('dd/mm/yyyy');
    expect(state.eventForm.values.startDate).toBe('31/02/2026');
  });
});
