# HƯỚNG DẪN GÁN NHÃN DỮ LIỆU ĐÁNH GIÁ BỘ LỌC LỊCH TRÌNH (EVENTAID — ĐỢT B)

**Phiên bản hiện hành:** **`v1.1`** (Cập nhật ngày 2026-11-29 theo quyết định chốt của Dương trên Mốc M1)  
**Phiên bản trước đó:** `v1.0-pilot`  
**Trạng thái:** Đã chốt quy tắc bởi Dương; sử dụng làm chuẩn cho bộ rà bổ sung M1 và chuẩn bị M2.

---

## Nhật ký Thay đổi (Changelog `v1.0-pilot` → `v1.1`)

| Hạng mục | Quy tắc `v1.0-pilot` (cũ) | Quy tắc **`v1.1`** (Dương đã duyệt) |
|---|---|---|
| **Q1 — Hạn giờ gắn hành động nhưng thiếu ngày** | Đề xuất `"Nộp qua cổng nộp bài trước 17:00."` là `NEEDS_CONTEXT` ở cấp mẩu. | **`HAS_SCHEDULE_CONTENT`** ở cấp mẩu vì đã gắn hành động nộp bài với hạn `17:00` (ghi chú `missing_date_in_deadline`). Riêng mẩu chỉ có giờ như `"Trước 17:00."` đứng độc lập giữ là **`NEEDS_CONTEXT`**. |
| **Q2 — Văn bản dính chữ / lỗi thu bảng HTML** | Chưa chốt dứt điểm ranh giới `extension_label`. | Gán nhãn trên toàn bộ `extension_text` thực nhận: nếu vẫn xác định được hoạt động và mốc lịch → giữ **`HAS_SCHEDULE_CONTENT`** dù có dính chữ; nếu chỉ còn tín hiệu lịch và quan hệ dòng/trường không còn đủ rõ → gán **`NEEDS_CONTEXT`**. Ghi lỗi thu văn bản riêng vào `ISSUE_TRACKER`. |
| **Q3 — Mất `<header>` / mất ngày khi capture** | Gán `M1-D04` `extension_text` là `NEEDS_CONTEXT` ngay khi mất ngày. | Gán `raw_label` và `extension_label` riêng dựa trên đúng nội dung từng bản. **Mất ngày hoặc mất header không tự động làm đổi nhãn** nếu bản `extension_text` vẫn xác định được hoạt động và mốc lịch (`M1-D04`). Dùng `extension_text` và `extension_label` để chấm bộ lọc; dùng cặp `raw`/`extension` để truy vết thông tin bị mất. |
| **Q4 — Giờ phục vụ & ngày ban hành vs. điều chỉnh cụ thể** | Chưa phân tách rõ ngày mở cửa trở lại. | Giờ phục vụ định kỳ và ngày chỉ dùng để ghi thời điểm ban hành là **`NO_SCHEDULE_CONTENT`** (âm). Thông báo mở cửa trở lại hoặc điều chỉnh giờ phục vụ gắn với một ngày cụ thể là **`HAS_SCHEDULE_CONTENT`** (dương). |
| **Quy tắc Đổi lịch (`M1-F07`)** | Yêu cầu gắn được với lịch gốc/thời điểm cũ, nên `M1-F07` đề xuất `NEEDS_CONTEXT`. | **Không yêu cầu biết thời điểm cũ.** Thông báo là **`HAS_SCHEDULE_CONTENT`** (dương) khi xác định được lịch đang thay đổi và nội dung cho biết đó là một cập nhật (ví dụ: *"Buổi họp nhóm NLP dời sang sáng thứ Sáu"*, hoặc rà lại `M1-F07`: *"Ban tổ chức xin phép dời lịch họp sang sáng thứ Sáu nhé mọi người."*). Mẩu thiếu đối tượng như *"Dời sang sáng thứ Sáu nhé"* đứng riêng là **`NEEDS_CONTEXT`**. |

---

## 1. Hệ thống 3 Nhãn Chuẩn (`v1.1`)

### 1.1. `HAS_SCHEDULE_CONTENT` (Dương — Có nội dung lịch trình)
Áp dụng khi văn bản đầu vào chứa ít nhất một trong các nội dung sau:
- **Sự kiện / Hoạt động có mốc thời gian:** Sự kiện, cuộc họp, buổi học, kỳ thi, lễ bảo vệ hoặc lịch lặp gắn với một **hoạt động cụ thể** và **mốc thời gian cụ thể** (ngày, giờ, khoảng thời gian hoặc mốc tương đối đủ căn cứ).
- **Hạn chót (Deadline) gắn hành động:** Công việc / nhiệm vụ / yêu cầu nộp bài có gắn mốc thời gian cụ thể — **kể cả khi chỉ nêu hạn giờ gắn với hành động** (ví dụ: *"Nộp qua cổng nộp bài trước 17:00."* → `HAS_SCHEDULE_CONTENT`, ghi thuộc tính thiếu ngày `missing_date_in_deadline`).
- **Thông báo đổi / hoãn / hủy lịch xác định được sự kiện:** Chỉ cần xác định được **lịch/sự kiện đang thay đổi** và nội dung cho biết đó là một cập nhật (ví dụ: *"Buổi họp nhóm NLP dời sang sáng thứ Sáu"*, *"Ban tổ chức xin phép dời lịch họp sang sáng thứ Sáu nhé mọi người."*). **Không** yêu cầu phải nêu thời điểm cũ trong đầu vào.
- **Thông báo mở cửa trở lại hoặc điều chỉnh giờ phục vụ gắn ngày cụ thể:** Ví dụ *"Thư viện mở cửa trở lại từ 08:00 Thứ Hai ngày 04/01/2027"*.
- **Lưu ý tính thời điểm:** Đọc muộn hơn thời gian thông báo không làm đổi nhãn. Tính còn hiệu lực và quyết định lưu thuộc tầng sau.

