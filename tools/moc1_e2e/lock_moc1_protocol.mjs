import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

function sha256File(relPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.resolve(ROOT, relPath))).digest('hex');
}

const headCommit = execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();

const FILES_TO_LOCK = [
  // Confirmation set & scorer
  'tools/moc1_e2e/data/moc1_confirmation_24_locked.json',
  'tools/moc1_e2e/data/moc1_confirmation_24_docs.csv',
  'tools/moc1_e2e/data/moc1_dedup_audit.json',
  'tools/moc1_e2e/moc1_scorer.mjs',
  'tools/moc1_e2e/c2_nb_server.py',
  // Sơn's Llama pipeline & extension adapters
  'extension/src/core/extraction/pipeline.ts',
  'extension/src/core/extraction/prompt.ts',
  'extension/src/core/extraction/normalize.ts',
  'extension/src/core/extraction/vague-time.ts',
  'extension/src/core/extraction/schema.ts',
  'extension/src/core/extraction/chunk.ts',
  'extension/src/core/extraction/dedup.ts',
  'extension/src/core/extraction/prefilter.ts',
  'extension/src/platform/inference/llama-cpp.ts',
  'extension/src/platform/inference/phobert-filter.ts',
  'extension/src/shared/contracts.ts',
  // PhoBERT checkpoint & API
  'ml_hasevent_filter/handover_api_code/app.py',
  'ml_hasevent_filter/handover_api_code/model_config.json',
  'ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors',
  // C2 TF-IDF + Naive Bayes artifact & decision core + M5 artifacts
  'tools/dot_c/c2_decision_core.py',
  'scratch/dot_c/c2_naive_bayes_model.joblib',
  'scratch/dot_c/c2_naive_bayes_manifest.json',
  'tools/dot_b/M5_PROTOCOL_LOCK.json',
  'tools/dot_b/data_m5/m5_test_doc_predictions_by_id.csv',
  'scratch/dot_c/m5_c_a_predictions_by_id.csv',
];

const lockedHashes = {};
for (const rel of FILES_TO_LOCK) {
  lockedHashes[rel] = sha256File(rel);
}

const protocol = {
  protocol_id: 'EVENTAID_MOC1_THREE_PIPELINES_E2E_LOCK_v1',
  locked_at: new Date().toISOString(),
  status: 'LOCKED_BEFORE_CONFIRMATION_RUN',
  git_head_commit: headCommit,
  pipelines: {
    C0: {
      description: 'Văn bản -> Llama trực tiếp (không qua bộ lọc)',
      llama_pipeline: 'extension/src/core/extraction/pipeline.ts (extractEvents)',
      prompt_version: 'v5',
      chunk_chars: 5000,
      max_chunks: 4,
      max_tokens: 1200,
      temperature: 0.1,
      retry_rule: '1 retry with RETRY_SUFFIX on JSON/Zod schema parse failure; network/HTTP error recorded as RUNTIME_ERROR',
    },
    C1: {
      description: 'Văn bản -> PhoBERT Schedule Gate (B0) -> Llama nếu bộ lọc chuyển tiếp',
      checkpoint: 'ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors',
      sentence_threshold: 0.20,
      skip_confidence: 0.85,
      min_scored_sentences: 3,
      window_chars: 4000,
      effective_chars_budget: 20000,
      b1_rescue_enabled: false,
      fail_open_rule: 'Empty text, /health failure, HTTP/timeout/schema error, missing/invalid scored_sentences, scored_sentences < 3, or min_neg_confidence < 0.85 -> uncertain -> FORWARD',
    },
    C2: {
      description: 'Văn bản -> TF-IDF + Naive Bayes (C2-Rec Guarded từ hồ sơ C-A) -> Llama nếu bộ lọc chuyển tiếp',
      artifact: 'scratch/dot_c/c2_naive_bayes_model.joblib',
      vectorizer_classifier: 'TfidfVectorizer(ngram_range=(1,2), sublinear_tf=True) + MultinomialNB(alpha=0.5) on pyvi.ViTokenizer + lam_sach_van_ban (240 train rows, seed=42)',
      sentence_threshold: 0.30,
      skip_confidence: 0.70,
      min_scored_sentences: 2,
      window_chars: 4000,
      effective_chars_budget: 20000,
      b1_rescue_enabled: true,
      fail_open_rule: 'Empty windows, /health failure, HTTP/timeout error, outer/window scoring exception, invalid scored relation, scored_sentences < 2, min_neg_confidence < 0.70, or cross-line schedule signal rescued by b1_cross_line_rescue_check -> uncertain -> FORWARD',
    },
  },
  event_matching_rules: {
    pairing: '1-to-1 greedy matching in gold event order without reuse',
    content: 'Normalized title exact match OR token Jaccard >= 0.50 OR all required_keyword_groups present in normalized(title + summary)',
    date_time: 'Exact YYYY-MM-DD; <= 15 minutes tolerance for explicit HH:mm; strict verification of missing_in_source (date, time, year, exact_time) rejecting invented dates/hours',
    change_type: 'new | reschedule | cancel — cancel requires explicit closure/suspension/cancellation cue; reschedule must match new target timestamp',
    skipped_doc_rule: 'If filter decides SKIP, output event list is [] (0 Llama calls); all gold events in that document are recorded as fn_filter',
    runtime_error_rule: 'Runtime/HTTP/schema failure after retry is recorded as RUNTIME_ERROR separately from OK_NO_EVENTS',
  },
  pipeline_selection_criteria: {
    gate_1_safety: '0 events lost by filter compared to C0 (fn_filter == 0 on C0-recoverable events), 100% HAS forwarded (10/10), 100% NEEDS_CONTEXT forwarded (4/4), and Recall(Ck) >= Recall(C0)',
    gate_2_utility: 'At least >= 15% reduction in real Llama calls vs C0 (>= 4/24 docs skipped cleanly, consistent with C-A >= 9/60 M5 threshold) AND non-degraded end-to-end Median/P95 latency',
    gate_3_decision: 'Among candidates passing Gates 1 & 2, pick higher call reduction / higher event F1 / lower P95 latency & simpler runtime; if neither C1 nor C2 passes both Gates 1 & 2, select C0 (Direct Llama)',
  },
  locked_file_hashes: lockedHashes,
};

