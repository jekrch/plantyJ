#!/usr/bin/env python3
"""
Compute BioCLIP 2 image embeddings and species IDs for pics.json.

One model does both jobs: `imageomics/bioclip-2`, loaded through
pybioclip. Each image goes through it once; the normalized image features
are stored as the similarity embedding and, for pics that still need a
species ID, scored against pybioclip's Tree of Life species embeddings
exactly as `TreeOfLifeClassifier.predict(..., Rank.SPECIES)` would.

Pics that only need an embedding skip the Tree of Life label files
(~2.7 GB) and load just the model. Both paths share pybioclip's model and
preprocessing, so an embedding doesn't depend on which path computed it.

Outputs:
- public/data/embeddings.json
- public/data/pics.json (updated with species IDs)
"""
import json
import os
import sys
from dataclasses import dataclass
from pathlib import Path

import torch
from PIL import Image

from bioclip import TreeOfLifeClassifier
from bioclip.predict import BaseClassifier


@dataclass(frozen=True)
class ModelSpec:
    hf_name: str
    dim: int
    output_path: Path
    version: str


# check-pending-work.py reads `version` from this file to tell whether the
# stored embeddings are current, and the workflow reads `hf_name` for its
# model cache key; keep both plain string literals.
SPEC = ModelSpec(
    hf_name="hf-hub:imageomics/bioclip-2",
    dim=768,
    output_path=Path("public/data/embeddings.json"),
    version="bioclip-2-v1",
)

PICS_PATH = Path("public/data/pics.json")
IMAGE_ROOT = Path("public")

BATCH_SIZE = 16


def load_existing(spec: ModelSpec) -> dict[str, list[float]]:
    if not spec.output_path.exists():
        return {}

    try:
        data = json.loads(spec.output_path.read_text())
    except json.JSONDecodeError:
        print(f"Warning: {spec.output_path} is empty or contains invalid JSON. Recomputing.")
        return {}

    if data.get("model_version") != spec.version:
        print(
            f"Version mismatch (stored={data.get('model_version')!r}, "
            f"expected={spec.version!r}). Recomputing all embeddings."
        )
        return {}
    return data.get("embeddings", {})


def save_embeddings(spec: ModelSpec, embeddings: dict[str, list[float]]) -> None:
    spec.output_path.parent.mkdir(parents=True, exist_ok=True)
    output = {
        "model_version": spec.version,
        "dim": spec.dim,
        "embeddings": embeddings,
    }
    spec.output_path.write_text(json.dumps(output) + "\n")


def classify(classifier: TreeOfLifeClassifier, features: torch.Tensor) -> dict | None:
    """Top species for one image's normalized features.

    The same steps `TreeOfLifeClassifier.predict(image, Rank.SPECIES)` runs
    after encoding the image, so the image isn't encoded a second time.
    """
    with torch.no_grad():
        probs = classifier.create_probabilities(
            features.unsqueeze(0), classifier.get_txt_embeddings()
        )
    preds = classifier.format_species_probs("image", probs[0].cpu(), k=1)
    return preds[0] if preds else None


def main():
    if not PICS_PATH.exists():
        print(f"pics.json not found at {PICS_PATH}", file=sys.stderr)
        sys.exit(1)

    # Safely load the entire JSON to avoid overwriting other root keys
    original_data = json.loads(PICS_PATH.read_text())
    pics = original_data.get("pics", [])
    existing = load_existing(SPEC)

    current_ids = {p["id"] for p in pics}
    pruned = {k: v for k, v in existing.items() if k in current_ids}
    pruned_count = len(existing) - len(pruned)
    if pruned_count:
        print(f"Pruned {pruned_count} stale embedding(s).")

    # Pictures missing an embedding OR missing the backfilled species ID
    to_compute = [
        p for p in pics
        if p["id"] not in pruned or "bioclipSpeciesId" not in p
    ]

    if not to_compute:
        if pruned_count:
            save_embeddings(SPEC, pruned)
            print("Wrote pruned embeddings file.")
        else:
            print("All pics already have embeddings and predictions.")
        return

    to_classify = sum("bioclipSpeciesId" not in p for p in to_compute)
    print(f"Processing {len(to_compute)} pic(s) ({to_classify} need a species ID)...")

    torch.set_num_threads(os.cpu_count() or 1)

    # TreeOfLifeClassifier is a BaseClassifier plus the Tree of Life label
    # embeddings; load those only when some pic needs a species ID.
    if to_classify:
        print(f"Loading Tree of Life classifier: {SPEC.hf_name}")
        model = TreeOfLifeClassifier(model_str=SPEC.hf_name, device="cpu")
    else:
        print(f"Loading model: {SPEC.hf_name}")
        model = BaseClassifier(model_str=SPEC.hf_name, device="cpu")

    updated = dict(pruned)
    errors = 0
    done = 0
    pics_changed = False

    present = []
    for pic in to_compute:
        if (IMAGE_ROOT / pic["image"]).exists():
            present.append(pic)
        else:
            print(f"  SKIP (file not found): {pic['image']}", file=sys.stderr)
            errors += 1

    # Only one batch of full-size photos is held decoded at a time. Each
    # image is opened on its own so a corrupt file errors in isolation;
    # only the model forward is batched.
    total = len(present)
    for start in range(0, total, BATCH_SIZE):
        chunk: list[tuple[dict, Image.Image]] = []
        for pic in present[start:start + BATCH_SIZE]:
            try:
                chunk.append((pic, Image.open(IMAGE_ROOT / pic["image"]).convert("RGB")))
            except Exception as e:
                print(f"  ERROR: {pic['image']} → {e}", file=sys.stderr)
                errors += 1
        if not chunk:
            continue
        try:
            features = model.create_image_features([img for _, img in chunk])
        except Exception as e:
            print(f"  ERROR: batch {start}–{start + len(chunk)} → {e}", file=sys.stderr)
            errors += len(chunk)
            continue

        for offset, ((pic, _), vec) in enumerate(zip(chunk, features)):
            i = start + offset + 1
            updated[pic["id"]] = [round(float(v), 5) for v in vec.cpu().numpy()]
            done += 1

            if "bioclipSpeciesId" not in pic:
                try:
                    top = classify(model, vec)
                except Exception as e:
                    print(f"  ERROR classifying {pic['image']} → {e}", file=sys.stderr)
                    errors += 1
                    continue
                if top:
                    pic["bioclipSpeciesId"] = top.get("species", "")
                    pic["bioclipCommonName"] = top.get("common_name", "")
                    pic["bioclipScore"] = round(top.get("score", 0.0), 4)
                    pics_changed = True

            print(f"  [{i}/{total}] OK: {pic['image']} -> {pic.get('bioclipSpeciesId')}")

    save_embeddings(SPEC, updated)

    if pics_changed:
        original_data["pics"] = pics
        PICS_PATH.write_text(json.dumps(original_data, indent=2) + "\n")
        print("Wrote updated species IDs to pics.json.")

    print(f"Done. {done} processed, {errors} errors, {len(updated)} total embeddings.")


if __name__ == "__main__":
    main()
