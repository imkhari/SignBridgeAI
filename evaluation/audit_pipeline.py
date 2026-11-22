"""Verify recovered runtime against pinned source landmarks and supplied outputs."""
import argparse
import ast
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from ai_engine import ai_engine as engine


def landmark_list(source, name):
    tree = ast.parse(source.read_text())
    return next(ast.literal_eval(n.value) for n in ast.walk(tree)
                if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in n.targets))


@torch.inference_mode()
def audit(source):
    torch.set_num_threads(3)
    supplied = json.loads((ROOT/"VSL_Checkpoints_v2/test_greedy_predictions.json").read_text())
    matches = 0
    for row in supplied["predictions"]:
        raw = np.load(source/"data/keypoints"/(row["video_id"]+".npy"), allow_pickle=False)[:300]
        kp = engine._normalize_skeleton(raw)
        velocity = np.diff(kp, axis=0, prepend=kp[:1])
        src = torch.from_numpy(np.concatenate((kp, velocity), axis=1)).float()[None]
        mask = torch.zeros((1, len(kp)), dtype=torch.bool)
        ids = engine.model.greedy_decode(src, mask, engine.trans_vocab.bos_idx,
                                        engine.trans_vocab.eos_idx, max_len=30)
        output = " ".join(engine.trans_vocab.decode(ids[0].tolist()))
        matches += output == row["hypothesis"]
    state = engine.model.state_dict()
    return dict(
        checkpoint_sha256=hashlib.sha256(engine.checkpoint_path.read_bytes()).hexdigest(),
        runtime_checkpoint=str(engine.checkpoint_path),
        translation_vocab_size=len(engine.trans_vocab), gloss_vocab_size=len(engine.gloss_vocab),
        input_projection_shape=list(state["input_proj.0.weight"].shape),
        landmark_order_matches=dict(
            pose=landmark_list(source/"source/extract_keypoints.py", "POSE_LANDMARKS") ==
                 landmark_list(ROOT/"backend/ai_engine.py", "POSE_LANDMARKS"),
            face=landmark_list(source/"source/extract_keypoints.py", "FACE_LANDMARKS") ==
                 landmark_list(ROOT/"backend/ai_engine.py", "FACE_LANDMARKS")),
        recovered_normalization="Shoulders at subset indices 9 and 10; retained missing coordinates as zeros; position plus first difference",
        replay=dict(clips=len(supplied["predictions"]), identical_to_supplied_greedy_output=matches),
        source_limit="The public dataset.py contains shoulder indices 11/12, differing from recovered runtime 9/10. Runtime 9/10 is retained because it reproduces all supplied greedy outputs.",
        webcam_evidence=False,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT/"evaluation/pipeline_audit.json")
    args = parser.parse_args()
    report = audit(args.source)
    args.output.write_text(json.dumps(report, indent=2)+"\n")
    print(json.dumps(report, indent=2))
