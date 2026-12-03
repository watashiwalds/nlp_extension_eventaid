import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json';

export default defineManifest({
  manifest_version: 3,
  name: 'EventAid – Trích xuất lịch trình',
  description:
    'Đọc thông báo, trích sự kiện lịch trình bằng AI cục bộ hoặc dịch vụ bạn chọn. Dữ liệu sự kiện lưu an toàn trên máy.',
  version: pkg.version,
  minimum_chrome_version: '120',
  permissions: [
    'activeTab',
    'scripting',
    'storage',
    'alarms',
    'offscreen',
    'notifications',
    'sidePanel',
    'contextMenus',
  ],
  host_permissions: [
    'http://127.0.0.1:8080/*',
    /* Dịch vụ sàng lọc cục bộ: PhoBERT (8081 mặc định, 8000 alias) và TF-IDF + Naive Bayes (8082). */
    'http://127.0.0.1:8081/*',
    'http://localhost:8081/*',
    'http://127.0.0.1:8000/*',
    'http://localhost:8000/*',
    'http://127.0.0.1:8082/*',
    'http://localhost:8082/*',
  ],
  /*
   * Quyền host cho endpoint ngoài chỉ được xin lúc chạy, trong thao tác của người dùng.
   * Mẫu HTTPS rộng cho mọi endpoint HTTPS; hai mẫu HTTP còn lại chỉ dành cho
   * localhost/::1 ở cổng 8080 (cùng phạm vi S7).
   */
  optional_host_permissions: ['https://*/*', 'http://localhost:8080/*', 'http://[::1]:8080/*'],
  action: {
    default_title: 'EventAid – Tìm lịch trình',
    default_icon: {
      16: 'icons/icon16.png',
      48: 'icons/icon48.png',
      128: 'icons/icon128.png',
    },
  },
  icons: {
    16: 'icons/icon16.png',
    48: 'icons/icon48.png',
    128: 'icons/icon128.png',
  },
  background: {
    service_worker: 'src/platform/background/index.ts',
    type: 'module',
  },
  side_panel: {
    default_path: 'src/ui/sidepanel.html',
  },
  content_security_policy: {
    extension_pages:
      "script-src 'self'; object-src 'self'; connect-src http://127.0.0.1:8080 http://localhost:8080 http://[::1]:8080 http://127.0.0.1:8081 http://localhost:8081 http://127.0.0.1:8000 http://localhost:8000 http://127.0.0.1:8082 http://localhost:8082 https://*",
  },
});
