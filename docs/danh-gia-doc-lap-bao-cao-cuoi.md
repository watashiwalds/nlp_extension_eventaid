# Đánh giá độc lập: Báo cáo cuối BTL NLP (`Bao_Cao_BTL_NLP_Cuoi`) ↔ Codebase hiện tại

> **Ngày đánh giá:** 16/12/2026 · **Đối tượng:** `Bao_Cao_BTL_NLP_Cuoi.docx/.pdf` (38 trang, commit `554b9f8`) + codebase tại `554b9f8` (kèm commit code `09b0c15`).
> **Phạm vi theo yêu cầu:** POV người đọc báo cáo + kiểm chứng trên codebase; **không kiểm chứng UI**; kiểm tra tận **tầng phương thức cung cấp dữ liệu cho UI** (pure core / contracts / platform / dữ liệu đo). Kế thừa kết quả kiểm chứng backend của phiên trước (`docs/danh-gia-doc-lap-bao-cao-lan2.md` §7).

---

## 1. Verdict tổng thể

**Báo cáo cuối đã xử lý có hệ thống gần như toàn bộ phát hiện của phiên đánh giá trước.** Điểm mạnh mới: kiểm chứng thống kê (Wilson CI / Bootstrap / McNemar — **toàn bộ số liệu tính lại đúng**), mục Phân tích lỗi định tính truy vết được tới từng sample_id, công bố cấu hình thí nghiệm §5.4, chú thích mẫu số lượt 2, và **mặc định cổng lọc `screen` khớp code**. Vấn đề cần xử lý duy nhất ở mức Required: **4 test UI đang đỏ trong chính codebase được công bố** (`npm test`: 4 failed / 554 passed), do thay đổi trạng thái khởi tạo form thủ công và markup chip nhãn chưa cập nhật test.

| Khía cạnh | Lan2 | Cuoi |
|---|---|---|
| Nhất quán nội bộ số liệu | Tốt | **Rất tốt** (thêm kiểm định thống kê đúng) |
| Provenance §5.4 (lúc này là Bảng 5.8) | ❌ Thiếu | ✅ Công bố cấu hình; thừa nhận thiếu định danh model |
| Mâu thuẫn §4.2 vs §5.4 | ⚠️ Có | ✅ Đã giải thích (lịch sử đổi mặc định) |
| Mẫu số lượt 2 (22→20, 25→23) | ⚠️ Mờ | ✅ Có chú thích E12 rescan |
| Phân tích lỗi định tính | ❌ Không có | ✅ Mục 5.5, truy vết được |
| Hướng dẫn vận hành cho người đọc | ❌ Thiếu | ❌ **Vẫn thiếu** trong PDF |
| Chất lượng gate của codebase | Xanh | ❌ **4 test đỏ** |

---

## 2. Đối chiếu "phát hiện cũ → bản Cuoi"

