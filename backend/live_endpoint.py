"""Conservative endpoint evidence from observed coordinates, never imputed hands.

These are initial demo thresholds, not calibrated recognition probabilities.
"""
import numpy as np

MAX_CAPTURE_SECONDS = 15
MAX_CAPTURE_FRAMES = 450
IDLE_SECONDS = 1.2
MAX_OBSERVATION_GAP = .2
MAX_HAND_RANGE = .12  # in shoulder-width units
MIN_LEXICAL_MARGIN = .5  # logit separation, not a probability


def rest_evidence(raw, timestamps):
    result = dict(tail_tracking_ok=False, idle_seconds=0.)
    if len(timestamps) < 2 or timestamps[-1] - timestamps[0] < IDLE_SECONDS:
        return result
    # Include the observation immediately before the window boundary.
    start = max(0, int(np.searchsorted(timestamps, timestamps[-1] - IDLE_SECONDS)) - 1)
    ts = timestamps[start:]
    if len(ts) < 8 or np.max(np.diff(ts)) > MAX_OBSERVATION_GAP:
        return result
    pts = raw.reshape(-1, 137, 3)
    tail = pts[start:]
    shoulders = tail[:, [9, 10], :2]
    scale = np.linalg.norm(shoulders[:, 0] - shoulders[:, 1], axis=1)
    if (scale <= .05).any() or not (tail[:, 25:95] != 0).any(axis=(1, 2)).all():
        return result
    center = shoulders.mean(axis=1)
    # A hand seen in the last two seconds remains required even if it disappears.
    # Otherwise a stationary other hand could incorrectly end a moving-hand sign.
    recent = pts[timestamps >= timestamps[-1] - 2.]
    required = [slice(95, 116), slice(116, 137)]
    required = [part for part in required if (recent[:, part] != 0).any()]
    if not required:
        return result
    max_range = 0.
    for part in required:
        hand = tail[:, part, :2]
        if not (hand != 0).any(axis=2).all():
            return result
        relative = (hand - center[:, None, :]) / scale[:, None, None]
        max_range = max(max_range, float(np.linalg.norm(np.ptp(relative, axis=0), axis=1).max()))
    result["tail_tracking_ok"] = True
    if max_range <= MAX_HAND_RANGE:
        result["idle_seconds"] = round(float(ts[-1] - ts[0]), 3)
    return result


def lexical_evidence(logits, ids, gaps, tokens, vocab, config):
    """Every decoded token must be separated from its lexical runner-up."""
    if not tokens:
        return False
    scores = logits.clone()
    scores[:, :5] = -float("inf")
    scores[:, vocab.token2idx["Gloss"]] = -float("inf")
    top = scores.topk(2, dim=-1).values
    margins = (top[:, 0] - top[:, 1]).cpu().numpy()
    for token in set(tokens):
        mask = (ids == token) & (gaps <= config["blank_penalty"])
        if mask.sum() < config["min_frames"] or np.median(margins[mask]) < MIN_LEXICAL_MARGIN:
            return False
    return True
