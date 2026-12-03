# PHIẾU RÀ MÙ NHÓM BỔ SUNG M1 (8 MẪU DEV MỚI — 4 CẶP DỄ NHẦM)

**Guideline áp dụng:** `LABELING_GUIDELINE_v1.md` (**`v1.1`**)  
**Quy tắc rà mù bắt buộc:**
1. Hai người rà thật (Người rà 1 & Người rà 2) chấm độc lập trên hai bản sao hoặc vào cột riêng **TRƯỚC KHI** trao đổi và **TRƯỚC KHI** xem `data/m1_supplementary_proposals_INTERNAL_ONLY.csv` hoặc bất kỳ dự đoán mô hình nào. GPT/AI không thay thế người rà.
2. Các đầu vào tài liệu `BLIND-DOC-01`..`BLIND-DOC-04` được trình bày tách rời và xáo trộn giữa bản gốc (`raw`) và bản thu thập của Extension (`ext`). **Tuyệt đối** chỉ chấm dựa trên đúng đoạn văn bản trong từng dòng, không suy diễn chéo.
3. Sau khi hai người rà xong, ghi nhận bất đồng (nếu có) và lý do phân xử vào tệp CSV tương ứng (`m1_blind_supplementary_fragments.csv` và `m1_blind_supplementary_inputs_docs.csv`).

---

## Phần A — 6 Mẫu Cấp Câu / Mẩu (`m1_blind_supplementary_fragments.csv`)

| ID | Đầu vào chính xác (`exact_input`) | Nguồn | Người rà 1 (Nhãn / Phần thiếu nếu NEEDS_CONTEXT) | Người rà 2 (Nhãn / Phần thiếu nếu NEEDS_CONTEXT) | Bất đồng & Lý do phân xử |
|---|---|---|---|---|---|
| `M1S-F01` | Ban cán sự lớp xác nhận danh sách đăng ký thực tập qua biểu mẫu trước 20:00. | Tự dựng | [ ] | [ ] | |
| `M1S-F02` | Trước 20:00. | Tự dựng | [ ] | [ ] | |
| `M1S-F03` | Phiên họp kiểm thử tích hợp của nhóm EventAid được dời sang chiều thứ Năm tuần tới tại phòng C2-304. | Tự dựng | [ ] | [ ] | |
| `M1S-F04` | Xin phép dời sang chiều thứ Năm tuần tới nhé mọi người. | Tự dựng | [ ] | [ ] | |
| `M1S-F05` | Phòng Đào tạo và Khảo thí tiếp nhận giải đáp thắc mắc sinh viên từ Thứ Hai đến Thứ Sáu hàng tuần trong khung giờ 08:00 - 11:30 và 13:30 - 17:00, Thứ Bảy và Chủ nhật nghỉ. | Tự dựng | [ ] | [ ] | |
| `M1S-F06` | Thông báo điều chỉnh lịch phục vụ: Trụ sở chính Thư viện Trung tâm tạm ngưng đón bạn đọc để nâng cấp hạ tầng và sẽ mở cửa phục vụ trở lại từ 08:00 Thứ Hai ngày 04/01/2027. | `vnulib.edu.vn` (rút gọn) | [ ] | [ ] | |

---

## Phần B — 4 Đầu Vào Tài Liệu Độc Lập (`m1_blind_supplementary_inputs_docs.csv`)

*Lưu ý: Cặp HTML gốc và bản thu Extension đã được tách thành 4 dòng mù độc lập (`BLIND-DOC-01`..`04`). Chấm hoàn toàn độc lập từng dòng dựa trên nội dung thực tế hiển thị.*

| Blind ID | Ngày tham chiếu | Nội dung văn bản thực nhận (`input_text`) | Người rà 1 (Nhãn & Bằng chứng) | Người rà 2 (Nhãn & Bằng chứng) | Bất đồng & Lý do phân xử |
|---|---|---|---|---|---|
| `BLIND-DOC-01` | `2026-11-29` | Phân luồng khung giờ truy cập cổng hệ thống theo nhóm tài khoản sinh viên nhằm tránh nghẽn mạng:<br><br>Nhóm A: 08:00 – 10:00<br>Nhóm B: 14:00 – 16:00<br><br>Mọi người chủ động kiểm tra kết nối mạng ổn định trước khi đăng nhập thao tác trên cổng. | [ ] | [ ] | |
| `BLIND-DOC-02` | `2026-11-29` | Lịch báo cáo chuyên đề Nghiên cứu khoa học sinh viên<br>Các nhóm tham dự đầy đủ đúng giờ tại giảng đường Tạ Quang Bửu và gửi slide cho ban thư ký trước buổi báo cáo.<br>Chuyên đề \| Ngày báo cáo \| Khung giờ \| Địa điểm<br>Phân tích cảm xúc bình luận tiếng Việt \| 12/12/2026 \| 09:00 - 10:30 \| B1-402<br>Tóm tắt văn bản đa nguồn \| 14/12/2026 \| 14:00 - 15:30 \| B1-402 | [ ] | [ ] | |
| `BLIND-DOC-03` | `2026-11-29` | Lịch báo cáo chuyên đề Nghiên cứu khoa học sinh viên<br> Các nhóm tham dự đầy đủ đúng giờ tại giảng đường Tạ Quang Bửu và gửi slide cho ban thư ký trước buổi báo cáo.<br> <br> Chuyên đềNgày báo cáoKhung giờĐịa điểm<br> Phân tích cảm xúc bình luận tiếng Việt12/12/202609:00 - 10:30B1-402<br> Tóm tắt văn bản đa nguồn14/12/202614:00 - 15:30B1-402 | [ ] | [ ] | |
| `BLIND-DOC-04` | `2026-11-29` | THÔNG BÁO MỞ CỔNG ĐĂNG KÝ TÍN CHỈ HỌC KỲ II NGÀY 15/01/2027<br>Phân luồng khung giờ truy cập cổng hệ thống theo nhóm tài khoản sinh viên nhằm tránh nghẽn mạng:<br>- Nhóm A: 08:00 – 10:00<br>- Nhóm B: 14:00 – 16:00<br>Mọi người chủ động kiểm tra kết nối mạng ổn định trước khi đăng nhập thao tác trên cổng. | [ ] | [ ] | |
