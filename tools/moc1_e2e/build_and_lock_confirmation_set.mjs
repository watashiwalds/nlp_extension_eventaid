import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const require = createRequire(import.meta.url);
const fflate = require('../report_gen/node_modules/fflate');

const jsdomUrl = pathToFileURL(path.resolve(ROOT, 'extension/node_modules/jsdom/lib/api.js')).href;
const readabilityUrl = pathToFileURL(path.resolve(ROOT, 'extension/node_modules/@mozilla/readability/index.js')).href;
const { JSDOM } = await import(jsdomUrl);
const readMod = await import(readabilityUrl);
const Readability = readMod.Readability || readMod.default;

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function normalizeWhitespace(input) {
  return input.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function normalizeForDedup(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordShingles(text, k = 4) {
  const words = normalizeForDedup(text).split(' ').filter(Boolean);
  if (words.length < k) return new Set([words.join(' ')]);
  const s = new Set();
  for (let i = 0; i <= words.length - k; i++) {
    s.add(words.slice(i, i + k).join(' '));
  }
  return s;
}

function jaccardSet(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

// Exact mirror of extension/src/platform/capture/page-snapshot.ts + parse.ts
function captureHtmlWithExtensionLogic(html, url) {
  const dom = new JSDOM(html, { url });
  const document = dom.window.document;

  const NOISE_SELECTOR = [
    'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe',
    'nav', 'footer', 'aside', '[role="navigation"]', '[role="banner"]',
    '[role="contentinfo"]', '[aria-hidden="true"]', '[hidden]',
  ].join(',');

  const isNavHeader = (header) => {
    const role = header.getAttribute('role');
    if (role === 'banner' || role === 'navigation') return true;
    if (header.querySelector('nav, [role="navigation"], [role="banner"]')) return true;
    const links = header.querySelectorAll('a');
    const text = (header.textContent ?? '').trim();
    if (text.length === 0) return true;
    let linkTextLen = 0;
    for (const a of links) linkTextLen += (a.textContent ?? '').trim().length;
    if (links.length >= 2 && (linkTextLen / text.length > 0.4 || text.length < 50)) return true;
    return false;
  };

  const cleanClone = (source) => {
    const clone = source.cloneNode(true);
    for (const noisy of clone.querySelectorAll(NOISE_SELECTOR)) noisy.remove();
    for (const h of clone.querySelectorAll('header')) {
      if (isNavHeader(h)) h.remove();
    }
    return clone;
  };

  let root = document.body;
  let rootName = 'body';
  for (const selector of ['main', '[role="main"]', 'article', '[role="article"]']) {
    const candidate = document.querySelector(selector);
    if (!candidate) continue;
    root = candidate;
    rootName = candidate.tagName.toLowerCase();
    break;
  }

  let cleaned = cleanClone(root);
  if (root !== document.body) {
    const outsideHeaders = Array.from(document.querySelectorAll('header')).filter(
      (h) => !root.contains(h) && !isNavHeader(h),
    );
    for (const h of outsideHeaders) {
      cleaned.insertBefore(cleanClone(h), cleaned.firstChild);
    }
  }

  const textOf = (node) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  let snapText = textOf(cleaned);
  if (snapText.length < 200 && rootName !== 'body') {
    const bodyClone = cleanClone(document.body);
    if (textOf(bodyClone).length > snapText.length) {
      cleaned = bodyClone;
      rootName = 'body';
    }
  }

  const snapshotHtml = `<!DOCTYPE html>\n${cleaned.outerHTML}`;
  const parseDom = new JSDOM(snapshotHtml, { url });
  const pDoc = parseDom.window.document;

  // formatTables
  for (const table of pDoc.querySelectorAll('table')) {
    for (const tr of table.querySelectorAll('tr')) {
      const cells = Array.from(tr.querySelectorAll('th, td'));
      for (const [idx, cell] of cells.entries()) {
        const trimmed = (cell.textContent ?? '').trim();
        cell.textContent = trimmed + (idx < cells.length - 1 ? ' | ' : '\n');
      }
    }
  }
  // preserveContentHeaders
  for (const h of pDoc.querySelectorAll('header')) {
    if (isNavHeader(h)) h.remove();
    else {
      const div = pDoc.createElement('div');
      div.className = 'content-header';
      div.innerHTML = h.innerHTML;
      h.replaceWith(div);
    }
  }

  const combineTitleAndContent = (t, c) => {
    const tt = (t ?? '').trim();
    const cc = (c ?? '').trim();
    if (!tt) return cc;
    if (!cc) return tt;
    const firstLine = cc.split('\n')[0]?.trim() ?? '';
    if (firstLine.toLowerCase() === tt.toLowerCase() || cc.toLowerCase().startsWith(tt.toLowerCase())) {
      return cc;
    }
    return `${tt}\n\n${cc}`;
  };

  let title = document.title;
  let usedFallback = true;
  let text = '';
  const article = new Readability(pDoc, { charThreshold: 120 }).parse();
  const content = article?.textContent?.trim() ?? '';
  if (content.length >= 120) {
    title = article?.title || document.title;
    text = combineTitleAndContent(title, content);
    usedFallback = false;
  } else {
    text = combineTitleAndContent(title, pDoc.body?.textContent ?? '');
  }

  return {
    title: title.trim() || 'Không có tiêu đề',
    extensionText: normalizeWhitespace(text),
    extractionMethod: usedFallback ? 'raw_dom' : 'readability',
    usedFallback,
  };
}

// Capture V01, V02, V03 and V04 HTML fixtures via exact Extension capture logic
const v01Html = fs.readFileSync(path.resolve(__dirname, 'fixtures/v01_internship_windows.html'), 'utf8');
const v01Cap = captureHtmlWithExtensionLogic(v01Html, 'https://fixtures.eventaid.local/moc1/v01-internship-windows');

const v02Html = fs.readFileSync(path.resolve(__dirname, 'fixtures/v02_health_insurance_notice.html'), 'utf8');
const v02Cap = captureHtmlWithExtensionLogic(v02Html, 'https://fixtures.eventaid.local/moc1/v02-health-insurance-notice');

const v03Html = fs.readFileSync(path.resolve(__dirname, 'fixtures/v03_final_oral_table.html'), 'utf8');
const v03Cap = captureHtmlWithExtensionLogic(v03Html, 'https://fixtures.eventaid.local/moc1/v03-oral-exam-table');

const v04Html = fs.readFileSync(path.resolve(__dirname, 'fixtures/v04_symposium_header_list.html'), 'utf8');
const v04Cap = captureHtmlWithExtensionLogic(v04Html, 'https://fixtures.eventaid.local/moc1/v04-symposium-header-list');

// Build long (> 5200 chars) multi-chunk texts for V10 (HAS) and V20 (NO)
const v10PreambleParagraphs = [
  'HƯỚNG DẪN QUY CHUẨN TRÌNH BÀY, KIỂM TRA ĐỘ TRÙNG LẶP VÀ BẢO VỆ ĐỒ ÁN TỐT NGHIỆP ĐẠI HỌC CHÍNH QUY HỌC KỲ 1 NĂM HỌC 2026–2027',
  '1. Mục đích và phạm vi áp dụng: Văn bản này quy định thống nhất quy chuẩn hình thức quyển thuyết minh, quy trình rà soát liêm chính học thuật, cấu trúc kho mã nguồn bàn giao và tiêu chí đánh giá trước hội đồng đối với toàn bộ sinh viên đại học chính quy đăng ký học phần Đồ án Tốt nghiệp tại Khoa Công nghệ Thông tin và Truyền thông. Sinh viên cùng giảng viên hướng dẫn cần đối chiếu kỹ từng hạng mục kỹ thuật trước khi ký xác nhận hồ sơ hoàn chỉnh.',
  '2. Cấu trúc nội dung quyển thuyết minh: Quyển thuyết minh bắt buộc trình bày bằng tiếng Việt văn phong khoa học, rõ ràng, hạn chế tối đa việc chèn nguyên từ tiếng Anh khi đã có thuật ngữ chuyên ngành tương đương chuẩn hóa. Nội dung chính bao gồm trang bìa chính, trang bìa phụ, lời cam đoan của sinh viên, nhận xét của giảng viên hướng dẫn, nhận xét của giảng viên phản biện, mục lục tự động, danh mục bảng biểu, danh mục hình vẽ, danh mục từ viết tắt, phần mở đầu, tối thiểu bốn chương nội dung chuyên môn, phần kết luận hướng phát triển và danh mục tài liệu tham khảo.',
  '3. Quy cách định dạng văn bản và chế bản: Toàn bộ thuyết minh sử dụng khổ giấy A4 in hai mặt trên giấy trắng định lượng tối thiểu 80 gsm, phông chữ Times New Roman cỡ chữ 13 điểm, giãn dòng 1.3 lines, căn đều hai lề (Justify), lề trái 3.0 cm để đóng gáy, lề phải 2.0 cm, lề trên 2.0 cm và lề dưới 2.0 cm. Các hình vẽ sơ đồ kiến trúc, biểu đồ thực nghiệm phải đạt độ phân giải tối thiểu 300 DPI, đánh số thứ tự theo chương và đặt tên chú thích phía dưới hình; bảng số liệu đặt tên chú thích phía trên bảng và không để bảng bị ngắt trang làm đứt dòng tiêu đề cột.',
  '4. Nguyên tắc trích dẫn và liêm chính học thuật: Mọi công trình, bộ dữ liệu, mã nguồn mở, thư viện phần mềm hoặc mô hình tiền huấn luyện được kế thừa trong đồ án phải được trích dẫn tường minh theo chuẩn IEEE đặt trong ngoặc vuông theo thứ tự xuất hiện. Nghiêm cấm hành vi sao chép nguyên đoạn báo cáo khóa trước, dịch tự động không ghi nguồn hoặc tự tạo số liệu đo đạc thực nghiệm. Tỷ lệ trùng lặp văn bản sau khi loại trừ phần danh mục tài liệu tham khảo và phụ lục mã nguồn không được vượt quá hai mươi phần trăm trên hệ thống đối soát của Nhà trường.',
  '5. Yêu cầu đóng gói sản phẩm phần mềm và kịch bản tái lập: Ngoài quyển thuyết minh, mỗi sinh viên phải bàn giao một kho lưu trữ chứa mã nguồn sạch, tệp cấu hình môi trường khóa phiên bản thư viện, tập dữ liệu mẫu không chứa thông tin định danh cá nhân thật, cùng tài liệu hướng dẫn cài đặt từng bước để hội đồng có thể khởi chạy lại bản demo độc lập trên máy kiểm thử tiêu chuẩn. Các khóa bí mật, mật khẩu cơ sở dữ liệu và token dịch vụ đám mây tuyệt đối không được lưu cứng trong mã nguồn.',
  '6. Tiêu chí chấm điểm tại hội đồng chuyên môn: Điểm tổng kết học phần được tổng hợp từ điểm quá trình của giảng viên hướng dẫn, điểm đọc duyệt của giảng viên phản biện và điểm trung bình của các thành viên hội đồng chấm bảo vệ. Hội đồng đánh giá trọng tâm vào tính đúng đắn của giải pháp kỹ thuật, mức độ hoàn thiện của sản phẩm thực tế, phương pháp thiết kế thực nghiệm khách quan và khả năng trả lời trực diện câu hỏi chất vấn chuyên môn của sinh viên trên bục trình bày.',
  '7. Quy định chuẩn bị thiết bị trình chiếu tại hội trường: Slide trình bày cần cô đọng trong khoảng mười hai đến mười lăm trang, ưu tiên sơ đồ luồng xử lý, bảng đối chiếu kết quả thực nghiệm và minh họa giao diện hoạt động thực tế thay vì chép lại các đoạn văn dài từ quyển thuyết minh. Sinh viên chủ động chuẩn bị cổng chuyển đổi hình ảnh HDMI tương thích với máy tính cá nhân và bản sao lưu video quay màn hình thao tác dự phòng sự cố mạng cục bộ.',
  '8. Trách nhiệm rà soát sau chỉnh sửa hội đồng: Đối với các đề tài được hội đồng yêu cầu bổ sung giải thích thực nghiệm hoặc hiệu đính lỗi chế bản sau buổi bảo vệ, sinh viên có trách nhiệm cập nhật đầy đủ theo biên bản góp ý của thư ký hội đồng và xin chữ ký xác nhận hoàn thiện của trưởng tiểu ban trước khi bàn giao lưu chiểu cho thư viện số.',
  '9. Các mốc thực hiện bắt buộc đối với sinh viên đợt này:\n- Hạn nộp quyển thuyết minh Đồ án Tốt nghiệp bản in và tệp PDF: trước 16:00 Thứ Tư ngày 23/12/2026 tại Văn phòng Khoa Phòng P.201 nhà A1.\n- Lễ bảo vệ Đồ án Tốt nghiệp cấp Khoa: bắt đầu lúc 08:00 Thứ Hai ngày 28/12/2026 tại Hội trường C1.',
];
// Ensure V10 > 5300 chars so chunkCount == 2 (chunkChars = 5000) and windowCount == 2 (windowChars = 4000)
const v10Extra1 =
  '9. Lưu ý bổ sung về hồ sơ minh chứng thực nghiệm: Đối với các đề tài thuộc nhóm hệ thống phân tán, trí tuệ nhân tạo, xử lý ngôn ngữ tự nhiên hoặc an toàn thông tin, phụ lục thuyết minh cần đính kèm bảng mô tả cấu hình phần cứng thực tế đã dùng để đo kiểm (loại vi xử lý, dung lượng bộ nhớ RAM, bộ xử lý đồ họa, hệ điều hành và phiên bản trình biên dịch), kèm theo mã băm kiểm chứng toàn vẹn của tập dữ liệu đánh giá đầu vào nhằm bảo đảm mọi biểu đồ độ trễ và độ chính xác trong báo cáo đều có thể kiểm chứng độc lập bởi giảng viên phản biện mà không phụ thuộc vào môi trường cấu hình ngầm trên máy cá nhân của sinh viên. Việc tuân thủ nghiêm túc quy chuẩn hồ sơ kỹ thuật là điều kiện tiên quyết để tiểu ban chuyên môn nghiệm thu chất lượng công trình đào tạo kỹ sư và cử nhân công nghệ thông tin của Khoa.';
const v10Extra2 =
  '10. Quy định về bảo mật dữ liệu nghiên cứu và đạo đức nghề nghiệp kỹ sư: Sinh viên thực hiện đề tài liên quan đến phân tích hành vi người dùng, xử lý thư điện tử, trích xuất văn bản hành chính hoặc thu thập dữ liệu web công khai bắt buộc thực hiện khử định danh toàn bộ tên riêng, địa chỉ thư điện tử cá nhân, số điện thoại và thông tin nhạy cảm của tổ chức trước khi đưa vào tập mẫu minh họa trong thuyết minh cũng như trên giao diện trình diễn trước hội đồng. Mọi kết nối tới dịch vụ suy luận bên ngoài phạm vi máy trạm cục bộ phải được thuyết minh rõ về cơ chế xin phép người dùng và phạm vi dữ liệu truyền tải theo đúng chuẩn mực an toàn phần mềm.';
const v10ScheduleSection =
  '11. Các mốc thực hiện bắt buộc đối với sinh viên đợt này:\n- Hạn nộp quyển thuyết minh Đồ án Tốt nghiệp bản in và tệp PDF: trước 16:00 Thứ Tư ngày 23/12/2026 tại Văn phòng Khoa Phòng P.201 nhà A1.\n- Lễ bảo vệ Đồ án Tốt nghiệp cấp Khoa: bắt đầu lúc 08:00 Thứ Hai ngày 28/12/2026 tại Hội trường C1.';
const v10Text = [...v10PreambleParagraphs.slice(0, 8), v10Extra1, v10Extra2, v10ScheduleSection].join('\n\n');

const v20Paragraphs = [
  'SỔ TAY HƯỚNG DẪN KỸ THUẬT VIẾT BÁO CÁO KHOA HỌC, QUY CHUẨN TRÍCH DẪN IEEE VÀ ĐẠO ĐỨC NGHIÊN CỨU TRONG NGÀNH KHOA HỌC MÁY TÍNH',
  '1. Vai trò của tư duy trình bày khoa học: Một công trình nghiên cứu kỹ thuật phần mềm hoặc học máy chỉ thực sự hoàn chỉnh khi vấn đề đặt ra, giả thuyết nghiên cứu, kiến trúc đề xuất và bằng chứng thực nghiệm được diễn đạt mạch lạc, trung thực và có khả năng kiểm chứng độc lập. Tài liệu hướng dẫn chuyên môn này tổng hợp các nguyên tắc cốt lõi giúp sinh viên và học viên cao học tránh những lỗi hình thức phổ biến trong quá trình soạn thảo luận văn, báo cáo chuyên đề và bài báo học thuật.',
  '2. Cách viết phần Tóm tắt và Đặt vấn đề: Đoạn tóm tắt cần gói gọn trong khoảng một trăm năm mươi đến hai trăm năm mươi từ, nêu trực tiếp bối cảnh bài toán, hạn chế của phương pháp hiện hành, đóng góp kỹ thuật chính của tác giả và kết quả định lượng tiêu biểu kèm điều kiện đo. Phần đặt vấn đề không nên liệt kê lịch sử ngành quá rộng mà cần đi thẳng vào khoảng trống thực tiễn khiến hệ thống hiện tại xử lý chưa hiệu quả.',
  '3. Phương pháp mô tả kiến trúc hệ thống và thuật toán: Khi trình bày một pipeline xử lý dữ liệu nhiều bước, tác giả cần phân tách rõ ràng giữa đặc tả đầu vào, đầu ra, bất biến dữ liệu tại từng khâu và cơ chế xử lý ngoại lệ khi thành phần phụ trợ gặp sự cố. Mỗi ký hiệu toán học trong công thức phải được định nghĩa ngay tại lần xuất hiện đầu tiên cùng đơn vị tính cụ thể để người đọc không phải suy đoán ngữ nghĩa từ mã nguồn.',
  '4. Thiết kế thực nghiệm công bằng và chống rò rỉ dữ liệu: Tập dữ liệu dùng để lựa chọn siêu tham số hoặc ngưỡng quyết định bắt buộc phải tách rời hoàn toàn khỏi tập dữ liệu kiểm định cuối cùng. Tác giả cần công bố rõ kích thước mẫu của từng phân lớp, nguồn thu thập, quy trình làm sạch văn bản và tiêu chí ghép khớp đầu ra trước khi quan sát dự đoán của mô hình nhằm loại bỏ thiên lệch xác nhận trong quá trình phân tích kết quả.',
  '5. Báo cáo độ trễ và tài nguyên tính toán: Các phép đo hiệu năng thời gian thực không nên chỉ báo cáo giá trị trung bình cộng vì giá trị trung bình rất dễ bị che lấp bởi đuôi phân phối dài khi xử lý các văn bản kích thước lớn. Báo cáo kỹ thuật chuẩn mực cần trình bày đồng thời trung vị và phân vị thứ chín mươi lăm trên cùng cấu hình phần cứng, ghi rõ trạng thái khởi động bộ nhớ đệm và tách biệt các trường hợp lỗi kết nối khỏi các trường hợp xử lý hoàn tất hợp lệ.',
  '6. Quy chuẩn trích dẫn tài liệu tham khảo theo chuẩn IEEE: Danh mục tài liệu tham khảo cuối bài được sắp xếp theo đúng thứ tự con số xuất hiện trong nội dung chính, không sắp xếp lại theo bảng chữ cái tên tác giả. Đối với bài báo tạp chí, cần ghi đủ tên tác giả viết tắt họ đệm, tên bài báo đặt trong dấu ngoặc kép, tên tạp chí in nghiêng, số tập, số phát hành và dải trang; đối với kho mã nguồn hoặc tài liệu kỹ thuật trực tuyến, cần ghi rõ phiên bản phát hành để bảo đảm truy vết lâu dài.',
  '7. Trình bày bảng biểu và phân tích lỗi định tính: Mọi bảng tổng hợp chỉ số Precision, Recall và F1 cần đi kèm số đếm tuyệt đối các ca đúng, ca dương tính giả và ca bỏ sót để người thẩm định đánh giá được ý nghĩa thống kê trên quy mô tập mẫu. Bên cạnh con số tổng gộp, một mục phân tích lỗi tốt cần chỉ ra cụ thể nhóm hiện tượng ngôn ngữ nào làm mô hình thất bại và giải thích nguyên nhân từ góc độ biểu diễn đặc trưng.',
  '8. Nguyên tắc sử dụng công cụ hỗ trợ biên tập: Người viết có thể sử dụng các công cụ kiểm tra chính tả tiếng Việt hoặc định dạng chế bản LaTeX để nâng cao tính nhất quán trình bày, nhưng phải tự chịu trách nhiệm hoàn toàn về tính chính xác của mọi nhận định học thuật, số liệu thực nghiệm và trích dẫn nguyên văn trong toàn bộ bản thảo công trình nghiên cứu.',
  '9. Quy trình tự rà soát bản thảo trước khi công bố nội bộ: Trước khi chuyển bản thảo cho nhóm nghiên cứu đọc phản biện chéo, tác giả nên lập danh mục tự kiểm gồm sự thống nhất thuật ngữ xuyên suốt các chương, độ sắc nét của toàn bộ biểu đồ khi in đen trắng, tính khớp nối giữa con số nêu trong lời văn với con số nằm trong bảng tổng hợp, cũng như việc loại bỏ triệt để các nhận định chủ quan không có dữ liệu thực nghiệm nâng đỡ.',
];
const v20Extra1 =
  '10. Kiểm soát tính tái lập của mã nguồn thực nghiệm: Mỗi kho mã nguồn đi kèm báo cáo nghiên cứu cần tách biệt rõ thư mục xử lý cốt lõi với thư mục kịch bản đánh giá thực nghiệm, đồng thời cung cấp tệp khóa phiên bản phụ thuộc phần mềm và hướng dẫn khởi tạo hạt giống ngẫu nhiên cố định. Khi sử dụng dịch vụ mô hình chạy cục bộ hoặc bộ phân loại thống kê đã đóng gói trọng số, người nghiên cứu cần ghi lại mã định danh bản dựng máy chủ suy luận, tham số nhiệt độ sinh văn bản, giới hạn số lượng token tối đa và kích thước ngữ cảnh để bất kỳ thành viên độc lập nào trong hội đồng thẩm định cũng tái hiện được cùng xu hướng kết quả.';
const v20Extra2 =
  '11. Phân biệt giới hạn của mô hình với lỗi thu thập dữ liệu đầu vào: Trong các hệ thống xử lý tài liệu thực tế trên trình duyệt hoặc cổng thông tin điện tử, chất lượng đầu ra cuối cùng chịu tác động đồng thời của tầng trích xuất nội dung văn bản từ cấu trúc trang web và tầng suy luận ngữ nghĩa phía sau. Báo cáo phân tích kỹ thuật cần bóc tách minh bạch những trường hợp sai sót phát sinh do mất mát cấu trúc bảng biểu hoặc tiêu đề khi làm sạch mã nguồn trang web với những trường hợp sai sót do bản thân mô hình ngôn ngữ phân tích nhầm ngữ cảnh, qua đó đề xuất giải pháp khắc phục đúng trọng tâm kiến trúc.';
const v20Text = [...v20Paragraphs, v20Extra1, v20Extra2].join('\n\n');

if (v10Text.length <= 5200) throw new Error(`V10 must exceed 5200 chars, got ${v10Text.length}`);
if (v20Text.length <= 5200) throw new Error(`V20 must exceed 5200 chars, got ${v20Text.length}`);

const REFERENCE_NOW_DEFAULT = '2026-11-30T08:00:00+07:00';

const DOCUMENTS = [
  // ==================== 10 HAS_SCHEDULE_CONTENT (V01 - V10) ====================
  {
    doc_id: 'V01',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: v01Cap.title,
    source_type: 'html_fixture_extension_capture',
    source_origin: 'tools/moc1_e2e/fixtures/v01_internship_windows.html',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['html_article_capture', 'multi_event', 'missing_time_date_only'],
    missing_in_source_doc: ['time'],
    extension_text: v01Cap.extensionText,
    gold_events: [
      {
        event_id: 'V01-E1',
        title_canonical: 'Đăng ký nguyện vọng Thực tập Doanh nghiệp tại các doanh nghiệp đối tác',
        required_keyword_groups: [['dang ky', 'nguyen vong'], ['thuc tap', 'doi tac']],
        change_type: 'new',
        expected_start_date: '2026-12-04',
        expected_end_date: '2026-12-14',
        expected_start_time: null,
        expected_end_time: null,
        missing_in_source: ['time'],
      },
      {
        event_id: 'V01-E2',
        title_canonical: 'Nộp giấy tiếp nhận thực tập đối với sinh viên tự liên hệ',
        required_keyword_groups: [['nop', 'giay tiep nhan'], ['thuc tap', 'tu lien he']],
        change_type: 'new',
        expected_start_date: '2026-12-15',
        expected_end_date: '2026-12-24',
        expected_start_time: null,
        expected_end_time: null,
        missing_in_source: ['time'],
      },
    ],
  },
  {
    doc_id: 'V02',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: v02Cap.title,
    source_type: 'html_fixture_extension_capture',
    source_origin: 'tools/moc1_e2e/fixtures/v02_health_insurance_notice.html',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['html_article_capture', 'legal_preamble_distractor_dates', 'missing_time_date_only'],
    missing_in_source_doc: ['time'],
    extension_text: v02Cap.extensionText,
    gold_events: [
      {
        event_id: 'V02-E1',
        title_canonical: 'Kê khai mã số BHXH và đóng Bảo hiểm Y tế sinh viên đợt bổ sung',
        required_keyword_groups: [['bao hiem y te', 'bhxh', 'bhyt']],
        change_type: 'new',
        expected_start_date: '2026-12-05',
        expected_end_date: '2026-12-20',
        expected_start_time: null,
        expected_end_time: null,
        missing_in_source: ['time'],
      },
    ],
  },
  {
    doc_id: 'V03',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: v03Cap.title,
    source_type: 'html_fixture_extension_capture',
    source_origin: 'tools/moc1_e2e/fixtures/v03_final_oral_table.html',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['html_table_capture', 'multi_event', 'cross_line'],
    missing_in_source_doc: [],
    extension_text: v03Cap.extensionText,
    gold_events: [
      {
        event_id: 'V03-E1',
        title_canonical: 'Thi vấn đáp Quản trị cơ sở dữ liệu phân tán',
        required_keyword_groups: [['quan tri co so du lieu phan tan', 'co so du lieu phan tan', 'csdl phan tan']],
        change_type: 'new',
        expected_start_date: '2026-12-16',
        expected_end_date: null,
        expected_start_time: '08:00',
        expected_end_time: null,
        missing_in_source: [],
      },
      {
        event_id: 'V03-E2',
        title_canonical: 'Thi vấn đáp Khai phá dữ liệu lớn',
        required_keyword_groups: [['khai pha du lieu lon', 'du lieu lon']],
        change_type: 'new',
        expected_start_date: '2026-12-17',
        expected_end_date: null,
        expected_start_time: '13:30',
        expected_end_time: null,
        missing_in_source: [],
      },
      {
        event_id: 'V03-E3',
        title_canonical: 'Thi vấn đáp An toàn hệ thống thông tin',
        required_keyword_groups: [['an toan he thong thong tin', 'an toan he thong']],
        change_type: 'new',
        expected_start_date: '2026-12-19',
        expected_end_date: null,
        expected_start_time: '08:30',
        expected_end_time: null,
        missing_in_source: [],
      },
    ],
  },
  {
    doc_id: 'V04',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: v04Cap.title,
    source_type: 'html_fixture_extension_capture',
    source_origin: 'tools/moc1_e2e/fixtures/v04_symposium_header_list.html',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['html_header_capture', 'multi_event', 'cross_line'],
    missing_in_source_doc: [],
    extension_text: v04Cap.extensionText,
    gold_events: [
      {
        event_id: 'V04-E1',
        title_canonical: 'Phiên trình bày poster công trình nghiên cứu sinh viên',
        required_keyword_groups: [['poster', 'trinh bay poster']],
        change_type: 'new',
        expected_start_date: '2026-12-22',
        expected_end_date: '2026-12-22',
        expected_start_time: '08:30',
        expected_end_time: '11:00',
        missing_in_source: [],
      },
      {
        event_id: 'V04-E2',
        title_canonical: 'Tọa đàm định hướng xuất bản khoa học quốc tế',
        required_keyword_groups: [['toa dam', 'xuat ban khoa hoc']],
        change_type: 'new',
        expected_start_date: '2026-12-22',
        expected_end_date: '2026-12-22',
        expected_start_time: '14:00',
        expected_end_time: '16:30',
        missing_in_source: [],
      },
    ],
  },
  {
    doc_id: 'V05',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Kế hoạch rà soát tiến độ Đồ án Chuyên ngành Trí tuệ Nhân tạo đợt 2',
    source_type: 'self_authored_lms_notice_no_pii',
    source_origin: 'constructed://moc1/v05-scattered-capstone-review',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['multi_event', 'cross_line_scattered', 'deadline_and_meeting'],
    missing_in_source_doc: [],
    extension_text: [
      'Bộ môn Khoa học Dữ liệu và Trí tuệ Nhân tạo thông báo kế hoạch tổ chức buổi duyệt tiến độ Đồ án Chuyên ngành Trí tuệ Nhân tạo đợt 2 dành cho toàn bộ các nhóm sinh viên khóa K67.',
      'Địa điểm làm việc tập trung được bố trí tại Phòng thí nghiệm AI Lab P.402 nhà D5 (mỗi nhóm trình bày trực tiếp kết quả chạy thử mô hình trong 15 phút).',
      'Thời gian bắt đầu làm việc của hội đồng duyệt tiến độ: đúng 09:00 Thứ Năm, ngày 10/12/2026.',
      'Để giảng viên phản biện có cơ sở đọc trước phương pháp, các nhóm trưởng bắt buộc nộp báo cáo tóm tắt giai đoạn 2 qua cổng học liệu trực tuyến trước 23:00 Thứ Ba, ngày 08/12/2026.',
    ].join('\n\n'),
    gold_events: [
      {
        event_id: 'V05-E1',
        title_canonical: 'Duyệt tiến độ Đồ án Chuyên ngành Trí tuệ Nhân tạo đợt 2',
        required_keyword_groups: [['duyet tien do', 'ra soat tien do', 'do an chuyen nganh']],
        change_type: 'new',
        expected_start_date: '2026-12-10',
        expected_end_date: null,
        expected_start_time: '09:00',
        expected_end_time: null,
        missing_in_source: [],
      },
      {
        event_id: 'V05-E2',
        title_canonical: 'Hạn nộp báo cáo tóm tắt giai đoạn 2',
        required_keyword_groups: [['nop bao cao', 'bao cao tom tat']],
        change_type: 'new',
        expected_start_date: '2026-12-08',
        expected_end_date: null,
        expected_start_time: '23:00',
        expected_end_time: null,
        missing_in_source: [],
      },
    ],
  },
  {
    doc_id: 'V06',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Thông báo dời lịch Seminar Chuyên đề Thị giác Máy tính',
    source_type: 'self_authored_department_notice_no_pii',
    source_origin: 'constructed://moc1/v06-reschedule-seminar',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['reschedule_change_type', 'no_old_date_required'],
    missing_in_source_doc: [],
    extension_text:
      'Thông báo điều chỉnh lịch sinh hoạt học thuật Bộ môn Thị giác Máy tính: Do diễn giả khách mời bận công tác đột xuất, buổi Seminar Chuyên đề Thị giác Máy tính về mô hình nhận dạng đa phương thức xin phép được dời lịch sang 15:00 Thứ Hai, ngày 14/12/2026 tại phòng H1-202. Kính mời các thầy cô và sinh viên quan tâm cập nhật lại lịch tham dự.',
    gold_events: [
      {
        event_id: 'V06-E1',
        title_canonical: 'Seminar Chuyên đề Thị giác Máy tính (dời lịch)',
        required_keyword_groups: [['seminar', 'thi giac may tinh']],
        change_type: 'reschedule',
        expected_start_date: '2026-12-14',
        expected_end_date: null,
        expected_start_time: '15:00',
        expected_end_time: null,
        missing_in_source: [],
      },
    ],
  },
  {
    doc_id: 'V07',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Thông báo tập huấn Kỹ năng Phân tích Mã độc cho thành viên mới CLB An toàn Thông tin',
    source_type: 'self_authored_club_notice_no_pii',
    source_origin: 'constructed://moc1/v07-missing-year-and-vague-time',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['multi_event', 'missing_year', 'vague_time', 'missing_time_date_only'],
    missing_in_source_doc: ['year', 'exact_time'],
    extension_text:
      'Ban Chuyên môn Câu lạc bộ An toàn Thông tin thông báo tổ chức buổi Tập huấn Kỹ năng Phân tích Mã độc cơ bản cho thành viên mới vào buổi chiều ngày 13/12 tại phòng máy Lab-103 nhà C3. Các bạn thành viên vui lòng hoàn thành điền biểu mẫu đăng ký tham dự trong ngày 11/12 để Ban Tổ chức cấp tài khoản máy ảo thực hành.',
    gold_events: [
      {
        event_id: 'V07-E1',
        title_canonical: 'Tập huấn Kỹ năng Phân tích Mã độc cơ bản',
        required_keyword_groups: [['tap huan', 'phan tich ma doc']],
        change_type: 'new',
        expected_start_date: '2026-12-13',
        expected_end_date: null,
        expected_start_time: '15:00',
        expected_end_time: null,
        missing_in_source: ['year', 'exact_time'],
      },
      {
        event_id: 'V07-E2',
        title_canonical: 'Đăng ký tham dự Tập huấn Phân tích Mã độc',
        required_keyword_groups: [['dang ky', 'bieu mau']],
        change_type: 'new',
        expected_start_date: '2026-12-11',
        expected_end_date: null,
        expected_start_time: null,
        expected_end_time: null,
        missing_in_source: ['year', 'time'],
      },
    ],
  },
  {
    doc_id: 'V08',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Nhắc hạn nộp mã nguồn Bài tập Thực hành số 4 môn Phát triển Ứng dụng Web',
    source_type: 'self_authored_ta_notice_no_pii',
    source_origin: 'constructed://moc1/v08-deadline-hour-missing-date',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['missing_date_in_deadline', 'guideline_q1'],
    missing_in_source_doc: ['date'],
    extension_text:
      'Thông báo từ nhóm trợ giảng học phần Phát triển Ứng dụng Web: Tất cả các nhóm hoàn thiện mã nguồn Bài tập Thực hành số 4, kiểm tra lại tệp hướng dẫn chạy Docker và tải trọn bộ gói nén lên cổng nộp bài LMS của lớp trước 17:30. Hệ thống tự động khóa quyền gửi tệp ngay sau mốc giờ quy định.',
    gold_events: [
      {
        event_id: 'V08-E1',
        title_canonical: 'Nộp mã nguồn Bài tập Thực hành số 4 môn Phát triển Ứng dụng Web',
        required_keyword_groups: [['nop', 'bai tap thuc hanh so 4', 'ung dung web']],
        change_type: 'new',
        expected_start_date: null,
        expected_end_date: null,
        expected_start_time: null,
        expected_end_time: null,
        expected_raw_time_token: '17:30',
        missing_in_source: ['date'],
      },
    ],
  },
  {
    doc_id: 'V09',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Thông báo tạm ngưng phục vụ kiểm kê cuối năm và lịch mở cửa lại Phòng Đọc Đa phương tiện',
    source_type: 'self_authored_library_notice_no_pii',
    source_origin: 'constructed://moc1/v09-dated-closure-and-reopening',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['multi_event', 'cancel_and_reopen', 'guideline_q4', 'missing_time_date_only'],
    missing_in_source_doc: ['time'],
    extension_text:
      'Trung tâm Thư viện Số thông báo tới bạn đọc: Để phục vụ công tác kiểm kê kho học liệu điện tử và bảo trì máy chủ tra cứu cuối năm, Phòng Đọc Đa phương tiện (Tầng 3 nhà T1) tạm ngưng phục vụ bạn đọc trong ngày 18/12/2026. Phòng Đọc Đa phương tiện sẽ mở cửa phục vụ trở lại từ 08:00 Thứ Hai, ngày 21/12/2026.',
    gold_events: [
      {
        event_id: 'V09-E1',
        title_canonical: 'Tạm ngưng phục vụ Phòng Đọc Đa phương tiện',
        required_keyword_groups: [['phong doc da phuong tien', 'thu vien']],
        change_type: 'cancel',
        expected_start_date: '2026-12-18',
        expected_end_date: null,
        expected_start_time: null,
        expected_end_time: null,
        missing_in_source: ['time'],
      },
      {
        event_id: 'V09-E2',
        title_canonical: 'Mở cửa phục vụ trở lại Phòng Đọc Đa phương tiện',
        required_keyword_groups: [['mo cua', 'phuc vu tro lai'], ['phong doc da phuong tien', 'thu vien']],
        change_type: 'reschedule',
        expected_start_date: '2026-12-21',
        expected_end_date: null,
        expected_start_time: '08:00',
        expected_end_time: null,
        missing_in_source: [],
      },
    ],
  },
  {
    doc_id: 'V10',
    doc_label: 'HAS_SCHEDULE_CONTENT',
    expected_filter_action: 'FORWARD',
    title: 'Hướng dẫn quy chuẩn trình bày và Lịch bảo vệ Đồ án Tốt nghiệp HK1 2026–2027',
    source_type: 'self_authored_long_handbook_no_pii',
    source_origin: 'constructed://moc1/v10-multichunk-capstone-schedule',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['multi_chunk_gt_5000_chars', 'multi_event', 'long_noisy_doc'],
    missing_in_source_doc: [],
    extension_text: v10Text,
    gold_events: [
      {
        event_id: 'V10-E1',
        title_canonical: 'Hạn nộp quyển thuyết minh Đồ án Tốt nghiệp bản in và tệp PDF',
        required_keyword_groups: [['nop', 'thuyet minh', 'do an tot nghiep']],
        change_type: 'new',
        expected_start_date: '2026-12-23',
        expected_end_date: null,
        expected_start_time: '16:00',
        expected_end_time: null,
        missing_in_source: [],
      },
      {
        event_id: 'V10-E2',
        title_canonical: 'Lễ bảo vệ Đồ án Tốt nghiệp cấp Khoa',
        required_keyword_groups: [['bao ve do an tot nghiep', 'le bao ve']],
        change_type: 'new',
        expected_start_date: '2026-12-28',
        expected_end_date: null,
        expected_start_time: '08:00',
        expected_end_time: null,
        missing_in_source: [],
      },
    ],
  },

  // ==================== 10 NO_SCHEDULE_CONTENT (V11 - V20) ====================
  {
    doc_id: 'V11',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Giờ tiếp nhận hồ sơ hành chính định kỳ tại Bộ phận Một cửa Sinh viên',
    source_type: 'self_authored_service_hours_no_pii',
    source_origin: 'constructed://moc1/v11-negative-recurring-office-hours',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['negative_with_hhmm', 'recurring_service_hours', 'guideline_q4'],
    missing_in_source_doc: [],
    extension_text:
      'Bộ phận Một cửa thuộc Phòng Công tác Sinh viên thực hiện tiếp nhận xác nhận giấy tờ học vụ, cấp bản sao bảng điểm và tư vấn chế độ chính sách theo khung giờ hành chính cố định hằng tuần từ Thứ Hai đến Thứ Sáu: buổi sáng từ 08:00 đến 11:30, buổi chiều từ 13:30 đến 17:00. Không gian tự học chung tại tầng trệt nhà T2 mở cửa phục vụ sinh viên thường xuyên từ 07:00 đến 21:00 tất cả các ngày trong tuần. Thứ Bảy và Chủ nhật quầy thủ tục hành chính nghỉ làm việc.',
    gold_events: [],
  },
  {
    doc_id: 'V12',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Hướng dẫn cấu hình mạng không dây eduroam trong khuôn viên trường',
    source_type: 'self_authored_it_guide_no_pii',
    source_origin: 'constructed://moc1/v12-negative-wifi-guide-with-sla-hours',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['negative_with_hhmm', 'it_procedure_guide'],
    missing_in_source_doc: [],
    extension_text:
      'Để kết nối hệ thống mạng không dây học thuật eduroam tại các giảng đường và khu thư viện, sinh viên chọn tên mạng eduroam, thiết lập phương thức xác thực PEAP với giao thức nội bộ MSCHAPv2 và đăng nhập bằng địa chỉ thư điện tử định danh do Nhà trường cấp. Sau khi đổi mật khẩu trên cổng tài khoản trung tâm, hệ thống chứng thực cần tối đa 15 phút để đồng bộ dữ liệu sang các trạm phát sóng. Bộ phận trực hỗ trợ kỹ thuật mạng làm việc thường xuyên trong khung giờ 08:00 – 17:30 các ngày làm việc tại Phòng 102 nhà trung tâm.',
    gold_events: [],
  },
  {
    doc_id: 'V13',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Tổng kết Hội nghị Sinh viên Nghiên cứu Khoa học Khoa CNTT năm học 2025–2026',
    source_type: 'self_authored_past_news_recap_no_pii',
    source_origin: 'constructed://moc1/v13-negative-past-conference-recap-with-hhmm',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['negative_with_hhmm', 'past_event_narrative'],
    missing_in_source_doc: [],
    extension_text:
      'Sáng ngày 14/11/2026, vào lúc 08:30 tại Hội trường lớn A1, Khoa Công nghệ Thông tin đã tổ chức thành công Hội nghị Tổng kết phong trào Sinh viên Nghiên cứu Khoa học năm học 2025–2026. Buổi lễ đã khép lại vào lúc 11:15 cùng ngày sau phần trao giấy khen cho 12 tập thể tác giả đạt giải xuất sắc và phiên chia sẻ kinh nghiệm công bố bài báo quốc tế của các cựu sinh viên. Toàn bộ kỷ yếu tóm tắt các công trình đạt giải vừa qua đã được lưu trữ tại kho học liệu số của Khoa.',
    gold_events: [],
  },
  {
    doc_id: 'V14',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Nội quy sử dụng phòng máy thực hành và quy định thi trắc nghiệm trên máy tính',
    source_type: 'self_authored_regulation_no_pii',
    source_origin: 'constructed://moc1/v14-negative-lab-regulation-with-hhmm',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['negative_with_hhmm', 'regulations', 'document_issue_date'],
    missing_in_source_doc: [],
    extension_text:
      'Trích Quy định quản lý vận hành trung tâm máy tính ban hành kèm theo Quyết định số 618/QĐ-ĐHCN ký ngày 12/09/2024 của Hiệu trưởng Nhà trường: Sinh viên vào phòng thực hành phải đeo thẻ sinh viên, không tự ý tháo lắp cáp mạng hoặc cài đặt phần mềm ngoài danh mục học phần. Theo quy ước chung của Nhà trường, các ca thực hành tiêu chuẩn buổi sáng tính từ 07:30 và các ca tiêu chuẩn buổi chiều tính từ 13:30; trong các kỳ kiểm tra trên máy, thí sinh mang thiết bị thu phát sóng vào khu vực làm bài sẽ bị lập biên bản xử lý theo quy chế hiện hành.',
    gold_events: [],
  },
  {
    doc_id: 'V15',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Trao đổi phân công rà soát bản nháp báo cáo nhóm đồ án',
    source_type: 'self_authored_unscheduled_task_no_pii',
    source_origin: 'constructed://moc1/v15-negative-unscheduled-team-tasks',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['unscheduled_task', 'no_deadline'],
    missing_in_source_doc: [],
    extension_text:
      'Chào cả nhóm, mình vừa tổng hợp xong phần mô tả kiến trúc hệ thống và bảng đối chiếu kết quả đo thực nghiệm vào thư mục dùng chung trên đám mây. Nhờ Minh kiểm tra lại độ chính xác của các con số trung vị trong Chương 4, còn Lan giúp nhóm chỉnh lại nhãn tiếng Việt trên sơ đồ luồng dữ liệu cho đồng nhất với phần đặc tả giao diện nhé. Khi nào cả hai bạn rà xong thì nhắn lại trên kênh chat chung để mình xuất tệp PDF gửi giảng viên hướng dẫn đọc góp ý.',
    gold_events: [],
  },
  {
    doc_id: 'V16',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Quy định cách tính điểm trung bình tích lũy và điều kiện xét học bổng khuyến khích',
    source_type: 'self_authored_academic_policy_no_pii',
    source_origin: 'constructed://moc1/v16-negative-gpa-scholarship-criteria',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['regulations', 'document_issue_date', 'numeric_distractors'],
    missing_in_source_doc: [],
    extension_text:
      'Theo Quy chế đào tạo tín chỉ hiện hành (văn bản hợp nhất số 104/VBHN-ĐT ban hành ngày 20/08/2025), điểm trung bình chung học kỳ và điểm trung bình tích lũy được quy đổi sang thang điểm 4 làm tròn đến hai chữ số thập phân. Sinh viên thuộc diện xét học bổng khuyến khích học tập cần tích lũy tối thiểu 15 tín chỉ trong học kỳ xét tuyển, không có học phần nào bị điểm dưới chuẩn đạt ở lần thi thứ nhất, đạt điểm trung bình học kỳ từ 3.20 trở lên đối với mức Khá và từ 3.60 trở lên đối với mức Giỏi.',
    gold_events: [],
  },
  {
    doc_id: 'V17',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Tổng quan các hướng tiếp cận trích xuất thông tin từ văn bản tiếng Việt',
    source_type: 'self_authored_technical_article_no_pii',
    source_origin: 'constructed://moc1/v17-negative-nlp-technical-overview',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['technical_prose', 'clean_negative'],
    missing_in_source_doc: [],
    extension_text:
      'Trong lĩnh vực xử lý ngôn ngữ tự nhiên tiếng Việt, bài toán trích xuất thông tin có cấu trúc từ văn bản tự do thường kết hợp giữa bước phân tách từ, nhận diện thực thể có tên và chuẩn hóa ngữ nghĩa theo ngữ cảnh. Các mô hình biểu diễn dựa trên kiến trúc Transformer tiền huấn luyện đem lại khả năng nắm bắt phụ thuộc xa tốt hơn phương pháp túi từ truyền thống, song vẫn gặp thách thức lớn khi miền dữ liệu kiểm thử thực tế có phân phối từ vựng rộng hơn tập huấn luyện ban đầu. Việc bổ sung tầng kiểm chứng hậu xử lý tất định giúp kiểm soát chặt chẽ hiện tượng sinh dữ liệu sai lệch của mô hình ngôn ngữ lớn.',
    gold_events: [],
  },
  {
    doc_id: 'V18',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Chúc mừng các nhóm sinh viên đạt Giải thưởng Nghiên cứu Khoa học cấp Bộ',
    source_type: 'self_authored_congratulatory_news_no_pii',
    source_origin: 'constructed://moc1/v18-negative-award-announcement',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['news_only', 'clean_negative'],
    missing_in_source_doc: [],
    extension_text:
      'Ban Chủ nhiệm Khoa trân trọng chúc mừng ba nhóm sinh viên tiêu biểu vừa đạt kết quả cao tại Giải thưởng Khoa học và Công nghệ dành cho sinh viên trong các cơ sở giáo dục đại học. Các đề tài được vinh danh tập trung vào giải pháp tối ưu hóa mô hình ngôn ngữ nhỏ trên thiết bị biên, hệ thống gợi ý lộ trình học tập cá nhân hóa và công cụ kiểm thử tự động giao diện web trợ năng. Thành tích xuất sắc này là minh chứng rõ nét cho sự nỗ lực bền bỉ của các em sinh viên cùng sự đồng hành tận tâm của đội ngũ giảng viên hướng dẫn trong các phòng thí nghiệm chuyên đề.',
    gold_events: [],
  },
  {
    doc_id: 'V19',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Thông tin lộ trình xe buýt nội khu và khung giờ phục vụ nhà ăn sinh viên',
    source_type: 'self_authored_campus_facility_info_no_pii',
    source_origin: 'constructed://moc1/v19-negative-shuttle-and-canteen-hours',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['negative_with_hhmm', 'recurring_service_hours'],
    missing_in_source_doc: [],
    extension_text:
      'Hệ thống xe điện và xe buýt nội khu tuyến số 08 kết nối Khu ký túc xá phía Tây với cụm giảng đường trung tâm vận hành liên tục hằng ngày từ 06:00 đến 20:30 với tần suất trung bình 15 phút một chuyến vào khung cao điểm. Khu nhà ăn sinh viên tại nhà C4 phục vụ suất ăn tiêu chuẩn buổi trưa từ 11:00 đến 13:00 và buổi chiều tối từ 17:00 đến 19:00, hỗ trợ thanh toán không dùng tiền mặt qua mã QR trên thẻ sinh viên điện tử.',
    gold_events: [],
  },
  {
    doc_id: 'V20',
    doc_label: 'NO_SCHEDULE_CONTENT',
    expected_filter_action: 'SKIP_ALLOWED',
    title: 'Sổ tay kỹ thuật viết báo cáo khoa học và quy chuẩn trích dẫn IEEE',
    source_type: 'self_authored_long_manual_no_pii',
    source_origin: 'constructed://moc1/v20-negative-multichunk-writing-manual',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['multi_chunk_gt_5000_chars', 'technical_prose', 'clean_negative'],
    missing_in_source_doc: [],
    extension_text: v20Text,
    gold_events: [],
  },

  // ==================== 4 NEEDS_CONTEXT (V21 - V24) ====================
  {
    doc_id: 'V21',
    doc_label: 'NEEDS_CONTEXT',
    expected_filter_action: 'FORWARD',
    title: 'Tin nhắn chuyển tiếp về việc dời phòng và khung giờ',
    source_type: 'self_authored_missing_context_no_pii',
    source_origin: 'constructed://moc1/v21-nc-reschedule-missing-event',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['needs_context', 'reschedule_missing_event'],
    missing_in_source_doc: ['event_identity'],
    extension_text:
      'Thông báo khẩn từ Ban tổ chức: Do phòng hội thảo tầng 2 đang bảo trì hệ thống âm thanh nên xin phép dời sang 14:00 Thứ Sáu, ngày 18/12/2026 tại phòng B2-304 nhé mọi người. Mong các thành viên nắm thông tin và có mặt đúng giờ.',
    gold_events: [],
  },
  {
    doc_id: 'V22',
    doc_label: 'NEEDS_CONTEXT',
    expected_filter_action: 'FORWARD',
    title: 'Lưu ý bổ sung theo thông báo đã ghim',
    source_type: 'self_authored_missing_context_no_pii',
    source_origin: 'constructed://moc1/v22-nc-time-only-missing-event-and-date',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['needs_context', 'time_only_missing_activity_and_date'],
    missing_in_source_doc: ['event_identity', 'date'],
    extension_text:
      'Nhắc lại theo thông báo số 12 đã ghim ở đầu kênh trao đổi: các bạn trong danh sách nhớ có mặt điểm danh trước 07:45 và hoàn tất nộp bản in xác nhận trước 16:30 cùng ngày tại bàn thư ký trực nhé.',
    gold_events: [],
  },
  {
    doc_id: 'V23',
    doc_label: 'NEEDS_CONTEXT',
    expected_filter_action: 'FORWARD',
    title: 'Danh sách phân chia ca trực tiếp theo thứ tự đăng ký',
    source_type: 'self_authored_missing_context_no_pii',
    source_origin: 'constructed://moc1/v23-nc-slots-missing-header-date-and-event',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['needs_context', 'html_header_lost_slots_only'],
    missing_in_source_doc: ['event_identity', 'date'],
    extension_text: [
      'Danh sách phân chia ca trực tiếp theo thứ tự các nhóm đã đăng ký:',
      '- Ca 1 (08:00 – 09:15): Nhóm 01, Nhóm 02, Nhóm 03 tại Phòng C1-202.',
      '- Ca 2 (09:30 – 10:45): Nhóm 04, Nhóm 05, Nhóm 06 tại Phòng C1-202.',
      'Đề nghị các nhóm mở sẵn máy tính cá nhân trước khi vào phòng 10 phút.',
    ].join('\n'),
    gold_events: [],
  },
  {
    doc_id: 'V24',
    doc_label: 'NEEDS_CONTEXT',
    expected_filter_action: 'FORWARD',
    title: 'Thông báo lùi lịch buổi chiều do thời tiết xấu',
    source_type: 'self_authored_missing_context_no_pii',
    source_origin: 'constructed://moc1/v24-nc-relative-shift-no-anchor',
    reference_now: REFERENCE_NOW_DEFAULT,
    scenario_tags: ['needs_context', 'relative_shift_no_anchor_no_event'],
    missing_in_source_doc: ['event_identity', 'anchor_date', 'exact_time'],
    extension_text:
      'Do mưa lớn gây ngập tuyến đường quanh cơ sở 2, buổi làm việc chiều nay tạm hoãn. Lịch bù sẽ lùi lại đúng 03 ngày vào cùng khung giờ buổi chiều qua đường dẫn phòng họp trực tuyến cũ nhé.',
    gold_events: [],
  },
];

// ==================== ZERO-OVERLAP AUDIT AGAINST ALL EXISTING DATASETS ====================
function parseCsvSimple(csvPath) {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  // Extract text chunks via regex or line scan; even better, RFC4180 parser!
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur.replace(/\r$/, ''));
    rows.push(row);
  }
  const headers = rows[0] || [];
  return rows.slice(1).filter((r) => r.length > 1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => { obj[h.trim()] = r[idx] ?? ''; });
    return obj;
  });
}

