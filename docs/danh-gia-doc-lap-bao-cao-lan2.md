# Đánh giá độc lập: Báo cáo BTL NLP (Lần 2) ↔ Repo hiện tại

> **Ngày đánh giá:** 16/12/2026
> **Đối tượng:** `bao-cao/Bao_Cao_BTL_NLP_Lan2.pdf` (34 trang, xuất từ `Bao_Cao_BTL_NLP_Lan2.docx`) đối chiếu với repo tại commit `e4feaad` (main, 5 commit vượt trước `origin/main`).
> **Góc độ yêu cầu:** người dùng cuối chỉ tiếp cận **bản PDF** và **extension dạng sản phẩm**.
> **Phạm vi thực tế:** theo chỉ thị của nhóm, đánh giá **dựa trên báo cáo và tài liệu/bằng chứng trong repo**; **không** kiểm thử giao diện trực tiếp (phần này đã dừng giữa chừng theo yêu cầu).
> **Người viết:** đánh giá độc lập bởi agent, không tham gia viết báo cáo.

---

## 1. Tóm tắt kết luận

**Verdict tổng thể: Báo cáo đạt chất lượng tốt cho một bài tập lớn môn NLP, số liệu phần LLM (Bảng 5.2–5.6) truy vết được gần như tuyệt đối về kho bằng chứng `docs/evidence/`; điểm yếu lớn nhất nằm ở phần trình bày kết quả sàng lọc đầu-cuối (§5.4–5.5): chọn tập mẫu thuận lợi, không đề cập kết quả ngược chiều đã có sẵn trong repo (F3), và bảng số liệu tương ứng nằm ngoài kho bằng chứng chính thức, thiếu provenance.**

| Khía cạnh | Đánh giá |
|---|---|
| Cấu trúc, trình bày, trích dẫn IEEE | Tốt — đúng chuẩn BTL, trích dẫn kiểm tra được |
| Tính trung thực khi nêu hạn chế (§6.2) | Tốt — khớp trạng thái thực của repo |
| Truy vết số liệu LLM (Bảng 5.2–5.6) | Rất tốt — khớp từng con số với evidence |
| Truy vết số liệu PhoBERT (Bảng 5.1, §5.2) | Rất tốt — khớp CSV + dataset 480 mẫu |
| Truy vết số liệu sàng lọc đầu-cuối (Bảng 5.7) | **Yếu** — có file nguồn nhưng ngoài `docs/evidence/`, thiếu model/ngày chạy |
| Tính đầy đủ của kết luận sàng lọc (§5.4–5.5) | **Thiếu cân bằng** — bỏ qua kết quả F3 ngược chiều |
| Khả năng tái lập từ PDF đối với người dùng mới | **Không đủ** — thiếu hướng dẫn vận hành dịch vụ |

---

## 2. Những điểm mạnh (đã kiểm chứng bằng bằng chứng repo)

