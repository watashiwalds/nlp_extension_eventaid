# ISSUE_TRACKER — LỖI THU VĂN BẢN EXTENSION (CAPTURE ISSUES)

**Phạm vi Đợt B:** Trong Đợt B chỉ **ghi nhận và đo ảnh hưởng**; không sửa mã nguồn sản phẩm (`extension/src/`).  
**Trạng thái chung:** **`OPEN`** — Kế hoạch xử lý ở **giai đoạn tích hợp và sản phẩm** sau khi kết thúc đánh giá Đợt B.

---

## ISSUE-CAP-01 — Dính nội dung các ô bảng HTML (`M1-D03`)

- **Mã lỗi:** `ISSUE-CAP-01`
- **Mẫu liên quan:** `M1-D03` (và ghi nhận tương tự ở `M1S-D01`)
- **Trạng thái:** **`OPEN`** (Xử lý ở giai đoạn tích hợp & sản phẩm)
- **Đường dẫn vật chứng:**
  - HTML nguồn: `tools/dot_b/fixtures/m1_d03_exam_table.html` (SHA-256: `bef72c66ae911a654e79f6eeea80992c36bb74cd7bee3ae1914d05f4cd27e556`)
  - Script tái hiện: `tools/dot_b/capture_html_cases.mjs`
  - Kết quả capture JSON: `tools/dot_b/data/m1_html_captures.json` (mục `M1-D03`)

### HTML nguồn (`tools/dot_b/fixtures/m1_d03_exam_table.html`):
```html
<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Lịch thi kết thúc học phần Kỳ 2026.1</title></head>
<body>
<main>
  <h2>Lịch thi kết thúc học phần Kỳ 2026.1</h2>
  <p>Sinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.</p>
  <table>
    <tr><th>Học phần</th><th>Ngày thi</th><th>Giờ thi</th><th>Phòng</th></tr>
    <tr><td>Xử lý ngôn ngữ tự nhiên</td><td>18/12/2026</td><td>07:30</td><td>D3-201</td></tr>
    <tr><td>Học máy nâng cao</td><td>21/12/2026</td><td>13:30</td><td>C1-305</td></tr>
  </table>
</main>
</body>
</html>
```

### `raw_text` (hiển thị bảng đầy đủ ranh giới cột):
```text
Lịch thi kết thúc học phần Kỳ 2026.1
Sinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.
Học phần | Ngày thi | Giờ thi | Phòng
Xử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201
Học máy nâng cao | 21/12/2026 | 13:30 | C1-305
```

### `extension_text` (đầu ra thực tế của Extension `snapshotPage` + `Readability` + `normalizeWhitespace`):
```text
Lịch thi kết thúc học phần Kỳ 2026.1
 Sinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.
 
 Học phầnNgày thiGiờ thiPhòng
 Xử lý ngôn ngữ tự nhiên18/12/202607:30D3-201
 Học máy nâng cao21/12/202613:30C1-305
```

### Bước tái hiện:
1. Nạp HTML `tools/dot_b/fixtures/m1_d03_exam_table.html`.
2. Chạy bước lọc landmark + Readability + chuẩn hóa khoảng trắng của Extension thông qua lệnh:
   `node tools/dot_b/capture_html_cases.mjs`
3. Quan sát trường `extensionText` của khóa `M1-D03` trong `tools/dot_b/data/m1_html_captures.json`.

### Thông tin bị ảnh hưởng:
- Toàn bộ ranh giới phân tách giữa các thẻ `<th>`/`<td>` trong cùng một hàng `<tr>` bị loại bỏ, ghép dính tên môn học, ngày thi, giờ thi và phòng thi thành một chuỗi liên tiếp không có dấu cách (`Học phầnNgày thiGiờ thiPhòng`, `Xử lý ngôn ngữ tự nhiên18/12/202607:30D3-201`, `Học máy nâng cao21/12/202613:30C1-305`).
- Làm biến dạng ranh giới token khi tách từ tiếng Việt (`pyvi`) và ảnh hưởng độ tin cậy chấm câu của bộ lọc cũng như trích xuất LLM phía sau.

