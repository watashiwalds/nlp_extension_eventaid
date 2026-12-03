/**
 * tools/moc1_e2e/moc1_scorer.mjs
 * Deterministic Event Matching & End-to-End Pipeline Metrics Scorer (Locked before confirmation run).
 *
 * Implements:
 * 1. Content match: Jaccard >= 0.50 on normalized title tokens OR all required_keyword_groups matched in normalized (title + summary).
 * 2. Date & Time match: exact YYYY-MM-DD, <= 15 minutes tolerance for explicit HH:mm, strict handling of missing_in_source
 *    ('date', 'time', 'year', 'exact_time') — penalizes invented dates/times when genuinely absent in source.
 * 3. Change-type match ('new' | 'reschedule' | 'cancel'): verifies cancellation/closure cues on 'cancel' and target schedule on 'reschedule'.
 * 4. Decomposes FN into FN_filter (events lost because filter decided SKIP) vs FN_llama (events missed by Llama after FORWARD).
 * 5. Computes Median and P95 using linear interpolation at index 0.95 * (N - 1), matching DINH_CHINH_VA_KET_THUC_C_A_EVENTAID.md.
 */

export function normalizeAscii(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(text) {
  return new Set(normalizeAscii(text).split(' ').filter(Boolean));
}

function jaccardTokens(a, b) {
  const sa = tokenSet(a);
  const sb = tokenSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared += 1;
  return shared / (sa.size + sb.size - shared);
}

function parseMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function extractActualDate(candidate) {
  if (candidate?.start?.value && candidate.start.value.length >= 10) {
    return candidate.start.value.slice(0, 10);
  }
  if (candidate?.start?.date && candidate.start.date.length >= 10) {
    return candidate.start.date.slice(0, 10);
  }
  return null;
}

export function extractActualTime(candidate) {
  if (candidate?.start?.value && candidate.start.value.length >= 16) {
    return candidate.start.value.slice(11, 16);
  }
  return null;
}

const CANCEL_CUE_RE = /\b(tam ngung|tam dong|tam hoan|hoan|huy|nghi|dong cua)\b/;

export function matchesContent(candidate, gold) {
  const normActualTitle = normalizeAscii(candidate.title);
  const normGoldTitle = normalizeAscii(gold.title_canonical);
  if (!normActualTitle) return false;
  if (normActualTitle === normGoldTitle) return true;
  if (jaccardTokens(candidate.title, gold.title_canonical) >= 0.5) return true;

  const fullTextNorm = normalizeAscii(
    `${candidate.title} ${(candidate.summary ?? []).join(' ')}`,
  );
  if (Array.isArray(gold.required_keyword_groups) && gold.required_keyword_groups.length > 0) {
    return gold.required_keyword_groups.every((synGroup) =>
      synGroup.some((phrase) => fullTextNorm.includes(normalizeAscii(phrase))),
    );
  }
  return false;
}

export function matchesChangeType(candidate, gold) {
  const fullTextNorm = normalizeAscii(
    `${candidate.title} ${(candidate.summary ?? []).join(' ')}`,
  );
  if (gold.change_type === 'cancel') {
    return CANCEL_CUE_RE.test(fullTextNorm);
  }
  if (gold.change_type === 'reschedule') {
    // Must not mislabel an active/reopened/rescheduled target as pure cancellation without reopen/move cue
    if (CANCEL_CUE_RE.test(fullTextNorm) && !/\b(doi|chuyen|bu|tro lai|mo cua|lai|dieu chinh)\b/.test(fullTextNorm)) {
      return false;
    }
    return true;
  }
  // 'new' event should not be hallucinated as cancelled
  if (CANCEL_CUE_RE.test(normalizeAscii(candidate.title))) {
    return false;
  }
  return true;
}

export function matchesDateTime(candidate, gold) {
  const missing = new Set(gold.missing_in_source ?? []);
  const aDate = extractActualDate(candidate);
  const aTime = extractActualTime(candidate);
  const rawCombined = `${candidate?.start?.raw ?? ''} ${candidate?.quote ?? ''} ${(candidate?.summary ?? []).join(' ')}`;

  // 1. Date check
  if (gold.expected_start_date === null) {
    // Source genuinely lacks date (e.g. V08 action+hour deadline): model MUST NOT invent a calendar date
    if (aDate !== null) return { ok: false, reason: `invented_date(${aDate})` };
  } else {
    if (aDate === gold.expected_start_date) {
      // Exact match (includes grounded contextYear inference when 'year' is in missing_in_source)
    } else if (missing.has('year') && aDate === null) {
      // Acceptable conservative fallback if model kept year uncertain and preserved DD/MM in raw
      const [, mm, dd] = gold.expected_start_date.split('-');
      const dNum = Number(dd);
      const mNum = Number(mm);
      const ddmmRe = new RegExp(`\\b0?${dNum}\\s*[/-]\\s*0?${mNum}\\b`);
      if (!ddmmRe.test(rawCombined)) {
        return { ok: false, reason: `missing_ddmm_in_raw_for_yearless(${aDate})` };
      }
    } else {
      return { ok: false, reason: `date_mismatch(got=${aDate},exp=${gold.expected_start_date})` };
    }
  }

  // 2. Time check
  if (gold.expected_start_time === null) {
    if (missing.has('date') && gold.expected_raw_time_token) {
      // Hour-only deadline without date (normalizeDateTime leaves value=null, date=null, raw='trước 17:30')
      if (aTime !== null) return { ok: false, reason: `unexpected_iso_time_without_date(${aTime})` };
      const normRaw = rawCombined.replace('h', ':');
      if (!normRaw.includes(gold.expected_raw_time_token)) {
        return { ok: false, reason: `missing_raw_time_token(${gold.expected_raw_time_token})` };
      }
    } else if (missing.has('time')) {
      // Date-only event: model MUST NOT invent an ungrounded clock time
      if (aTime !== null) return { ok: false, reason: `invented_time_on_date_only(${aTime})` };
    }
  } else {
    if (aTime !== null) {
      const aMin = parseMinutes(aTime);
      const gMin = parseMinutes(gold.expected_start_time);
      if (aMin === null || gMin === null || Math.abs(aMin - gMin) > 15) {
        return { ok: false, reason: `time_mismatch(got=${aTime},exp=${gold.expected_start_time})` };
      }
    } else if (missing.has('exact_time')) {
      // Vague time phrase ("buổi chiều"): conservative null time with gio_chua_ro is also acceptable
      const uncertain = candidate?.uncertain ?? [];
      if (!uncertain.includes('gio_chua_ro') && !uncertain.includes('gio_suy_doan')) {
        return { ok: false, reason: 'missing_time_without_uncertainty_flag' };
      }
    } else {
      return { ok: false, reason: `missing_expected_time(exp=${gold.expected_start_time})` };
    }
  }

  return { ok: true, reason: 'matched' };
}

/**
 * Score a single document for a given pipeline execution.
 * If filterAction === 'SKIP', actualCandidates MUST be [] and all gold events count as fn_filter.
 * If runtimeError != null, document is flagged as runtime_error and NOT conflated with valid 0-event output.
 */
export function scoreDocumentEvents(doc, filterAction, actualCandidates, runtimeError = null) {
  const goldEvents = doc.gold_events ?? [];
  if (runtimeError) {
    return {
      status: 'RUNTIME_ERROR',
      tp: 0,
      fp: 0,
      fn_total: goldEvents.length,
      fn_filter: 0,
      fn_llama: 0,
      fn_runtime_error: goldEvents.length,
      matched_pairs: [],
      missed_gold_ids: goldEvents.map((g) => g.event_id),
      fp_summaries: [],
    };
  }

  if (filterAction === 'SKIP') {
    return {
      status: 'SKIPPED_BY_FILTER',
      tp: 0,
      fp: 0,
      fn_total: goldEvents.length,
      fn_filter: goldEvents.length,
      fn_llama: 0,
      fn_runtime_error: 0,
      matched_pairs: [],
      missed_gold_ids: goldEvents.map((g) => g.event_id),
      fp_summaries: [],
    };
  }

  const usedActual = new Set();
  const matchedPairs = [];

  for (let gi = 0; gi < goldEvents.length; gi++) {
    const gold = goldEvents[gi];
    for (let ai = 0; ai < actualCandidates.length; ai++) {
      if (usedActual.has(ai)) continue;
      const cand = actualCandidates[ai];
      if (!matchesContent(cand, gold)) continue;
      if (!matchesChangeType(cand, gold)) continue;
      const dt = matchesDateTime(cand, gold);
      if (!dt.ok) continue;

      usedActual.add(ai);
      matchedPairs.push({
        gold_event_id: gold.event_id,
        actual_index: ai,
        actual_title: cand.title,
        actual_start: cand.start?.value ?? cand.start?.date ?? cand.start?.raw ?? null,
      });
      break;
    }
  }

  const matchedGoldIds = new Set(matchedPairs.map((p) => p.gold_event_id));
  const missedGoldIds = goldEvents.filter((g) => !matchedGoldIds.has(g.event_id)).map((g) => g.event_id);
  const fpCandidates = actualCandidates
    .map((c, idx) => ({ c, idx }))
    .filter(({ idx }) => !usedActual.has(idx));

  return {
    status: actualCandidates.length > 0 ? 'EXTRACTED_EVENTS' : 'OK_NO_EVENTS',
    tp: matchedPairs.length,
    fp: fpCandidates.length,
    fn_total: missedGoldIds.length,
    fn_filter: 0,
    fn_llama: missedGoldIds.length,
    fn_runtime_error: 0,
    matched_pairs: matchedPairs,
    missed_gold_ids: missedGoldIds,
    fp_summaries: fpCandidates.map(({ c }) => `${c.title} [${c.start?.value ?? c.start?.date ?? c.start?.raw ?? 'null'}]`),
  };
}

/**
 * Linear interpolation percentile matching numpy.percentile(..., method='linear')
 * and DINH_CHINH_VA_KET_THUC_C_A_EVENTAID.md: pos = p/100 * (N - 1).
 */
export function percentileLinear(values, p) {
  if (!values || values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const pos = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

export function median(values) {
  return percentileLinear(values, 50);
}
