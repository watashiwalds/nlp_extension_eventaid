# Testset: Gán hồ sơ tự động (profile tagging)

**Goal:** Đo chất lượng hàm gán `relatedProfiles` sau khi trích xuất —
`matchProfileIds()` / `attachProfiles()` trong
`extension/src/core/extraction/profile-match.ts`. Input là một sự kiện đã trích
(title, summary, quote, documentTitle) + danh sách hồ sơ; expected là **mảng id
hồ sơ** mà hàm phải trả về.

**Out of scope:** toàn bộ pipeline trích xuất (chunking, prompt, normalize),
khớp hồ sơ qua giao diện duyệt (KS-08), và model thật — chỉ chạy hàm thuần,
tất định, không cần mạng.

**Định dạng input trong CSV:** mỗi dòng là một case, các cột tách riêng để dễ
duyệt: `title`, `summary` (các dòng nối bằng " | "), `quote`, `document_title`
là dữ liệu sự kiện gốc; `profiles` liệt kê hồ sơ trong phạm vi case theo dạng
`id = name`, các hồ sơ cách nhau bằng " | ", kèm tuỳ chọn `[biệt danh: …]`,
`[email: …]`, `[từ khoá: …]`. `expected` là mảng JSON các id hồ sơ theo đúng
thứ tự bắt buộc. Sau cổng duyệt, định dạng máy sẽ dựng lại input cho hàm khớp
một cách tất định từ các cột này: `quote`/`document_title` rỗng thì bỏ qua;
hồ sơ được parse theo cú pháp trên và điền nốt mặc định `role: ""`,
`org: ""`, `notes: ""`, `createdAt`/`updatedAt` = mốc cố định (NOW_ISO) để đủ
kiểu `Profile` trong `src/shared/contracts.ts`.

**Coverage (ma trận):**

| Ô bắt buộc | Case |
|---|---|
| Happy path (mỗi loại tín hiệu) | PT01 tên đầy đủ, PT02 biệt danh, PT03 email, PT06 từ khoá duy nhất |
| Boundary | PT05 xếp hạng theo trọng số nguồn (quote > title), PT10 tín hiệu mạnh át tín hiệu yếu |
| Negative / no-answer | PT07 từ khoá dùng chung → rỗng, PT08 → rỗng |
| Adversarial / mơ hồ | PT08 tên 2 ký tự "An" sát "ăn"/"án" sau bỏ dấu |
| Multi-item | PT04 hai hồ sơ trong một quote + thứ tự ngang điểm theo tên (vi) |
| Regression | *(trống)* — không có bug cụ thể đang sửa; bộ này đo hành vi tổng thể, không tái hiện lỗi |

**Scoring:** `exact` — parse JSON của `expected`, so khớp từng phần tử với
mảng trả về của `matchProfileIds()` (thứ tự là một phần của hành vi vì hàm
xếp theo điểm rồi theo tên `vi`). Đúng toàn bộ mới tính pass một case. Chỉ số
tổng hợp: accuracy = số case pass / 10; ngưỡng nghiệm thu quyết định sau khi
duyệt, trước khi đo.

**Freeze:** chưa khoá. Sau khi duyệt xong sẽ ghi `freeze.json` (băm các cột
dữ liệu `title`, `summary`, `quote`, `document_title`, `profiles`, `expected`,
`scoring`, `source`, `source_locator`); mọi sửa đổi sau khoá phải mở duyệt lại.

**Status:** frozen v1 (2026-11-25, watashiWalds) — 10/10 case `approved`,
không có fix/reject. Người duyệt ghi `accept` trên toàn bộ dòng; chuẩn hoá
thành `approved` khi đóng dấu (ghi chú trong `freeze.json`). Định dạng máy đã
sinh bằng `convert.py`: `tests/fixtures/profile-tagging/cases.ts` + test eval
`tests/eval/profile-match.eval.test.ts` + meta-test khoá
`tests/eval/profile-tagging-freeze.test.ts`.

**Định dạng máy (sau cổng duyệt):** fixture TS kiểu repo tại
`extension/tests/fixtures/profile-tagging/` + test eval data-driven
`extension/tests/eval/profile-match.eval.test.ts` chạy bằng `npm test`, sinh
một chiều từ CSV đã duyệt; row `reject` bị loại khỏi định dạng máy nhưng giữ
lại trong CSV để audit.