1. **Số liệu Bảng 5.1 khớp tuyệt đối với `results_phobert/model_comparison_holdout.csv`** — cả 4 dòng (TF-IDF+NB 90,00/86,36/95,00/90,48/0,66 ms; LR 93,75/…; SVM 95,00/…; PhoBERT 98,75/97,56/100,00/98,77/96,92 ms, FN/FP 0/1) trùng từng chữ số, kể cả độ trễ lẻ.
2. **Bộ dữ liệu khớp tuyên bố §5.2:** `schedule_filter_dataset.csv` có đúng **480 mẫu, cân bằng 240/240**; phân tách **320 train / 80 validation / 80 test_holdout** khớp "không rò rỉ nhóm ngữ cảnh" trong báo cáo. File `phobert_schedule_gate_dataset.xlsx` + `results_phobert/` (threshold search, confusion matrix, crosstab) có mặt trong kho và **đã push lên GitHub**.
3. **Bảng 5.3 khớp từng số với `docs/evidence/phan-5-llm-tong-hop-2026-11-23.md`:** IQ4_XS 88,0 % (22/25) / 87,0 % (20/23), PQ2_0 88,0 % / 82,6 %, precision 91,7 %/88,0 %, p95 35,2 s/6,6 s; điều kiện đo (prompt v5, temp 0,1, ctx 8192, max_tokens 1200, mốc 22/10/2026, 2 lượt) trùng khớp §5.1 và §5.3.1 của báo cáo.
4. **Bảng 5.5 (tập giữ kín 50 mẫu, 5 model) khớp tuyệt đối với hồ sơ đo held-out:** mỗi model có JSON + log riêng (`docs/evidence/heldout-*.json|log`); cả ghi chú "27B không ổn định trên mẫu âm → không đưa vào thống kê" trong báo cáo (dấu sao ở Bảng 5.5) có nguồn trong evidence.
5. **Bảng 5.6 (baseline luật) khớp `rule-baseline-2026-11-23.md`:** recall 80,0 % (20/25), precision 60,6 % (20/33), thiếu/thừa 5/13, 3 ngày ngoài whitelist, ngày đúng 20/20 trên cặp ghép.
6. **Mô tả dịch vụ sàng lọc §4.2 khớp mã nguồn bàn giao `ml_hasevent_filter/handover_api_code/app.py`:** giới hạn 5.000 ký tự/lượt, tách câu, bỏ câu xã giao khớp toàn câu, ngưỡng quyết định 0,20, cờ rà soát khi confidence < 0,65, tách từ PyVi, chuẩn hoá thời gian tiếng Việt, fail-open. **Đã chạy thử thật (smoke test) trước khi dừng kiểm thử:** `/health` → `device: cuda, threshold 0.2`; `/analyze` trên mẫu dương → `has_task=true, confidence 0,6379, needs_review=true` — đúng đúng logic "< 0,65 gắn cờ" mà báo cáo mô tả.
7. **Trung thực về hạn chế (§6.2):** ngày tương đối ("thứ Sáu tuần sau" — H25) chưa quy đổi tất định, không OCR/PDF/DOCX/Gmail, phụ thuộc GPU — khớp đúng trạng thái repo (KS-10 chưa làm, Gmail chưa có; H25 là mẫu thất bại chung của cả 5 model theo evidence).
8. **Nhất quán số học nội bộ:** F1 trong Bảng 5.1 tính đúng từ P/R; Bảng 5.7 nhất quán (mean × 40 = tổng thời gian; 47,5 % = 19/40; giảm trễ (3741−2972)/3741 = 20,6 %); các phân số recall (20/22 = 90,9 %…) đúng.
9. **Kho nguồn công khai tồn tại và có bằng chứng:** `github.com/watashiwalds/nlp_extension_eventaid` là public; dataset + `results_phobert/` + `results_chapter5_ablation/` đã được commit và push (chỉ 5 commit UI gần nhất chưa push).

---

## 3. Phát hiện cần xử lý (theo mức độ)

### 3.1. [Nghiêm trọng — chọn lọc bằng chứng trong §5.4–5.5]

**Báo cáo trình bày 47,5 % tiết kiệm lượt gọi LLM (Bảng 5.7) trên tập âm tính thuận lợi, nhưng bỏ qua kết quả ngược chiều đã ghi trong chính repo này.**

- Bảng 5.7 đo trên mẫu âm lấy từ `test_holdout` của **bộ dữ liệu PhoBERT** (nơi PhoBERT chỉ sai 1/40 → cổng chặn được 19/20 mẫu âm — nhất quán với Bảng 5.1).
- Ngược lại, đợt đo **F3** trong repo (`docs/ket-qua-bo-loc.md`, measured 23/11/2026, `docs/evidence/filter-iq4_xs-2026-11-23.json`, 27 tài liệu **nhiễu web thật đã freeze** — menu, quảng cáo, FAQ, điều khoản, email xã giao) cho kết quả: **0/13 mẫu âm bị bỏ qua** (24/26 lần lọc trên mẫu âm vẫn trả `has_event`, confidence 0,51–0,64); sweep 60 cấu hình ngưỡng **không tìm được điểm nào** vừa 0 dương bị bỏ vừa có tiết kiệm; kết luận repo: *"bottleneck is the model, not the threshold"* → sản phẩm giữ mặc định `report`.
- Hệ quả: kết luận §5.5 ("PhoBERT … giúp tiết kiệm gần một nửa số lượt suy luận LLM") và mục §6.1 ("tiết kiệm 47,5 % lượt gọi LLM") tổng quát hoá một kết quả chỉ đúng trên một họ mẫu âm nhất định. Người đọc PDF (giảng viên chấm bài) sẽ không biết rằng trên mẫu nhiễu web thật — đúng kịch bản mục tiêu "quét trang" của sản phẩm — cổng lọc hiện tại **không tiết kiệm được lượt nào**.
- Đáng chú ý: chính **README công khai trên GitHub** (mà báo cáo trỏ tới ở §1.4) có ghi rõ kết quả 0/13 này, nhưng bản PDF đã lược bỏ.

