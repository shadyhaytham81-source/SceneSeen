"""Step 2 of 2: open the exported scans in FiftyOne. See export.py. Runs on this computer only, with usage tracking off."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data/fiftyone"
os.environ.update(FIFTYONE_DO_NOT_TRACK="true", FIFTYONE_DATABASE_DIR=str(DATA / "db"),
                  FIFTYONE_DEFAULT_DATASET_DIR=str(DATA / "datasets"), FIFTYONE_DEFAULT_APP_ADDRESS="127.0.0.1")

import fiftyone as fo
import fiftyone.brain as fob
import numpy as np
from fiftyone import ViewField as F

NAME = "sceneseen-scans"


def label(*parts) -> fo.Classification | None:
    text = " ".join(str(p) for p in parts if p)
    return fo.Classification(label=text) if text else None


def sample(r: dict) -> fo.Sample:
    s = fo.Sample(filepath=str(DATA / "crops" / f"{r['id']}.jpg"), item=r["id"], scan=r["scan"], scanned_by=r["who"])
    s["detected"] = label(r["colour"], r["name"])
    s["really"] = label(r["true_colour"], r["true_type"])
    s["detected_colour"], s["really_colour"] = label(r["colour"] or "no colour"), label(r["true_colour"])
    s["detected_type"] = label(r["true_type"] if r["type_ok"] else r["detected_type"])     # close names count as right
    s["really_type"] = label(r["true_type"])
    s["type_right"], s["colour_right"], s["confidence"] = r["type_ok"], r["colour_ok"], r["conf"]
    s["layer_under"] = label(r["outer_colour"], r["outer_name"]) if r["inner_of"] else None
    s["part_of_other"], s["answered"] = r["part"], r["answered"]
    s["boxes"] = fo.Detections(detections=[
        fo.Detection(label=("THIS: " if d["own"] else "") + " ".join(x for x in (d["colour"], d["name"]) if x),
                     bounding_box=d["box"], confidence=d["conf"]) for d in r["others"]])
    s["suggestions"] = [f"{m['rank']}. {m['name']} ({m['sim']}) {m['verdict'] or 'not rated'}" for m in r["shown"]]
    verdicts = [m["verdict"] for m in r["shown"] if m["verdict"]]
    s["best_rating"] = next((v for v in ("yes", "mid", "no") if v in verdicts), None)
    return s


def main() -> None:
    rows = json.loads((DATA / "scans.json").read_text())
    if NAME in fo.list_datasets():
        fo.delete_dataset(NAME)
    ds = fo.Dataset(NAME, persistent=True)
    ds.add_samples([sample(r) for r in rows])
    fob.compute_visualization(ds, embeddings=np.load(DATA / "embeddings.npy"), brain_key="looks", method="umap", seed=0)
    known = ds.match(F("really_type.label") != None)                                        # noqa: E711
    known.evaluate_classifications("detected_type", gt_field="really_type", eval_key="types")
    known.evaluate_classifications("detected_colour", gt_field="really_colour", eval_key="colours")
    views = {"1 layered outfits": ds.match(F("layer_under.label") != None),                 # noqa: E711
             "2 wrong type": ds.match(F("type_right") == False),                            # noqa: E712
             "3 wrong or no colour": ds.match(F("colour_right") == False),                  # noqa: E712
             "4 every suggestion rated no": ds.match(F("best_rating") == "no"),
             "5 not labelled yet": ds.match(F("answered") == False),                        # noqa: E712
             "6 part of another garment": ds.match(F("part_of_other") == True)}             # noqa: E712
    for name, view in views.items():
        ds.save_view(name, view)
        print(f"{name}: {len(view)}")
    ds.app_config.active_fields = fo.ActiveFields(paths=["detected", "really", "layer_under", "boxes"])
    ds.save()
    print("all garments:", len(ds), flush=True)
    fo.launch_app(ds, port=5151, address="127.0.0.1", auto=False).wait(-1)


if __name__ == "__main__":
    main()
