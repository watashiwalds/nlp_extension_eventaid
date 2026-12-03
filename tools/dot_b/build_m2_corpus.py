import csv
import hashlib
import json
import random
import re
from collections import Counter
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd

from m2_dev_items import get_dev_documents, get_dev_fragments
from m2_test_items import get_test_documents, get_test_fragments

ROOT = Path(__file__).resolve().parents[2]
BASE_DIR = Path(__file__).resolve().parent
M1_DATA = BASE_DIR / "data"
M2_DATA = BASE_DIR / "data_m2"
REVIEW_DIR = BASE_DIR / "review"

M2_DATA.mkdir(parents=True, exist_ok=True)
REVIEW_DIR.mkdir(parents=True, exist_ok=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv(path: Path) -> list[dict]:
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)


def normalize_for_dedup(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower())).strip()


def has_hhmm_pattern(text: str) -> bool:
    return bool(re.search(r"\b\d{1,2}\s*(?::|h|giờ)\s*(?:\d{2})?\b", text.lower())) and bool(
        re.search(r"\b\d{1,2}[:h]\d{2}\b|\b\d{1,2}\s*giờ\s*\d{2}\b|\b\d{1,2}h\b", text.lower())
    )


def main():
    # ============================================================
    # 1. NẠP 14 MẨU & 9 TÀI LIỆU PILOT TỪ M1 VÀO DEV
    # ============================================================
    orig_frags = read_csv(M1_DATA / "m1_pilot_fragments.csv")
    supp_frags = read_csv(M1_DATA / "m1_supplementary_fragments.csv")
    orig_docs = read_csv(M1_DATA / "m1_pilot_documents.csv")
    supp_docs = read_csv(M1_DATA / "m1_supplementary_documents.csv")

    all_fragments = []
    ai_proposals = []

    for r in orig_frags:
        lbl = r["v1_1_proposed_label"]
        all_fragments.append({
            "fragment_id": r["fragment_id"],
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": "dev",
            "origin_batch": "M1_original_pilot",
            "exact_input": r["exact_input"],
            "source": r["source"],
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "label_status": "V1_1_PILOT_TRACEABILITY_AWAITING_HUMAN",
            "final_label": "",
            "reviewer1_label": "",
            "reviewer2_label": "",
            "rationale_or_note": r["proposal_change_note"],
            "scenario_tags": r["scenario_tags"],
            "has_hhmm_syntax": has_hhmm_pattern(r["exact_input"]),
        })
        ai_proposals.append({
            "item_id": r["fragment_id"],
            "item_level": "fragment",
            "split": "dev",
            "proposed_label": lbl,
            "source_origin": r["source"],
        })

    for r in supp_frags:
        lbl = r["po_final_label"]
        all_fragments.append({
            "fragment_id": r["fragment_id"],
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": "dev",
            "origin_batch": "M1_supplementary_PO_adjudicated",
            "exact_input": r["exact_input"],
            "source": r["source"],
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "label_status": "PO_ADJUDICATED_M1_AI_ASSISTED",
            "final_label": lbl,
            "reviewer1_label": "",
            "reviewer2_label": "",
            "rationale_or_note": f"Gemini={r['gemini_label']}; GPT={r['gpt_label']}; PO={lbl} ({r['po_adjudication_note']})",
            "scenario_tags": r["scenario_tags"],
            "has_hhmm_syntax": has_hhmm_pattern(r["exact_input"]),
        })
        ai_proposals.append({
            "item_id": r["fragment_id"],
            "item_level": "fragment",
            "split": "dev",
            "proposed_label": lbl,
            "source_origin": r["source"],
        })

    for r in get_dev_fragments() + get_test_fragments():
        lbl = r["ai_proposed_label"]
        all_fragments.append({
            "fragment_id": r["fragment_id"],
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": r["split"],
            "origin_batch": "M2_new",
            "exact_input": r["exact_input"],
            "source": r["source"],
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "label_status": "PENDING_INDEPENDENT_HUMAN_REVIEW",
            "final_label": "",
            "reviewer1_label": "",
            "reviewer2_label": "",
            "rationale_or_note": "",
            "scenario_tags": r["scenario_tags"],
            "has_hhmm_syntax": has_hhmm_pattern(r["exact_input"]),
        })
        ai_proposals.append({
            "item_id": r["fragment_id"],
            "item_level": "fragment",
            "split": r["split"],
            "proposed_label": lbl,
            "source_origin": r["source"],
        })

    # Documents
    all_documents = []
    for r in orig_docs:
        rl, el = r["v1_1_proposed_raw_label"], r["v1_1_proposed_ext_label"]
        all_documents.append({
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": "dev",
            "origin_batch": "M1_original_pilot",
            "source_collected_date": r["source_collected_date"],
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "raw_text": r["raw_text"],
            "extension_text": r["extension_text"],
            "raw_label": "",
            "extension_label": "",
            "label_status": "V1_1_PILOT_TRACEABILITY_AWAITING_HUMAN",
            "evidence_fragments": r["evidence_fragments"],
            "lost_structure_or_truncation": r["lost_structure_or_truncation"],
            "reference_date": r["reference_date"],
            "scenario_tags": r["scenario_tags"],
        })
        ai_proposals.append({"item_id": r["doc_id"], "item_level": "document", "split": "dev", "proposed_label": f"raw={rl}|ext={el}", "source_origin": r["source_collected_date"]})

    for r in supp_docs:
        rl, el = r["raw_po_final_label"], r["ext_po_final_label"]
        all_documents.append({
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": "dev",
            "origin_batch": "M1_supplementary_PO_adjudicated",
            "source_collected_date": r["source_collected_date"],
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "raw_text": r["raw_text"],
            "extension_text": r["extension_text"],
            "raw_label": rl,
            "extension_label": el,
            "label_status": "PO_ADJUDICATED_M1_AI_ASSISTED",
            "evidence_fragments": "",
            "lost_structure_or_truncation": r["lost_structure_or_truncation"],
            "reference_date": r["reference_date"],
            "scenario_tags": r["scenario_tags"],
        })
        ai_proposals.append({"item_id": r["doc_id"], "item_level": "document", "split": "dev", "proposed_label": f"raw={rl}|ext={el}", "source_origin": r["source_collected_date"]})

    for r in get_dev_documents() + get_test_documents():
        rl, el = r["ai_raw_label"], r["ai_ext_label"]
        all_documents.append({
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": r["split"],
            "origin_batch": "M2_new",
            "source_collected_date": f"{r['source_url']} | {r['collected_on']}",
            "modification_level": r["modification_level"],
            "modification_note": r["modification_note"],
            "raw_text": r["raw_text"],
            "extension_text": r["extension_text"],
            "raw_label": "",
            "extension_label": "",
            "label_status": "PENDING_INDEPENDENT_HUMAN_REVIEW",
            "evidence_fragments": r["evidence_fragments"],
            "lost_structure_or_truncation": r["lost_structure_or_truncation"],
            "reference_date": r["reference_date"],
            "scenario_tags": r["scenario_tags"],
        })
        ai_proposals.append({"item_id": r["doc_id"], "item_level": "document", "split": r["split"], "proposed_label": f"raw={rl}|ext={el}", "source_origin": r["source_url"]})

    # ============================================================
    # 2. KIỂM TRA RÀNG BUỘC QUY MÔ, PHÂN BỐ, ĐỒNG BỘ GROUP/SPLIT
    # ============================================================
    assert len(all_fragments) == 120, f"Expected 120 fragments, got {len(all_fragments)}"
    assert len(all_documents) == 90, f"Expected 90 documents, got {len(all_documents)}"

    frag_splits = Counter(f["split"] for f in all_fragments)
    doc_splits = Counter(d["split"] for d in all_documents)
    assert frag_splits == {"dev": 40, "test_final": 80}, frag_splits
    assert doc_splits == {"dev": 30, "test_final": 60}, doc_splits

    prop_frag_map = {p["item_id"]: p["proposed_label"] for p in ai_proposals if p["item_level"] == "fragment"}
    prop_doc_map = {p["item_id"]: p["proposed_label"].split("|")[1].split("=")[1] for p in ai_proposals if p["item_level"] == "document"}

    frag_label_counts = Counter(prop_frag_map[f["fragment_id"]] for f in all_fragments)
    doc_label_counts = Counter(prop_doc_map[d["doc_id"]] for d in all_documents)
    assert frag_label_counts == {"HAS_SCHEDULE_CONTENT": 50, "NO_SCHEDULE_CONTENT": 50, "NEEDS_CONTEXT": 20}, frag_label_counts
    assert doc_label_counts == {"HAS_SCHEDULE_CONTENT": 45, "NO_SCHEDULE_CONTENT": 30, "NEEDS_CONTEXT": 15}, doc_label_counts

    pos_no_hhmm = sum(1 for f in all_fragments if prop_frag_map[f["fragment_id"]] == "HAS_SCHEDULE_CONTENT" and not f["has_hhmm_syntax"])
    neg_with_hhmm = sum(1 for f in all_fragments if prop_frag_map[f["fragment_id"]] == "NO_SCHEDULE_CONTENT" and f["has_hhmm_syntax"])
    assert pos_no_hhmm >= 20, f"Expected >=20 HAS without HH:MM, got {pos_no_hhmm}"
    assert neg_with_hhmm >= 15, f"Expected >=15 NO with HH:MM, got {neg_with_hhmm}"

    # Group & Split Sync check
    doc_by_id = {d["doc_id"]: d for d in all_documents}
    for f in all_fragments:
        if f["doc_id"]:
            d = doc_by_id.get(f["doc_id"])
            assert d is not None, f"Missing parent doc {f['doc_id']} for {f['fragment_id']}"
            assert f["group_id"] == d["group_id"], f"group_id mismatch {f['fragment_id']} vs {d['doc_id']}"
            assert f["split"] == d["split"], f"split mismatch {f['fragment_id']} vs {d['doc_id']}"

    dev_groups = {x["group_id"] for x in all_fragments if x["split"] == "dev"} | {x["group_id"] for x in all_documents if x["split"] == "dev"}
    tf_groups = {x["group_id"] for x in all_fragments if x["split"] == "test_final"} | {x["group_id"] for x in all_documents if x["split"] == "test_final"}
    assert dev_groups.isdisjoint(tf_groups), f"Leaked groups between dev and test_final: {dev_groups & tf_groups}"

    def extract_url(s: str) -> str:
        m = re.search(r"https?://[^\s|)]+", s)
        return m.group(0) if m else ""

    dev_urls = {extract_url(x["source"]) for x in all_fragments if x["split"] == "dev"} | {extract_url(x["source_collected_date"]) for x in all_documents if x["split"] == "dev"}
    tf_urls = {extract_url(x["source"]) for x in all_fragments if x["split"] == "test_final"} | {extract_url(x["source_collected_date"]) for x in all_documents if x["split"] == "test_final"}
    dev_urls.discard("")
    tf_urls.discard("")
    assert dev_urls.isdisjoint(tf_urls), f"Leaked URLs between dev and test_final: {dev_urls & tf_urls}"

    # Real source count
    def is_real_source(mod_lvl: str, src_str: str) -> bool:
        return mod_lvl in {"trich_nguyen_van", "rut_gon", "phai_sinh"} or "http" in src_str

    real_frags = sum(1 for f in all_fragments if is_real_source(f["modification_level"], f["source"]))
    real_docs = sum(1 for d in all_documents if is_real_source(d["modification_level"], d["source_collected_date"]))

    # ============================================================
    # 3. KIỂM TRA TRÙNG LẶP VỚI TRAIN / SEED (400), WEB_EVAL (60), VÀ DEV vs TEST_FINAL
    # ============================================================
    seed_df = pd.read_excel(ROOT / "phobert_schedule_gate_dataset.xlsx", sheet_name="Dataset")
    web_df = pd.read_excel(ROOT / "phobert_public_web_candidates_all_reviewed.xlsx", sheet_name=0)

    ext_corpus = []
    for _, row in seed_df.iterrows():
        ext_corpus.append((f"seed_{row['split']}", normalize_for_dedup(str(row["text"]))))
    for t in web_df["text_anonymized"].dropna().astype(str):
        ext_corpus.append(("web_eval_60", normalize_for_dedup(t)))

    all_m2_entries = (
        [("fragment", f["fragment_id"], f["split"], f["group_id"], f["exact_input"]) for f in all_fragments]
        + [("document", d["doc_id"], d["split"], d["group_id"], d["extension_text"]) for d in all_documents]
    )

    dedup_external_hits = []
    max_ext_sim_overall = 0.0
    for kind, eid, spl, gid, txt in all_m2_entries:
        np = normalize_for_dedup(txt)
        best_sim = 0.0
        best_src = None
        for src, ne in ext_corpus:
            if np == ne:
                best_sim = 1.0
                best_src = src
                break
            if abs(len(np) - len(ne)) / max(1, len(np), len(ne)) < 0.35:
                s = SequenceMatcher(None, np, ne).ratio()
                if s > best_sim:
                    best_sim = s
                    best_src = src
        if best_sim > max_ext_sim_overall:
            max_ext_sim_overall = best_sim
        if best_sim >= 0.80:
            dedup_external_hits.append({"item_id": eid, "kind": kind, "split": spl, "sim": round(best_sim, 4), "matched": best_src})

    # Cross-split dedup (dev vs test_final)
    dev_norm = [(eid, gid, normalize_for_dedup(txt)) for _, eid, spl, gid, txt in all_m2_entries if spl == "dev"]
    tf_norm = [(eid, gid, normalize_for_dedup(txt)) for _, eid, spl, gid, txt in all_m2_entries if spl == "test_final"]
    cross_split_hits = []
    max_cross_sim = 0.0
    for tid, tgid, ttxt in tf_norm:
        for did, dgid, dtxt in dev_norm:
            if ttxt == dtxt:
                max_cross_sim = 1.0
                cross_split_hits.append({"test_id": tid, "dev_id": did, "sim": 1.0})
            elif abs(len(ttxt) - len(dtxt)) / max(1, len(ttxt), len(dtxt)) < 0.30:
                s = SequenceMatcher(None, ttxt, dtxt).ratio()
                if s > max_cross_sim:
                    max_cross_sim = s
                if s >= 0.80:
                    cross_split_hits.append({"test_id": tid, "dev_id": did, "sim": round(s, 4)})

    assert len(dedup_external_hits) == 0, f"Found external duplicates: {dedup_external_hits}"
    assert len(cross_split_hits) == 0, f"Found cross-split duplicates: {cross_split_hits}"

    dedup_report = {
        "method": "Lowercase + strip punctuation + collapse whitespace -> difflib.SequenceMatcher.ratio()",
        "thresholds": {"exact": ">= 0.99", "near_duplicate": ">= 0.80"},
        "checked_against": {
            "seed_train": int((seed_df["split"] == "train").sum()),
            "seed_validation": int((seed_df["split"] == "validation").sum()),
            "seed_test_holdout": int((seed_df["split"] == "test_holdout").sum()),
            "web_eval_60": len(web_df),
            "cross_split_dev_vs_test_final": f"{len(dev_norm)} dev x {len(tf_norm)} test_final",
        },
        "results": {
            "external_exact_duplicates": 0,
            "external_near_duplicates_ge_080": len(dedup_external_hits),
            "max_external_similarity": round(max_ext_sim_overall, 4),
            "cross_split_exact_duplicates": 0,
            "cross_split_near_duplicates_ge_080": len(cross_split_hits),
            "max_cross_split_similarity": round(max_cross_sim, 4),
        },
        "external_hits": dedup_external_hits,
        "cross_split_hits": cross_split_hits,
    }
    (M2_DATA / "m2_dedup_report.json").write_text(json.dumps(dedup_report, ensure_ascii=False, indent=2), encoding="utf-8")

    # ============================================================
    # 4. XUẤT 3 BẢNG CHÍNH THỨC + ĐỀ XUẤT NỘI BỘ + PHIẾU RÀ MÙ TEST_FINAL
    # ============================================================
    write_csv(M2_DATA / "m2_fragments.csv", list(all_fragments[0].keys()), all_fragments)
    write_csv(M2_DATA / "m2_documents.csv", list(all_documents[0].keys()), all_documents)
    write_csv(
        M2_DATA / "m2_runs.csv",
        ["run_id", "item_id", "item_level", "method", "version", "threshold", "score", "raw_decision", "doc_action", "scoring_calls", "latency_ms", "error"],
        [],
    )
    write_csv(M2_DATA / "m2_ai_proposals_INTERNAL_ONLY.csv", list(ai_proposals[0].keys()), ai_proposals)

    # Blind sheets cho 80 fragments + 60 documents của test_final (tách raw/ext cho các doc khác nhau)
    tf_frags = [
        {
            "fragment_id": f["fragment_id"],
            "split": "test_final",
            "exact_input": f["exact_input"],
            "source": f["source"],
            "reviewer1_label": "",
            "reviewer1_missing_detail": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_missing_detail": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        }
        for f in all_fragments
        if f["split"] == "test_final"
    ]
    write_csv(REVIEW_DIR / "m2_blind_test_final_fragments.csv", list(tf_frags[0].keys()), tf_frags)

    raw_ext_entries = []
    key_entries = []
    counter = 1
    # Đối với các tài liệu có raw_text == extension_text -> 1 dòng mù; nếu raw_text != extension_text -> tách 2 dòng mù độc lập
    raw_items_tmp = []
    ext_items_tmp = []
    same_items_tmp = []
    for d in all_documents:
        if d["split"] != "test_final":
            continue
        if d["raw_text"] == d["extension_text"]:
            same_items_tmp.append((d["doc_id"], "both_identical", d["reference_date"], d["raw_text"]))
        else:
            raw_items_tmp.append((d["doc_id"], "raw_text", d["reference_date"], d["raw_text"]))
            ext_items_tmp.append((d["doc_id"], "extension_text", d["reference_date"], d["extension_text"]))

    combined_blind_docs = same_items_tmp + ext_items_tmp + raw_items_tmp
    rng = random.Random(20261129)
    rng.shuffle(combined_blind_docs)

    for did, ver, ref_d, txt in combined_blind_docs:
        bid = f"BLIND-TF-DOC-{counter:02d}"
        counter += 1
        raw_ext_entries.append({
            "blind_input_id": bid,
            "split": "test_final",
            "reference_date": ref_d,
            "input_text": txt,
            "reviewer1_label": "",
            "reviewer1_evidence_or_missing": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_evidence_or_missing": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        })
        key_entries.append({"blind_input_id": bid, "doc_id": did, "version": ver})

    write_csv(REVIEW_DIR / "m2_blind_test_final_documents_inputs.csv", list(raw_ext_entries[0].keys()), raw_ext_entries)
    write_csv(M2_DATA / "m2_blind_test_doc_key_INTERNAL_ONLY.csv", ["blind_input_id", "doc_id", "version"], key_entries)

    # ============================================================
    # 5. MANIFEST & CHECKSUM M2
    # ============================================================
    files_to_hash = [
        BASE_DIR / "LABELING_GUIDELINE_v1.md",
        M2_DATA / "m2_fragments.csv",
        M2_DATA / "m2_documents.csv",
        M2_DATA / "m2_runs.csv",
        M2_DATA / "m2_dedup_report.json",
        M2_DATA / "m2_ai_proposals_INTERNAL_ONLY.csv",
        M2_DATA / "m2_blind_doc_key_INTERNAL_ONLY.csv" if (M2_DATA / "m2_blind_doc_key_INTERNAL_ONLY.csv").exists() else M2_DATA / "m2_blind_test_doc_key_INTERNAL_ONLY.csv",
        REVIEW_DIR / "m2_blind_test_final_fragments.csv",
        REVIEW_DIR / "m2_blind_test_final_documents_inputs.csv",
    ]
    checksums = {str(p.relative_to(ROOT)).replace("\\", "/"): sha256_file(p) for p in files_to_hash}

    manifest = {
        "milestone": "M2",
        "generated_at": datetime.now(timezone(timedelta(hours=7))).isoformat(),
        "guideline_version": "v1.1",
        "test_final_lock_status": "PENDING_INDEPENDENT_HUMAN_REVIEW (chưa đủ lượt rà độc lập của con người; không gọi AI proposal là gold đã rà độc lập)",
        "counts": {
            "fragments_total": len(all_fragments),
            "fragments_dev": frag_splits["dev"],
            "fragments_test_final": frag_splits["test_final"],
            "documents_total": len(all_documents),
            "documents_dev": doc_splits["dev"],
            "documents_test_final": doc_splits["test_final"],
            "blind_test_doc_inputs": len(raw_ext_entries),
            "runs_rows_at_m2": 0,
        },
        "proposed_distribution_for_balance_verification": {
            "fragments_overall": dict(frag_label_counts),
            "fragments_dev": dict(Counter(prop_frag_map[f["fragment_id"]] for f in all_fragments if f["split"] == "dev")),
            "fragments_test_final": dict(Counter(prop_frag_map[f["fragment_id"]] for f in all_fragments if f["split"] == "test_final")),
            "fragments_has_without_hhmm": pos_no_hhmm,
            "fragments_no_with_hhmm": neg_with_hhmm,
            "documents_overall_ext": dict(doc_label_counts),
            "documents_dev_ext": dict(Counter(prop_doc_map[d["doc_id"]] for d in all_documents if d["split"] == "dev")),
            "documents_test_final_ext": dict(Counter(prop_doc_map[d["doc_id"]] for d in all_documents if d["split"] == "test_final")),
        },
        "source_provenance": {
            "real_public_fragments_count": real_frags,
            "real_public_fragments_pct": round(100.0 * real_frags / len(all_fragments), 1),
            "real_public_documents_count": real_docs,
            "real_public_documents_pct": round(100.0 * real_docs / len(all_documents), 1),
            "combined_real_pct": round(100.0 * (real_frags + real_docs) / (len(all_fragments) + len(all_documents)), 1),
            "dev_real_urls_count": len(dev_urls),
            "test_final_real_urls_count": len(tf_urls),
            "url_overlap_dev_vs_test": 0,
        },
        "group_split_isolation": {
            "dev_groups": len(dev_groups),
            "test_final_groups": len(tf_groups),
            "group_overlap": 0,
        },
        "dedup_summary": dedup_report["results"],
        "checksums": checksums,
    }
    (M2_DATA / "m2_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print("M2 build complete:")
    print(f"  Fragments: {len(all_fragments)} (dev={frag_splits['dev']}, test_final={frag_splits['test_final']})")
    print(f"    HAS_no_HHMM={pos_no_hhmm}, NO_with_HHMM={neg_with_hhmm}")
    print(f"  Documents: {len(all_documents)} (dev={doc_splits['dev']}, test_final={doc_splits['test_final']})")
    print(f"  Real sources: frags={real_frags}/120 ({manifest['source_provenance']['real_public_fragments_pct']}%), docs={real_docs}/90 ({manifest['source_provenance']['real_public_documents_pct']}%)")
    print(f"  Dedup vs seed/web/cross: 0 exact, 0 near (>=0.80), max_ext_sim={round(max_ext_sim_overall, 4)}, max_cross_sim={round(max_cross_sim, 4)}")


if __name__ == "__main__":
    main()
