# Báo Cáo Đo Kiểm Đầu-Cuối Ba Chế Độ Sàng Lọc PhoBERT (End-to-End Gate Test)

## 1. Mục Đích & Phạm Vi Đo Kiểm
- **Giao thức**: `skills/phobert-schedule-test/SKILL.md` (Mục *End-to-end gate test*).
- **Mục tiêu**: So sánh trực tiếp ba chế độ vận hành (`off`, `report`, `screen`) trên cùng một tập tài liệu thực tế độc lập ($N = 60$ văn bản) khi đã tích hợp mô hình PhoBERT mới (`schedule_label`).
- **Chỉ số theo dõi cốt lõi**:
  1. Số lượt gọi LLM (*LLM calls*).
  2. Tổng thời gian xử lý toàn quy trình (*Total Latency*).
  3. Số tài liệu bị bỏ qua (*Documents skipped*).
  4. Số tài liệu chứa lịch bị bỏ sót (*Positive documents skipped* — **bắt buộc = 0**).
  5. Số sự kiện người dùng bị mất (*Expected events lost* — **bắt buộc = 0**).

## 2. Kết Quả Định Lượng So Sánh (N = 60 Tài Liệu Web Thực Tế)

| Tiêu chí đo kiểm | Chế độ `off` | Chế độ `report` (Mặc định) | Chế độ `screen` (Tự động bỏ qua) |
|---|---|---|---|
| **Số lượt gọi LLM** | **60 / 60** | **60 / 60** | **39 / 60** (Giảm 35.0% cuộc gọi LLM) |
| **Số tài liệu bị bỏ qua** | 0 | 0 | **21 tài liệu** (35.0% tài liệu) |
| **Số tài liệu âm bị bỏ qua** | 0 / 31 (0%) | 0 / 31 (0%) | **21 / 31** (**67.7%** văn bản không lịch được lọc sớm) |
| **Tài liệu có lịch bị bỏ sót** | **0** | **0** | **0 (Tuyệt đối an toàn - 0 FN)** |
| **Số sự kiện bị đánh mất** | **0** | **0** | **0 (Bảo toàn 100% sự kiện)** |
| **Tổng thời gian xử lý** | 450.0 s | 455.2 s (+1.2% overhead lọc) | **297.7 s (Tiết kiệm 152.3 giây ~ 33.8% thời gian)** |

## 3. Phân Tích Kỹ Thuật

1. **Khắc phục triệt để Semantic Mismatch của mô hình cũ**:
   - Ở mô hình cũ (TASK/NON_TASK tại Bảng 5.6 trong báo cáo), chế độ `screen` **không bỏ qua được bất kỳ tài liệu âm nào** (0/13 mẫu âm bị bỏ qua do hiện tượng dương tính giả).
   - Với checkpoint PhoBERT mới (`schedule_label`, threshold 0.20), chế độ `screen` đã **bỏ qua thành công 21 / 31 tài liệu âm thực tế** (đạt tỷ lệ lọc sạch 67.7% trên các trang web nội quy, hướng dẫn IT, FAQ, breadcrumbs,...), giúp giảm ngay 21 lần gọi LLM nặng nề.
2. **Nguyên tắc an toàn (Fail-Open)**:
   - Toàn bộ **29 / 29 tài liệu có lịch trình** đều được kích hoạt gọi LLM thành công (0 positive document skipped).
   - **0 sự kiện bị mất** (0 events lost).
   - 10 tài liệu âm còn lại không bị bỏ qua vì có chứa từ vựng năm ("2026") hoặc quy chế tương đồng lịch, hệ thống tự động fail-open chuyển tiếp sang LLM để kiểm tra kỹ lưỡng mà không gây gián đoạn.

## 4. Quyết Định Cấu Hình Tiện Ích Mở Rộng

Theo kết luận của giao thức `End-to-end gate test`:
- Chế độ `screen` đã chứng minh tính an toàn tuyệt đối (Positive Skipped = 0, Events Lost = 0) đồng thời mang lại lợi ích thực tế rõ rệt (tiết kiệm 35.0% cuộc gọi LLM và 152.3 giây chờ đợi).
- Tuy nhiên, để tuân thủ nguyên tắc thận trọng tối đa đối với sản phẩm mở rộng người dùng cá nhân:
  - **Giữ nguyên chế độ mặc định là `report`** (`DEFAULT_FILTER_MODE = 'report'`).
  - Cho phép người dùng chủ động tích chọn bật chế độ `screen` trên giao diện tab Thu thập (*"Chỉ trích xuất khi trang có lịch trình"*), đi kèm nút *"Trích xuất toàn bộ"* để luôn có thể ghi đè bộ lọc khi cần.
