import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scoreDocumentEvents, percentileLinear, median } from './moc1_scorer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.resolve(ROOT, 'scratch/moc1_e2e');
fs.mkdirSync(OUT_DIR, { recursive: true });

const LLAMA_ENDPOINT = process.env.LLAMA_ENDPOINT ?? 'http://127.0.0.1:8080';
const C1_PHOBERT_ENDPOINT = process.env.PHOBERT_ENDPOINT ?? 'http://127.0.0.1:8081';
const C2_NB_ENDPOINT = process.env.C2_NB_ENDPOINT ?? 'http://127.0.0.1:8082';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// 1. Verify MOC1_PROTOCOL_LOCK.json before opening confirmation run
const lockPath = path.resolve(__dirname, 'MOC1_PROTOCOL_LOCK.json');
if (!fs.existsSync(lockPath)) {
  throw new Error('MOC1_PROTOCOL_LOCK.json not found! Must lock protocol before running confirmation set.');
}
const protocolLock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
for (const [relPath, expectedHash] of Object.entries(protocolLock.locked_file_hashes)) {
  const actualHash = sha256File(path.resolve(ROOT, relPath));
  if (actualHash !== expectedHash) {
    throw new Error(`Protocol lock hash mismatch for ${relPath}: got ${actualHash}, expected ${expectedHash}`);
  }
}
console.log(`[LOCK VERIFIED] All ${Object.keys(protocolLock.locked_file_hashes).length} locked files match SHA-256.`);

// 2. Load locked 24-document confirmation dataset
const datasetPath = path.resolve(__dirname, 'data/moc1_confirmation_24_locked.json');
const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));
const DOCUMENTS = dataset.documents;
if (DOCUMENTS.length !== 24) throw new Error(`Expected 24 documents, got ${DOCUMENTS.length}`);