### 1.2. `NO_SCHEDULE_CONTENT` (Âm — Không có nội dung lịch trình)
Áp dụng cho:
- **Công việc không có hạn:** Ví dụ *"Nhớ gửi slide cho Sơn nhé."* khi đứng riêng ở cấp mẩu.
- **Giờ phục vụ định kỳ / Giờ hành chính cố định:** Khung giờ mở cửa thư viện, phòng tiếp sinh viên định kỳ hàng tuần (kể cả khi có `08:00 - 18:00`).
- **Ngày chỉ dùng để ghi thời điểm ban hành văn bản / ký văn bản / lịch sử / mô tả.**
- **Hướng dẫn trình tự, nội quy, FAQ, lời cảm ơn, xã giao.**
- **Bài tường thuật sự kiện đã kết thúc trong quá khứ** (ví dụ: *"đã diễn ra thành công tốt đẹp lúc 08:00 ngày 12/10/2026"*).

### 1.3. `NEEDS_CONTEXT` (Thiếu ngữ cảnh — Giữ hồ sơ đánh giá riêng)
Áp dụng khi có tín hiệu lịch nhưng thiếu thông tin cốt lõi để xác định lịch gì hoặc hành động gì:
- **Mảnh chỉ có giờ hoặc thời gian đứng riêng không gắn hành động:** Ví dụ *"Ngày mai."*, *"Trước 17:00."*, *"Hạn cuối vào chiều mai."*.
- **Đổi/nhắc lịch thiếu đối tượng sự kiện:** Ví dụ *"Dời sang sáng thứ Sáu nhé"* đứng riêng (không rõ cuộc họp/sự kiện nào đang dời).
- **Văn bản HTML sau capture bị mất thông tin thiết yếu:** Chỉ còn tín hiệu khung giờ/nhóm nhưng không còn rõ hoạt động và quan hệ giữa các trường.
- **Yêu cầu:** Ghi rõ phần thiếu vào `missing_context_detail`. Không ép vào ma trận nhị phân; ở cấp tài liệu, hành vi mong đợi của `NEEDS_CONTEXT` là **`FORWARD`**.

---

## 2. Quy tắc Gán nhãn theo Cấp Độ và Phiên bản Văn bản

### 2.1. Cấp Câu / Mẩu (`fragments`)
- Người gán nhãn **CHỈ** đọc đúng chuỗi `exact_input` của mẫu đó, không nhìn sang các câu khác hay `doc_id` liên quan.

### 2.2. Cấp Tài liệu (`documents`)
- Người gán nhãn được nối thông tin giữa các câu/dòng trong văn bản được cung cấp (kèm `reference_date` nếu có) và đánh dấu các mẩu bằng chứng (`evidence_fragments`).

### 2.3. Cấp Tài liệu với Cặp `raw_text` / `extension_text` (Q2 & Q3)
- Gán `raw_label` dựa trên đúng `raw_text`, và `extension_label` dựa trên đúng toàn bộ `extension_text` thực nhận.
- **Nguyên tắc trình bày khi rà mù:** Trình bày từng đầu vào riêng lẻ cho hai người rà độc lập để người rà không dùng thông tin của `raw_text` suy diễn bổ sung cho `extension_text`.
- **Nguyên tắc quyết định trên `extension_text`:**
  1. Nếu `extension_text` vẫn xác định được hoạt động và mốc lịch → giữ **`HAS_SCHEDULE_CONTENT`** (dù bị dính chữ ô bảng hoặc mất `<header>` ngày; ghi nhận lỗi capture và thiếu ngày ở thuộc tính).
  2. Nếu việc mất cấu trúc/cắt thẻ khiến `extension_text` chỉ còn tín hiệu thời gian rời rạc và quan hệ giữa các dòng/trường không còn đủ rõ để xác định hoạt động → gán **`NEEDS_CONTEXT`**.
- **Đánh giá bộ lọc & Truy vết:** Dùng `extension_text` và `extension_label` để chấm logic lọc ở M4/M5; dùng cặp `raw`/`extension` để truy vết thông tin bị mất và ghi lỗi ở `ISSUE_TRACKER`.