const lockJsonPath = path.resolve(__dirname, 'MOC1_PROTOCOL_LOCK.json');
fs.writeFileSync(lockJsonPath, JSON.stringify(protocol, null, 2), 'utf8');

const lockMdPath = path.resolve(ROOT, 'scratch/moc1_e2e/MOC1_PROTOCOL_LOCK.md');
const mdLines = [
  '# HỒ SƠ KHÓA GIAO THỨC TRƯỚC KHI CHẠY TẬP XÁC NHẬN MỐC 1 (C0 vs C1 vs C2)',
  '',
  `- **Mã giao thức:** \`${protocol.protocol_id}\``,
  `- **Thời điểm khóa:** \`${protocol.locked_at}\``,
  `- **Git HEAD:** \`${headCommit}\``,
  `- **Trạng thái:** \`LOCKED_BEFORE_CONFIRMATION_RUN\` (Khóa nhãn tài liệu, sự kiện chuẩn, cấu hình C0/C1/C2, hàm khớp sự kiện và tiêu chí chọn trước khi gọi mô hình)`,
  '',
  '## 1. Cấu hình hiệu lực đã khóa',
  '- **C0 (Direct Llama):** `pipeline.ts` (`extractEvents`), `prompt v5`, `chunkChars=5000`, `maxChunks=4`, `maxTokens=1200`, `temperature=0.1`, retry tối đa 1 lần khi sai JSON schema.',
  '- **C1 (PhoBERT B0):** Checkpoint `phobert_schedule_classifier_final` (`b3956c04...`), `threshold=0.20`, `skipConfidence=0.85`, `minSentencesToSkip=3`, `windowChars=4000`, fail-open sang `FORWARD`.',
  '- **C2 (TF-IDF + Naive Bayes Guarded — C2-Rec từ hồ sơ C-A):** Artifact `c2_naive_bayes_model.joblib` (`a9004007...`), `threshold=0.30`, `skipConfidence=0.70`, `minScoredSentences=2`, `rescueEnabled=True` (`b1_cross_line_rescue_check`), `windowChars=4000`, fail-open toàn phần sang `FORWARD`.',
  '',
  '## 2. Quy tắc khớp sự kiện & Tiêu chí chọn pipeline đã khóa',
  '- **Khớp sự kiện 1–1:** Khớp đồng thời nội dung (`Jaccard >= 0.50` hoặc nhóm từ khóa bắt buộc), ngày (`YYYY-MM-DD`), giờ (`<= 15 phút` khi nguồn có giờ; phạt nếu tự bịa ngày/giờ cho ca thiếu ngày hoặc thiếu giờ) và loại thay đổi (`new` / `reschedule` / `cancel`).',
  '- **Phân tách lỗi bỏ sót:** `fn_filter` (mất lịch do bộ lọc `SKIP` tài liệu) tách riêng khỏi `fn_llama` (bộ lọc đã `FORWARD` nhưng Llama bỏ sót) và `RUNTIME_ERROR`.',
  '- **Tiêu chí chọn pipeline 3 cổng:**',
  '  1. **Cổng 1 (An toàn giữ lịch & ca thiếu ngữ cảnh):** `fn_filter = 0` so với C0, chuyển tiếp `10/10` tài liệu dương và `4/4` ca `NEEDS_CONTEXT`, `Recall(Ck) >= Recall(C0)`.',
  '  2. **Cổng 2 (Lợi ích thực tế):** Giảm tối thiểu `>= 15%` số lượt gọi Llama thật so với C0 (nhất quán ngưỡng `>= 9/60` của C-A) và không làm xấu độ trễ đầu cuối Median/P95.',
  '  3. **Cổng 3 (Quyết định):** Chọn cấu hình đạt cả Cổng 1 & 2 có lợi ích cao hơn và vận hành gọn hơn; nếu không bộ lọc nào đồng thời qua Cổng 1 & 2 thì chọn **C0**.',
  '',
  '## 3. Bảng mã băm SHA-256 đã khóa trước khi chạy',
  '| Tệp | SHA-256 |',
  '|---|---|',
  ...Object.entries(lockedHashes).map(([f, h]) => `| \`${f}\` | \`${h}\` |`),
  '',
];
fs.writeFileSync(lockMdPath, mdLines.join('\n'), 'utf8');
console.log('Locked protocol written to:', lockJsonPath);
console.log('Protocol JSON SHA-256:', sha256File('tools/moc1_e2e/MOC1_PROTOCOL_LOCK.json'));