// 3. Load Sơn's unchanged TypeScript pipeline & extension adapters via Vite SSR loader
const viteUrl = pathToFileURL(path.resolve(ROOT, 'extension/node_modules/vite/dist/node/index.js')).href;
const { createServer } = await import(viteUrl);
const vite = await createServer({
  root: path.resolve(ROOT, 'extension'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

const { extractEvents } = await vite.ssrLoadModule('/src/core/extraction/pipeline.ts');
const { LlamaCppProvider } = await vite.ssrLoadModule('/src/platform/inference/llama-cpp.ts');
const { PhobertTaskFilter } = await vite.ssrLoadModule('/src/platform/inference/phobert-filter.ts');
const { buildFilterWindows, filterCharBudget, summarizeFilter, failOpenNote } = await vite.ssrLoadModule('/src/core/extraction/prefilter.ts');
const { parseRawExtraction } = await vite.ssrLoadModule('/src/core/extraction/schema.ts');
const { buildPrompt, DEFAULT_TIMEZONE } = await vite.ssrLoadModule('/src/core/extraction/prompt.ts');
const { LlmSettingsSchema, FilterSettingsSchema } = await vite.ssrLoadModule('/src/shared/contracts.ts');

const DEFAULT_LLM = LlmSettingsSchema.parse({ endpoint: LLAMA_ENDPOINT });
const C1_B0_SETTINGS = FilterSettingsSchema.parse({
  mode: 'screen',
  endpoint: C1_PHOBERT_ENDPOINT,
  windowChars: 4000,
  skipConfidence: 0.85,
  minSentencesToSkip: 3,
});

// 4. Probe live endpoints (/health & /props) before starting
async function fetchJsonWithTimeout(url, init = {}, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(t);
  }
}

const llamaHealth = await fetchJsonWithTimeout(`${LLAMA_ENDPOINT}/health`);
const llamaProps = await fetchJsonWithTimeout(`${LLAMA_ENDPOINT}/props`);
const llamaModels = await fetchJsonWithTimeout(`${LLAMA_ENDPOINT}/v1/models`);
const c1Health = await fetchJsonWithTimeout(`${C1_PHOBERT_ENDPOINT}/health`);
const c2Health = await fetchJsonWithTimeout(`${C2_NB_ENDPOINT}/health`);

if (!llamaHealth.ok || !c1Health.ok || !c2Health.ok || c2Health.data?.status !== 'ok') {
  await vite.close();
  throw new Error(
    `Service health check failed! Llama=${JSON.stringify(llamaHealth)}, C1=${JSON.stringify(c1Health)}, C2=${JSON.stringify(c2Health)}`,
  );
}

const serverMeta = {
  llama: {
    endpoint: LLAMA_ENDPOINT,
    build_info: llamaProps.data?.build_info ?? 'unknown',
    model_path: llamaProps.data?.model_path ?? llamaModels.data?.data?.[0]?.id ?? 'unknown',
    total_slots: llamaProps.data?.total_slots ?? null,
    n_ctx: llamaProps.data?.default_generation_settings?.n_ctx ?? null,
  },
  c1_phobert: {
    endpoint: C1_PHOBERT_ENDPOINT,
    health: c1Health.data,
    b0_settings: C1_B0_SETTINGS,
  },
  c2_tfidf_nb: {
    endpoint: C2_NB_ENDPOINT,
    health: c2Health.data,
  },
};
console.log('[SERVICES READY]', JSON.stringify(serverMeta, null, 2));

const logFilePath = path.resolve(OUT_DIR, 'moc1_raw_execution_log.jsonl');
fs.writeFileSync(logFilePath, '', 'utf8');
function appendLog(entry) {
  fs.appendFileSync(logFilePath, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n', 'utf8');
}
appendLog({ event: 'SESSION_START', server_meta: serverMeta, protocol_lock_sha256: sha256File(lockPath) });

// Wrapper around LlamaCppProvider to count chunks, retries, and raw outputs
function makeCountingLlamaProvider() {
  const inner = new LlamaCppProvider({
    endpoint: LLAMA_ENDPOINT,
    model: DEFAULT_LLM.model,
    timeoutMs: DEFAULT_LLM.timeoutMs,
  });
  const callRecords = [];
  return {
    id: inner.id,
    callRecords,
    health: () => inner.health(),
    async run(request) {
      const t0 = performance.now();
      const result = await inner.run(request);
      const wallMs = performance.now() - t0;
      const parsed = parseRawExtraction(result.raw);
      callRecords.push({
        call_index: callRecords.length + 1,
        is_retry: request.user.includes('Lần trước trả về không đúng JSON schema'),
        wall_ms: Number(wallMs.toFixed(2)),
        provider_ms: result.latencyMs,
        schema_valid: parsed.ok,
        model: result.model,
        raw_output: result.raw,
      });
      return result;
    },
  };
}

// Screening runner for C1 (PhoBERT B0 via live HTTP 127.0.0.1:8081, matching run-job.ts)
async function runC1Screen(text) {
  const t0 = performance.now();
  const filter = new PhobertTaskFilter({
    endpoint: C1_PHOBERT_ENDPOINT,
    timeoutMs: C1_B0_SETTINGS.timeoutMs,
  });
  const effectiveChars = filterCharBudget(text.length, DEFAULT_LLM.chunkChars, DEFAULT_LLM.maxChunks);
  const windows = buildFilterWindows(text, {
    windowChars: C1_B0_SETTINGS.windowChars,
    effectiveChars,
  });
  if (windows.length === 0) {
    return {
      applied: false,
      action: 'FORWARD',
      decision: 'uncertain',
      confidence: null,
      evidenceCount: 0,
      totalSentences: 0,
      scoredSentences: 0,
      windowCount: 0,
      reason: 'empty_windows_fail_open',
      filterLatMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  const health = await filter.health();
  if (!health.ok) {
    return {
      applied: false,
      action: 'FORWARD',
      decision: 'uncertain',
      confidence: null,
      evidenceCount: 0,
      totalSentences: 0,
      scoredSentences: 0,
      windowCount: windows.length,
      reason: `health_fail_open (${failOpenNote(health.reason)})`,
      filterLatMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  const analyses = [];
  let errorReason = null;
  for (const w of windows) {
    try {
      const analysis = await filter.analyze(w.text);
      analyses.push({ ok: true, window: w, analysis });
    } catch (err) {
      errorReason = err instanceof Error ? err.message : String(err);
      break;
    }
  }

  if (errorReason) {
    return {
      applied: false,
      action: 'FORWARD',
      decision: 'uncertain',
      confidence: null,
      evidenceCount: 0,
      totalSentences: 0,
      scoredSentences: 0,
      windowCount: windows.length,
      reason: `analyze_error_fail_open (${errorReason})`,
      filterLatMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  const summary = summarizeFilter(windows, analyses, C1_B0_SETTINGS);
  const totalScored = analyses.reduce((s, a) => s + (a.analysis.scoredSentences ?? 0), 0);
  const action = summary.applied && summary.decision === 'no_event' ? 'SKIP' : 'FORWARD';

  let reason = '';
  if (summary.decision === 'has_event') {
    reason = `has_task (ev=${summary.evidenceCount}, max_conf=${summary.confidence?.toFixed(4)} >= 0.20)`;
  } else if (summary.decision === 'no_event') {
    reason = `no_event (min_neg_conf=${summary.confidence?.toFixed(4)} >= 0.85, scored=${totalScored} >= 3)`;
  } else if (totalScored < C1_B0_SETTINGS.minSentencesToSkip) {
    reason = `scored_sentences=${totalScored} < min=${C1_B0_SETTINGS.minSentencesToSkip} (fail_open)`;
  } else {
    const weakest = Math.min(...analyses.map((a) => a.analysis.confidence));
    reason = `low_neg_conf (min_neg_conf=${weakest.toFixed(4)} < 0.85, fail_open)`;
  }

  return {
    applied: summary.applied,
    action,
    decision: summary.decision,
    confidence: summary.confidence,
    evidenceCount: summary.evidenceCount,
    totalSentences: summary.totalSentences,
    scoredSentences: totalScored,
    windowCount: summary.windowCount,
    reason,
    filterLatMs: Number((performance.now() - t0).toFixed(2)),
  };
}

// Screening runner for C2 (TF-IDF + Naive Bayes C2-Rec via live HTTP 127.0.0.1:8082)
async function runC2Screen(text) {
  const t0 = performance.now();
  const effectiveChars = filterCharBudget(text.length, DEFAULT_LLM.chunkChars, DEFAULT_LLM.maxChunks);
  try {
    const h = await fetchJsonWithTimeout(`${C2_NB_ENDPOINT}/health`, {}, 2000);
    if (!h.ok || h.data?.status !== 'ok') {
      return {
        applied: false,
        action: 'FORWARD',
        decision: 'uncertain',
        confidence: null,
        evidenceCount: 0,
        totalSentences: 0,
        scoredSentences: 0,
        windowCount: 0,
        reason: `c2_health_fail_open (${h.data?.error ?? h.status})`,
        filterLatMs: Number((performance.now() - t0).toFixed(2)),
        serverComputeMs: 0,
      };
    }

    const res = await fetchJsonWithTimeout(
      `${C2_NB_ENDPOINT}/decide`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, effective_chars: effectiveChars }),
      },
      15000,
    );
    const filterLatMs = Number((performance.now() - t0).toFixed(2));
    if (!res.ok || !res.data) {
      return {
        applied: false,
        action: 'FORWARD',
        decision: 'uncertain',
        confidence: null,
        evidenceCount: 0,
        totalSentences: 0,
        scoredSentences: 0,
        windowCount: 0,
        reason: `c2_http_fail_open (status=${res.status})`,
        filterLatMs,
        serverComputeMs: 0,
      };
    }
    const d = res.data;
    return {
      applied: Boolean(d.applied),
      action: d.action === 'SKIP' ? 'SKIP' : 'FORWARD',
      decision: d.decision ?? 'uncertain',
      confidence: d.confidence ?? null,
      evidenceCount: d.evidence_count ?? 0,
      totalSentences: d.total_sentences ?? 0,
      scoredSentences: d.scored_sentences ?? 0,
      windowCount: d.window_count ?? 0,
      reason: d.reason ?? 'unknown',
      filterLatMs,
      serverComputeMs: d.server_compute_ms ?? 0,
    };
  } catch (err) {
    return {
      applied: false,
      action: 'FORWARD',
      decision: 'uncertain',
      confidence: null,
      evidenceCount: 0,
      totalSentences: 0,
      scoredSentences: 0,
      windowCount: 0,
      reason: `c2_network_fail_open (${err instanceof Error ? err.message : String(err)})`,
      filterLatMs: Number((performance.now() - t0).toFixed(2)),
      serverComputeMs: 0,
    };
  }
}

// Warmup helper run identically before each pipeline pass
async function runWarmup(pipelineId) {
  const warmupText = 'Thông báo khởi động hệ thống kiểm thử: Cuộc họp điều phối kỹ thuật diễn ra lúc 10:00 ngày 03/12/2026 tại phòng A101.';
  const warmupNow = new Date('2026-11-30T08:00:00+07:00');
  const t0 = performance.now();

  if (pipelineId === 'C1') await runC1Screen(warmupText);
  if (pipelineId === 'C2') await runC2Screen(warmupText);

  const provider = makeCountingLlamaProvider();
  const prompt = buildPrompt(
    {
      document: { title: 'Warmup', sourceUrl: undefined },
      now: warmupNow,
      timezone: DEFAULT_TIMEZONE,
    },
    { index: 0, text: warmupText, charStart: 0, charEnd: warmupText.length },
  );
  await provider.run({
    system: prompt.system,
    user: prompt.user,
    maxTokens: DEFAULT_LLM.maxTokens,
    temperature: DEFAULT_LLM.temperature,
  });

  const warmupMs = Number((performance.now() - t0).toFixed(2));
  appendLog({ event: 'WARMUP_DONE', pipeline: pipelineId, warmup_ms: warmupMs });
  console.log(`[WARMUP] ${pipelineId} completed in ${warmupMs} ms`);
}

// Execute a single document through pipeline C0, C1, or C2
async function executeDocumentPipeline(pipelineId, doc) {
  const e2eStart = performance.now();

  let screenResult = {
    applied: false,
    action: 'FORWARD',
    decision: 'bypass',
    confidence: null,
    evidenceCount: 0,
    totalSentences: 0,
    scoredSentences: 0,
    windowCount: 0,
    reason: 'direct_llama_bypass (C0)',
    filterLatMs: 0,
    serverComputeMs: 0,
  };

  if (pipelineId === 'C1') {
    screenResult = await runC1Screen(doc.extension_text);
  } else if (pipelineId === 'C2') {
    screenResult = await runC2Screen(doc.extension_text);
  }

  let llamaCalls = 0;
  let chunkCalls = 0;
  let retryCalls = 0;
  let llamaLatMs = 0;
  let candidates = [];
  let runtimeError = null;
  let callTrace = [];

  if (screenResult.action === 'FORWARD') {
    const provider = makeCountingLlamaProvider();
    const normDoc = {
      documentId: `doc_moc1_${pipelineId.toLowerCase()}_${doc.doc_id.toLowerCase()}`,
      source: 'web_page',
      title: doc.title,
      ...(doc.source_origin.startsWith('http') ? { sourceUrl: doc.source_origin } : {}),
      text: doc.extension_text,
    };
    const llamaStart = performance.now();
    try {
      const outcome = await extractEvents({
        document: normDoc,
        profiles: [],
        settings: {
          chunkChars: DEFAULT_LLM.chunkChars,
          maxChunks: DEFAULT_LLM.maxChunks,
          maxTokens: DEFAULT_LLM.maxTokens,
          temperature: DEFAULT_LLM.temperature,
        },
        provider,
        now: new Date(doc.reference_now),
        timezone: DEFAULT_TIMEZONE,
        existing: [],
      });
      llamaLatMs = Number((performance.now() - llamaStart).toFixed(2));
      candidates = outcome.items.map((item) => item.candidate);
      llamaCalls = provider.callRecords.length;
      retryCalls = provider.callRecords.filter((c) => c.is_retry).length;
      chunkCalls = llamaCalls - retryCalls;
      callTrace = provider.callRecords;
    } catch (err) {
      llamaLatMs = Number((performance.now() - llamaStart).toFixed(2));
      runtimeError = err instanceof Error ? err.message : String(err);
      llamaCalls = provider.callRecords.length;
      retryCalls = provider.callRecords.filter((c) => c.is_retry).length;
      chunkCalls = llamaCalls - retryCalls;
      callTrace = provider.callRecords;
    }
  }

  const e2eLatMs = Number((performance.now() - e2eStart).toFixed(2));
  const evalScore = scoreDocumentEvents(doc, screenResult.action, candidates, runtimeError);

  const record = {
    pipeline: pipelineId,
    doc_id: doc.doc_id,
    doc_label: doc.doc_label,
    filter_action: screenResult.action,
    filter_decision: screenResult.decision,
    filter_confidence: screenResult.confidence,
    filter_reason: screenResult.reason,
    filter_lat_ms: screenResult.filterLatMs,
    filter_server_compute_ms: screenResult.serverComputeMs ?? screenResult.filterLatMs,
    llama_calls_total: llamaCalls,
    llama_chunk_calls: chunkCalls,
    llama_retry_calls: retryCalls,
    llama_lat_ms: llamaLatMs,
    e2e_lat_ms: e2eLatMs,
    runtime_error: runtimeError,
    run_status: evalScore.status,
    returned_events_count: candidates.length,
    returned_events: candidates.map((c) => ({
      title: c.title,
      label: c.label,
      start_value: c.start.value,
      start_date: c.start.date,
      start_raw: c.start.raw,
      end_value: c.end?.value ?? null,
      end_date: c.end?.date ?? null,
      uncertain: c.uncertain,
      confidence: c.confidence,
      summary: c.summary,
      quote: c.quote ?? '',
    })),
    scoring: evalScore,
    llama_call_trace: callTrace,
  };

  appendLog({ event: 'DOC_RUN', ...record });
  console.log(
    `[${pipelineId}] ${doc.doc_id} (${doc.doc_label}) -> ${screenResult.action} | calls=${llamaCalls} (retry=${retryCalls}) | events=${candidates.length} | TP=${evalScore.tp} FP=${evalScore.fp} FN=${evalScore.fn_total} | filter=${screenResult.filterLatMs}ms e2e=${e2eLatMs}ms`,
  );
  return record;
}

// 5. Run all 3 pipelines sequentially: C0 -> C1 -> C2
const resultsByPipeline = { C0: [], C1: [], C2: [] };
for (const pipelineId of ['C0', 'C1', 'C2']) {
  console.log(`\n==================== STARTING PASS: ${pipelineId} ====================`);
  await runWarmup(pipelineId);
  for (const doc of DOCUMENTS) {
    const rec = await executeDocumentPipeline(pipelineId, doc);
    resultsByPipeline[pipelineId].push(rec);
  }
}

// 6. Compute aggregate comparison metrics
function summarizePipeline(pipelineId, records, c0TotalCalls) {
  const hasDocs = records.filter((r) => r.doc_label === 'HAS_SCHEDULE_CONTENT');
  const noDocs = records.filter((r) => r.doc_label === 'NO_SCHEDULE_CONTENT');
  const ncDocs = records.filter((r) => r.doc_label === 'NEEDS_CONTEXT');

  const hasForwarded = hasDocs.filter((r) => r.filter_action === 'FORWARD').length;
  const noSkipped = noDocs.filter((r) => r.filter_action === 'SKIP').length;
  const ncForwarded = ncDocs.filter((r) => r.filter_action === 'FORWARD').length;

  const tp = records.reduce((s, r) => s + r.scoring.tp, 0);
  const fp = records.reduce((s, r) => s + r.scoring.fp, 0);
  const fnTotal = records.reduce((s, r) => s + r.scoring.fn_total, 0);
  const fnFilter = records.reduce((s, r) => s + r.scoring.fn_filter, 0);
  const fnLlama = records.reduce((s, r) => s + r.scoring.fn_llama, 0);
  const runtimeErrors = records.filter((r) => r.runtime_error !== null).length;

  // Also separate FP on definite (HAS+NO) vs NEEDS_CONTEXT for full diagnostic clarity
  const fpHas = hasDocs.reduce((s, r) => s + r.scoring.fp, 0);
  const fpNo = noDocs.reduce((s, r) => s + r.scoring.fp, 0);
  const fpNc = ncDocs.reduce((s, r) => s + r.scoring.fp, 0);

  const precisionAll = tp + fp > 0 ? tp / (tp + fp) : 0;
  const precisionDefinite20 = tp + fpHas + fpNo > 0 ? tp / (tp + fpHas + fpNo) : 0;
  const recall = tp + fnTotal > 0 ? tp / (tp + fnTotal) : 0;
  const f1All = precisionAll + recall > 0 ? (2 * precisionAll * recall) / (precisionAll + recall) : 0;

  const totalCalls = records.reduce((s, r) => s + r.llama_calls_total, 0);
  const chunkCalls = records.reduce((s, r) => s + r.llama_chunk_calls, 0);
  const retryCalls = records.reduce((s, r) => s + r.llama_retry_calls, 0);
  const callsSavedVsC0 = c0TotalCalls - totalCalls;
  const callsSavedPct = c0TotalCalls > 0 ? (callsSavedVsC0 / c0TotalCalls) * 100 : 0;

  const e2eLats = records.map((r) => r.e2e_lat_ms);
  const filterLats = records.map((r) => r.filter_lat_ms);

  return {
    pipeline: pipelineId,
    doc_counts: {
      total: records.length,
      has_total: hasDocs.length,
      has_forwarded: hasForwarded,
      has_skipped_fn: hasDocs.length - hasForwarded,
      no_total: noDocs.length,
      no_skipped_tn: noSkipped,
      no_forwarded_fp: noDocs.length - noSkipped,
      nc_total: ncDocs.length,
      nc_forwarded: ncForwarded,
      nc_skipped: ncDocs.length - ncForwarded,
    },
    event_metrics: {
      gold_events_total: tp + fnTotal,
      tp_correct: tp,
      fp_wrong_total_24docs: fp,
      fp_breakdown: { on_HAS_docs: fpHas, on_NO_docs: fpNo, on_NEEDS_CONTEXT_docs: fpNc },
      fn_missed_total: fnTotal,
      fn_lost_by_filter_skip: fnFilter,
      fn_missed_by_llama_after_forward: fnLlama,
      precision_24docs: Number(precisionAll.toFixed(4)),
      precision_20definite_docs: Number(precisionDefinite20.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1_24docs: Number(f1All.toFixed(4)),
      runtime_error_docs: runtimeErrors,
    },
    llama_calls: {
      total_calls: totalCalls,
      chunk_calls: chunkCalls,
      retry_calls: retryCalls,
      calls_reduced_vs_c0: callsSavedVsC0,
      calls_reduced_pct_vs_c0: Number(callsSavedPct.toFixed(2)),
    },
    latency_ms: {
      e2e_total_ms: Number(e2eLats.reduce((a, b) => a + b, 0).toFixed(2)),
      e2e_mean_ms: Number((e2eLats.reduce((a, b) => a + b, 0) / e2eLats.length).toFixed(2)),
      e2e_median_ms: Number(median(e2eLats).toFixed(2)),
      e2e_p95_ms: Number(percentileLinear(e2eLats, 95).toFixed(2)),
      filter_total_ms: Number(filterLats.reduce((a, b) => a + b, 0).toFixed(2)),
      filter_median_ms: Number(median(filterLats).toFixed(2)),
      filter_p95_ms: Number(percentileLinear(filterLats, 95).toFixed(2)),
    },
  };
}

const c0TotalCalls = resultsByPipeline.C0.reduce((s, r) => s + r.llama_calls_total, 0);
const summaryC0 = summarizePipeline('C0', resultsByPipeline.C0, c0TotalCalls);
const summaryC1 = summarizePipeline('C1', resultsByPipeline.C1, c0TotalCalls);
const summaryC2 = summarizePipeline('C2', resultsByPipeline.C2, c0TotalCalls);

// 7. Write Wide Per-ID CSV (Deliverable 2) + Long Per-ID CSV
function formatReturnedEvents(rec) {
  if (rec.runtime_error) return `RUNTIME_ERROR: ${rec.runtime_error}`;
  if (rec.filter_action === 'SKIP') return '[] (SKIPPED_BY_FILTER)';
  if (rec.returned_events.length === 0) return '[] (OK_NO_EVENTS)';
  return rec.returned_events
    .map(
      (e, i) =>
        `#${i + 1} ${e.title} | start=${e.start_value ?? e.start_date ?? 'null'} (raw:${e.start_raw ?? ''}) | end=${e.end_value ?? e.end_date ?? 'null'} | unc=[${e.uncertain.join(';')}]`,
    )
    .join(' || ');
}

const wideHeaders = [
  'doc_id',
  'source_origin',
  'doc_label',
  'missing_in_source',
  'gold_event_count',
  'gold_events',
  'extension_text',
  // C0
  'c0_filter_decision',
  'c0_filter_reason',
  'c0_run_status',
  'c0_returned_events',
  'c0_tp',
  'c0_fp',
  'c0_fn_filter',
  'c0_fn_llama',
  'c0_llama_calls',
  'c0_llama_retries',
  'c0_e2e_lat_ms',
  // C1
  'c1_filter_decision',
  'c1_filter_reason',
  'c1_run_status',
  'c1_returned_events',
  'c1_tp',
  'c1_fp',
  'c1_fn_filter',
  'c1_fn_llama',
  'c1_llama_calls',
  'c1_llama_retries',
  'c1_filter_lat_ms',
  'c1_e2e_lat_ms',
  // C2
  'c2_filter_decision',
  'c2_filter_reason',
  'c2_run_status',
  'c2_returned_events',
  'c2_tp',
  'c2_fp',
  'c2_fn_filter',
  'c2_fn_llama',
  'c2_llama_calls',
  'c2_llama_retries',
  'c2_filter_lat_ms',
  'c2_e2e_lat_ms',
];

const wideRows = [wideHeaders.join(',')];
for (let i = 0; i < DOCUMENTS.length; i++) {
  const d = DOCUMENTS[i];
  const r0 = resultsByPipeline.C0[i];
  const r1 = resultsByPipeline.C1[i];
  const r2 = resultsByPipeline.C2[i];
  const goldStr = d.gold_events
    .map(
      (g) =>
        `${g.event_id}:${g.title_canonical} [${g.change_type}] (${g.expected_start_date ?? 'NO_DATE'}${g.expected_start_time ? 'T' + g.expected_start_time : g.expected_raw_time_token ? ' raw:' + g.expected_raw_time_token : ''})`,
    )
    .join(' || ');

  wideRows.push(
    [
      d.doc_id,
      d.source_origin,
      d.doc_label,
      d.missing_in_source_doc.join(';'),
      d.gold_events.length,
      goldStr || '[]',
      d.extension_text,
      // C0
      `${r0.filter_action} (${r0.filter_decision})`,
      r0.filter_reason,
      r0.run_status,
      formatReturnedEvents(r0),
      r0.scoring.tp,
      r0.scoring.fp,
      r0.scoring.fn_filter,
      r0.scoring.fn_llama,
      r0.llama_calls_total,
      r0.llama_retry_calls,
      r0.e2e_lat_ms,
      // C1
      `${r1.filter_action} (${r1.filter_decision})`,
      r1.filter_reason,
      r1.run_status,
      formatReturnedEvents(r1),
      r1.scoring.tp,
      r1.scoring.fp,
      r1.scoring.fn_filter,
      r1.scoring.fn_llama,
      r1.llama_calls_total,
      r1.llama_retry_calls,
      r1.filter_lat_ms,
      r1.e2e_lat_ms,
      // C2
      `${r2.filter_action} (${r2.filter_decision})`,
      r2.filter_reason,
      r2.run_status,
      formatReturnedEvents(r2),
      r2.scoring.tp,
      r2.scoring.fp,
      r2.scoring.fn_filter,
      r2.scoring.fn_llama,
      r2.llama_calls_total,
      r2.llama_retry_calls,
      r2.filter_lat_ms,
      r2.e2e_lat_ms,
    ]
      .map(csvEscape)
      .join(','),
  );
}

const wideCsvPath = path.resolve(OUT_DIR, 'moc1_per_id_comparison.csv');
fs.writeFileSync(wideCsvPath, '\uFEFF' + wideRows.join('\n') + '\n', 'utf8');

// Also write long-format CSV (72 rows) for easy spreadsheet filtering
const longHeaders = [
  'pipeline', 'doc_id', 'source_origin', 'doc_label', 'missing_in_source',
  'gold_event_count', 'gold_events', 'filter_action', 'filter_decision',
  'filter_confidence', 'filter_reason', 'run_status', 'returned_events_count',
  'returned_events', 'tp', 'fp', 'fn_total', 'fn_lost_by_filter', 'fn_missed_by_llama',
  'missed_gold_ids', 'fp_details', 'llama_calls_total', 'llama_chunk_calls',
  'llama_retry_calls', 'filter_lat_ms', 'llama_lat_ms', 'e2e_lat_ms', 'extension_text',
];
const longRows = [longHeaders.join(',')];
for (const pipelineId of ['C0', 'C1', 'C2']) {
  for (let i = 0; i < DOCUMENTS.length; i++) {
    const d = DOCUMENTS[i];
    const r = resultsByPipeline[pipelineId][i];
    const goldStr = d.gold_events
      .map(
        (g) =>
          `${g.event_id}:${g.title_canonical} [${g.change_type}] (${g.expected_start_date ?? 'NO_DATE'}${g.expected_start_time ? 'T' + g.expected_start_time : g.expected_raw_time_token ? ' raw:' + g.expected_raw_time_token : ''})`,
      )
      .join(' || ');
    longRows.push(
      [
        pipelineId,
        d.doc_id,
        d.source_origin,
        d.doc_label,
        d.missing_in_source_doc.join(';'),
        d.gold_events.length,
        goldStr || '[]',
        r.filter_action,
        r.filter_decision,
        r.filter_confidence ?? '',
        r.filter_reason,
        r.run_status,
        r.returned_events_count,
        formatReturnedEvents(r),
        r.scoring.tp,
        r.scoring.fp,
        r.scoring.fn_total,
        r.scoring.fn_filter,
        r.scoring.fn_llama,
        r.scoring.missed_gold_ids.join(';'),
        r.scoring.fp_summaries.join(' || '),
        r.llama_calls_total,
        r.llama_chunk_calls,
        r.llama_retry_calls,
        r.filter_lat_ms,
        r.llama_lat_ms,
        r.e2e_lat_ms,
        d.extension_text,
      ]
        .map(csvEscape)
        .join(','),
    );
  }
}
const longCsvPath = path.resolve(OUT_DIR, 'moc1_per_id_72runs_long.csv');
fs.writeFileSync(longCsvPath, '\uFEFF' + longRows.join('\n') + '\n', 'utf8');

const summaryPayload = {
  completed_at: new Date().toISOString(),
  execution_design: {
    pass_order: ['C0', 'C1', 'C2'],
    warmup_per_pass: '1 non-corpus Vietnamese schedule sentence through active filter (if any) + Llama v5 prompt before V01..V24',
    kv_cache_condition:
      'llama-server has 4 slots (-c 8192); running all 24 distinct documents sequentially per pass evicts document-specific tokens across passes while keeping the shared v5 system-prompt prefix warm identically for C0, C1, and C2.',
  },
  server_meta: serverMeta,
  summaries: { C0: summaryC0, C1: summaryC1, C2: summaryC2 },
  output_hashes: {
    moc1_per_id_comparison_csv: sha256File(wideCsvPath),
    moc1_per_id_72runs_long_csv: sha256File(longCsvPath),
    moc1_raw_execution_log_jsonl: sha256File(logFilePath),
  },
};

const summaryPath = path.resolve(OUT_DIR, 'moc1_summary_metrics.json');
fs.writeFileSync(summaryPath, JSON.stringify(summaryPayload, null, 2), 'utf8');

await vite.close();
console.log('\n==================== MOC 1 E2E BENCHMARK COMPLETE ====================');
console.log(JSON.stringify(summaryPayload.summaries, null, 2));
