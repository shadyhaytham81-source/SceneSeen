"""ScanService: one scan end to end (FR3-FR8), within 5 s (NFR1).

    preprocess -> embed frame -> suggest episode -> detect -> embed crops -> match -> store

The models are injected: deps.py builds the real ones, tests pass fakes.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from ..schemas import Choice, DetectedItem, Guess, ItemResults, MatchLabel, Option, Scan, ScanCreated, ScanInputKind, TagSource, User, now
from ..store import Store
from . import clip
from .choices import guess
from .detector import Detector, ModelColour
from .embedder import Embedder
from .feedback import FeedbackLog
from .matcher import NO_MATCH, Matcher
from .options import TypeOpinion, to_ask
from .scene_recogniser import SceneRecogniser
from .spotlight import Spotlight
from .wardrobe import NO_COLOUR, WARDROBE

log = logging.getLogger("sceneseen.backend.scan")
MAX_BYTES = 8 * 1024 * 1024
MAX_VIDEO_BYTES = 40 * 1024 * 1024
SAME_PLACE = 0.3                     # a garment in another frame is the same one if their boxes overlap this much (IoU)


EXAMPLE_SECONDS = 1.2         # the question must not keep people waiting while it looks for clear photos


class Forgotten(Exception):
    """The garment's embedding is no longer in memory (the server restarted, or the scan is old): scan again."""


