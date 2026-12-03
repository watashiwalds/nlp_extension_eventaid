import { store } from '../store';
import type { ConfirmModalState } from '../store';

type ConfirmHandler = (payload: Record<string, string>) => void | Promise<void>;

const handlers = new Map<string, ConfirmHandler>();

/** Đăng ký hành động chạy khi người dùng bấm nút trong hộp thoại xác nhận. */
export function registerConfirmHandler(name: string, handler: ConfirmHandler): void {
  handlers.set(name, handler);
}

export function openConfirm(modal: ConfirmModalState): void {
  store.set({ confirmModal: modal });
}

export function closeConfirm(): void {
  store.set({ confirmModal: null });
}

async function run(name: string | undefined, payload: Record<string, string>): Promise<void> {
  closeConfirm();
  if (!name) return;
  await handlers.get(name)?.(payload);
}

export function acceptConfirm(): Promise<void> {
  const modal = store.get().confirmModal;
  if (!modal) return Promise.resolve();
  return run(modal.onConfirmAction, modal.payload ?? {});
}

export function secondaryConfirm(): Promise<void> {
  const modal = store.get().confirmModal;
  if (!modal) return Promise.resolve();
  return run(modal.onSecondaryAction, modal.payload ?? {});
}
