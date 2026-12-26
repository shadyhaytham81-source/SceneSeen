# Model benchmark

Compares combinations of models on our own labelled scans. It sits beside the app: the app never imports it, and it
sends nothing anywhere (`labels` reads the team's answers from Supabase).

```bash
python -m benchmark.fetch        # once: download the models in config.toml (carries on after a dropped connection)
python -m benchmark check        # does it reproduce the app exactly? run this first
python -m benchmark              # score every combination, write reports/model_benchmark.md
python -m benchmark labels       # copy the newest labels and ratings (read only) before testing again
python -m benchmark speed        # milliseconds per garment, one at a time
python -m benchmark --namer app fashionpedia --embedder fashion_siglip      # only some parts
```

It needs `data/fiftyone/` (the exported scans) and the catalogue in `scraper/output/`. The first run of a new embedder
embeds all catalogue photos; answers are kept in `data/benchmark/`, so later runs take under a minute.

## The six parts

| Part | Question | Today |
|---|---|---|
| namer | What is this garment? | OWLv2 |
| embedder | Which products look like it? | Marqo-FashionSigLIP |
| colour | What colour is it? | FashionSigLIP's own reading |
| typing | What type is each product? | the shop's words |
| words | Does the product's name fit? | not used |
| search | How are the names used? | trust the first name |

Product types are compared separately, because every extra part multiplies the combinations:

```bash
python -m benchmark --no-save --namer app --embedder fashion_siglip --colour fashion_siglip --typing brand_fixed brand_75 brand_50 brand_25 brand_0
```

Which upper-body garment is it: a tree of questions (`tree_*`) or one flat choice (`flat_*`, the control)? The versions
that learn from our scans are always scored on scenes they did not learn from. See `type_models.py`:

```bash
python -m benchmark --no-save --namer app flat_scans_app tree_scans_app --embedder fashion_siglip --colour fashion_siglip --search first_name
python -m benchmark --no-save --namer app --embedder fashion_siglip --colour fashion_siglip --search first_name --words name_label_25 name_photo_25
```

## Swapping a model

An OpenCLIP model needs no code, only an entry in `config.toml` and its name in `[grid]`:

```toml
[embedders.siglip]
use = "open_clip"
model = "ViT-B-16-SigLIP"
pretrained = "webli"
```

Any other detector is one class in `namers.py`. Cropping, caching, box matching and scoring are shared:

```python
@part("namer", "my_detector")
class MyDetector(CropDetector):
    def __init__(self, bench, name, slots, otherwise, same_half=False, threshold=0.1):
        super().__init__(bench, name, slots, otherwise, same_half)
        self.identity = {"model": "my_detector", "threshold": threshold}      # change it and the cache is redone

    def detect(self, images):                    # per image: (class, score, [x1, y1, x2, y2] as fractions)
        ...

    def as_name(self, label, score):             # which catalogue types the class means
        return Name(label, score, strict=("shirt",), broad=("tshirt",))
```

## Reading the scores

- **Only crops were saved, not whole photos.** Detectors are judged on naming the garment in the crop, not on finding
  every garment. The app's own names came from whole photos, which is an advantage: OWLv2 itself does worse on the
  crop. So a crop-only model is compared with `owlv2_crop` (`[rivals]` in the config), not with the app.
- **The range matters more than the number.** Whole scenes are redrawn to get it. If it includes 0, the difference may be luck.
- **The top row is flattered.** With many combinations one wins partly by luck; "picking the winner fairly" corrects that.
- **Every combination is marked by the same answers:** the shop's words, with "T-Shirt" read as a T-shirt, not as a shirt
  as the app does. A person's answers in `data/benchmark/checked_types.json` (product id: type) replace them.
- The app's settings were partly tuned on these same labels, which favours the app a little.

## One ranking from many opinions

```bash
python -m benchmark combined     # about 90 seconds
```

`combined.py` drops no type and picks no single colour: several simple models vote, and every photo in the catalogue gets
points. All of it is learned on 4/5 of the scenes and scored on the rest. Two lessons from building it:

- **The shop's colour list must not mark the answers.** A product sold in ten colours is always "right" and then shows up
  in the wrong one. The first version doubled the label scores this way and did no better with a person looking.
- **Check a gain with ratings before believing it.** On 36 new garments, blind and mixed (25 December 2026), the app and
  the combined ranking got the same share of Yes or Mid (70 % and 69 %), although the label score said 23 against 41.
