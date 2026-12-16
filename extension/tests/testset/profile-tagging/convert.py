#!/usr/bin/env python3
"""Sinh định dạng máy từ cases.csv đã duyệt (chạy một chiều, không sửa tay fixture).

Dùng: python3 convert.py
Đọc:  cases.csv (cùng thư mục) — chỉ nhận row `approved`.
Viết: ../../fixtures/profile-tagging/cases.ts  (fixture TS cho Vitest)
      freeze.json (cùng thư mục) — băm các trường đã duyệt theo HASH_SPEC.

Không bao giờ sửa cases.csv. Nếu CSV đổi (thêm/sửa case đã duyệt) phải chạy lại
file này và bump `version` trong freeze.json (sửa tay trường version sau khi chạy).
"""
from __future__ import annotations

import csv
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CSV_PATH = HERE / "cases.csv"
FIXTURE_PATH = HERE.parent.parent / "fixtures" / "profile-tagging" / "cases.ts"
FREEZE_PATH = HERE / "freeze.json"

EXPECTED_HEADER = [
    "id", "scenario", "category", "title", "summary", "quote", "document_title",
    "profiles", "expected", "scoring", "source", "source_locator", "rationale",
    "verdict", "correction", "reviewed_by", "reviewed_at",
]

# Mốc cố định dùng chung với bộ mẫu Slice E (22/10/2026 08:00 +07).
NOW_ISO = "2026-10-22T01:00:00.000Z"

HASH_SPEC = (
    'sha256 trên UTF-8 JSON (sort_keys=True, separators=(",",":")) của object '
    "{document_title, expected, profiles:[{email,id,keywords,name,nicknames}], "
    'quote, scoring, source, source_locator, summary, title} — '
    'quote/document_title rỗng được chuẩn hoá thành "".'
)


def parse_profiles(cell: str):
    """Parse cột `profiles`: các entry cách nhau ' | ', mỗi entry
    `id = name` kèm tuỳ chọn [biệt danh: …] [email: …] [từ khoá: …]."""
    out = []
    for entry in (cell or "").split(" | "):
        entry = entry.strip()
        if not entry:
            continue
        if " = " not in entry:
            raise ValueError(f"entry hồ sơ thiếu ' = ': {entry!r}")
        pid, rest = entry.split(" = ", 1)
        suffixes = {}
        for tag, key in (("biệt danh", "nicknames"), ("email", "email"), ("từ khoá", "keywords")):
            marker = f"[{tag}: "
            start = rest.find(marker)
            if start >= 0:
                end = rest.index("]", start)
                inner = rest[start + len(marker):end]
                suffixes[key] = [x.strip() for x in inner.split(",")] if key != "email" else inner.strip()
                rest = (rest[:start] + rest[end + 1:]).strip()
        name = rest.strip()
        if not name:
            raise ValueError(f"entry hồ sơ thiếu tên: {entry!r}")
        out.append({
            "id": pid.strip(),
            "name": name,
            "email": suffixes.get("email", ""),
            "nicknames": suffixes.get("nicknames", []),
            "keywords": suffixes.get("keywords", []),
        })
    return out


def canonical(cid: str, title: str, summary: list[str], quote: str, doc_title: str,
              profiles: list[dict], expected: list[str]) -> dict:
    """Object chuẩn để băm — khoá xếp alphabet, khớp JSON.stringify của meta-test."""
    return {
        "document_title": doc_title,
        "expected": expected,
        "profiles": [
            {"email": p["email"], "id": p["id"], "keywords": p["keywords"],
             "name": p["name"], "nicknames": p["nicknames"]}
            for p in profiles
        ],
        "quote": quote,
        "scoring": "exact",
        "source": "synthetic",
        "source_locator": "",
        "summary": summary,
        "title": title,
    }


def row_hash(canonical_obj: dict) -> str:
    blob = json.dumps(canonical_obj, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False).encode("utf-8")
    return "sha256:" + hashlib.sha256(blob).hexdigest()


def ts_str(s: str) -> str:
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def ts_arr(items: list[str]) -> str:
    return "[" + ", ".join(ts_str(x) for x in items) + "]"


def ts_profile(p: dict) -> str:
    return (
        "{ id: " + ts_str(p["id"]) + ", name: " + ts_str(p["name"]) + ", role: '', org: '', "
        "email: " + ts_str(p["email"]) + ", nicknames: " + ts_arr(p["nicknames"]) + ", "
        "keywords: " + ts_arr(p["keywords"]) + ", notes: '', "
        "createdAt: PROFILE_TAGGING_NOW_ISO, updatedAt: PROFILE_TAGGING_NOW_ISO }"
    )


def ts_input(title: str, summary: list[str], quote: str, doc_title: str) -> str:
    parts = ["title: " + ts_str(title), "summary: " + ts_arr(summary)]
    if quote:
        parts.append("quote: " + ts_str(quote))
    if doc_title:
        parts.append("documentTitle: " + ts_str(doc_title))
    return "{ " + ", ".join(parts) + " }"


