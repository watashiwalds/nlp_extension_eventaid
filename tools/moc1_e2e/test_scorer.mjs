import assert from 'node:assert/strict';
import { scoreDocumentEvents, percentileLinear, median } from './moc1_scorer.mjs';

// 1. Test date-only (missing: ['time']) -> rejects invented time, accepts date-only
const docDateOnly = {
  doc_id: 'T1',
  gold_events: [{
    event_id: 'T1-E1',
    title_canonical: 'Đăng ký nguyện vọng Thực tập Doanh nghiệp',
    required_keyword_groups: [['dang ky'], ['thuc tap']],
    change_type: 'new',
    expected_start_date: '2026-12-04',
    expected_start_time: null,
    missing_in_source: ['time'],
  }],
};
const resGoodDateOnly = scoreDocumentEvents(docDateOnly, 'FORWARD', [{
  title: 'Đăng ký nguyện vọng thực tập doanh nghiệp',
  start: { value: null, date: '2026-12-04', raw: '04/12/2026' },
  summary: [],
  uncertain: ['gio_chua_ro'],
}]);
assert.equal(resGoodDateOnly.tp, 1);
assert.equal(resGoodDateOnly.fp, 0);

const resInventedTime = scoreDocumentEvents(docDateOnly, 'FORWARD', [{
  title: 'Đăng ký nguyện vọng thực tập doanh nghiệp',
  start: { value: '2026-12-04T08:00', date: null, raw: '04/12/2026' },
  summary: [],
  uncertain: [],
}]);
assert.equal(resInventedTime.tp, 0);
assert.equal(resInventedTime.fp, 1);
assert.equal(resInventedTime.fn_llama, 1);

// 2. Test deadline with hour missing date (V08) -> rejects invented date, accepts null date with raw 17:30
const docMissingDate = {
  doc_id: 'T2',
  gold_events: [{
    event_id: 'T2-E1',
    title_canonical: 'Nộp mã nguồn Bài tập Thực hành số 4',
    required_keyword_groups: [['nop', 'bai tap thuc hanh so 4']],
    change_type: 'new',
    expected_start_date: null,
    expected_start_time: null,
    expected_raw_time_token: '17:30',
    missing_in_source: ['date'],
  }],
};
const resGoodMissingDate = scoreDocumentEvents(docMissingDate, 'FORWARD', [{
  title: 'Nộp bài tập thực hành số 4',
  start: { value: null, date: null, raw: 'trước 17:30' },
  summary: ['Tải gói nén lên cổng LMS trước 17:30'],
  uncertain: ['nam_chua_ro'],
}]);
assert.equal(resGoodMissingDate.tp, 1);

const resInventedDate = scoreDocumentEvents(docMissingDate, 'FORWARD', [{
  title: 'Nộp bài tập thực hành số 4',
  start: { value: '2026-11-30T17:30', date: null, raw: 'trước 17:30' },
  summary: [],
  uncertain: [],
}]);
assert.equal(resInventedDate.tp, 0);
assert.equal(resInventedDate.fp, 1);

// 3. Test SKIP decomposition: fn_filter = 1, fn_llama = 0
const resSkipped = scoreDocumentEvents(docDateOnly, 'SKIP', []);
assert.equal(resSkipped.status, 'SKIPPED_BY_FILTER');
assert.equal(resSkipped.fn_filter, 1);
assert.equal(resSkipped.fn_llama, 0);

// 4. Test cancel change_type check
const docCancel = {
  doc_id: 'T3',
  gold_events: [{
    event_id: 'T3-E1',
    title_canonical: 'Tạm ngưng phục vụ Phòng Đọc Đa phương tiện',
    required_keyword_groups: [['phong doc da phuong tien']],
    change_type: 'cancel',
    expected_start_date: '2026-12-18',
    expected_start_time: null,
    missing_in_source: ['time'],
  }],
};
assert.equal(scoreDocumentEvents(docCancel, 'FORWARD', [{
  title: 'Mở cửa Phòng Đọc Đa phương tiện',
  start: { value: null, date: '2026-12-18', raw: '18/12/2026' },
  summary: ['Phục vụ bạn đọc'],
}]).tp, 0);
assert.equal(scoreDocumentEvents(docCancel, 'FORWARD', [{
  title: 'Tạm ngưng phục vụ Phòng Đọc Đa phương tiện',
  start: { value: null, date: '2026-12-18', raw: '18/12/2026' },
  summary: ['Kiểm kê cuối năm'],
}]).tp, 1);

// 5. Test linear percentile matching C-A errata
assert.equal(median([10, 20, 30, 40]), 25);
assert.ok(Math.abs(percentileLinear([10, 20, 30, 40, 100], 95) - 88) < 1e-9);

console.log('ALL moc1_scorer SELF-TESTS PASSED!');