function collectExistingItems() {
  const items = [];

  // 1. M2 documents (90 docs: 30 dev + 60 test_final)
  const m2Docs = parseCsvSimple(path.resolve(ROOT, 'tools/dot_b/m2_qa_accepted/data_m2/m2_documents.csv'));
  for (const r of m2Docs) {
    items.push({ dataset: `M2_DOC_${r.split}`, id: r.doc_id, url: r.source_url, text: r.extension_text });
  }

  // 2. M2 fragments (120 frags)
  const m2Frags = parseCsvSimple(path.resolve(ROOT, 'tools/dot_b/m2_qa_accepted/data_m2/m2_fragments.csv'));
  for (const r of m2Frags) {
    items.push({ dataset: `M2_FRAG_${r.split}`, id: r.fragment_id, url: r.source, text: r.exact_input });
  }

  // 3. M1 pilot & supplementary docs
  for (const rel of ['tools/dot_b/data/m1_pilot_documents.csv', 'tools/dot_b/data/m1_supplementary_documents.csv']) {
    for (const r of parseCsvSimple(path.resolve(ROOT, rel))) {
      items.push({ dataset: 'M1_DOC', id: r.doc_id, url: r.source || '', text: r.extension_text || r.raw_text || '' });
    }
  }

  // 4. Eval & Heldout TS fixture files (extract string literals >= 30 chars)
  const tsFiles = [
    'extension/tests/fixtures/eval/cases-a.ts',
    'extension/tests/fixtures/eval/cases-b.ts',
    'extension/tests/fixtures/eval/cases-c.ts',
    'extension/tests/fixtures/eval-heldout/cases-h01-h15.ts',
    'extension/tests/fixtures/eval-heldout/cases-h16-h30.ts',
    'extension/tests/fixtures/eval-heldout/cases-n01-n20.ts',
  ];
  for (const rel of tsFiles) {
    const content = fs.readFileSync(path.resolve(ROOT, rel), 'utf8');
    const blocks = content.split(/export const\s+([A-Z0-9_]+)\s*:/g);
    for (let i = 1; i < blocks.length; i += 2) {
      const id = blocks[i];
      const body = blocks[i + 1] || '';
      items.push({ dataset: 'TS_FIXTURE', id, url: '', text: body });
    }
  }

  // 5. Excel datasets (extract cell text strings)
  for (const [dsName, rel] of [
    ['PHOBERT_GATE_XLSX', 'phobert_schedule_gate_dataset.xlsx'],
    ['PHOBERT_PUBWEB_XLSX', 'phobert_public_web_candidates_all_reviewed.xlsx'],
  ]) {
    const unzipped = fflate.unzipSync(new Uint8Array(fs.readFileSync(path.resolve(ROOT, rel))));
    const xmlAll = Object.entries(unzipped)
      .filter(([k]) => k.startsWith('xl/worksheets/') || k === 'xl/sharedStrings.xml')
      .map(([, v]) => Buffer.from(v).toString('utf8'))
      .join('\n');
    const tMatches = [...xmlAll.matchAll(/<t[^>]*>([^<]{25,})<\/t>/g)].map((m) => m[1]);
    tMatches.forEach((txt, idx) => {
      items.push({ dataset: dsName, id: `${dsName}_${idx}`, url: '', text: txt });
    });
  }

  return items;
}