**Khuyến nghị:** thêm 1 đoạn ngắn sau Bảng 5.7 (hoặc trong §5.5) đối chiếu hai họ mẫu âm: tiết kiệm 47,5 % trên mẫu âm dạng dataset, 0/13 trên 13 tài liệu nhiễu web freeze, và because-of-that mặc định sản phẩm là `report` — đây cũng là chi tiết cho thấy nhóm làm việc trung thực với dữ liệu của chính mình, không phải điểm trừ.

### 3.2. [Nặng — Bảng 5.7 thiếu provenance]

- Nguồn số của Bảng 5.7 là `results_chapter5_ablation/summary_chapter5.md` + `raw_results.json` (khớp từng số, dữ liệu thô có per-sample `gate_ms/llm_ms/total_ms`, tp=18/fn=2/fp=0/tn=20) — **nhưng thư mục này nằm ngoài `docs/evidence/`**, trái với quy ước kho bằng chứng mà chính nhóm thiết lập (TASK Bước 0, `docs/evidence/README.md`).
- Cả file nguồn lẫn báo cáo **không ghi model LLM nào** được dùng (IQ4_XS hay PQ2_0?), build llama.cpp, sampler, và thời điểm chạy thực sự. Độ trễ trung bình 2.972 ms/mẫu chỉ tương thích với cấu hình nhanh kiểu Bonsai-2-9B PQ2_0 (median 4,2 s), **không** tương thích Qwen3.5-9B IQ4_XS (median 19,8 s) — một người tái lập sẽ không biết chọn model nào.
- Mô tả "40 mẫu cân bằng (20 POS + 20 NEG … + 1 mẫu chat bàn giao)" mập mờ về số học (20+20+1 = 41?). `raw_results.json` cho thấy `sample_id` chỉ gồm tiền tố `POS_*` và `REAL_*` — nên nói rõ mẫu chat thay thế mẫu nào.

**Khuyến nghị:** chuyển `results_chapter5_ablation/` vào `docs/evidence/` (hoặc thêm README provenance tại chỗ), bổ sung model/build/ngày chạy vào §5.4, và chỉnh câu mô tả tập mẫu.

### 3.3. [Nặng — PDF không đủ để người dùng mới vận hành sản phẩm]

Với điều kiện đánh giá đặt ra (người dùng chỉ có PDF + sản phẩm):

- PDF **không có mục cài đặt/vận hành**: không nhắc cần `llama-server` (cổng 8080), dịch vụ PhoBERT (8081), dịch vụ TF-IDF+NB (8082), không nói cách build extension (`npm run build` → load unpacked `extension/dist`), không nêu yêu cầu hệ thống cho người dùng cuối (chỉ nêu cấu hình máy đo trong §5.1).
- Thông tin này **có** trong README của repo (mục "Chạy thử"), nhưng PDF không trỏ tới vị trí cụ thể — người dùng chỉ đọc PDF sẽ không biết phải mở README phần nào.
- Hệ quả thực tế đã quan sát trong phiên đánh giá này: extension khi thiếu cả hai dịch vụ vẫn cài được và giao diện chạy, nhưng mọi nút trích xuất/sàng lọc sẽ lỗi kết nối — một người dùng mới sẽ kẹt hoàn toàn nếu không đọc README.

**Khuyến nghị:** thêm phụ lục ngắn "Hướng dẫn vận hành" (1 trang: 3 dịch vụ + cổng, lệnh build, thứ tự khởi động) vào PDF, hoặc ít nhất một dòng trong §5.1 kiểu *"quy trình tái lập đầy đủ xem README mục 'Chạy thử' tại kho mã nguồn"*.

### 3.4. [Vừa — gói PhoBERT bàn giao không chạy được trực tiếp]

Đã xác minh bằng cách chạy thật:

