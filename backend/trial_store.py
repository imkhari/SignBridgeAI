"""Opt-in local storage of webcam trials. Expected text never enters inference."""
from datetime import datetime, timezone
import json
import hashlib
import os
from pathlib import Path
import tempfile
import uuid

import numpy as np

TRIAL_ROOT = Path(__file__).resolve().parents[1] / ".recordings"


def save_trial(video, suffix, result, expected_text, signer_id, split):
    if split not in ("calibration", "evaluation"):
        raise ValueError("Invalid trial split")
    if not expected_text.strip() or not signer_id.strip():
        raise ValueError("Expected text and signer code are required")
    trial_id = uuid.uuid4().hex
    TRIAL_ROOT.mkdir(exist_ok=True)
    suffix = suffix.lower() if suffix.lower() in (".mp4", ".webm", ".mov") else ".video"
    with tempfile.TemporaryDirectory(dir=TRIAL_ROOT, prefix=".pending-") as tmp:
        directory = Path(tmp)
        (directory / ("video" + suffix)).write_bytes(video)
        frames = np.asarray(result.get("extracted_frames") or [], dtype=np.float32).reshape(-1, 411)
        np.save(directory / "landmarks.npy", frames, allow_pickle=False)
        record = {k: v for k, v in result.items() if k != "extracted_frames"}
        record.update(video_sha256=hashlib.sha256(video).hexdigest(), trial_id=trial_id, expected_text=expected_text.strip(),
                      signer_id=signer_id.strip(), split=split, consent=True,
                      recorded_at=datetime.now(timezone.utc).isoformat(),
                      input_source=result.get("input_source", "uploaded_video"))
        (directory / "result.json").write_text(
            json.dumps(record, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
        os.replace(directory, TRIAL_ROOT / trial_id)
    return trial_id