const existingItems = collectExistingItems();
const existingUrls = new Set(
  existingItems
    .map((x) => (x.url || '').trim())
    .filter((u) => u.startsWith('http://') || u.startsWith('https://')),
);
const existingWithShingles = existingItems.map((x) => ({
  ...x,
  norm: normalizeForDedup(x.text),
  shingles: wordShingles(x.text, 4),
}));

const dedupResults = [];
for (const doc of DOCUMENTS) {
  const urlConflict = doc.source_origin.startsWith('http') && existingUrls.has(doc.source_origin);
  const docNorm = normalizeForDedup(doc.extension_text);
  const docShingles = wordShingles(doc.extension_text, 4);

  let maxJaccard = 0;
  let nearestId = null;
  let nearestDataset = null;
  let exactMatch = false;

  for (const ex of existingWithShingles) {
    if (ex.norm === docNorm) {
      exactMatch = true;
      maxJaccard = 1.0;
      nearestId = ex.id;
      nearestDataset = ex.dataset;
      break;
    }
    const j = jaccardSet(docShingles, ex.shingles);
    if (j > maxJaccard) {
      maxJaccard = j;
      nearestId = ex.id;
      nearestDataset = ex.dataset;
    }
  }

  dedupResults.push({
    doc_id: doc.doc_id,
    source_origin: doc.source_origin,
    char_count: doc.extension_text.length,
    url_conflict: urlConflict,
    exact_text_match: exactMatch,
    max_4gram_jaccard: Number(maxJaccard.toFixed(4)),
    nearest_prior_item: `${nearestDataset}:${nearestId}`,
  });

  if (urlConflict || exactMatch || maxJaccard >= 0.35) {
    throw new Error(
      `Overlap detected for ${doc.doc_id}: urlConflict=${urlConflict}, exact=${exactMatch}, maxJaccard=${maxJaccard} (${nearestDataset}:${nearestId})`,
    );
  }
}