- `model_config.json` trỏ `./models/phobert_schedule_classifier_final` nhưng thư mục trên đĩa tên là `phobert_task_classifier_final`;
- `config.json` của checkpoint còn nhãn cũ `NON_TASK/TASK`, trong khi validator của `app.py` (Audit A1) bắt buộc `NO_SCHEDULE_CONTENT/HAS_SCHEDULE_CONTENT` → khởi động `uvicorn app:app` theo mặc định **không nạp được model** (chỉ chạy được khi đặt `MODEL_DIR` trỏ tới bản sao đã sửa nhãn — đúng cách README mô tả nhưng khác tên thư mục mà `model_config.json` khai báo).

Báo cáo mô tả đúng *logic* dịch vụ nhưng không biết vướng tái lập này. Đây là lỗi đóng gói trong repo (không sửa được file bàn giao — cần đồng bộ tên thư mục/nhãn ở lần nộp cuối hoặc ghi chú trong README).

### 3.5. [Vừa — mâu thuẫn nội bộ giữa hai file kết quả PhoBERT]

`results_phobert/confusion_matrix_phobert_holdout.csv` cho ma trận hoàn hảo 40/0/0/40, trong khi `model_comparison_holdout.csv` (nguồn Bảng 5.1) và Hình 5.2 của báo cáo cho FP=1 (39/1/0/40). Hai file trong cùng thư mục, cùng tên "holdout", khác nhau 1 ca — nhiều khả thức một file là kết quả trên tập validation (cũng 40+40). Cần chú thích rõ từng file sinh từ run nào.

### 3.6. [Nhẹ]

1. **4B đổi lượng tử giữa hai bảng không chú thích:** Bảng 5.2 dùng Qwen3.5-4B **Q5_K_S** (đợt v4 trên 15 mẫu), Bảng 5.5 dùng **Q4_K_S** (đợt v5 trên tập giữ kín) — evidence ghi rõ (`phan-5-llm-tong-hop` §2) nhưng báo cáo chỉ viết "Qwen3.5-4B"; 2B ở Bảng 5.5 cũng thiếu "Q4_K_L". Người đọc cẩn trọng sẽ hỏi vì sao recall 4B nhảy từ 72,7 % lên 92,3 %.
2. **Bảng 5.6 đơn giản hoá dòng "ngày/giờ chính xác 100 %/100 %":** bằng chứng là ngày 20/20 và **giờ start** 17/17 trên cặp ghép (end: 0/1 fail — baseline tách sự kiện đa ngày). Nên giữ nhãn "giờ start" như evidence.
3. **§4.3 "nhận thông báo nhắc việc"** dễ gây hiểu là nhắc theo mốc (1 tuần/1 ngày/ngày diễn ra — KS-10) trong khi repo chỉ có thông báo hoàn tất tác vụ + badge quá hạn; §6.3 lại nói đúng hơn ("kích hoạt đầy đủ bộ lập lịch nhắc việc" là việc tương lai). Nên chỉnh §4.3 thành "nhận thông báo khi trích xuất hoàn tất / quá hạn".
4. **Sản phẩm mới hơn báo cáo:** xuất Google Calendar, nút đổi giao diện Sáng/Tối, thuật ngữ "Lịch trình" thống nhất, badge "Đã quá hạn" — chưa được phản ánh trong PDF. Không sai, nhưng nên đồng bộ ở bản chốt.
5. **README GitHub lag 5 commit** so với repo local (chưa gồm tích hợp TF-IDF+NB cổng 8082, Google Calendar export, đổi thuật ngữ) — nên push trước khi nộp để kho khớp 100 % với báo cáo.

---

## 4. Đối chiếu nhanh các tuyên bố "sản phẩm" của báo cáo với repo

