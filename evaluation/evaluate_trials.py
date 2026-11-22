"""Summarize consented local webcam trials, including every rejected attempt."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def normalize(text):
    return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())


def summarize(directory, split="evaluation"):
    grouped = defaultdict(list)
    all_rows = []
    for file in sorted(directory.glob("*/result.json")):
        if file.parent.name.startswith(".pending-"):
            continue
        row = json.loads(file.read_text(encoding="utf-8"))
        if not row.get("consent") or row.get("input_source") not in ("uploaded_video", "browser_holistic_landmarks"):
            continue
        all_rows.append(row)
        if row["split"] == split:
            grouped[row["expected_text"]].append(row)
    hashes = defaultdict(set)
    for row in all_rows:
        if row.get("video_sha256"):
            hashes[row["video_sha256"]].add(row["split"])
    if any(len(splits) > 1 for splits in hashes.values()):
        raise ValueError("Identical video occurs in calibration and evaluation. Resolve split leakage before scoring.")
    results = []
    for expected, rows in grouped.items():
        accepted = [r for r in rows if r["is_recognized"]]
        exact = sum(normalize(r["translation"]) == normalize(expected) for r in accepted)
        results.append(dict(expected_text=expected, attempts=len(rows), accepted=len(accepted),
                            rejected=len(rows)-len(accepted), accepted_exact=exact,
                            exact_per_attempt=exact/len(rows),
                            rejection_reasons=dict(Counter(r.get("fallback_message") or r["recognition_status"]
                                                           for r in rows if not r["is_recognized"])),
                            input_sources=dict(Counter(r["input_source"] for r in rows)),
                            trial_ids=[r["trial_id"] for r in rows]))
    return dict(split=split, status="measured" if results else "awaiting_consented_webcam_trials",
                attempts=sum(r["attempts"] for r in results), sentences=results,
                metric="Vietnamese text normalized for case and punctuation; rejected attempts count in denominator",
                limitations=["Expected text is the participant's intended sentence, not an independent VSL annotation.",
                             "Landmark fixtures and generated videos do not establish webcam accuracy."])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT / ".recordings")
    parser.add_argument("--split", choices=("calibration", "evaluation"), default="evaluation")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    report = summarize(args.root, args.split)
    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    print(text)