| Phát hiện Lan2 | Xử lý trong bản Cuoi |
|---|---|
| [Nghiêm trọng] §5.4–5.5 chọn lọc bằng chứng, bỏ qua F3 0/13 | ✅ **Giải tỏa ở mức người đọc**: §4.2 kể rõ lịch sử "từng để Chỉ báo cáo → chuyển screen sau kiểm chứng Recall 100%", §5.4 ánh xạ 3 kịch bản ↔ 3 chế độ sản phẩm. Kết quả F3 0/13 đo bằng **weight cũ** không còn đối trọng khi weight mới thay đổi hành vi sàng lọc — nhưng báo cáo vẫn nên có 1 dòng provenance weight (xem R2) |
| [Nặng] Bảng 5.7 (nay 5.8) thiếu provenance | ✅ §5.4 công bố: prompt rút gọn 3 trường, `max_tokens=512`, `enable_thinking=false`, cổng 8080; **thừa nhận thẳng** "raw_results.json… không lưu trường định danh model riêng"; giải thích 3 nguyên nhân độ trễ (khớp kết quả đo KV-cache của phiên trước). Còn nit: nên ghi tên model đã dùng |
| [Nặng] Thiếu hướng dẫn vận hành trong PDF | ❌ **Vẫn thiếu** — không có phụ lục cài đặt/cổng dịch vụ; người chỉ có PDF vẫn phải tự tìm README |
| [Vừa] Gói PhoBERT lệch checkpoint | ☑️ Chủ dự án đã ghi nhận (weight mới chưa cấp) — giữ nguyên trạng thái, không tính lỗi mới |
| [Vừa] Mâu thuẫn confusion matrix CSV | Chưa đụng tới trong repo (Nit kế thừa) |
| [Nhẹ] 4B/2B thiếu nhãn quant ở bảng giữ kín | ❌ Vẫn còn (Bảng 5.6 chỉ ghi "Qwen3.5-4B/2B", evidence dùng Q4_K_S/Q4_K_L) |
| [Nhẹ] "ngày/giờ 100%/100%" đơn giản hoá | ❌ Vẫn còn ở Bảng 5.7 (evidence: giờ **start** 17/17, end 0/1) |
| [Nhẹ] §4.3 "thông báo nhắc việc" mơ hồ | ❌ Vẫn còn (dòng 664 của text PDF) |
| [Nhẹ] Mẫu số lượt 2 mờ | ✅ **Đã xử lý** — chú thích dưới Bảng 5.3 (22−2=20) và 5.4 (25−2=23) giải thích E12 rescan |
| [Nhẹ] "20+20+1" mập mờ | ⚠️ Câu văn vẫn dễ đọc nhầm 41 mẫu (thực tế 20 POS = 19 dataset + 1 bàn giao) |

---

## 3. Kiểm chứng mới trên codebase & dữ liệu (tầng cung cấp dữ liệu cho UI)

### 3.1. ✅ Khớp chính xác