| Tuyên bố trong báo cáo | Bằng chứng repo | Kết quả |
|---|---|---|
| Kiến trúc MV3 4 thành phần (content capture, service worker, offscreen, side panel + IndexedDB) | `extension/manifest.config.ts`, `src/platform/**`, `src/ui/sidepanel.html` | ✅ Khớp |
| 3 phương thức thu thập (vùng chọn > quét trang > dán văn bản), Readability + raw fallback | `src/platform/capture`, README tính năng 1–2 | ✅ Khớp |
| Giải mã ràng buộc JSON Schema + hậu kiểm 3 tầng (whitelist thời gian, đối sánh hồ sơ 2 chiều, khử trùng lặp) | `src/core/extraction/**` (schema/normalize/dedup/profile-match), postcheck ablation | ✅ Khớp |
| 7 trường sự kiện, bản nháp `nhap`, duyệt/phê duyệt hàng loạt, cờ cảnh báo | `src/shared/contracts.ts`, `src/core/event-review.ts` | ✅ Khớp |
| Endpoint từ xa + hộp thoại đồng ý theo nguồn | `optional_host_permissions`, `src/ui/consent-dialog.ts` | ✅ Khớp (checklist thủ công endpoint thật vẫn chưa chạy — báo cáo không nhận trách nhiệm phần này, chấp nhận được) |
| Sàng lọc hai chế độ PhoBERT và TF-IDF+NB | host permission 8082 trong manifest + commit `9a5a499` | ✅ Có trong code (chưa kiểm thử giao diện — ngoài phạm vi) |
| "Nhận thông báo nhắc việc" | chỉ có thông báo hoàn tất + quá hạn | ⚠️ Mơ hồ (xem 3.6.3) |
| Mã nguồn + dữ liệu + kết quả công khai trên GitHub | repo public, evidence đã push | ✅ Khớp (trừ 5 commit UI chưa push) |

---

## 5. Phạm vi và hạn chế của bản đánh giá này

- **Không kiểm thử giao diện trực tiếp** (theo chỉ thị): các tuyên bố UI được đối chiếu qua mã nguồn, manifest, README — chưa qua trải nghiệm Chrome thực tế. Phần kiểm thử trực tiếp đã bắt đầu trước đó và thu được 2 phát hiện phụ (CSP `connect-src` chứa nguồn không hợp lệ `http://[::1]:8080` bị Chromium bỏ qua → endpoint IPv6 loopback thực tế không dùng được; browser do chrome-devtools-mcp mặc định mang `--disable-extensions` nên không thể kiểm thử extension qua MCP không cấu hình lại) — ghi nhận để nhóm chủ động kiểm tra thêm, không tính vào kết luận chính.
- Các số liệu đối chiếu dựa trên **file bằng chứng trong repo**, không tái chạy model (llama-server có sẵn trên máy chỉ dùng để kiểm chứng hạ tầng, chưa vào bài đo nào trong đánh giá này).
- Không đánh giá hình thức DOCX/PDF (font, layout, placeholder đỏ — TASK 07/09 của nhóm vẫn treo placeholder theo `docs/ban-giao-cai-thien-bao-cao.md`, cần hoàn tất trước khi nộp).

---

## 6. Tóm tắt khuyến nghị (theo thứ tự ưu tiên)

1. **Bổ sung đoạn đối chiếu F3 vào §5.4/§5.5** — tiết kiệm 47,5 % chỉ đúng trên họ mẫu âm dataset; trên 13 tài liệu nhiễu web freeze cổng chưa bỏ qua được mẫu nào; đây là lý do mặc định sản phẩm là `report`. (Nghiêm trọng)
2. **Chuẩn hoá provenance Bảng 5.7:** chuyển `results_chapter5_ablation/` về `docs/evidence/`, ghi model/build/sampler/ngày chạy vào §5.4, làm rõ thành phần 40 mẫu. (Nặng)
3. **Thêm phụ lục hướng dẫn vận hành** vào PDF (3 dịch vụ + cổng, build extension, thứ tự khởi động) hoặc trỏ rõ tới README "Chạy thử". (Nặng)
4. Đồng bộ gói PhoBERT bàn giao (tên thư mục model + nhãn checkpoint ↔ validator) trước khi nộp. (Vừa)
5. Chú thích nguồn run cho `confusion_matrix_phobert_holdout.csv`. (Vừa)
6. Các chỉnh nhỏ: quant 4B/2B ở Bảng 5.5, nhãn "giờ start" ở Bảng 5.6, câu "thông báo nhắc việc" ở §4.3, đồng bộ tính năng mới (Google Calendar…) nếu muốn bản chốt khớp sản phẩm, push 5 commit còn lại. (Nhẹ)

---

---

## 7. Phụ lục — Kiểm chứng vận hành backend (bổ sung 16/12/2026, yêu cầu riêng của chủ dự án)