def main() -> int:
    with open(CSV_PATH, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != EXPECTED_HEADER:
            print("CSV header không khớp:", reader.fieldnames)
            return 1
        rows = list(reader)

    if len(rows) != 10 or len({r["id"] for r in rows}) != 10:
        print("CSV phải có đúng 10 row, id duy nhất — đang có", len(rows))
        return 1
    bad = [r["id"] for r in rows if r["verdict"].strip().lower() != "approved"]
    if bad:
        print("Có row chưa approved, cấm sinh định dạng máy:", bad)
        return 1

    reviewers = {r["reviewed_by"].strip() for r in rows}
    stamps = {r["reviewed_at"].strip() for r in rows}
    if len(reviewers) != 1 or len(stamps) != 1 or "" in reviewers:
        print("reviewed_by/reviewed_at chưa đóng dấu đồng nhất:", reviewers, stamps)
        return 1
    reviewer, stamp = reviewers.pop(), stamps.pop()

    cases_ts: list[str] = []
    hashes: dict[str, str] = {}
    for r in rows:
        try:
            expected = json.loads(r["expected"])
            if not isinstance(expected, list) or not all(isinstance(x, str) for x in expected):
                raise ValueError("expected phải là mảng chuỗi")
            profiles = parse_profiles(r["profiles"])
            summary = [x for x in (r["summary"] or "").split(" | ") if x] if r["summary"] else []
            title = r["title"]
            quote = r["quote"] or ""
            doc_title = r["document_title"] or ""
            if not title:
                raise ValueError("title rỗng")
        except (ValueError, json.JSONDecodeError) as exc:
            print(f"{r['id']}: {exc}")
            return 1

        hashes[r["id"]] = row_hash(
            canonical(r["id"], title, summary, quote, doc_title, profiles, expected)
        )
        body = ", ".join([
            "id: " + ts_str(r["id"]),
            "category: " + ts_str(r["category"]),
            "scenario: " + ts_str(r["scenario"]),
            "input: " + ts_input(title, summary, quote, doc_title),
            "profiles: [" + ", ".join(ts_profile(p) for p in profiles) + "]",
            "expected: " + ts_arr(expected),
        ])
        cases_ts.append("  { " + body + " }")

    fixture = "\n".join([
        "/**",
        " * SINH TỰ ĐỘNG từ tests/testset/profile-tagging/cases.csv bởi convert.py —",
        " * KHÔNG sửa tay. Bộ case đã qua cổng duyệt (freeze v1, xem freeze.json).",
        " * Input mỗi case dựng lại đúng hợp đồng trong",
        " * tests/testset/profile-tagging/README.md: quote/documentTitle rỗng thì bỏ;",
        " * hồ sơ điền nốt mặc định để đủ kiểu Profile của src/shared/contracts.ts.",
        " */",
        "import type { Profile } from '../../../src/shared/contracts';",
        "",
        "/** Mốc cố định dùng chung với bộ mẫu Slice E: 22/10/2026 08:00 +07. */",
        "export const PROFILE_TAGGING_NOW_ISO = " + ts_str(NOW_ISO) + ";",
        "",
        "export interface ProfileTaggingInput {",
        "  title: string;",
        "  summary: string[];",
        "  quote?: string;",
        "  documentTitle?: string;",
        "}",
        "",
        "export interface ProfileTaggingCase {",
        "  id: string;",
        "  category: string;",
        "  scenario: string;",
        "  input: ProfileTaggingInput;",
        "  profiles: Profile[];",
        "  expected: string[];",
        "}",
        "",
        "export const PROFILE_TAGGING_CASES: ProfileTaggingCase[] = [",
        ",\n".join(cases_ts),
        "];",
        "",
    ])
    FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE_PATH.write_text(fixture, encoding="utf-8")

    freeze = {
        "version": 1,
        "reviewed_by": reviewer,
        "reviewed_at": stamp,
        "case_count": len(rows),
        "confirmed_in_chat": True,
        "hash_spec": HASH_SPEC,
        "verdict_note": "Người duyệt ghi 'accept' trên 10/10 dòng trong cases.csv; "
                        "chuẩn hoá thành 'approved' khi đóng dấu (cùng nghĩa, giữ vết audit).",
        "row_hashes": hashes,
    }
    FREEZE_PATH.write_text(json.dumps(freeze, ensure_ascii=False, indent=2) + "\n",
                           encoding="utf-8")

    print("fixture:", FIXTURE_PATH)
    print("freeze :", FREEZE_PATH, "| version 1 |", len(hashes), "hashes")
    for cid in sorted(hashes):
        print(" ", cid, hashes[cid][:26] + "…")
    return 0


if __name__ == "__main__":
    sys.exit(main())
