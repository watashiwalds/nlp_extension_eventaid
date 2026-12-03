import hashlib
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
SCRATCH = ROOT / "scratch/dot_b"
SCRATCH.mkdir(parents=True, exist_ok=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# 1. Refresh M1_HANDOVER_DOT_B_EVENTAID.zip preserving dot_a_reference/scripts/etc. and updating M1 PO files
m1_zip = SCRATCH / "M1_HANDOVER_DOT_B_EVENTAID.zip"
m1_tmp = SCRATCH / "M1_HANDOVER_DOT_B_EVENTAID.tmp.zip"
replace_map = {
    "00_BAO_CAO_M1_DOT_B.md": SCRATCH / "BAO_CAO_M1_DOT_B.md",
    "data/m1_supplementary_fragments.csv": DOT_B / "data/m1_supplementary_fragments.csv",
    "data/m1_supplementary_documents.csv": DOT_B / "data/m1_supplementary_documents.csv",
    "data/m1_po_adjudication_record.csv": DOT_B / "data/m1_po_adjudication_record.csv",
    "data/m1_manifest.json": DOT_B / "data/m1_manifest.json",
}
with zipfile.ZipFile(m1_zip, "r") as zin, zipfile.ZipFile(m1_tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename in replace_map:
            continue
        zout.writestr(item, zin.read(item.filename))
    for arcname, src in replace_map.items():
        zout.write(src, arcname=arcname)
shutil.move(m1_tmp, m1_zip)

# 2. Build M2_HANDOVER_DOT_B_EVENTAID.zip
m2_zip = SCRATCH / "M2_HANDOVER_DOT_B_EVENTAID.zip"
m2_files = [
    (SCRATCH / "BAO_CAO_M2_DOT_B.md", "00_BAO_CAO_M2_DOT_B.md"),
    (DOT_B / "LABELING_GUIDELINE_v1.md", "01_LABELING_GUIDELINE_v1.1.md"),
    (DOT_B / "data_m2/m2_fragments.csv", "data_m2/m2_fragments.csv"),
    (DOT_B / "data_m2/m2_documents.csv", "data_m2/m2_documents.csv"),
    (DOT_B / "data_m2/m2_runs.csv", "data_m2/m2_runs.csv"),
    (DOT_B / "data_m2/m2_dedup_report.json", "data_m2/m2_dedup_report.json"),
    (DOT_B / "data_m2/m2_manifest.json", "data_m2/m2_manifest.json"),
    (DOT_B / "data_m2/m2_ai_proposals_INTERNAL_ONLY.csv", "data_m2/m2_ai_proposals_INTERNAL_ONLY.csv"),
    (DOT_B / "data_m2/m2_blind_test_doc_key_INTERNAL_ONLY.csv", "data_m2/m2_blind_test_doc_key_INTERNAL_ONLY.csv"),
    (DOT_B / "data/m1_po_adjudication_record.csv", "m1_closure/m1_po_adjudication_record.csv"),
    (DOT_B / "data/m1_manifest.json", "m1_closure/m1_manifest.json"),
    (DOT_B / "review/HUONG_DAN_RA_TEST_CUOI_M2.md", "review/HUONG_DAN_RA_TEST_CUOI_M2.md"),
    (DOT_B / "review/m2_blind_test_final_fragments.csv", "review/m2_blind_test_final_fragments.csv"),
    (DOT_B / "review/m2_blind_test_final_documents_inputs.csv", "review/m2_blind_test_final_documents_inputs.csv"),
    (DOT_B / "fixtures/m2_dev_table_maintenance.html", "fixtures/m2_dev_table_maintenance.html"),
    (DOT_B / "fixtures/m2_tf_table_grading.html", "fixtures/m2_tf_table_grading.html"),
    (DOT_B / "fixtures/m2_tf_header_lost_visit.html", "fixtures/m2_tf_header_lost_visit.html"),
    (DOT_B / "fixtures/m2_tf_header_lost_lab.html", "fixtures/m2_tf_header_lost_lab.html"),
    (DOT_B / "data/m2_html_captures.json", "data/m2_html_captures.json"),
    (DOT_B / "scripts_readme_placeholder", None),
]
with zipfile.ZipFile(m2_zip, "w", zipfile.ZIP_DEFLATED) as zout:
    for src, arcname in m2_files:
        if arcname and src.exists():
            zout.write(src, arcname=arcname)
    for script_name in ["build_m2_corpus.py", "m2_dev_items.py", "m2_test_items.py", "capture_m2_html.mjs"]:
        zout.write(DOT_B / script_name, arcname=f"scripts/{script_name}")

print(f"M1 ZIP: {m1_zip} | sha256={sha256_file(m1_zip)}")
print(f"M2 ZIP: {m2_zip} | sha256={sha256_file(m2_zip)}")