> **Điều kiện:** chạy trực tiếp bằng **harness chính thức của sản phẩm** ở tầng backend, không dùng giao diện: `FILTER_EVAL=1` (TASK 04, 27 tài liệu freeze), `LLAMA_EVAL=1` (17 mẫu phát triển, prompt v5), `postcheck.live` (ablation hậu kiểm). LLM thật: `prismml/bonsai2-9b` trên llama-server của máy (endpoint `127.0.0.1:56225`, đưa về `127.0.0.1:8080` bằng reverse proxy vì CSP của extension chỉ cho phép cổng 8080). PhoBERT chạy bằng **weight hiện có trong repo** — chủ dự án đã ghi nhận weight này **chưa phải bản mới nhất** dùng khi lập báo cáo, nên mọi chênh lệch số PhoBERT dưới đây được hiểu theo nghĩa đó và **không** tính là lỗi mới.
> **Lệnh tái lập:** xem `extension/README.md` và `docs/evidence/README.md`; log chạy gốc lưu tạm tại `/tmp/opencode/eval-{filter,dev,postcheck}.log`.

### 7.1. Tái lập F3 bằng harness sản phẩm — ✅ xác nhận 0/13

Toàn bộ 13 mẫu âm (E06 + N01–N12) đều bị cổng lọc quyết định **`has_event`** (confidence 0,47–0,64) ở cả hai chế độ `report` và `screen` → **LLM được gọi cho 13/13, 0 mẫu bị bỏ qua** — khớp chính xác kết quả đã ghi trong `docs/ket-qua-bo-loc.md`. Sản phẩm vận hành đúng như thiết kế fail-open; mặc định `report` là quyết định có căn cứ.

### 7.2. Quần thể mẫu âm của Bảng 5.7 — ❌ không tái lập được hành vi "19/20 bị bỏ qua"

Đo trực tiếp `/analyze` trên **40 mẫu âm `test_holdout`** (chính quần thể Bảng 5.7):

| Đo lường | Kết quả |
|---|---|
| `has_task=true` | **40/40** (task_confidence 0,334–0,696; median 0,531 — tất cả vượt ngưỡng 0,20) |
| Số câu / mẫu | median 1 câu; **0/40** mẫu có ≥3 câu |
| Cổng mặc định sản phẩm (min 3 câu + 0,85) | bỏ qua **0/40** |
| Biến thể min = 1 câu + 0,85 | bỏ qua **0/40** |
| Cổng naive (`has_task` thuần) | bỏ qua **0/40** |

Kết hợp 7.1: **không tồn tại cấu hình cổng lọc nào trong số đã đo cho phép tái hiện "19/20 mẫu âm bị bỏ qua" của Bảng 5.7 bằng artefact hiện có trong repo.** Lý giải hợp nhất (khớp thông tin của chủ dự án): các số liệu sàng lọc của báo cáo (Bảng 5.1 lẫn 5.7) được tạo bằng **weight mới hơn** hiện chưa được đưa vào kho — do đó với bất kỳ ai có repo, Bảng 5.1/5.7 **không tái lập được**, trong khi F3 (0/13) thì có. Đây là điểm yếu truy vết của báo cáo, không phải nghi ngờ tính trung thực của số liệu.

### 7.3. Đối chiếu Bảng 5.3 (17 mẫu phát triển, prompt v5, model Bonsai-2-9B thật)

| Chỉ số | Báo cáo (cột PQ2_0) | Chạy thật | Đánh giá |
|---|---|---|---|
| Recall lượt 1 | 88,0 % (22/25) | **88,0 % (22/25)** | ✅ khớp tuyệt đối |
| Recall lượt 2 | 82,6 % (19/23) | 73,9 % | ⚠️ lệch — nguyên nhân chính: E03 run 2 mất cả 3 sự kiện (bất ổn định đa phiên đã biết, model-level) |
| Precision lượt 1 | 88,0 % | 84,6 % | ⚠️ lệch nhẹ (4 sự kiện thừa) |
| Ngày ngoài whitelist | 0 | **1** (E10, cả 2 lượt) | ⚠️ E10/E13 là hạn chế model-level repo đã ghi nhận; lệch sampler/model giữa hai lần đo |
| p95 / median | 6,6 / 4,0 s | 12,2 / 7,1 s | ⚠️ hạ tầng/cấu hình server khác |
| JSON lỗi | 0 | 0 | ✅ |

