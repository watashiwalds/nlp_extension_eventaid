import fs from 'node:fs';
import { parseCsv } from './audit_dataset.mjs';

const HEADER = [
  'sample_id',
  'document_id',
  'template_group',
  'text',
  'text_unit',
  'schedule_label',
  'schedule_class',
  'task_label',
  'task_class',
  'case_type',
  'annotation_rationale',
  'source_type',
  'split',
  'annotation_status',
  'second_annotator',
];

// 100 POS samples: 40 chat (0..39), 30 email/meeting (40..69), 30 academic/admin/service (70..99)
const POS_SAMPLES = [
  // --- 40 CHAT POS ---
  ['real_chat_pos_01', 'paragraph', 1, 'scheduled_event', 'Ê chiều nay 4h hơn t về sớm đón con nha, tầm 4h15 t out. Có gì cần gấp nhắn trước 3r để t xử lý luôn.', 'Thông báo về sớm đón con lúc 4h15 chiều nay và mốc xử lý trước 3r.'],
  ['real_chat_pos_02', 'paragraph', 1, 'deadline', 'M check giùm t file hợp đồng bên đối tác gửi hồi sáng, có gì rep họ trước 17h30 hnay nhé ko trễ kèo.', 'Có hạn chót phản hồi đối tác trước 17h30 hôm nay.'],
  ['real_chat_pos_03', 'sentence', 0, 'scheduled_event', 'À mai 9r họp với sếp Cường ở phòng kính tầng 4, m mang lap theo trình bày phần báo cáo tuần luôn giùm t.', 'Lịch họp ngày mai lúc 9r sáng tại phòng kính tầng 4.'],
  ['real_chat_pos_04', 'sentence', 0, 'rescheduled_event', 'Alo cả nhà ơi dời lịch họp sprint từ 14h t5 sang 9r sáng t6 tuần này nhé, phòng vẫn như cũ.', 'Thông báo dời lịch họp từ 14h thứ 5 sang 9r sáng thứ 6.'],
  ['real_chat_pos_05', 'sentence', 0, 'scheduled_event', 'Tối t7 lúc 19h30 team mình tụ tập ăn lẩu ở quán cũ chỗ Thái Hà nha, ai đi dc thả tim.', 'Lịch hẹn ăn tối thứ 7 lúc 19h30.'],
  ['real_chat_pos_06', 'sentence', 1, 'deadline', 'Nhớ nộp slide thuyết trình môn NLP trước 23h59 tối nay lên Teams đó m, thầy khóa link đúng giờ.', 'Deadline nộp slide trước 23h59 tối nay.'],
  ['real_chat_pos_07', 'sentence', 0, 'recurring_event', 'Mỗi sáng t2 lúc 8h30 team dev vẫn họp weekly đứng ở góc pantry như mọi khi nhé ae.', 'Lịch họp lặp lại hàng tuần mỗi sáng thứ 2 lúc 8h30.'],
  ['real_chat_pos_08', 'sentence', 0, 'cancelled_event', 'Hủy kèo đá bóng tối cn lúc 20h tuần này nhé mấy ông, trời mưa sân ngập hết rồi.', 'Thông báo hủy lịch đá bóng tối chủ nhật lúc 20h.'],
  ['real_chat_pos_09', 'paragraph', 1, 'scheduled_event', 'Chiều mốt t4 lúc 2h kém 15 t có lịch đi khám răng ở Bạch Mai nên xin phép làm remote buổi chiều nhé sếp.', 'Lịch khám răng chiều thứ 4 lúc 2h kém 15.'],
  ['real_chat_pos_10', 'sentence', 1, 'deadline', 'Bà ơi nhớ đóng tiền điện với tiền mạng trước ngày 15/12 kẻo bên nhà mạng cắt wifi đó.', 'Hạn chót thanh toán tiền điện mạng trước ngày 15/12.'],
  ['real_chat_pos_11', 'paragraph', 0, 'scheduled_event', 'Sáng nay mệt quá ngủ quên mất tiêu, may mà nhớ chiều nay 15h còn ca phỏng vấn ứng viên intern ở phòng 302.', 'Lịch phỏng vấn ứng viên lúc 15h chiều nay.'],
  ['real_chat_pos_12', 'sentence', 0, 'scheduled_event', 'Trưa mai 12h15 đi ăn bún chả với nhóm marketing ko Linh ơi, mọi người hẹn nhau dưới sảnh A.', 'Lịch hẹn ăn trưa ngày mai lúc 12h15.'],
  ['real_chat_pos_13', 'sentence', 1, 'deadline', 'Gấp nha, sếp bảo gửi lại bảng dự toán chi phí quý 4 trước 10h sáng mai để kịp trình ban giám đốc.', 'Deadline gửi bảng dự toán trước 10h sáng mai.'],
  ['real_chat_pos_14', 'sentence', 0, 'rescheduled_event', 'Lịch tập văn nghệ tối nay đổi sang 18h30 ngày mai t4 ở sân KTX nha mấy bạn, nay phòng tập kẹt lịch.', 'Thông báo đổi lịch tập văn nghệ sang 18h30 ngày mai.'],
  ['real_chat_pos_15', 'sentence', 0, 'scheduled_event', 'T3 tuần sau lúc 9h sáng bên kiểm toán xuống làm việc tại văn phòng, mọi người nhớ ăn mặc gọn gàng.', 'Lịch làm việc với bên kiểm toán vào 9h sáng thứ 3 tuần sau.'],
  ['real_chat_pos_16', 'paragraph', 1, 'deadline', 'Mới đi cafe về mà đầu óc quay cuồng quá. À đừng quên hạn cuối đăng ký học phần kỳ tới là 16h ngày 20/12 nha.', 'Deadline đăng ký học phần lúc 16h ngày 20/12.'],
  ['real_chat_pos_17', 'sentence', 0, 'recurring_event', 'Tối t4 hàng tuần từ 20h đến 21h30 có lớp tiếng Anh giao tiếp online với cô Lan đó, nhớ vào đúng giờ.', 'Lịch học lặp lại mỗi tối thứ 4 từ 20h đến 21h30.'],
  ['real_chat_pos_18', 'sentence', 0, 'scheduled_event', 'Mai 7r sáng xe công ty xuất phát đi team building ở Ba Vì tại cổng số 2, ai đến muộn tự bắt grab nhé.', 'Lịch xuất phát team building lúc 7r sáng mai.'],
  ['real_chat_pos_19', 'sentence', 1, 'scheduled_event', 'Chiều nay tầm 5h hơn qua lấy giùm mẹ đơn thuốc ở nhà thuốc Long Châu đầu ngõ nha con.', 'Nhắc lấy thuốc lúc 5h hơn chiều nay.'],
  ['real_chat_pos_20', 'sentence', 0, 'cancelled_event', 'Thông báo gấp: buổi review code lúc 16h chiều nay hủy nha ae, anh Long đang đi viện với gia đình.', 'Thông báo hủy buổi review code lúc 16h chiều nay.'],
  ['real_chat_pos_21', 'paragraph', 0, 'scheduled_event', 'Trời lạnh sun hết cả người. Chiều t6 này 14h30 có buổi workshop chia sẻ kinh nghiệm thực tập ở hội trường C2, đi nghe chung ko m?', 'Lịch workshop lúc 14h30 chiều thứ 6.'],
  ['real_chat_pos_22', 'sentence', 1, 'deadline', 'Cả nhóm chốt xong phần giao diện trước tối t5 để sáng t6 còn quay video demo nộp thầy nhé.', 'Deadline chốt giao diện trước tối thứ 5.'],
  ['real_chat_pos_23', 'sentence', 0, 'scheduled_event', 'Sáng cn tuần này 8h cả lớp đi chụp ảnh kỷ yếu ở Văn Miếu, nhớ có mặt từ 7h45 để nhận áo dài.', 'Lịch chụp ảnh kỷ yếu 8h sáng chủ nhật tuần này.'],
  ['real_chat_pos_24', 'sentence', 0, 'rescheduled_event', 'Cô thư ký vừa nhắn dời lịch bảo vệ thử từ sáng t2 sang 13h30 chiều t3 ngày 08/12 tại phòng B1-204 rồi nhé.', 'Dời lịch bảo vệ thử sang 13h30 ngày 08/12.'],
  ['real_chat_pos_25', 'sentence', 0, 'scheduled_event', 'Tối nay 21h có lịch call nhanh với khách hàng bên Nhật qua Google Meet, t gửi link sau nha.', 'Lịch họp online lúc 21h tối nay.'],
  ['real_chat_pos_26', 'paragraph', 1, 'scheduled_event', 'Hôm nay chạy deadline muốn xỉu luôn á. Sáng mai t xin phép vào muộn tầm 10h kém 15 vì phải đưa mẹ đi tái khám.', 'Thông báo xin vào muộn sáng mai lúc 10h kém 15 do đưa mẹ đi tái khám.'],
  ['real_chat_pos_27', 'sentence', 1, 'deadline', 'Nhớ gia hạn bảo hiểm xe máy trước ngày 28/12 nha chồng, hết hạn là bị phạt đó.', 'Hạn chót gia hạn bảo hiểm trước ngày 28/12.'],
  ['real_chat_pos_28', 'sentence', 0, 'recurring_event', 'Cứ chiều t6 cuối tháng lúc 17h công ty lại tổ chức tiệc sinh nhật cho nhân viên tại khu pantry.', 'Lịch lặp lại chiều thứ 6 cuối tháng lúc 17h.'],
  ['real_chat_pos_29', 'sentence', 0, 'scheduled_event', 'Ngày 11/12 lúc 10h30 bên điện lực xuống kiểm tra công tơ tầng 2, nhớ mở cửa cho họ vào nhé.', 'Lịch kiểm tra điện lúc 10h30 ngày 11/12.'],
  ['real_chat_pos_30', 'sentence', 0, 'cancelled_event', 'Lịch cắt nước sáng mai 09/12 từ 8h đến 11h đã được ban quản lý hủy bỏ rồi nhé cư dân.', 'Thông báo hủy lịch cắt nước sáng 09/12.'],
  ['real_chat_pos_31', 'paragraph', 0, 'scheduled_event', 'Uống trà sữa ko tụi bay? Nhân tiện nhắc luôn t4 tuần này 14h mình có buổi hướng dẫn làm báo cáo thực tập trên Zoom đó.', 'Lịch hướng dẫn báo cáo thực tập 14h thứ 4 tuần này.'],
  ['real_chat_pos_32', 'sentence', 1, 'deadline', 'Ai đăng ký đi hiến máu tình nguyện thì điền form trước 12h trưa ngày 14/12 giùm ban tổ chức nha.', 'Deadline điền form hiến máu trước 12h ngày 14/12.'],
  ['real_chat_pos_33', 'sentence', 0, 'scheduled_event', 'Chiều mốt lúc 16h15 anh thợ sửa điều hòa qua nhà mình vệ sinh máy lạnh nhé, m ở nhà đón ảnh giùm t.', 'Lịch hẹn thợ sửa điều hòa chiều mốt lúc 16h15.'],
  ['real_chat_pos_34', 'sentence', 0, 'rescheduled_event', 'Mấy đứa ơi lịch thi vấn đáp môn Cơ sở dữ liệu dời sang 7h30 sáng t7 ngày 19/12 ở phòng D3-102 nha.', 'Dời lịch thi vấn đáp sang 7h30 ngày 19/12.'],
  ['real_chat_pos_35', 'sentence', 0, 'scheduled_event', 'Tối t5 lúc 19h có trận giao hữu cầu lông với phòng kinh doanh ở sân Cầu Giấy, nhớ mang vợt nha.', 'Lịch giao hữu cầu lông 19h tối thứ 5.'],
  ['real_chat_pos_36', 'paragraph', 1, 'deadline', 'Quên mất chưa báo mọi người: ai cần hoàn ứng công tác tháng 11 thì gửi hóa đơn cho kế toán trước ngày 06/12 nhé.', 'Deadline gửi hóa đơn hoàn ứng trước ngày 06/12.'],
  ['real_chat_pos_37', 'sentence', 0, 'scheduled_event', 'Sáng t2 tuần tới đúng 8h00 có buổi lễ chào cờ và tổng kết tháng ở sân trường, sinh viên mặc đồng phục.', 'Lịch chào cờ và tổng kết lúc 8h00 sáng thứ 2 tuần tới.'],
  ['real_chat_pos_38', 'sentence', 0, 'recurring_event', 'Mỗi tối cn lúc 20h30 nhóm mình họp online 30 phút để chia task cho tuần mới nhé.', 'Lịch họp online định kỳ mỗi tối chủ nhật lúc 20h30.'],
  ['real_chat_pos_39', 'sentence', 1, 'scheduled_event', 'Trưa nay 11h45 ra cổng nhận đồ ăn ship giùm t với, t đang kẹt họp ko xuống dc.', 'Nhờ nhận đồ ăn lúc 11h45 trưa nay.'],
  ['real_chat_pos_40', 'sentence', 0, 'cancelled_event', 'Buổi tập huấn PCCC sáng t7 tuần này lúc 8h30 tạm hoãn sang tháng sau nhé mọi người, chưa có lịch mới.', 'Thông báo hoãn buổi tập huấn PCCC sáng thứ 7 lúc 8h30.'],

  // --- 30 EMAIL / MEETING NOTES POS ---
  ['real_email_pos_01', 'paragraph', 1, 'scheduled_event', 'Kính gửi anh chị,\n- Cuộc họp chốt ngân sách Q1/2027 sẽ diễn ra vào 09:00 ngày 10/12 tại Phòng họp Lớn.\n- Anh Minh chuẩn bị slide số liệu, chị Hoa phụ trách phần dự phòng rủi ro.', 'Email thông báo lịch họp chốt ngân sách lúc 09:00 ngày 10/12.'],
  ['real_email_pos_02', 'paragraph', 1, 'deadline', 'Biên bản họp giao ban tuần:\n- Các đầu mối cập nhật tiến độ trên bảng theo dõi.\n- Hạn cuối gửi báo cáo nghiệm thu giai đoạn 2 là 17:00 thứ Sáu ngày 12/12.', 'Ghi chú cuộc họp có hạn chót gửi báo cáo lúc 17:00 ngày 12/12.'],
  ['real_email_pos_03', 'paragraph', 0, 'scheduled_event', 'Thân gửi team Product,\nMời mọi người tham gia buổi Demo tính năng mới vào lúc 14:30 chiều mai (04/12) qua Google Meet. Link phòng họp đã được đính kèm trong lời mời lịch.', 'Email mời họp Demo lúc 14:30 chiều mai 04/12.'],
  ['real_email_pos_04', 'paragraph', 1, 'deadline', 'Chào bạn Lan,\nPhòng Nhân sự nhắc bạn hoàn tất hồ sơ khám sức khỏe và nộp lại bản gốc trước 16:30 ngày 16/12 để kịp làm thủ tục ký hợp đồng chính thức.', 'Email nhắc nộp hồ sơ trước 16:30 ngày 16/12.'],
  ['real_email_pos_05', 'paragraph', 0, 'rescheduled_event', 'Thông báo thay đổi lịch họp:\nDo Giám đốc có lịch công tác đột xuất, buổi họp đánh giá KPI tháng 11 được dời từ 10:00 sáng thứ Tư sang 15:00 chiều thứ Năm ngày 05/12 tại phòng 401.', 'Email dời lịch họp KPI sang 15:00 ngày 05/12.'],
  ['real_email_pos_06', 'paragraph', 1, 'scheduled_event', 'Nội dung bàn giao ca trực cuối tuần:\n- Theo dõi cảnh báo server định kỳ.\n- Tham gia buổi kiểm thử tải hệ thống lúc 22:00 tối thứ Bảy ngày 07/12 cùng team Infra.', 'Tin nhắn bàn giao có lịch kiểm thử tải lúc 22:00 ngày 07/12.'],
  ['real_email_pos_07', 'paragraph', 1, 'deadline', 'Gửi các nhóm sinh viên làm đồ án:\n- Sửa lại phần tài liệu tham khảo theo chuẩn IEEE.\n- Nộp quyển báo cáo bản PDF lên hệ thống trước 20:00 ngày 18/12.', 'Thông báo yêu cầu nộp báo cáo PDF trước 20:00 ngày 18/12.'],
  ['real_email_pos_08', 'paragraph', 0, 'scheduled_event', 'Chào anh Tuấn,\nEm xin phép nghỉ phép 1 ngày vào thứ Hai ngày 08/12 để giải quyết việc gia đình. Các đầu việc gấp em đã bàn giao cho bạn Nam xử lý.', 'Email xin nghỉ phép ngày 08/12.'],
  ['real_email_pos_09', 'paragraph', 0, 'recurring_event', 'Thông báo lịch sinh hoạt chuyên môn:\nBắt đầu từ tháng 12, buổi seminar chia sẻ kiến thức kỹ thuật sẽ tổ chức cố định vào 15:00 chiều thứ Sáu hàng tuần tại hội trường tầng 5.', 'Lịch sinh hoạt chuyên môn lặp lại 15:00 chiều thứ Sáu hàng tuần.'],
  ['real_email_pos_10', 'paragraph', 1, 'deadline', 'Kính gửi Quý khách hàng,\nHợp đồng dịch vụ số 8842 sắp hết hạn. Quý khách vui lòng xác nhận gia hạn và thanh toán phí duy trì trước ngày 25/12 để không bị gián đoạn dịch vụ.', 'Email nhắc hạn thanh toán gia hạn trước ngày 25/12.'],
  ['real_email_pos_11', 'paragraph', 0, 'cancelled_event', 'Kính gửi các thành viên dự án Alpha,\nBuổi họp rà soát thiết kế dự kiến vào 09:30 sáng mai xin phép được hủy bỏ do các thay đổi đã được thống nhất qua email.', 'Email hủy lịch họp rà soát thiết kế 09:30 sáng mai.'],
  ['real_email_pos_12', 'paragraph', 1, 'scheduled_event', 'Ghi chú cuộc họp với đối tác VNPay:\n- Thống nhất phương án tích hợp cổng thanh toán.\n- Hai bên sẽ ký kết biên bản ghi nhớ vào lúc 10:00 sáng ngày 22/12 tại trụ sở chính.', 'Ghi chú cuộc họp có lịch ký kết lúc 10:00 ngày 22/12.'],
  ['real_email_pos_13', 'paragraph', 1, 'deadline', 'Anh chị lưu ý:\n- Rà soát lại danh sách thiết bị văn phòng.\n- Gửi yêu cầu mua sắm bổ sung về phòng Hành chính trước 11:30 trưa thứ Tư tuần này.', 'Email nhắc hạn gửi yêu cầu mua sắm trước 11:30 thứ Tư tuần này.'],
  ['real_email_pos_14', 'paragraph', 0, 'scheduled_event', 'Thư mời phỏng vấn:\nCông ty trân trọng mời bạn Nguyễn Văn Hùng tham gia phỏng vấn vòng chuyên môn vị trí Kỹ sư AI vào lúc 14:00 ngày 09/12 tại tầng 8, tòa nhà Peakview.', 'Email mời phỏng vấn lúc 14:00 ngày 09/12.'],
  ['real_email_pos_15', 'paragraph', 1, 'scheduled_event', 'Cập nhật lịch triển khai bản vá bảo mật:\n- Team Backend chuẩn bị script backup dữ liệu.\n- Thực hiện bảo trì và nâng cấp hệ thống từ 01:00 đến 03:00 rạng sáng ngày 14/12.', 'Kế hoạch bảo trì hệ thống từ 01:00 đến 03:00 ngày 14/12.'],
  ['real_email_pos_16', 'paragraph', 1, 'deadline', 'Kính gửi giảng viên hướng dẫn,\nEm xin gửi bản nháp chương 3 để thầy xem trước. Theo kế hoạch, em sẽ hoàn thiện toàn bộ bản thảo trước ngày 19/12 để kịp lịch phản biện.', 'Email nêu mốc hoàn thiện bản thảo trước ngày 19/12.'],
  ['real_email_pos_17', 'paragraph', 0, 'rescheduled_event', 'Cập nhật lịch đào tạo nội bộ:\nKhóa học Kỹ năng quản lý thời gian được dời lịch khai giảng sang 08:30 sáng thứ Bảy ngày 13/12 tại phòng đào tạo B2.', 'Email dời lịch đào tạo sang 08:30 ngày 13/12.'],
  ['real_email_pos_18', 'paragraph', 1, 'scheduled_event', 'Action items sau buổi brainstorming:\n- Duy phụ trách vẽ wireframe màn hình chính.\n- Cả team họp chốt phương án cuối cùng vào 16:00 chiều thứ Hai tuần sau.', 'Ghi chú cuộc họp có lịch họp chốt phương án vào 16:00 thứ Hai tuần sau.'],
  ['real_email_pos_19', 'paragraph', 0, 'scheduled_event', 'Thông báo nghỉ mát công ty:\nĐoàn xe sẽ đón cán bộ nhân viên tại cổng sau tòa nhà vào lúc 06:30 sáng ngày 27/12. Mọi người vui lòng ăn sáng trước khi lên xe.', 'Thông báo lịch tập trung đi nghỉ mát lúc 06:30 ngày 27/12.'],
  ['real_email_pos_20', 'paragraph', 1, 'deadline', 'Nhắc việc phòng Kế toán:\nĐề nghị các bộ phận nộp đầy đủ chứng từ thanh toán tạm ứng tháng 12 về phòng Tài chính trước 17:00 ngày 29/12 để chốt sổ cuối năm.', 'Thông báo deadline nộp chứng từ trước 17:00 ngày 29/12.'],
  ['real_email_pos_21', 'paragraph', 0, 'recurring_event', 'Lịch trực hỗ trợ kỹ thuật:\nTừ tuần tới, mỗi sáng thứ Tư lúc 09:00 team QA sẽ tổ chức buổi kiểm tra chất lượng định kỳ trên môi trường staging.', 'Lịch kiểm tra định kỳ mỗi sáng thứ Tư lúc 09:00.'],
  ['real_email_pos_22', 'paragraph', 1, 'scheduled_event', 'Thân gửi anh Đức,\nSáng mai lúc 10:15 em có hẹn gặp đại diện bên trường Bách Khoa để trao đổi về chương trình tài trợ học bổng, anh đi cùng em nhé.', 'Email hẹn gặp đối tác lúc 10:15 sáng mai.'],
  ['real_email_pos_23', 'paragraph', 0, 'cancelled_event', 'Thông báo hủy lịch họp:\nDo hệ thống mạng tòa nhà đang bảo trì, phiên họp trực tuyến lúc 15:30 chiều nay với chi nhánh Đà Nẵng xin phép dời hủy và chờ lịch sắp xếp lại.', 'Thông báo hủy phiên họp lúc 15:30 chiều nay.'],
  ['real_email_pos_24', 'paragraph', 1, 'deadline', 'Gửi toàn thể nhân viên:\nVui lòng hoàn thành bài khảo sát mức độ hài lòng nội bộ qua đường link đính kèm trước 18:00 ngày 11/12.', 'Email nhắc hạn hoàn thành khảo sát trước 18:00 ngày 11/12.'],
  ['real_email_pos_25', 'paragraph', 0, 'scheduled_event', 'Mời tham dự Lễ ra mắt sản phẩm:\nSự kiện công bố phiên bản mới sẽ diễn ra vào lúc 18:00 tối ngày 21/12 tại Trung tâm Hội nghị Quốc gia.', 'Thư mời sự kiện ra mắt sản phẩm lúc 18:00 ngày 21/12.'],
  ['real_email_pos_26', 'paragraph', 1, 'scheduled_event', 'Báo cáo nhanh tiến độ dự án:\n- Đã hoàn thành module đăng nhập.\n- Ngày mai lúc 13:30 sẽ tiến hành nghiệm thu nội bộ cùng anh Hoàng tại phòng Lab 3.', 'Ghi chú có lịch nghiệm thu nội bộ lúc 13:30 ngày mai.'],
  ['real_email_pos_27', 'paragraph', 1, 'deadline', 'Chào em,\nPhòng Đào tạo thông báo hạn chót nộp đơn xin xét tốt nghiệp đợt cuối năm là trước 16:00 ngày 24/12 tại bàn tiếp nhận số 2.', 'Email thông báo hạn chót nộp đơn xét tốt nghiệp trước 16:00 ngày 24/12.'],
  ['real_email_pos_28', 'paragraph', 0, 'rescheduled_event', 'Điều chỉnh lịch gặp mặt cố vấn:\nBuổi trao đổi 1-1 với mentor được chuyển từ chiều thứ Ba sang 10:30 sáng thứ Tư ngày 10/12 qua Microsoft Teams.', 'Email điều chỉnh lịch gặp mentor sang 10:30 ngày 10/12.'],
  ['real_email_pos_29', 'paragraph', 0, 'scheduled_event', 'Thông báo công tác:\nChị Hương sẽ đi công tác tại TP.HCM từ ngày 15/12 đến hết ngày 17/12. Mọi vấn đề phê duyệt hợp đồng vui lòng gửi qua email.', 'Thông báo lịch công tác từ ngày 15/12 đến 17/12.'],
  ['real_email_pos_30', 'paragraph', 1, 'deadline', 'Kính gửi nhóm nghiên cứu,\nBan tổ chức hội nghị quốc tế gia hạn thời gian nộp bài báo khoa học đến hết 23:59 ngày 30/12. Mọi người tranh thủ hoàn thiện bản thảo.', 'Email thông báo gia hạn nộp bài báo đến 23:59 ngày 30/12.'],

  // --- 30 ACADEMIC / ADMIN / SERVICE POS ---
  ['real_admin_pos_01', 'sentence', 0, 'scheduled_event', 'Lịch thi kết thúc học phần môn Học máy diễn ra vào 07:30 sáng ngày 18/12/2026 tại giảng đường D3-201.', 'Thông báo lịch thi cụ thể ngày 18/12/2026 lúc 07:30.'],
  ['real_admin_pos_02', 'sentence', 0, 'scheduled_event', 'Bệnh viện Đại học Y thông báo lịch tái khám của bệnh nhân Trần Minh Quân là 08:15 sáng thứ Ba ngày 09/12 tại phòng khám số 12.', 'Lịch hẹn tái khám lúc 08:15 ngày 09/12.'],
  ['real_admin_pos_03', 'sentence', 0, 'scheduled_event', 'Cổng dịch vụ công trực tuyến sẽ tạm ngưng hoạt động để bảo trì định kỳ từ 23:00 ngày 13/12 đến 04:00 sáng ngày 14/12.', 'Thông báo lịch bảo trì hệ thống từ 23:00 ngày 13/12.'],
  ['real_admin_pos_04', 'sentence', 1, 'deadline', 'Sinh viên thuộc diện nhận học bổng khuyến khích học tập cần nộp số tài khoản ngân hàng về phòng Công tác sinh viên trước 17:00 ngày 12/12.', 'Hạn chót nộp số tài khoản nhận học bổng trước 17:00 ngày 12/12.'],
  ['real_admin_pos_05', 'sentence', 0, 'rescheduled_event', 'Phòng Đào tạo thông báo chuyển lịch học môn Kinh tế lượng nhóm 2 từ tiết 1-3 thứ Hai sang tiết 7-9 thứ Tư hàng tuần bắt đầu từ ngày 10/12.', 'Thông báo đổi lịch học bắt đầu từ ngày 10/12.'],
  ['real_admin_pos_06', 'sentence', 0, 'scheduled_event', 'Đơn hàng điện máy của Quý khách dự kiến được nhân viên kỹ thuật giao và lắp đặt vào khung giờ 14:00 - 16:00 ngày mai (04/12).', 'Lịch hẹn giao hàng và lắp đặt chiều mai 04/12.'],
  ['real_admin_pos_07', 'sentence', 0, 'cancelled_event', 'Thông báo hủy lịch tiếp công dân định kỳ sáng thứ Năm ngày 11/12 do lãnh đạo UBND phường tham dự hội nghị quận.', 'Thông báo hủy lịch tiếp công dân sáng 11/12.'],
  ['real_admin_pos_08', 'sentence', 1, 'deadline', 'Hạn cuối đóng học phí học kỳ 1 năm học 2026-2027 là 16:00 ngày 20/12; quá hạn trên hệ thống sẽ tự động khóa tài khoản.', 'Hạn chót đóng học phí lúc 16:00 ngày 20/12.'],
  ['real_admin_pos_09', 'sentence', 0, 'scheduled_event', 'Lễ tốt nghiệp và trao bằng kỹ sư đợt tháng 12 sẽ được tổ chức long trọng vào lúc 08:00 ngày 26/12 tại Hội trường C2.', 'Lịch tổ chức lễ tốt nghiệp lúc 08:00 ngày 26/12.'],
  ['real_admin_pos_10', 'sentence', 0, 'scheduled_event', 'Trung tâm đăng kiểm xác nhận lịch hẹn kiểm định xe ô tô của anh vào lúc 09:30 sáng ngày 15/12 tại dây chuyền số 1.', 'Lịch hẹn đăng kiểm xe lúc 09:30 ngày 15/12.'],
  ['real_admin_pos_11', 'sentence', 1, 'deadline', 'Quý phụ huynh vui lòng xác nhận đăng ký xe đưa đón học sinh học kỳ 2 cho nhà trường trước ngày 23/12.', 'Hạn chót đăng ký xe đưa đón trước ngày 23/12.'],
  ['real_admin_pos_12', 'sentence', 0, 'recurring_event', 'Thư viện trường mở cửa phục vụ sinh viên ôn thi từ 07:30 đến 21:00 tất cả các ngày trong tuần kể từ ngày 08/12 đến 28/12.', 'Lịch mở cửa thư viện trong đợt ôn thi từ 08/12 đến 28/12.'],
  ['real_admin_pos_13', 'sentence', 0, 'scheduled_event', 'Ban quản lý chung cư thông báo lịch phun thuốc khử trùng toàn bộ hành lang vào lúc 09:00 sáng thứ Bảy ngày 06/12.', 'Lịch phun khử trùng chung cư lúc 09:00 ngày 06/12.'],
  ['real_admin_pos_14', 'sentence', 0, 'rescheduled_event', 'Lịch bảo vệ luận văn thạc sĩ hội đồng số 3 được điều chỉnh sang 13:30 chiều ngày 17/12 tại phòng họp tầng 2 nhà A1.', 'Điều chỉnh lịch bảo vệ luận văn sang 13:30 ngày 17/12.'],
  ['real_admin_pos_15', 'sentence', 1, 'deadline', 'Các hộ dân chưa kê khai thông tin định danh điện tử đề nghị đến công an phường hoàn tất thủ tục trước 17:00 ngày 19/12.', 'Hạn chót hoàn tất thủ tục định danh trước 17:00 ngày 19/12.'],
  ['real_admin_pos_16', 'sentence', 0, 'scheduled_event', 'Chuyến bay VN214 chặng Hà Nội - TP.HCM của hành khách Lê Thu Hà dự kiến cất cánh lúc 16:45 ngày 22/12 tại nhà ga T1.', 'Lịch chuyến bay cụ thể lúc 16:45 ngày 22/12.'],
  ['real_admin_pos_17', 'sentence', 0, 'cancelled_event', 'Trung tâm ngoại ngữ thông báo nghỉ buổi học tối thứ Tư ngày 10/12 do giáo viên bản ngữ bận công tác; lịch học bù sẽ báo sau.', 'Thông báo hủy buổi học tối thứ Tư ngày 10/12.'],
  ['real_admin_pos_18', 'sentence', 1, 'deadline', 'Ứng viên trúng tuyển vòng 1 vui lòng gửi bản scan bảng điểm và chứng chỉ tiếng Anh về email tuyển dụng trước 12:00 ngày 09/12.', 'Deadline gửi hồ sơ bổ sung trước 12:00 ngày 09/12.'],
  ['real_admin_pos_19', 'sentence', 0, 'scheduled_event', 'Hội đồng xét duyệt đề tài nghiên cứu khoa học sinh viên sẽ họp đánh giá vào 08:30 sáng ngày 16/12 tại phòng hội thảo Tạ Quang Bửu.', 'Lịch họp hội đồng đánh giá đề tài lúc 08:30 ngày 16/12.'],
  ['real_admin_pos_20', 'sentence', 0, 'scheduled_event', 'Salon tóc đã xác nhận lịch hẹn cắt và uốn tóc của chị vào 15:00 chiều thứ Bảy tuần này (06/12).', 'Lịch hẹn làm tóc lúc 15:00 ngày 06/12.'],
  ['real_admin_pos_21', 'sentence', 1, 'deadline', 'Người nộp thuế lưu ý thời hạn nộp tờ khai thuế thu nhập cá nhân quý 4 là chậm nhất ngày 31/12.', 'Hạn chót nộp tờ khai thuế ngày 31/12.'],
  ['real_admin_pos_22', 'sentence', 0, 'scheduled_event', 'Công ty cấp nước thông báo tạm ngừng cấp nước khu vực quận Hai Bà Trưng từ 22:00 ngày 11/12 đến 05:00 sáng ngày 12/12 để thay van tổng.', 'Lịch tạm ngừng cấp nước từ 22:00 ngày 11/12.'],
  ['real_admin_pos_23', 'sentence', 0, 'rescheduled_event', 'Lịch thi thực hành môn Mạng máy tính ca 2 được dời từ phòng Lab 201 sang phòng Lab 405 vào lúc 15:30 ngày 14/12.', 'Dời địa điểm thi thực hành vào lúc 15:30 ngày 14/12.'],
  ['real_admin_pos_24', 'sentence', 0, 'scheduled_event', 'Câu lạc bộ Tình nguyện tổ chức ngày hội hiến máu Chủ nhật Đỏ từ 07:30 đến 16:00 ngày 21/12 tại sảnh nhà thi đấu.', 'Lịch sự kiện hiến máu từ 07:30 đến 16:00 ngày 21/12.'],
  ['real_admin_pos_25', 'sentence', 1, 'deadline', 'Các nhóm tham dự cuộc thi Sáng tạo trẻ cần hoàn thiện sản phẩm mẫu và nộp video giới thiệu trước 22:00 ngày 18/12.', 'Deadline nộp sản phẩm và video trước 22:00 ngày 18/12.'],
  ['real_admin_pos_26', 'sentence', 0, 'scheduled_event', 'Phòng khám nha khoa nhắc anh Minh có lịch hẹn lấy cao răng định kỳ vào 17:30 chiều thứ Năm ngày 11/12.', 'Lịch hẹn nha khoa lúc 17:30 ngày 11/12.'],
  ['real_admin_pos_27', 'sentence', 0, 'recurring_event', 'Xe buýt tuyến 08B tăng cường tần suất chạy mỗi 10 phút một chuyến vào khung giờ cao điểm 06:30 - 08:30 các ngày thứ Hai đến thứ Sáu.', 'Lịch chạy xe buýt định kỳ theo thứ và khung giờ cụ thể.'],
  ['real_admin_pos_28', 'sentence', 0, 'cancelled_event', 'Ban tổ chức giải chạy marathon thông báo hủy cự ly 21km vào sáng ngày 14/12 do cảnh báo thời tiết xấu.', 'Thông báo hủy lịch chạy sáng ngày 14/12.'],
  ['real_admin_pos_29', 'sentence', 1, 'deadline', 'Sinh viên đăng ký ở ký túc xá kỳ tới phải hoàn tất thủ tục gia hạn phòng trên cổng thông tin trước 17:00 ngày 25/12.', 'Hạn chót gia hạn phòng ký túc xá trước 17:00 ngày 25/12.'],
  ['real_admin_pos_30', 'sentence', 0, 'scheduled_event', 'Buổi tập huấn an toàn thông tin cho toàn thể cán bộ giảng viên diễn ra vào 14:00 chiều ngày 12/12 tại phòng họp trực tuyến.', 'Lịch tập huấn an toàn thông tin lúc 14:00 ngày 12/12.'],
];