| Tuyên bố báo cáo | Bằng chứng codebase | Kết quả |
|---|---|---|
| Mặc định cổng lọc = **screen** (§1.2, §4.2, §6.1) | `contracts.ts:201` `DEFAULT_FILTER_MODE: FilterMode = 'screen'` | ✅ |
| Cửa sổ prefilter: không chồng lấn, ngân sách 20.000 ký tự, cắt theo đoạn/dòng/câu (§4.2) | `prefilter.ts` `filterCharBudget` = `chunkChars × maxChunks`, `buildFilterWindows` + `findWindowEnd` | ✅ |
| Chia đoạn: chunkChars 5.000, maxChunks 4, overlap 200 (§4.3) | `contracts.ts:284-285`, `chunk.ts:4` `DEFAULT_OVERLAP_CHARS = 200` | ✅ |
| Schema 10 trường trung gian, title ≤120, quote ≤300, summary ≤5 (§4.3) | `schema.ts:12-22,44-53` (10 thuộc tính đúng thứ tự) | ✅ |
| Bảng 4.1 — 8 dòng ánh xạ giờ mơ hồ + cờ `gio_suy_doan` | `vague-time.ts:15-22` khớp **từng dòng, từng mốc giờ** | ✅ |
| Sweep ngưỡng: 0,10 → 2 FP (Acc 97,50%); 0,20–0,90 → 100% | `results_phobert/validation_threshold_search.csv` (0.1: Acc 0,975/P 0,9524; 0.2–0.9: 1.0) | ✅ |
| 480 mẫu `second_annotator = human_verified`; chưa lưu nhãn thô người 2 (không tính được Kappa) | `schedule_filter_dataset.csv`: 480/480 `human_verified` | ✅ |
| Bảng 5.2 — 5 mẫu ví dụ nguyên văn (REAL_082, POS_HANDOVER_REAL, POS_18_06, REAL_194, REAL_183) | Khớp nguyên văn + nhãn trong CSV | ✅ |
| §5.4: mean 93,8 ký tự (49–177); NEG mean 1.570 ms / POS mean 5.912 ms | `raw_results.json`: 93,8 (49/177) ✓; NEG 1.570 ✓ (median 1.545 vs 1.562 — lệch pooling, không đáng kể); POS 5.912 ✓ | ✅ |
| §5.5: REAL_297 + REAL_098 bị bỏ sót ở cả Kịch bản 1 & 2 | `raw_results.json`: `event_count=0` cho đúng 2 mẫu này ở s1+s2 | ✅ |
| §5.5: Kịch bản 3 — POS_HANDOVER_REAL qua cổng (`gate_pass=true`) nhưng LLM trả rỗng | `raw_results.json` s3: đúng vậy | ✅ |
| §5.5: FP duy nhất PhoBERT = REAL_183, prob 0,6000 | `test_holdout_detailed_predictions.csv`: `prob_schedule=0.59995`, pred=1, label=0 | ✅ |
| Bảng 5.5: cờ hậu kiểm 6/24 (raw) vs 7/24 (post); tổng cờ nhất quán | `postcheck-iq4_xs-2026-11-22.json`: tổng hợp 2 nhánh 13/48 = (6+7)/(24+24); mọi count flag khớp phương trình "post = raw + 1 gio_chua_ro + 1 nam_chua_ro" | ✅ |
| Wilson CI [93,25%; 99,78%] (Acc 98,75%, n=80); SVM [87,84%; 98,04%] | **Tính lại độc lập**: [93,254%; 99,780%] và [87,840%; 98,041%] | ✅ chính xác đến 2 chữ số |
| McNemar: 76 cùng đúng / 1 cùng sai / 3 vs 0; p = 0,25 | Nhất quán với Acc 98,75%/95%; p nhị thức chính xác 2 phía = 2×(1/8) = 0,25 | ✅ |
| §5.4: chế độ report ước tính ~3.838 ms/mẫu | 3.741 + 96,92 (Bảng 5.1) = 3.838 ✓ | ✅ |
| §5.6: lọc 19/20 (PhoBERT) vs 7/20 (TF-IDF+NB) | Bảng 5.8: 21/40 và 33/40 lượt gọi → 19 và 7 mẫu âm được bỏ qua | ✅ nội bộ nhất quán |

### 3.2. ❌ Phát hiện mới: 4 test UI đang đỏ (Required)

`npm test` tại `554b9f8`: **3 file / 4 test FAIL** (554 pass, 79 skip):

1. `tests/ui/smoke.test.ts` — *"luồng tạo sự kiện > lưu sự kiện + nguồn trích"*: **kỳ vọng `nhap`, nhận `dang_theo_doi`**. Nguyên nhân: `forms.ts` (commit `09b0c15`) hard-code `status: 'dang_theo_doi'` cho **form tạo sự kiện thủ công** — sự kiện tạo tay không còn là bản nháp.
2. `tests/ui/smoke.test.ts` — *"chip nhãn và bộ lọc nhãn tuỳ chỉnh"*: markup mới không còn class `chip--label` (test stale sau khi tinh chỉnh CSS/markup).
3. `tests/ui/review.test.ts` — badge "Chưa lưu" + nút Lưu trên nháp llm.
4. `tests/ui/settings.test.ts` — thu hồi consent / xoá mốc origin.

Hệ quả: **CI của repo (`.github/workflows/ci.yml`) sẽ đỏ** ngay tại commit công bố "Hoàn thiện sản phẩm". Đây là điều kiện nghiệm thu mà chính repo đặt ra (chạy `npm test` trước khi kết thúc thay đổi).

Lưu ý phân tích hành vi (không phải lỗi báo cáo): luồng **LLM** vẫn đúng §4.3 — pipeline lưu nháp `nhap` (`normalize.ts:549`), nút **"Lưu tất cả (N)"** chính là "phê duyệt hàng loạt" `nhap → dang_theo_doi` (`events.ts:413`). Chỉ **luồng tạo thủ công** đổi trạng thái khởi tạo; báo cáo không mô tả trạng thái này nên không mâu thuẫn trực tiếp — nhưng cần quyết dứt khoát (sửa test theo hành vi mới, hoặc hoàn nguyên) và cân nhắc ghi 1 dòng vào §4.3.

