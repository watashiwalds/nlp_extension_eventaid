// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAll } from '../../src/platform/storage/db';
import { DEFAULT_FILTER_SETTINGS } from '../../src/platform/storage/filter-settings';
import {
  DEFAULT_PROFILE_LINK_SETTINGS,
  loadProfileLinkSettings,
} from '../../src/platform/storage/profile-link-settings';
import { DEFAULT_LLM_SETTINGS } from '../../src/platform/storage/settings';
import { saveProfileLinkSettingsFromForm } from '../../src/ui/actions/profile-link-settings';
import { renderApp } from '../../src/ui/render';
import { store } from '../../src/ui/store';
import { submitSettingsForm } from '../../src/ui/settings-wiring';

function renderSettings(): void {
  document.body.innerHTML = renderApp(store.get());
}

function formElement(): HTMLFormElement {
  const form = document.querySelector('#profile-link-settings-form');
  if (!(form instanceof HTMLFormElement)) throw new Error('Thiếu form liên kết hồ sơ');
  return form;
}

function chooseMode(mode: string): void {
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="profileLinkMode"]')) {
    input.checked = input.value === mode;
  }
}

beforeEach(async () => {
  await clearAll();
  store.set({
    status: 'ready',
    tab: 'settings',
    documents: [],
    activeDocumentId: null,
    profiles: [],
    events: [],
    eventFilter: { status: 'all', label: 'all', tag: 'all', query: '' },
    llm: DEFAULT_LLM_SETTINGS,
    contentFilter: DEFAULT_FILTER_SETTINGS,
    profileLink: DEFAULT_PROFILE_LINK_SETTINGS,
    toast: null,
    busy: null,
  });
  renderSettings();
});

afterEach(() => {
  document.querySelectorAll('.modal-backdrop').forEach((element) => element.remove());
  vi.unstubAllGlobals();
});

describe('card "Tự động liên kết hồ sơ" trong Cài đặt', () => {
  it('mặc định chọn Thuật toán cơ bản và đủ 3 lựa chọn', () => {
    const html = renderApp(store.get());
    expect(html).toContain('Tự động liên kết hồ sơ');
    expect(html).toContain('Thuật toán cơ bản');
    expect(html).toContain('Mô hình LLM');
    expect(html).toContain('name="profileLinkMode" value="basic" checked');
    expect(html).toContain('name="profileLinkMode" value="llm"');
    expect(html).toContain('name="profileLinkMode" value="off"');
  });

  it('chọn Mô hình LLM rồi lưu thì store và IndexedDB ghi nhận', async () => {
    const form = formElement();
    chooseMode('llm');

    await saveProfileLinkSettingsFromForm(form);

    expect(store.get().profileLink.mode).toBe('llm');
    expect((await loadProfileLinkSettings()).mode).toBe('llm');
  });

  it('chọn Tắt rồi lưu thì ghi nhận off', async () => {
    const form = formElement();
    chooseMode('off');

    await saveProfileLinkSettingsFromForm(form);

    expect(store.get().profileLink.mode).toBe('off');
    expect((await loadProfileLinkSettings()).mode).toBe('off');
  });

  it('submitSettingsForm nhận diện form liên kết hồ sơ (đường đi của sidepanel)', async () => {
    const form = formElement();
    chooseMode('llm');

    expect(submitSettingsForm(form)).toBe(true);
    // Handler lưu chạy bất đồng bộ (IndexedDB) — chờ tới khi state cập nhật.
    await vi.waitFor(() => {
      expect(store.get().profileLink.mode).toBe('llm');
    });

    expect((await loadProfileLinkSettings()).mode).toBe('llm');
  });
});