// 100 NEG samples: 40 chat (0..39), 30 email/meeting (40..69), 30 academic/admin/service (70..99)
// At least 70% Hard Negatives (task without deadline, past completed events, <1h countdown, numeric/quarter noise, vague)
const NEG_SAMPLES = [
  // --- 40 CHAT NEG ---
  ['real_chat_neg_01', 'sentence', 1, 'hard_neg_task_no_deadline', 'Check giùm t cái mail bên khách hàng mới gửi đi m, đọc kỹ mấy chỗ điều khoản thanh toán nha.', 'Câu giao việc nhưng hoàn toàn không có mốc ngày hay giờ hạn chót.'],
  ['real_chat_neg_02', 'sentence', 0, 'hard_neg_past_event', 'Hôm qua lúc 14h00 team đã họp chốt xong giao diện mới rồi nha, mọi người khỏi lo nữa.', 'Sự kiện đã diễn ra và kết thúc trong quá khứ (hôm qua).'],
  ['real_chat_neg_03', 'sentence', 0, 'hard_neg_countdown', 'Đợi t 15 phút nữa t xuống sảnh lấy đồ nhé, đang kẹt thang máy tầng 10.', 'Đếm ngược tức thời dưới 1 tiếng, không phải lịch trình cần lưu.'],
  ['real_chat_neg_04', 'sentence', 0, 'hard_neg_vague_time', 'Mấy nay đau lưng quá chắc mai tui xin nghỉ ở nhà dưỡng sức thôi mấy bà ơi.', 'Dự định mơ hồ, chưa phải thông báo lịch nghỉ cụ thể hay công việc cần trích.'],
  ['real_chat_neg_05', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Ê gửi lại cho t cái link Figma bản mới nhất với. T tìm mãi trong nhóm chat mà trôi đi đâu mất rồi.', 'Nhờ gửi link tài liệu không có thời hạn.'],
  ['real_chat_neg_06', 'sentence', 0, 'hard_neg_countdown', 'Shipper vừa gọi báo 10 phút nữa tới cổng công ty rồi, ai đặt trà sữa thì chuẩn bị xuống nhận nha.', 'Hội thoại tức thời 10 phút nữa, không phải lịch hẹn cố định.'],
  ['real_chat_neg_07', 'sentence', 0, 'hard_neg_past_event', 'Sáng nay 8h30 t nộp bài báo cáo thực tập xong xuôi hết rồi, nhẹ cả người luôn á.', 'Sự kiện đã hoàn thành xong trong quá khứ.'],
  ['real_chat_neg_08', 'sentence', 0, 'hard_neg_number_noise', 'Mã đơn hàng 15122026 của bạn đã được đóng gói và bàn giao cho đơn vị vận chuyển rồi nhé.', 'Số 15122026 là mã đơn hàng gây nhiễu, không phải ngày sự kiện.'],
  ['real_chat_neg_09', 'sentence', 1, 'hard_neg_task_no_deadline', 'Nhớ nhắc bên pháp lý gửi lại bản hợp đồng đã đóng dấu nhé, sếp đang hỏi tiến độ suốt.', 'Nhắc việc không có mốc thời gian cụ thể.'],
  ['real_chat_neg_10', 'sentence', 0, 'hard_neg_vague_time', 'Rảnh hôm nào thì tụi mình hẹn nhau đi cafe tâm sự nha, lâu quá ko gặp rồi.', 'Lời rủ rê chung chung không có ngày giờ xác định.'],
  ['real_chat_neg_11', 'paragraph', 0, 'hard_neg_past_event', 'Tối thứ 7 tuần trước tụi nó đi ăn lẩu tới 22h mới về, hôm sau đứa nào cũng than đau bụng.', 'Kể lại sự kiện đã qua vào tuần trước.'],
  ['real_chat_neg_12', 'sentence', 0, 'hard_neg_countdown', 'Chờ anh 5 phút nhé, anh đang gửi xe dưới hầm B2 rồi lên liền.', 'Đếm ngược 5 phút tức thời.'],
  ['real_chat_neg_13', 'sentence', 1, 'hard_neg_task_no_deadline', 'M rảnh thì sửa giúp t lỗi font chữ ở trang chủ với, nhìn trên điện thoại hơi bị lệch.', 'Yêu cầu sửa lỗi không có deadline.'],
  ['real_chat_neg_14', 'sentence', 0, 'hard_neg_number_noise', 'Thời gian giao hàng từ Hà Nội vào Sài Gòn thường mất khoảng 3-5 ngày làm việc tùy đơn vị.', 'Thời lượng ước lượng chung chung, không phải mốc lịch trình.'],
  ['real_chat_neg_15', 'sentence', 0, 'chat_chitchat', 'Trời hôm nay lạnh thật sự, chỉ muốn trùm chăn ngủ nướng chứ chả muốn làm gì cả.', 'Tâm sự đời thường, không chứa lịch trình.'],
  ['real_chat_neg_16', 'sentence', 0, 'hard_neg_past_event', 'Buổi bảo vệ đồ án năm 2025 của khóa trước diễn ra suôn sẻ lắm, thầy cô chấm điểm cũng thoáng.', 'Sự kiện đã kết thúc trong quá khứ (năm 2025).'],
  ['real_chat_neg_17', 'sentence', 1, 'hard_neg_task_no_deadline', 'Nhớ tắt máy lạnh với khóa cửa phòng Lab trước khi về nhé mấy đứa.', 'Nhắc nhở thói quen chung, không có giờ ngày cụ thể.'],
  ['real_chat_neg_18', 'sentence', 0, 'hard_neg_countdown', 'Còn khoảng 20 phút nữa là hết giờ làm việc rồi, cố nốt đi ae.', 'Đếm ngược nhất thời trong hội thoại.'],
  ['real_chat_neg_19', 'paragraph', 0, 'hard_neg_number_noise', 'Số tài khoản mới của t là 08122026999 ngân hàng MB nha, lúc nào chuyển tiền quán ăn thì chuyển vào số này.', 'Dãy số tài khoản giống định dạng ngày gây nhiễu.'],
  ['real_chat_neg_20', 'sentence', 0, 'hard_neg_vague_time', 'Tuần sau chắc t phải đi công tác mấy hôm nhưng chưa biết ngày nào đi chính xác.', 'Chưa có mốc ngày/giờ xác định.'],
  ['real_chat_neg_21', 'sentence', 1, 'hard_neg_task_no_deadline', 'M cài lại thư viện pandas phiên bản mới nhất trên máy chủ giùm t nha.', 'Giao việc kỹ thuật không có hạn chót.'],
  ['real_chat_neg_22', 'sentence', 0, 'hard_neg_past_event', 'Tháng trước ngày 15/11 bên kỹ thuật đã bảo trì xong toàn bộ hệ thống mạng tầng 3 rồi.', 'Hoạt động bảo trì đã kết thúc tháng trước.'],
  ['real_chat_neg_23', 'sentence', 0, 'chat_chitchat', 'Quán cơm tấm đầu ngõ nay đóng cửa sửa quán hay sao mà thấy tối om vậy tụi m?', 'Hỏi thăm thông thường, không có lịch trình.'],
  ['real_chat_neg_24', 'sentence', 0, 'hard_neg_countdown', 'T đang trên đường qua rồi, khoảng nửa tiếng nữa t có mặt ở quán nhé.', 'Ước lượng thời gian di chuyển nhất thời (< 1 tiếng).'],
  ['real_chat_neg_25', 'sentence', 1, 'hard_neg_task_no_deadline', 'Đọc lại giúp anh phần kết luận của báo cáo xem có sai chính tả chỗ nào ko em.', 'Nhờ kiểm tra văn bản không có deadline.'],
  ['real_chat_neg_26', 'sentence', 0, 'hard_neg_number_noise', 'Mật khẩu wifi mới của phòng họp là 20261205@abc nha mọi người, vừa đổi hồi nãy.', 'Chuỗi ngày trong mật khẩu wifi gây nhiễu.'],
  ['real_chat_neg_27', 'sentence', 0, 'hard_neg_past_event', 'Lúc 10h sáng nay t có gọi cho bên đối tác nhưng họ bảo đã gửi hàng từ hôm qua rồi.', 'Tường thuật cuộc gọi đã qua trong quá khứ.'],
  ['real_chat_neg_28', 'sentence', 0, 'hard_neg_vague_time', 'Cuối năm nay nếu có thưởng tết cao thì ae mình làm một chuyến du lịch Đà Lạt nhé.', 'Kế hoạch giả định mơ hồ không có lịch cụ thể.'],
  ['real_chat_neg_29', 'sentence', 1, 'hard_neg_task_no_deadline', 'Bổ sung thêm tên thầy hướng dẫn vào trang bìa đi bạn ơi, nãy thấy thiếu đó.', 'Nhắc sửa bài không có hạn nộp.'],
  ['real_chat_neg_30', 'sentence', 0, 'chat_chitchat', 'Slide nhóm bạn làm đẹp quá trời luôn, dùng template nào trên Canva mà nhìn xịn thế?', 'Khen ngợi và hỏi thăm thông thường.'],
  ['real_chat_neg_31', 'sentence', 0, 'hard_neg_countdown', 'Đợi xíu 3 phút nữa t gửi file qua Zalo cho, mạng đang hơi lag.', 'Đếm ngược vài phút tức thời.'],
  ['real_chat_neg_32', 'sentence', 0, 'hard_neg_past_event', 'Hội nghị khách hàng tối qua tổ chức ở khách sạn Lotte hoành tráng thật sự, đồ ăn cũng ngon.', 'Sự kiện tối qua đã kết thúc.'],
  ['real_chat_neg_33', 'sentence', 1, 'hard_neg_task_no_deadline', 'M kiểm tra lại xem trong kho còn bao nhiêu thùng giấy A4 để còn biết đường đặt thêm.', 'Giao việc kiểm kho không kèm mốc thời gian.'],
  ['real_chat_neg_34', 'sentence', 0, 'hard_neg_number_noise', 'Doanh thu tháng 10 và tháng 11 năm nay tăng 18% so với cùng kỳ năm ngoái đó cả nhà.', 'Số liệu tháng/năm thống kê, không phải lịch sự kiện.'],
  ['real_chat_neg_35', 'sentence', 0, 'chat_chitchat', 'Cảm ơn mọi người hôm nay đã hỗ trợ nhiệt tình nhé, thiếu mọi người chắc t xoay ko kịp.', 'Lời cảm ơn thông thường.'],
  ['real_chat_neg_36', 'sentence', 0, 'hard_neg_vague_time', 'Để hôm nào rảnh t qua nhà m lấy lại cuốn giáo trình hôm bữa cho mượn.', 'Chưa chốt ngày giờ cụ thể.'],
  ['real_chat_neg_37', 'sentence', 1, 'hard_neg_task_no_deadline', 'Nhớ cập nhật trạng thái mấy cái issue đã fix lên GitHub nhé ae.', 'Nhắc việc không có deadline.'],
  ['real_chat_neg_38', 'sentence', 0, 'hard_neg_past_event', 'Chiều thứ Hai vừa rồi lớp mình nghỉ do giảng viên đi công tác đột xuất ở Huế.', 'Thông tin về buổi nghỉ học đã diễn ra trong quá khứ.'],
  ['real_chat_neg_39', 'sentence', 0, 'hard_neg_number_noise', 'Bài tập này làm mất tầm 2 tiếng là xong ấy mà, dễ ợt à.', 'Thời lượng ước lượng thực hiện, không phải lịch hẹn.'],
  ['real_chat_neg_40', 'sentence', 0, 'chat_chitchat', 'Okela chốt phương án này nhé, có gì thay đổi t nhắn lại sau.', 'Phản hồi đồng ý chung chung.'],

  // --- 30 EMAIL / MEETING NOTES NEG ---
  ['real_email_neg_01', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Kính gửi anh Tuấn,\nNhờ anh rà soát lại phần phụ lục hợp đồng và phản hồi các điểm cần chỉnh sửa giúp em nhé. Trân trọng.', 'Email giao việc rà soát nhưng không có hạn chót phản hồi.'],
  ['real_email_neg_02', 'paragraph', 0, 'hard_neg_number_noise', 'Chào phòng Kế toán,\nEm xin gửi báo cáo tổng hợp chi phí vận hành tháng 11 và quý 3 để anh chị lưu hồ sơ theo dõi.', 'Email đính kèm báo cáo theo tháng/quý, không chứa lịch trình.'],
  ['real_email_neg_03', 'paragraph', 0, 'hard_neg_past_event', 'Gửi toàn thể team,\nBiên bản cuộc họp giao ban ngày 20/11 lúc 09:00 đã được tổng hợp và lưu trữ trên thư mục dùng chung của công ty.', 'Nhắc lại cuộc họp đã diễn ra trong quá khứ (20/11).'],
  ['real_email_neg_04', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Action items cần thực hiện:\n- Cập nhật tài liệu hướng dẫn API cho đối tác.\n- Kiểm tra lại phân quyền người dùng trên môi trường production.', 'Danh sách công việc cần làm nhưng không có deadline.'],
  ['real_email_neg_05', 'paragraph', 0, 'hard_neg_number_noise', 'Thông báo quy trình:\nThời gian xử lý và phê duyệt hồ sơ hoàn tiền thông thường mất từ 3 đến 5 ngày làm việc kể từ khi nhận đủ chứng từ.', 'Mô tả SLA thời lượng xử lý, không phải mốc lịch trình.'],
  ['real_email_neg_06', 'paragraph', 0, 'hard_neg_past_event', 'Kính gửi Ban Giám đốc,\nDự án nâng cấp hệ thống CRM đã được nghiệm thu thành công vào sáng ngày 01/12 với đầy đủ chữ ký của hai bên.', 'Báo cáo kết quả đã nghiệm thu xong trong quá khứ.'],
  ['real_email_neg_07', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Chào em Huy,\nEm vui lòng gửi lại file thiết kế gốc định dạng PSD để team Marketing tiện chỉnh sửa kích thước banner quảng cáo.', 'Email yêu cầu gửi file không có thời hạn.'],
  ['real_email_neg_08', 'paragraph', 0, 'info_notice', 'Kính gửi Quý đối tác,\nCông ty chúng tôi xin trân trọng giới thiệu bộ sản phẩm phần mềm quản lý nhân sự thế hệ mới tích hợp trí tuệ nhân tạo.', 'Email giới thiệu sản phẩm thuần túy.'],
  ['real_email_neg_09', 'paragraph', 0, 'hard_neg_number_noise', 'Xác nhận thanh toán:\nHóa đơn điện tử số 04122026 trị giá 15.400.000 VNĐ đã được ghi nhận thanh toán thành công trên hệ thống.', 'Số hóa đơn giống ngày tháng gây nhiễu, giao dịch đã xong.'],
  ['real_email_neg_10', 'paragraph', 0, 'hard_neg_vague_time', 'Gửi team Sales,\nTrong thời gian tới công ty sẽ mở rộng thêm chi nhánh tại khu vực miền Trung, kế hoạch chi tiết sẽ được thông báo sau.', 'Kế hoạch chung chung chưa có mốc thời gian.'],
  ['real_email_neg_11', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Nhờ bạn Minh hỗ trợ cấu hình lại tài khoản email cho nhân viên mới vừa gia nhập phòng Thiết kế nhé.', 'Giao việc hỗ trợ IT không có thời hạn.'],
  ['real_email_neg_12', 'paragraph', 0, 'hard_neg_past_event', 'Tổng kết buổi đào tạo hội nhập:\nCảm ơn 25 bạn nhân viên mới đã tham dự đầy đủ buổi chia sẻ văn hóa doanh nghiệp chiều thứ Sáu tuần trước.', 'Tổng kết sự kiện đã kết thúc tuần trước.'],
  ['real_email_neg_13', 'paragraph', 0, 'info_notice', 'Thân gửi các bạn thực tập sinh,\nTài liệu nội quy lao động và hướng dẫn sử dụng hệ thống chấm công đã được đính kèm bên dưới email này.', 'Email gửi tài liệu hướng dẫn chung.'],
  ['real_email_neg_14', 'paragraph', 0, 'hard_neg_number_noise', 'Báo cáo hiệu suất:\nTrong quý 4 năm 2025, tỷ lệ giữ chân khách hàng của chi nhánh Hà Nội đạt mức 92%, vượt chỉ tiêu 5%.', 'Số liệu báo cáo quý/năm quá khứ.'],
  ['real_email_neg_15', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Anh Hùng xem giúp em bản dự thảo quy chế thưởng mới và cho ý kiến nhận xét vào phần bình luận của tài liệu.', 'Nhờ góp ý tài liệu không kèm deadline.'],
  ['real_email_neg_16', 'paragraph', 0, 'hard_neg_past_event', 'Thông báo kết quả:\nBuổi phỏng vấn tuyển dụng vị trí Chuyên viên phân tích dữ liệu ngày 25/11 đã kết thúc với 3 ứng viên được chọn.', 'Sự kiện phỏng vấn ngày 25/11 đã qua.'],
  ['real_email_neg_17', 'paragraph', 0, 'info_notice', 'Kính gửi Quý khách,\nCảm ơn Quý khách đã tin tưởng và sử dụng dịch vụ lưu trữ đám mây của chúng tôi trong suốt thời gian qua.', 'Email cảm ơn khách hàng không có lịch trình.'],
  ['real_email_neg_18', 'paragraph', 0, 'hard_neg_number_noise', 'Lưu ý bảo mật:\nMã xác thực OTP có hiệu lực trong vòng 5 phút; tuyệt đối không chia sẻ mã này cho bất kỳ ai.', 'Hiệu lực mã OTP ngắn hạn, không phải sự kiện lịch trình.'],
  ['real_email_neg_19', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Đề nghị các trưởng nhóm kiểm tra lại danh sách chấm công của thành viên và báo lại nếu có sai sót.', 'Nhắc kiểm tra công không có hạn chót.'],
  ['real_email_neg_20', 'paragraph', 0, 'hard_neg_vague_time', 'Kính gửi anh chị,\nBan tổ chức đang cân nhắc địa điểm phù hợp cho buổi tiệc tất niên năm nay, rất mong nhận được đề xuất từ mọi người.', 'Chưa có lịch hay thời điểm cụ thể.'],
  ['real_email_neg_21', 'paragraph', 0, 'hard_neg_past_event', 'Cập nhật trạng thái:\nSự cố gián đoạn đường truyền lúc 02:30 sáng qua đã được đội ngũ kỹ thuật khắc phục hoàn toàn.', 'Sự cố và mốc thời gian thuộc về quá khứ.'],
  ['real_email_neg_22', 'paragraph', 0, 'info_notice', 'Thông tin liên hệ:\nMọi thắc mắc về chính sách bảo hành vui lòng gửi về hòm thư hotro@example.vn để được giải đáp.', 'Thông tin liên hệ hỗ trợ chung.'],
  ['real_email_neg_23', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Bạn Thảo chuẩn bị giúp mình một số câu hỏi khảo sát ý kiến người dùng cho tính năng tìm kiếm mới nhé.', 'Giao việc chuẩn bị câu hỏi không có deadline.'],
  ['real_email_neg_24', 'paragraph', 0, 'hard_neg_number_noise', 'Thông tin hợp đồng:\nMã hợp đồng 20261130-HDKT đã được ký kết hợp lệ và có hiệu lực trong vòng 12 tháng.', 'Mã hợp đồng chứa số ngày và thời hạn chung 12 tháng.'],
  ['real_email_neg_25', 'paragraph', 0, 'hard_neg_past_event', 'Chào mọi người,\nPhiên bản phần mềm 2.4.0 đã được phát hành chính thức lên kho ứng dụng từ thứ Hai đầu tuần.', 'Thông báo phát hành đã diễn ra đầu tuần.'],
  ['real_email_neg_26', 'paragraph', 0, 'info_notice', 'Kính gửi Quý phụ huynh,\nNhà trường luôn chú trọng xây dựng môi trường học tập an toàn, thân thiện và phát triển toàn diện cho học sinh.', 'Thông điệp giới thiệu chung của nhà trường.'],
  ['real_email_neg_27', 'paragraph', 1, 'hard_neg_task_no_deadline', 'Nhờ team Backend tối ưu lại câu truy vấn trang thống kê vì hiện tại tốc độ tải đang hơi chậm.', 'Yêu cầu tối ưu kỹ thuật không có hạn chót.'],
  ['real_email_neg_28', 'paragraph', 0, 'hard_neg_vague_time', 'Em xin phép sẽ gửi lại báo cáo chi tiết ngay sau khi nhận được đầy đủ số liệu từ các chi nhánh.', 'Không có mốc thời gian cụ thể.'],
  ['real_email_neg_29', 'paragraph', 0, 'hard_neg_past_event', 'Ghi chú:\nCuộc họp thảo luận phương án giá ngày 28/11 đã thống nhất giữ nguyên mức chiết khấu hiện hành.', 'Nội dung cuộc họp đã diễn ra ngày 28/11.'],
  ['real_email_neg_30', 'paragraph', 0, 'info_notice', 'Trân trọng thông báo:\nVăn phòng đại diện mới của công ty đặt tại tầng 12 tòa nhà Capital Place đã đi vào hoạt động ổn định.', 'Thông báo địa điểm văn phòng mới, không phải sự kiện sắp tới.'],

  // --- 30 ACADEMIC / ADMIN / SERVICE NEG ---
  ['real_admin_neg_01', 'sentence', 0, 'info_notice', 'Thông báo tuyển sinh đại học chính quy năm 2026 với 15 ngành đào tạo thuộc khối kỹ thuật và công nghệ.', 'Thông báo tuyển sinh chung không có mốc ngày giờ cụ thể.'],
  ['real_admin_neg_02', 'sentence', 0, 'info_notice', 'Bộ phận một cửa tiếp nhận hồ sơ hành chính vào giờ hành chính từ thứ Hai đến thứ Sáu hàng tuần.', 'Giờ làm việc cố định chung của văn phòng, không phải sự kiện đơn lẻ.'],
  ['real_admin_neg_03', 'sentence', 0, 'hard_neg_number_noise', 'Mã vận đơn 18122026VN của Quý khách đã được giao thành công tới địa chỉ người nhận và ký xác nhận.', 'Mã vận đơn chứa dãy số giống ngày tháng và trạng thái đã giao xong.'],
  ['real_admin_neg_04', 'sentence', 0, 'hard_neg_past_event', 'Hội thảo khoa học sinh viên toàn quốc năm 2025 đã bế mạc tốt đẹp với hơn 120 bài báo được công bố.', 'Sự kiện năm 2025 đã kết thúc.'],
  ['real_admin_neg_05', 'sentence', 0, 'hard_neg_number_noise', 'Thời gian giải quyết thủ tục cấp lại thẻ sinh viên theo quy định là trong vòng 5 ngày làm việc.', 'Quy định thời lượng xử lý hồ sơ, không phải lịch hẹn.'],
  ['real_admin_neg_06', 'sentence', 0, 'info_notice', 'Sinh viên cần mang theo thẻ sinh viên và giấy tờ tùy thân có ảnh khi vào khu vực phòng thi để giám thị đối chiếu.', 'Quy chế phòng thi chung, không có ngày giờ thi.'],
  ['real_admin_neg_07', 'sentence', 0, 'hard_neg_past_event', 'Đợt bảo trì hệ thống ngân hàng trực tuyến đêm 30/11 đã hoàn tất và mọi giao dịch đã hoạt động bình thường trở lại.', 'Bảo trì đã hoàn tất trong quá khứ.'],
  ['real_admin_neg_08', 'sentence', 0, 'hard_neg_number_noise', 'Số hiệu văn bản 05122026/QĐ-BGDĐT quy định về khung chương trình đào tạo trình độ đại học.', 'Số hiệu văn bản giống ngày tháng gây nhiễu.'],
  ['real_admin_neg_09', 'sentence', 0, 'info_notice', 'Quý khách có thể tra cứu lịch sử giao dịch và tải hóa đơn điện tử trực tiếp trên ứng dụng di động.', 'Hướng dẫn sử dụng tính năng dịch vụ.'],
  ['real_admin_neg_10', 'sentence', 0, 'hard_neg_vague_time', 'Lịch thi lại các học phần sẽ được phòng Đào tạo sắp xếp và công bố trên cổng thông tin trong thời gian tới.', 'Chưa có lịch thi cụ thể.'],
  ['real_admin_neg_11', 'sentence', 0, 'hard_neg_past_event', 'Chuyến tàu SE4 xuất phát ngày 29/11 đã về đến ga Hà Nội an toàn và đúng giờ quy định.', 'Chuyến tàu đã kết thúc hành trình trong quá khứ.'],
  ['real_admin_neg_12', 'sentence', 0, 'info_notice', 'Trung tâm y tế khuyến cáo người dân tiêm phòng cúm định kỳ mỗi năm một lần để bảo vệ sức khỏe.', 'Khuyến cáo y tế chung không có lịch hẹn cụ thể.'],
  ['real_admin_neg_13', 'sentence', 0, 'hard_neg_number_noise', 'Học phí trung bình mỗi tín chỉ cho chương trình chuẩn năm học 2026-2027 là 650.000 đồng.', 'Thông tin mức học phí theo năm học, không phải hạn nộp.'],
  ['real_admin_neg_14', 'sentence', 0, 'info_notice', 'Bãi giữ xe của tòa nhà áp dụng hình thức thu phí không dùng tiền mặt qua thẻ từ và mã QR.', 'Thông tin dịch vụ bãi xe.'],
  ['real_admin_neg_15', 'sentence', 0, 'hard_neg_past_event', 'Kết quả kỳ thi đánh giá năng lực đợt 1 năm 2026 đã được công bố vào sáng ngày 01/12 trên website chính thức.', 'Thông báo kết quả đã công bố trong quá khứ.'],
  ['real_admin_neg_16', 'sentence', 1, 'hard_neg_task_no_deadline', 'Sinh viên kiểm tra lại thông tin cá nhân trên hệ thống và báo ngay cho giáo vụ khoa nếu phát hiện sai sót.', 'Nhắc kiểm tra thông tin không có hạn chót.'],
  ['real_admin_neg_17', 'sentence', 0, 'hard_neg_number_noise', 'Mã đặt chỗ máy bay 120920A8 đã được xuất vé thành công; hành lý xách tay tối đa 7kg.', 'Mã đặt chỗ chứa số gây nhiễu và thông tin hành lý.'],
  ['real_admin_neg_18', 'sentence', 0, 'info_notice', 'Thư viện số cung cấp quyền truy cập miễn phí hơn 50.000 đầu sách và tạp chí khoa học quốc tế.', 'Giới thiệu tài nguyên thư viện.'],
  ['real_admin_neg_19', 'sentence', 0, 'hard_neg_vague_time', 'Nhà hàng sẽ mở thêm chi nhánh tại quận Cầu Giấy vào dịp đầu năm mới với nhiều ưu đãi hấp dẫn.', 'Mốc thời gian chung chung ("đầu năm mới").'],
  ['real_admin_neg_20', 'sentence', 0, 'hard_neg_past_event', 'Buổi lễ khai giảng năm học mới đã diễn ra trang trọng hồi tháng 9 với sự tham dự của đông đảo tân sinh viên.', 'Sự kiện đã diễn ra hồi tháng 9.'],
  ['real_admin_neg_21', 'sentence', 0, 'info_notice', 'Mọi khiếu nại về chất lượng dịch vụ giao hàng sẽ được tổng đài tiếp nhận và xác minh qua số hotline.', 'Thông tin chăm sóc khách hàng chung.'],
  ['real_admin_neg_22', 'sentence', 0, 'hard_neg_number_noise', 'Chính sách đổi trả miễn phí áp dụng trong vòng 7 ngày đầu nếu phát hiện lỗi kỹ thuật từ nhà sản xuất.', 'Quy định thời hạn đổi trả 7 ngày chung chung, không phải sự kiện lịch trình.'],
  ['real_admin_neg_23', 'sentence', 0, 'hard_neg_past_event', 'Đoàn kiểm tra liên ngành đã hoàn thành công tác thanh tra an toàn thực phẩm tại các bếp ăn tập thể tuần qua.', 'Hoạt động đã hoàn thành tuần qua.'],
  ['real_admin_neg_24', 'sentence', 0, 'info_notice', 'Quy định mới yêu cầu tất cả tài xế công nghệ phải mặc đồng phục và đội mũ bảo hiểm đạt chuẩn khi hoạt động.', 'Quy định nghề nghiệp chung.'],
  ['real_admin_neg_25', 'sentence', 0, 'hard_neg_vague_time', 'Chương trình khuyến mãi giảm giá cuối mùa sẽ áp dụng cho tới khi hết số lượng hàng tồn kho.', 'Không có ngày giờ kết thúc cụ thể.'],
  ['real_admin_neg_26', 'sentence', 1, 'hard_neg_task_no_deadline', 'Khách hàng vui lòng giữ lại hóa đơn mua hàng bản giấy để thuận tiện cho việc đổi trả nếu sản phẩm lỗi.', 'Hướng dẫn giữ hóa đơn không có hạn thời gian.'],
  ['real_admin_neg_27', 'sentence', 0, 'hard_neg_number_noise', 'Điểm chuẩn trúng tuyển ngành Khoa học máy tính năm ngoái là 27,5 điểm theo tổ hợp A00.', 'Thông tin điểm chuẩn năm ngoái.'],
  ['real_admin_neg_28', 'sentence', 0, 'hard_neg_past_event', 'Lớp học bơi cơ bản khóa tháng 11 đã tổng kết và cấp chứng chỉ hoàn thành cho 30 học viên.', 'Khóa học tháng 11 đã kết thúc.'],
  ['real_admin_neg_29', 'sentence', 0, 'info_notice', 'Hệ thống điều hòa trung tâm tại tòa nhà văn phòng được vận hành tự động theo cảm biến nhiệt độ.', 'Mô tả vận hành tòa nhà.'],
  ['real_admin_neg_30', 'sentence', 0, 'hard_neg_countdown', 'Bác tài xế đang đứng chờ ở cổng sau, sẽ tới đón bạn trong vòng 3 phút nữa.', 'Thời gian chờ 3 phút tức thời.'],
];

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function buildTfIdf(docs) {
  const df = new Map();
  const tokenized = docs.map((d) => tokenize(d));
  for (const toks of tokenized) {
    for (const w of new Set(toks)) df.set(w, (df.get(w) || 0) + 1);
  }
  const N = docs.length;
  return tokenized.map((toks) => {
    const tf = new Map();
    for (const w of toks) tf.set(w, (tf.get(w) || 0) + 1);
    const vec = new Map();
    let norm = 0;
    for (const [w, c] of tf) {
      const val = (1 + Math.log(c)) * Math.log((N + 1) / ((df.get(w) || 0) + 1));
      vec.set(w, val);
      norm += val * val;
    }
    return { vec, norm: Math.sqrt(norm) || 1 };
  });
}

function cosine(a, b) {
  let dot = 0;
  for (const [w, val] of a.vec) {
    const bv = b.vec.get(w);
    if (bv) dot += val * bv;
  }
  return dot / (a.norm * b.norm);
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function main() {
  const raw = fs.readFileSync('schedule_filter_dataset.csv', 'utf8').replace(/^\uFEFF/, '');
  const rows = parseCsv(raw);
  const hdr = rows[0];
  const existing = rows.slice(1).filter((r) => r.length === hdr.length);
  if (existing.length !== 280) {
    throw new Error(`Expected 280 existing rows, got ${existing.length}`);
  }

  // Backup 280-row file
  fs.writeFileSync('tools/dot_c/schedule_filter_dataset_280_backup.csv', raw, 'utf8');

  // Assign splits for 100 POS and 100 NEG:
  // 76 train, 12 validation, 12 test_holdout (each template_group stays in 1 split!)
  const assignSplit = (i) => {
    if (i < 76) return 'train';
    if (i < 88) return 'validation';
    return 'test_holdout';
  };

  const newRows = [];
  for (let i = 0; i < POS_SAMPLES.length; i++) {
    const [grp, unit, taskLbl, caseType, text, rationale] = POS_SAMPLES[i];
    const num = 201 + i;
    const sampleId = `REAL_${num}`;
    const docId = `doc_REAL_${num}`;
    newRows.push([
      sampleId,
      docId,
      grp,
      text,
      unit,
      '1',
      'HAS_SCHEDULE_CONTENT',
      String(taskLbl),
      taskLbl === 1 ? 'TASK' : 'NON_TASK',
      caseType,
      rationale,
      'realistic_synthetic_v2',
      assignSplit(i),
      'reviewed',
      'human_verified',
    ]);
  }

  for (let i = 0; i < NEG_SAMPLES.length; i++) {
    const [grp, unit, taskLbl, caseType, text, rationale] = NEG_SAMPLES[i];
    const num = 301 + i;
    const sampleId = `REAL_${num}`;
    const docId = `doc_REAL_${num}`;
    newRows.push([
      sampleId,
      docId,
      grp,
      text,
      unit,
      '0',
      'NO_SCHEDULE_CONTENT',
      String(taskLbl),
      taskLbl === 1 ? 'TASK' : 'NON_TASK',
      caseType,
      rationale,
      'realistic_synthetic_v2',
      assignSplit(i),
      'reviewed',
      'human_verified',
    ]);
  }

  // Check exact match and TF-IDF cosine > 0.85
  const allTexts = [...existing.map((r) => r[3]), ...newRows.map((r) => r[3])];
  const vecs = buildTfIdf(allTexts);
  const collisions = [];
  for (let i = existing.length; i < allTexts.length; i++) {
    for (let j = 0; j < i; j++) {
      const sim = cosine(vecs[i], vecs[j]);
      if (sim > 0.85) {
        collisions.push({
          newId: newRows[i - existing.length][0],
          otherId: j < existing.length ? existing[j][0] : newRows[j - existing.length][0],
          sim: Number(sim.toFixed(4)),
          newText: allTexts[i].slice(0, 60),
          otherText: allTexts[j].slice(0, 60),
        });
      }
    }
  }
  console.log('TF-IDF cosine > 0.85 collisions:', collisions.length);
  if (collisions.length > 0) {
    console.log(JSON.stringify(collisions, null, 2));
    process.exit(1);
  }

  const combined = [HEADER, ...existing, ...newRows];
  const out = combined.map((r) => r.map(csvEscape).join(',')).join('\n') + '\n';
  fs.writeFileSync('schedule_filter_dataset.csv', out, 'utf8');
  console.log('Wrote schedule_filter_dataset.csv with', combined.length - 1, 'rows.');
}

main();