---

## 4. POV người chỉ đọc PDF

**Điểm cộng:** câu chuyện §4.2 giờ tự explaining (lịch sử đổi mặc định); §5.4 có cấu hình + giải thích độ trễ 3 nguyên nhân; §5.5 biến các con số thành ca lỗi có tên riêng; §6.2 tự nhận seed đơn / thiếu Kappa / ±0 ngày mới đo trên dev — trung thực và đúng trạng thái repo; trích dẫn [23]–[25] lấp chỗ trống PyVi/Qwen/Bonsai; các công thức Chương 3 đúng.

**Còn lại cho người đọc ngoài:**
1. Không biết cần dịch vụ nào ở cổng nào để sản phẩm chạy (vẫn phải sang README) — khuyến nghị phụ lục ½ trang hoặc 1 câu trỏ rõ "README mục Chạy thử".
2. §4.2 "kiểm chứng đạt Recall 100%" nên trỏ tường minh tới Bảng 5.1 (recall phân loại 100%) để tránh đọc nhầm là recall đầu-cuối.
3. "20 POS + 20 NEG … kết hợp 1 mẫu hội thoại" — nên viết "20 POS (19 từ bộ dữ liệu + 1 mẫu hội thoại bàn giao)".
4. Bảng 5.6 nên ghi quant cho 2B/4B (Q4_K_L/Q4_K_S) như evidence đã ghi.
5. Bootstrap CI chưa nêu số lần resample đủ chi tiết cho phép tái lập (2.000 lần đã nêu ở 5.2 — tốt; giữ nguyên).

---

## 5. Khuyến nghị (ưu tiên)

1. **[Required]** Sửa 4 test UI đỏ trước khi nộp: (a) quyết định trạng thái khởi tạo form thủ công — giữ `dang_theo_doi` thì cập nhật test + cân nhắc 1 dòng trong §4.3; (b) cập nhật kỳ vọng markup `chip--label`; (c) rà lại 2 test review/settings (nhiều khả năng cùng gốc thay đổi store/actions). Sau đó `npm test` phải xanh lại để CI khớp tuyên bố "Hoàn thiện sản phẩm".
2. **[Recommended]** 1 dòng provenance weight PhoBERT ở §5.2 (hash/checkpoint id của weight dùng khi lập báo cáo) — vì weight hiện trong repo đã được xác nhận là không phải bản lập báo cáo; người tái lập sẽ không đạt Bảng 5.1/5.8 với weight repo.
3. **[Optional]** Phụ lục vận hành ngắn trong PDF; nhãn quant Bảng 5.6; nhãn "giờ start" Bảng 5.7; sửa câu "thông báo nhắc việc" §4.3; push 7 commit còn lại lên GitHub để kho khớp 100%.

---

## 6. Phạm vi & hạn chế

- Không kiểm chứng UI trực tiếp (theo yêu cầu); các mục UI được đối chiếu qua **tầng dữ liệu** (contracts, pure core, store/actions, dữ liệu đo) và qua test jsdom hiện có.
- Không tái chạy GPU eval trong phiên này: weight PhoBERT trong repo không đổi (Oct 24) nên kết quả kiểm chứng backend của phiên trước vẫn nguyên giá trị (F3 0/13 tái lập; Bảng 5.8 không tái lập được bằng weight repo — đã được chủ dự án giải thích).
- Các số liệu thống kê (Wilson/McNemar) được **tính lại độc lập bằng tay**; Bootstrap CI được đánh giá tính hợp lệ (không tái lập đúng giá trị do thiếu seed).

---

*File này là sản phẩm đánh giá độc lập, không sửa báo cáo gốc. Bổ sung cho `docs/danh-gia-doc-lap-bao-cao-lan2.md` (phiên Lan2).*
