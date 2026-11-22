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


def collapse(ids, gaps, blank_id, blank_penalty, min_frames, max_blank_gap=2):
    """Merge runs and omit low-evidence or very short peaks."""
    labels = np.where(gaps <= blank_penalty, ids, blank_id)
    runs = [(label, sum(1 for _ in frames)) for label, frames in groupby(labels.tolist())]
    merged = []
    for label, count in runs:
        # Join a short blank interruption only when both surrounding labels agree.
        if (label != blank_id and len(merged) >= 2
                and merged[-1][0] == blank_id and merged[-1][1] <= max_blank_gap
                and merged[-2][0] == label):
            merged.pop()
            previous_label, previous_count = merged.pop()
            merged.append((previous_label, previous_count + count))
        else:
            merged.append((label, count))
    return [label for label, count in merged if label != blank_id and count >= min_frames]
