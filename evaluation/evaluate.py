"""Chấm lại file dự đoán tiếng Việt đã lưu, không cần PyTorch."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import string

ROOT = Path(__file__).resolve().parents[1]


def edit_distance(ref, hyp):
    row = list(range(len(hyp) + 1))
    for i, a in enumerate(ref, 1):
        new = [i]
        for j, b in enumerate(hyp, 1):
            new.append(min(row[j] + 1, new[-1] + 1, row[j - 1] + (a != b)))
        row = new
    return row[-1]


def ngrams(words, n):
    return Counter(tuple(words[i:i+n]) for i in range(len(words) - n + 1))


def evaluate(predictions):
    matches = [0] * 4
    totals = [0] * 4
    exact = exact_words = edits = ref_len = hyp_len = 0
    sum_wer = 0.0
    for item in predictions:
        ref, hyp = (item[k].split() for k in ("reference", "hypothesis"))
        if not ref:
            raise ValueError(f"Empty reference: {item['video_id']}")
        exact += ref == hyp
        exact_words += ([w for w in ref if w not in string.punctuation] ==
                        [w for w in hyp if w not in string.punctuation])
        distance = edit_distance(ref, hyp)
        sum_wer += distance / len(ref)
        edits += distance
        ref_len += len(ref)
        hyp_len += len(hyp)
        for i in range(4):
            actual = ngrams(hyp, i + 1)
            matches[i] += (actual & ngrams(ref, i + 1)).total()
            totals[i] += actual.total()
    n = len(predictions)
    if not n:
        raise ValueError("Empty prediction list")
    bleu = 0.0
    if all(matches):
        brevity = min(0, 1 - ref_len / hyp_len)
        bleu = 100 * math.exp(brevity + sum(math.log(m/t) for m, t in zip(matches, totals))/4)
    return dict(samples=n, exact=exact, accuracy_pct=100*exact/n,
                accuracy_ignore_punctuation_pct=100*exact_words/n, corpus_bleu4=bleu,
                corpus_wer_pct=100*edits/ref_len, mean_sentence_wer_pct=100*sum_wer/n)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", type=Path,
                        default=ROOT / "VSL_Checkpoints_v2/test_greedy_predictions.json")
    data = json.loads(parser.parse_args().file.read_text(encoding="utf-8"))
    print(json.dumps(evaluate(data["predictions"]), indent=2))
