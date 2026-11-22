"""CTC decoding for the recovered SignBridge V2 label order."""
from itertools import groupby

import numpy as np


def gloss_candidates(logits, vocab):
    """Return the best lexical ID and its logit gap below blank on each frame."""
    scores = logits.clone()
    # Mask the five controls and the annotation header accidentally included as a label.
    scores[:, :5] = -float("inf")
    scores[:, vocab.token2idx["Gloss"]] = -float("inf")
    values, ids = scores.max(dim=1)
    gaps = logits[:, vocab.blank_idx] - values
    return ids.cpu().numpy(), gaps.cpu().numpy()


def collapse(ids, gaps, blank_id, blank_penalty, min_frames):
    """Merge runs and omit low-evidence or very short peaks."""
    runs = groupby(np.where(gaps <= blank_penalty, ids, blank_id).tolist())
    return [label for label, frames in runs
            if label != blank_id and sum(1 for _ in frames) >= min_frames]