class ScanService:
    def __init__(self, store: Store, detector: Detector | None = None, embedder: Embedder | None = None,
                 matcher: Matcher | None = None, preprocess: Callable[[bytes], bytes] | None = None,
                 feedback: FeedbackLog | None = None, colours: ModelColour | None = None,
                 opinion: TypeOpinion | None = None, question_log=None, clear_photo=None, outliner=None,
                 patterns=None):
        self.store = store
        self.detector = detector or Detector()
        self.embedder = embedder or Embedder()
        self.matcher = matcher or Matcher(store)
        self.preprocess = preprocess or (lambda image: image)
        self.feedback = feedback
        self.colours = colours                        # None: the detector has named the colours already
        self.opinion = opinion                        # None: the quick question is never asked
        self.patterns = patterns                      # ClipPattern, or None: patterns are not named
        self.question_log = question_log
        self.clear_photo = clear_photo                # product -> does its photo show the garment well (a good cut-out)?
        self._ahead = ThreadPoolExecutor(2, thread_name_prefix="cutouts")
        self._lock = threading.Lock()                 # one scan on the GPU at a time
        self.spotlight = Spotlight(outliner, self._lock) if outliner else None      # the garment in colour, the rest grey
        self.recogniser = SceneRecogniser(store)

    def process(self, image: bytes, kind: ScanInputKind, user: User | None) -> ScanCreated:
        t0 = time.perf_counter()
        image = self.preprocess(image)
        with self._lock:
            frame_vec = self.embedder.embed(image)
            items = self.detector.detect(image)
            vectors = self.embedder.embed_items(image, items)
            if self.colours:
                self.colours.name(items, vectors)
        return self._finish(t0, image, kind, user, frame_vec, items, vectors)

    def process_video(self, video: bytes, user: User | None) -> ScanCreated:
        """A few seconds of the screen. Each garment is seen in up to four frames: its type and colour are voted on
        and its embedding is the average, so one frame with glare, blur or a bad angle counts for less."""
        t0 = time.perf_counter()
        frames = []
        for im in clip.stills(video):                          # sharpest first: the first is the one shown
            out = io.BytesIO()
            im.save(out, "JPEG", quality=92)
            frames.append(self.preprocess(out.getvalue()))
        with self._lock:
            frame_vec = self.embedder.embed(frames[0])
            looks = []
            for image in frames:
                items = self.detector.detect(image)
                looks.append((items, self.embedder.embed_items(image, items)))
        items, vectors = combine(looks)
        if self.colours:
            self.colours.name(items, vectors)
        created = self._finish(t0, frames[0], ScanInputKind.video, user, frame_vec, items, vectors)
        small = Image.open(io.BytesIO(frames[0]))
        small.thumbnail((900, 900))
        out = io.BytesIO()
        small.save(out, "JPEG", quality=75)
        created.still = "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
        return created

    def _finish(self, t0: float, image: bytes, kind: ScanInputKind, user: User | None, frame_vec, items, vectors):
        suggested = self.recogniser.suggest(frame_vec)
        scan = Scan(user_id=user.id if user else None, input_kind=kind)
        if suggested:
            scan.episode_id, scan.tag_source = suggested.id, TagSource.suggested
        results = self._match(scan, items, vectors)
        self.store.remember_vectors({item.id: vec for item, vec in zip(items, vectors)})
        if self.feedback:
            self.feedback.remember(scan.id, image, results)

        scan.processing_ms = int((time.perf_counter() - t0) * 1000)
        self.store.add_scan(scan, frame_vec, results)
        if self.spotlight:
            self.spotlight.remember(scan.id, image, items)
        log.info("scan %s: %d items in %d ms", scan.id, len(results), scan.processing_ms)
        return ScanCreated(scan_id=scan.id, suggested_episode=suggested)

    def _match(self, scan: Scan, items: list[DetectedItem], vectors: list) -> list[ItemResults]:
        with ThreadPoolExecutor(6) as pool:            # each item is a request to the database
            found = pool.map(lambda item, vec: self.matcher.find_similar(item, vec, scan.episode_id), items, vectors)
            return [ItemResults(item=item, matches=m, message=None if m else NO_MATCH, guess=self._guess(item, vec))
                    for item, vec, m in zip(items, vectors, found)]

    def _guess(self, item: DetectedItem, vector) -> Guess:
        g = guess(item)
        if self.patterns and item.label not in NO_COLOUR:
            g.pattern = self.patterns.sure(vector)
        return g

    def _item(self, scan: Scan, item_id: str) -> tuple[ItemResults, np.ndarray]:
        found = next((r for r in self.store.scan_results.get(scan.id, []) if r.item.id == item_id), None)
        if found is None:
            raise KeyError(item_id)
        vector = self.store.item_vectors.get(item_id)
        if vector is None:
            raise Forgotten(item_id)
        return found, vector

    def options(self, scan: Scan, item_id: str) -> list[Option]:
        """The choices of "Pick the closest one": a type with its closest product. Empty when there is nothing to ask."""
        result, vector = self._item(scan, item_id)
        if self.opinion is None or result.chosen:
            return []
        colour, pattern = (result.guess.colour, result.guess.pattern) if result.guess else (None, None)
        until = time.monotonic() + EXAMPLE_SECONDS

        def example(t: str) -> Option | None:
            found = self.matcher.examples(result.item, vector, t)      # all in the nearest colour there is
            for p in found if self.clear_photo else []:                # a close-up of a button says little about the type
                if time.monotonic() > until:
                    break
                if self.clear_photo(p):
                    return Option(type=t, product=p)
            return Option(type=t, product=found[0]) if found else None

        with ThreadPoolExecutor(3) as pool:
            out = [o for o in pool.map(example, to_ask(self.opinion.chances(result.item, vector))) if o]
        self._prepare([m.product for m in result.matches] if len(out) < 2 else
                      [m.product for m in self.matcher.find_chosen(result.item, vector, out[0].type, colour, scan.episode_id, pattern)])
        return out if len(out) > 1 else []

    def _prepare(self, products: list) -> None:
        """Make the cut-outs of what is probably shown next, while the person is still reading the question."""
        if self.clear_photo:
            for p in products[:self.matcher.k]:
                self._ahead.submit(self.clear_photo, p)

    def _note(self, item_id: str, product_type: str | None, colour: str | None, pattern: str | None) -> None:
        """Keep the answer, apart from the team's labels: people tap in a hurry."""
        if self.question_log:
            line = json.dumps({"item_id": item_id, "type": product_type, "colour": colour, "pattern": pattern, "at": now().isoformat()})
            with self._lock, open(self.question_log, "a", encoding="utf-8") as f:
                f.write(line + "\n")

    def refine(self, scan: Scan, item_id: str, product_type: str | None, colour: str | None, asked: bool = False,
               pattern: str | None = None) -> ItemResults:
        """Tap to fix: search again for one garment, as the viewer says it is. All None: back to the detector's guess.

        Colour and pattern are hard filters. If nothing has both, first the colour is let go, then the pattern.
        `asked`: an answer to the quick question. Only the type was asked, so a short list is filled up with the nearest
        products: the same colour first, then the same pattern."""
        old, vector = self._item(scan, item_id)
        if asked:
            self._note(item_id, product_type, colour, pattern)
        matches, kept = [], (colour, pattern)
        if product_type is None and colour is None and pattern is None:
            matches = self.matcher.find_similar(old.item, vector, scan.episode_id)
        else:
            looser = [(colour, None), (None, pattern)] if asked else [(None, pattern), (colour, None)]
            for c, p in dict.fromkeys([(colour, pattern), *looser, (None, None)]):
                found = self.matcher.find_chosen(old.item, vector, product_type, c, scan.episode_id, p)
                if found and not matches:
                    kept = (c, p)
                have = {m.product.id for m in matches}
                matches = (matches + [m for m in found if m.product.id not in have])[:self.matcher.k]
                if len(matches) >= self.matcher.k or (matches and not asked):
                    break
            for rank, m in enumerate(matches, start=1):
                m.rank = rank
        chosen = Choice(type=product_type, colour=colour, pattern=pattern)
        new = ItemResults(item=old.item, matches=matches, message=None if matches else NO_MATCH,
                          guess=old.guess or self._guess(old.item, vector),
                          other_colours=bool(matches and colour and not kept[0]), other_patterns=bool(matches and pattern and not kept[1]),
                          chosen=chosen if product_type or colour or pattern else None)
        self.store.replace_item_results(scan.id, new)
        if self.feedback and matches:
            self.feedback.also_shown(item_id, matches)       # so the new products can be rated too
        return new

    def tag(self, scan: Scan, episode_id: str | None) -> Scan:
        """FR4.3-FR4.4. Re-labels results, since Exact depends on the episode."""
        scan.episode_id = episode_id
        scan.tag_source = TagSource.user if episode_id else TagSource.none
        for res in self.store.scan_results.get(scan.id, []):
            exact = self.store.approved_products(episode_id)
            for m in res.matches:
                m.label = MatchLabel.exact if m.product.id in exact else MatchLabel.similar
        self.store.update_scan(scan)
        return scan