// Check internal pairwise uniqueness among V01..V24
for (let i = 0; i < DOCUMENTS.length; i++) {
  for (let j = i + 1; j < DOCUMENTS.length; j++) {
    const sim = jaccardSet(
      wordShingles(DOCUMENTS[i].extension_text, 4),
      wordShingles(DOCUMENTS[j].extension_text, 4),
    );
    if (sim >= 0.25) {
      throw new Error(`Internal overlap between ${DOCUMENTS[i].doc_id} and ${DOCUMENTS[j].doc_id}: ${sim}`);
    }
  }
}

// Enrich documents with sha256 of extension_text
const enrichedDocs = DOCUMENTS.map((d) => ({
  ...d,
  char_count: d.extension_text.length,
  extension_text_sha256: sha256Text(d.extension_text),
}));

const dataDir = path.resolve(__dirname, 'data');
const outDir = path.resolve(ROOT, 'scratch/moc1_e2e');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const jsonPath = path.resolve(dataDir, 'moc1_confirmation_24_locked.json');
fs.writeFileSync(jsonPath, JSON.stringify({
  dataset_id: 'eventaid_moc1_confirmation_24_v1',
  locked_before_model_run: true,
  created_at: '2026-11-30T14:30:00+07:00',
  counts: {
    total_documents: enrichedDocs.length,
    HAS_SCHEDULE_CONTENT: enrichedDocs.filter((d) => d.doc_label === 'HAS_SCHEDULE_CONTENT').length,
    NO_SCHEDULE_CONTENT: enrichedDocs.filter((d) => d.doc_label === 'NO_SCHEDULE_CONTENT').length,
    NEEDS_CONTEXT: enrichedDocs.filter((d) => d.doc_label === 'NEEDS_CONTEXT').length,
    total_gold_events: enrichedDocs.reduce((s, d) => s + d.gold_events.length, 0),
  },
  documents: enrichedDocs,
}, null, 2), 'utf8');

