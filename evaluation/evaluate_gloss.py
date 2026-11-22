"""Validate V2 gloss IDs and choose CTC blank correction on S05; evaluate on S06."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from ai_engine import ai_engine as engine
from gloss_decoder import collapse, gloss_candidates
from evaluate import edit_distance
from rebuild_gloss_vocab import build

@torch.inference_mode()
def candidate_frames(path):
    raw = np.load(path, allow_pickle=False)[:engine.cfg["data"]["max_seq_len"]]
    kp = engine._normalize_skeleton(raw)
    velocity = np.diff(kp, axis=0, prepend=kp[:1])
    src = torch.from_numpy(np.concatenate((kp, velocity), axis=1)).float()[None].to(engine.device)
    memory = engine.model.encode(src)
    return gloss_candidates(engine.model.ctc_head(memory)[0], engine.gloss_vocab)


def score(samples, penalty, min_frames):
    exact = edits = total = nonempty = 0
    for reference, ids, gaps in samples:
        predicted = collapse(ids, gaps, 4, penalty, min_frames)
        exact += predicted == reference
        nonempty += bool(predicted)
        edits += edit_distance(reference, predicted)
        total += len(reference)
    return dict(clips=len(samples), exact=exact, nonempty=nonempty,
                gloss_edits=edits, reference_glosses=total, gloss_error_rate=edits / total)


def evaluate(directory):
    vocab = engine.gloss_vocab
    if not engine.is_ready or not vocab or build(directory) != vocab.idx2token:
        raise ValueError("Checkpoint or rebuilt vocabulary unavailable")
    rows = json.loads((directory / "dataset.json").read_text())
    samples = {"val": [], "test": []}
    frame_hits, frame_counts = Counter(), Counter()
    excluded = Counter()
    for r in rows:
        split = r["split"]
        labels = [b for b in r.get("gloss_frame_boundaries", []) if b.get("gloss") not in (None, "", "Gloss")]
        if not labels:
            excluded[split] += 1
            continue
        path = directory / "keypoints" / (r["id"] + ".npy")
        if not path.is_file():
            raise FileNotFoundError(path)
        ids, gaps = candidate_frames(path)
        if split == "train":
            for b in labels:
                label_id = vocab.token2idx[b["gloss"]]
                seg = ids[max(0, b["start"]):max(0, b["end"])]
                if len(seg):
                    frame_counts[label_id] += 1
                    frame_hits[label_id] += int(np.any(seg == label_id))
        else:
            samples[split].append(([vocab.token2idx[b["gloss"]] for b in labels], ids, gaps))
    candidates = []
    for penalty in (0, 2, 4, 6, 8, 10, 12):
        for frames in (1, 2, 3, 5):
            result = score(samples["val"], penalty, frames)
            candidates.append((result["gloss_edits"], -result["exact"], penalty, frames))
    _, _, penalty, frames = min(candidates)
    per_label = {t: {"id": i, "training_segments": frame_counts[i], "segments_with_matching_frame": frame_hits[i]}
                 for i, t in enumerate(vocab.idx2token) if i >= 5 and t != "Gloss"}
    return dict(blank_penalty=penalty, min_frames=frames, max_blank_gap=2, excluded_no_annotation=dict(excluded),
                validation=score(samples["val"], penalty, frames),
                test=score(samples["test"], penalty, frames),
                test_standard_greedy=score(samples["test"], 0, 1), alignment=per_label)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "evaluation/gloss_report.json")
    args = parser.parse_args()
    torch.set_num_threads(3)
    report = evaluate(args.data)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    print({k: v for k, v in report.items() if k != "alignment"})