def _iou(a, b) -> float:
    x1, y1 = max(a.x, b.x), max(a.y, b.y)
    x2, y2 = min(a.x + a.w, b.x + b.w), min(a.y + a.h, b.y + b.h)
    shared = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a.w * a.h + b.w * b.h - shared
    return shared / union if union > 0 else 0.0


def combine(looks: list[tuple[list[DetectedItem], list]]) -> tuple[list[DetectedItem], list]:
    """The garments of the first frame, each joined with where it is in the other frames.

    Type: the one the detector was surest of over all frames. Colour (when the detector names it): the same vote.
    Embedding: the average. A garment only in other frames is left out: the first frame is the one on screen."""
    (items, vectors), others = looks[0], looks[1:]
    out_items, out_vectors = [], []
    for item, vec in zip(items, vectors):
        seen = [(item, vec)]
        for o_items, o_vectors in others:
            best = max(range(len(o_items)), key=lambda j: _iou(item.box, o_items[j].box), default=None)
            if best is not None and _iou(item.box, o_items[best].box) >= SAME_PLACE:
                seen.append((o_items[best], o_vectors[best]))
        votes: dict[str, float] = defaultdict(float)
        for s, _ in seen:
            votes[s.category] += s.confidence
        category = max(votes, key=votes.get)
        if category != item.category:
            wear = next(w for w in WARDROBE.values() if w.category == category)
            item = item.model_copy(update={"category": category, "label": wear.label})
        colours: dict[str, float] = defaultdict(float)
        for s, _ in seen:
            if s.colour:
                colours[s.colour] += s.colour_confidence or 0.0
        if colours and item.colour:
            colour = max(colours, key=colours.get)
            if colour != item.colour:
                base = next((w.label for w in WARDROBE.values() if w.category == item.category), item.label)
                item = item.model_copy(update={"colour": colour, "colour_confidence": colours[colour] / len(seen),
                                               "label": f"{colour.capitalize()} {base.lower()}"})
        unit = [v / (np.linalg.norm(v) or 1.0) for _, v in seen]
        mean = np.mean(unit, axis=0)
        out_items.append(item)
        out_vectors.append((mean / (np.linalg.norm(mean) or 1.0)).astype(np.float32))
    return out_items, out_vectors