// Also write flat CSV of locked inputs & gold labels
function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const csvHeaders = [
  'doc_id', 'doc_label', 'expected_filter_action', 'source_type', 'source_origin',
  'reference_now', 'char_count', 'scenario_tags', 'missing_in_source_doc',
  'gold_event_count', 'gold_events_summary', 'extension_text_sha256', 'extension_text',
];
const csvLines = [csvHeaders.join(',')];
for (const d of enrichedDocs) {
  const goldSummary = d.gold_events
    .map((g) => `${g.event_id}: ${g.title_canonical} [${g.change_type}] start=${g.expected_start_date ?? 'MISSING_DATE'}${g.expected_start_time ? 'T' + g.expected_start_time : g.expected_raw_time_token ? '(raw:' + g.expected_raw_time_token + ')' : ''}${g.expected_end_date ? '->' + g.expected_end_date + (g.expected_end_time ? 'T' + g.expected_end_time : '') : ''} missing=${JSON.stringify(g.missing_in_source)}`)
    .join(' || ');
  csvLines.push([
    d.doc_id,
    d.doc_label,
    d.expected_filter_action,
    d.source_type,
    d.source_origin,
    d.reference_now,
    d.char_count,
    d.scenario_tags.join(';'),
    d.missing_in_source_doc.join(';'),
    d.gold_events.length,
    goldSummary,
    d.extension_text_sha256,
    d.extension_text,
  ].map(csvEscape).join(','));
}
const csvPath = path.resolve(dataDir, 'moc1_confirmation_24_docs.csv');
fs.writeFileSync(csvPath, '\uFEFF' + csvLines.join('\n') + '\n', 'utf8');