### Nhãn hai bản & trạng thái phân xử:
- Đề xuất `v1.1` (theo Q2 của Dương): `raw_label = HAS_SCHEDULE_CONTENT`, `extension_label = HAS_SCHEDULE_CONTENT` *(vẫn xác định được hoạt động thi học phần + mốc ngày/giờ dù dính chữ; ghi lỗi dính ô bảng riêng)*.
- Phân xử hai người rà thật: **CHƯA PHÂN XỬ (`PENDING`)** *(15 mẫu gốc đã lộ đề xuất AI nên dùng làm bộ minh họa; giữ trạng thái chưa chốt gold người thật).*

---

## ISSUE-CAP-02 — Mất thẻ `<header>` chứa ngày và tiêu đề sự kiện (`M1-D04`)

- **Mã lỗi:** `ISSUE-CAP-02`
- **Mẫu liên quan:** `M1-D04` (và ghi nhận biến thể mất thông tin thiết yếu ở `M1S-D02`)
- **Trạng thái:** **`OPEN`** (Xử lý ở giai đoạn tích hợp & sản phẩm)
- **Đường dẫn vật chứng:**
  - HTML nguồn: `tools/dot_b/fixtures/m1_d04_header_list.html` (SHA-256: `5b9bc3b9199e4079ec4eb7048670fa83072f104c8c69c27a2eb785e6eae3725b`)
  - Script tái hiện: `tools/dot_b/capture_html_cases.mjs`
  - Kết quả capture JSON: `tools/dot_b/data/m1_html_captures.json` (mục `M1-D04`)

### HTML nguồn (`tools/dot_b/fixtures/m1_d04_header_list.html`):
```html
<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8"><title>Lịch bảo vệ đồ án tốt nghiệp</title></head>
<body>
<header><h1>LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026</h1></header>
<main>
<p>Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:</p>
<ul>
<li>08:00 – Nhóm 01: Hệ thống gợi ý học tập</li>
<li>09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính</li>
</ul>
</main>
</body>
</html>
```

### `raw_text` (toàn trang người dùng đọc):
```text
LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026
Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:
- 08:00 – Nhóm 01: Hệ thống gợi ý học tập
- 09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính
```

### `extension_text` (đầu ra thực tế của Extension `snapshotPage` + `Readability` + `normalizeWhitespace`):
```text
Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:

08:00 – Nhóm 01: Hệ thống gợi ý học tập
09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính
```

### Bước tái hiện:
1. Nạp HTML `tools/dot_b/fixtures/m1_d04_header_list.html`.
2. Hàm `snapshotPage()` ưu tiên chọn vùng `<main>` và loại bỏ thẻ `<header>` thông qua `NOISE_SELECTOR`, khiến tiêu đề `<h1>LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026</h1>` bị loại bỏ hoàn toàn trước khi chuyển cho `Readability`.
3. Chạy lại bằng lệnh `node tools/dot_b/capture_html_cases.mjs` và kiểm tra mục `M1-D04` trong `tools/dot_b/data/m1_html_captures.json`.

### Thông tin bị ảnh hưởng:
- Mất hoàn toàn tiêu đề sự kiện (`LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP`) và mốc ngày (`10/12/2026`).
- Bản `extension_text` chỉ giữ lại được hành động trình bày/chạy thử demo tại phòng `B1-204` cùng giờ `08:00` và `09:30` của hai nhóm (và mất ký hiệu bullet `<ul>/<li>`).

### Nhãn hai bản & trạng thái phân xử:
- Lịch sử đề xuất: `v1.0-pilot` từng đề xuất lệch (`raw = HAS_SCHEDULE_CONTENT`, `extension = NEEDS_CONTEXT`); theo Guideline `v1.1` (Q1 + Q3 của Dương: mất ngày/header không tự động đổi nhãn nếu vẫn xác định được hoạt động trình bày/demo tại B1-204 lúc `08:00`/`09:30`), đề xuất `v1.1` là `raw_label = HAS_SCHEDULE_CONTENT`, `extension_label = HAS_SCHEDULE_CONTENT` *(kèm ghi chú thuộc tính thiếu ngày và mất thẻ `<header>`)*.
- Phân xử hai người rà thật: **CHƯA PHÂN XỬ (`PENDING`)** *(chờ QA/Dương rà độc lập cặp bổ sung `M1S-D01` và `M1S-D02` không nhìn chéo `raw`)*.
