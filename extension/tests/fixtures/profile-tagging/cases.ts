/**
 * SINH TỰ ĐỘNG từ tests/testset/profile-tagging/cases.csv bởi convert.py —
 * KHÔNG sửa tay. Bộ case đã qua cổng duyệt (freeze v1, xem freeze.json).
 * Input mỗi case dựng lại đúng hợp đồng trong
 * tests/testset/profile-tagging/README.md: quote/documentTitle rỗng thì bỏ;
 * hồ sơ điền nốt mặc định để đủ kiểu Profile của src/shared/contracts.ts.
 */
import type { Profile } from '../../../src/shared/contracts';

/** Mốc cố định dùng chung với bộ mẫu Slice E: 22/10/2026 08:00 +07. */
export const PROFILE_TAGGING_NOW_ISO = '2026-10-22T01:00:00.000Z';

export interface ProfileTaggingInput {
  title: string;
  summary: string[];
  quote?: string;
  documentTitle?: string;
}

export interface ProfileTaggingCase {
  id: string;
  category: string;
  scenario: string;
  input: ProfileTaggingInput;
  profiles: Profile[];
  expected: string[];
}

export const PROFILE_TAGGING_CASES: ProfileTaggingCase[] = [
  { id: 'PT01', category: 'happy_name', scenario: 'Quote ghi tên đầy đủ in hoa, không dấu.', input: { title: 'Kế hoạch tuần 8', summary: [], quote: 'NGUYEN MINH AN sẽ có mặt lúc 8:00 ngày 3/12/2026.' }, profiles: [{ id: 'prf_an', name: 'Nguyễn Minh An', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_an'] },
  { id: 'PT02', category: 'happy_nickname', scenario: 'Tiêu đề dùng biệt danh, tên đầy đủ không xuất hiện.', input: { title: 'Tí họp nhóm lúc 8:00', summary: [] }, profiles: [{ id: 'prf_tung', name: 'Nguyễn Văn Tùng', role: '', org: '', email: '', nicknames: ['Tí'], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_tung'] },
  { id: 'PT03', category: 'happy_email', scenario: 'Quote chỉ nhắc địa chỉ email của người nhận.', input: { title: 'Nhắc nộp kế hoạch', summary: [], quote: 'Gửi bản kế hoạch về an.nguyen@uni.edu.vn trước 20/11.' }, profiles: [{ id: 'prf_an', name: 'Nguyễn Minh An', role: '', org: '', email: 'an.nguyen@uni.edu.vn', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_an'] },
  { id: 'PT04', category: 'multi_profile', scenario: 'Một quote nhắc tên đầy đủ của hai người.', input: { title: 'Báo cáo tiến độ', summary: [], quote: 'Trần Thị Bình và Nguyễn Minh An cùng trình bày chương trình lúc 9:00 ngày 2/11.' }, profiles: [{ id: 'prf_binh', name: 'Trần Thị Bình', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }, { id: 'prf_an', name: 'Nguyễn Minh An', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_an', 'prf_binh'] },
  { id: 'PT05', category: 'ranking', scenario: 'Một người có tên trong quote, một người chỉ có trong tiêu đề.', input: { title: 'Họp với Nguyễn Hoàng Nam về tiến độ', summary: [], quote: 'Võ Thị Hà xác nhận tham dự lúc 10:00.' }, profiles: [{ id: 'prf_nam', name: 'Nguyễn Hoàng Nam', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }, { id: 'prf_ha', name: 'Võ Thị Hà', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_ha', 'prf_nam'] },
  { id: 'PT06', category: 'keyword_fallback', scenario: 'Không có tín hiệu rõ ràng, chỉ có từ khoá.', input: { title: 'Thông báo khẩn', summary: [], quote: 'Ban chấp hành khoá họp lúc 18:00 hôm nay.' }, profiles: [{ id: 'prf_cuong', name: 'Lê Văn Cường', role: '', org: '', email: '', nicknames: [], keywords: ['ban chấp hành'], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_cuong'] },
  { id: 'PT07', category: 'negative_shared_keyword', scenario: 'Hai hồ sơ dùng chung một từ khoá xuất hiện trong quote.', input: { title: 'Lịch sinh hoạt', summary: [], quote: 'Câu lạc bộ robocon họp tối thứ Sáu.' }, profiles: [{ id: 'prf_binh', name: 'Trần Thị Bình', role: '', org: '', email: '', nicknames: [], keywords: ['câu lạc bộ'], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }, { id: 'prf_chi', name: 'Lê Thị Chi', role: '', org: '', email: '', nicknames: [], keywords: ['câu lạc bộ'], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: [] },
  { id: 'PT08', category: 'negative_diacritic_guard', scenario: 'Tên ngắn dễ nhầm với từ có dấu tương đương.', input: { title: 'Lịch cá nhân', summary: [], quote: 'Nhóm 4 ăn mừng xong đồ án lúc 19:00.' }, profiles: [{ id: 'prf_an', name: 'An', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: [] },
  { id: 'PT09', category: 'document_title', scenario: 'Tên hồ sơ chỉ xuất hiện trong tiêu đề tài liệu.', input: { title: 'Họp tổ chuyên môn', summary: [], quote: 'Họp tổ chuyên môn lúc 14:00 tại phòng B204.', documentTitle: 'Lịch công tác tháng 12 - Phạm Quốc Dũng' }, profiles: [{ id: 'prf_dung', name: 'Phạm Quốc Dũng', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_dung'] },
  { id: 'PT10', category: 'strong_beats_weak', scenario: 'Một hồ sơ có tên trong tóm tắt, một hồ sơ chỉ có từ khoá trong quote.', input: { title: 'Sinh hoạt chuyên đề cuối tháng', summary: ['Võ Thị Hà phụ trách phần trình bày'], quote: 'Câu lạc bộ robotics tập luyện chiều thứ Bảy.' }, profiles: [{ id: 'prf_nam', name: 'Nguyễn Hoàng Nam', role: '', org: '', email: '', nicknames: [], keywords: ['robotics'], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }, { id: 'prf_ha', name: 'Võ Thị Hà', role: '', org: '', email: '', nicknames: [], keywords: [], notes: '', createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }], expected: ['prf_ha'] }
];