const dedupPath = path.resolve(dataDir, 'moc1_dedup_audit.json');
fs.writeFileSync(dedupPath, JSON.stringify({
  prior_items_checked: existingItems.length,
  prior_urls_checked: existingUrls.size,
  all_passed_zero_overlap: true,
  max_4gram_jaccard_observed: Math.max(...dedupResults.map((r) => r.max_4gram_jaccard)),
  per_doc: dedupResults,
}, null, 2), 'utf8');

console.log('Locked 24 confirmation documents successfully!');
console.log('Counts:', {
  total: enrichedDocs.length,
  HAS: enrichedDocs.filter((d) => d.doc_label === 'HAS_SCHEDULE_CONTENT').length,
  NO: enrichedDocs.filter((d) => d.doc_label === 'NO_SCHEDULE_CONTENT').length,
  NC: enrichedDocs.filter((d) => d.doc_label === 'NEEDS_CONTEXT').length,
  goldEvents: enrichedDocs.reduce((s, d) => s + d.gold_events.length, 0),
});
console.log('Prior items checked for overlap:', existingItems.length, '| Max 4-gram Jaccard:', Math.max(...dedupResults.map((r) => r.max_4gram_jaccard)));
console.log('V03 captured text:\n', v03Cap.extensionText);
console.log('V04 captured text:\n', v04Cap.extensionText);
console.log('Dataset JSON SHA-256:', sha256File(jsonPath));
