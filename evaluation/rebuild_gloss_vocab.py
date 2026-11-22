"""Rebuild V2 gloss IDs from the pinned VSL-GH metadata and base vocabulary."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPECIAL = ["<pad>", "<bos>", "<eos>", "<unk>", "<blank>"]
# Git blob IDs from VSL-GH commit 6c351e63c0b2cf1b5e2e8056bb3bf2d6f31dc90a.
BLOBS = {
    "gloss_vocab.txt": "9d53e4629dad1e3928ae49bd5a2f5c0bf2b899db",
    "dataset.json": "c31b3d9e9e8b42a5081fdf7e3295596da661b4c4",
}


def source_text(directory, name):
    data = (directory / name).read_bytes()
    digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if digest != BLOBS[name]:
        raise ValueError(f"Unexpected source revision for {name}: {digest}")
    return data.decode("utf-8")


def build(directory):
    base = [t for t in source_text(directory, "gloss_vocab.txt").splitlines() if t not in SPECIAL]
    rows = json.loads(source_text(directory, "dataset.json"))
    annotated = {b["gloss"] for row in rows for b in row.get("gloss_frame_boundaries", [])
                 if b.get("gloss")}
    # Preserve the annotation artifact 'Gloss' in the index to avoid shifting later IDs.
    tokens = SPECIAL + base + sorted(annotated.difference(base))
    if len(tokens) != len(set(tokens)) or len(tokens) != 374 or tokens[263] != "Gloss":
        raise ValueError("Unexpected V2 label set")
    return tokens


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path, help="VSL-GH data directory")
    parser.add_argument("--output", type=Path, default=ROOT / "AI/data/gloss_vocab.txt")
    args = parser.parse_args()
    args.output.write_text("\n".join(build(args.data)) + "\n", encoding="utf-8")
