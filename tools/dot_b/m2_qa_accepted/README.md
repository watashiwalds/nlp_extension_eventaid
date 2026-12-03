# EventAid M2 — bản chốt nội dung, chờ xác nhận phương pháp
- Bốn phiếu gốc được sao lưu nguyên byte. Cột reviewer1 trong tệp Sơn được ánh xạ theo vai trò reviewer2 khi ghép.
- Hai phiếu đều điền đủ. Chưa có xác nhận về việc chấm riêng và mức hỗ trợ AI. Không suy ra phương pháp rà từ tên tệp hoặc mức đồng thuận.
- PO chốt 18 bất đồng theo QA. Dùng extension_label cho 60 tài liệu test. Chỉ số đồng thuận cấp tài liệu tính trên 64 đầu vào.
- Gộp nhóm theo URL đã chuẩn hóa. Đây là kiểm tra dựa trên URL và liên kết mẩu/tài liệu, không xác nhận độc lập ở cấp sự kiện hoặc nguồn xuất bản. Kết quả dedup đầu vào ngoài tập là hồ sơ DEV trước đó.
- SHA256SUMS cố định nội dung bản bàn giao này. Trạng thái khóa test chính thức PENDING_REVIEW_METHOD_CONFIRMATION.
- M3 chỉ dùng dev sau khi M2 được nghiệm thu. Test cuối chỉ chạy sau khi khóa giao thức tại M4.
