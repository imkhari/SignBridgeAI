"""Compare fixed old/new gloss decoders on identical validation/test frame logits."""
from collections import defaultdict
import json
from pathlib import Path
import sys
import argparse
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from ai_engine import ai_engine as engine
from evaluate_gloss import candidate_frames
from evaluate import edit_distance
from gloss_decoder import collapse
from baselines.gloss_decoder import collapse as previous_collapse

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    torch.set_num_threads(3)
    scores = defaultdict(lambda: dict(clips=0, reference_glosses=0, old_edits=0, new_edits=0, old_exact=0, new_exact=0))
    for row in json.loads((args.data/"dataset.json").read_text()):
        if row["split"] not in ("val", "test"):
            continue
        glosses = [b["gloss"] for b in row.get("gloss_frame_boundaries", []) if b.get("gloss") not in ("", None, "Gloss")]
        if not glosses:
            continue
        reference = engine.gloss_vocab.encode(glosses)
        ids, gaps = candidate_frames(args.data/"keypoints"/(row["id"]+".npy"))
        old, new = previous_collapse(ids, gaps, 4, 6, 5), collapse(ids, gaps, 4, 6, 5)
        s = scores[row["split"]]
        s["clips"] += 1
        s["reference_glosses"] += len(reference)
        s["old_edits"] += edit_distance(reference, old)
        s["new_edits"] += edit_distance(reference, new)
        s["old_exact"] += old == reference
        s["new_exact"] += new == reference
    for s in scores.values():
        s["old_error_rate"] = s["old_edits"] / s["reference_glosses"]
        s["new_error_rate"] = s["new_edits"] / s["reference_glosses"]
    report = dict(dataset_commit="6c351e63c0b2cf1b5e2e8056bb3bf2d6f31dc90a",
                  fixed_parameters=dict(blank_penalty=6, min_frames=5),
                  change="Join same labels across at most 2 blank frames; preserve longer repetitions",
                  metrics=dict(scores), limitation="Public extracted landmarks, not webcam performance")
    args.output.write_text(json.dumps(report, indent=2)+"\n")
    print(json.dumps(report, indent=2))