**Đọc:** trục chính của Bảng 5.3 (recall ≥ 80 %, JSON hợp lệ) tái lập được; phần chênh nằm ở các điểm report đã tự nhận là model-level hoặc do khác biệt cấu hình server. Người tái lập cần biết model/sampler chính xác để khớp số — báo cáo hiện không ghi cho từng bảng.

### 7.4. Đối chiếu Bảng 5.4 (ablation hậu kiểm)

- ✅ **Bất biến quan trọng tái lập:** "0 sự kiện hợp lệ bị hậu kiểm loại nhầm".
- ❌ **"3/24 ca vi phạm cấu trúc được sửa" không tái lập:** với model trên server này, raw và hậu kiểm cho số liệu giống hệt nhau (recall 76,0 %, precision 79,2 %); hậu kiểm chỉ trả `null` cho 3 trường giờ start (đường gắn cờ) chứ không "sửa" ca nào. Hành vi sửa 3/24 phụ thuộc việc model có đặt chuỗi ngày vào trường datetime hay không — tức phụ thuộc model/sampler cụ thể của lần đo trong báo cáo.

### 7.5. Kiểm chứng N2 — độ trễ Bảng 5.7 là khả thi, nhưng PDF thiếu cấu hình

Quan sát từ harness (cùng tài liệu, cùng prompt): lệnh gọi đầu tiên 3,9–12,3 s; **lệnh gọi lặp lại cùng prompt chỉ 0,2–0,3 s** (E06: 3.738 ms → 177 ms) — llama-server tái dùng KV-cache của prompt prefix. Probe độc lập trên mẫu ngắn kiểu dataset: ~4,7 s/lần (prompt mới). Kết luận:

- **2.972–3.741 ms/mẫu của Bảng 5.7 là khả thi về mặt kỹ thuật** (văn bản 1–3 câu + cache ấm khi chạy tuần tự) → giả thuyết "số liệu vô lý" bị **bác**.
- Vấn đề thực sự còn lại: §5.4 **không ghi model/build/sampler/cấu hình cổng lọc**, nên người đọc không thể biết số liệu này sinh ra trong điều kiện nào — đúng phát hiện 3.2, giờ đã có căn cứ thực nghiệm.

### 7.6. Xác nhận N3 — ground truth của bộ 40 mẫu

Không tồn tại file gold annotations nào cho 40 mẫu này trong repo (`raw_results.json` chỉ ghi kết quả tự chạy). Thành phần đã giải mã: **19 mẫu POS từ `schedule_filter_dataset.csv` + 1 mẫu `POS_HANDOVER_REAL` ngoài dataset (mẫu hội thoại bàn giao) + 20 mẫu NEG** — mô tả "40 mẫu (20 POS + 20 NEG + 1 mẫu chat)" trong báo cáo mập mờ về số học.

### 7.7. Tổng hợp cập nhật theo hai thấu kính

| Vấn đề | Kết quả kiểm chứng backend |
|---|---|
| N1 — mâu thuẫn §4.2 vs §5.4–5.5 | ✅ Xác nhận, định lượng được: với artefact repo, tiết kiệm là **0 %** trên cả hai quần thể mẫu âm; 47,5 % không tái lập được (weight mới chưa trong kho) |
| N2 — độ trễ Bảng 5.7 | ✅ Khả thi (KV-cache + mẫu ngắn); lỗi còn lại là thiếu cấu hình trong PDF |
| N3 — ground truth bộ 40 mẫu | ✅ Xác nhận: không có gold; "20+20+1" = 19+1+20 |
| N4/N5/N6 — denominator 2 lượt, 1 lượt chạy, chữ "thực tế" | Không kiểm chứng được bằng backend (vấn đề trình bày); N6 có thêm dữ liệu: mẫu âm dataset dài 48–108 ký tự, 1 câu — rất khác tài liệu web thật mà F3 dùng |
| Bảng 5.3 (cột PQ2_0) | ✅ Recall L1 khớp tuyệt đối; các lệch còn lại nằm ở điểm model-level đã ghi nhận + khác hạ tầng |
| Bảng 5.4 | ✅ Bất biến "0 mất"; ❌ "3/24 sửa" phụ thuộc model, không tái lập |

---

*File này là sản phẩm đánh giá độc lập, không sửa báo cáo gốc. Mọi đường dẫn trích dẫn đều tồn tại trong repo tại thời điểm đánh giá.*
