"""ScanService: one scan end to end (FR3-FR8), within 5 s (NFR1).

    preprocess -> embed frame -> suggest episode -> detect -> embed crops -> match -> store

The models are injected: deps.py builds the real ones, tests pass fakes.
"""
from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

from ..schemas import DetectedItem, ItemResults, MatchLabel, Scan, ScanCreated, ScanInputKind, TagSource, User
from ..store import Store
from .detector import Detector, ModelColour
from .embedder import Embedder
from .feedback import FeedbackLog
from .matcher import NO_MATCH, Matcher
from .scene_recogniser import SceneRecogniser

log = logging.getLogger("sceneseen.backend.scan")
MAX_BYTES = 8 * 1024 * 1024


class ScanService:
    def __init__(self, store: Store, detector: Detector | None = None, embedder: Embedder | None = None,
                 matcher: Matcher | None = None, preprocess: Callable[[bytes], bytes] | None = None,
                 feedback: FeedbackLog | None = None, colours: ModelColour | None = None):
        self.store = store
        self.detector = detector or Detector()
        self.embedder = embedder or Embedder()
        self.matcher = matcher or Matcher(store)
        self.preprocess = preprocess or (lambda image: image)
        self.feedback = feedback
        self.colours = colours                        # None: the detector has named the colours already
        self._lock = threading.Lock()                 # one scan on the GPU at a time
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
        suggested = self.recogniser.suggest(frame_vec)

        scan = Scan(user_id=user.id if user else None, input_kind=kind)
        if suggested:
            scan.episode_id, scan.tag_source = suggested.id, TagSource.suggested
        results = self._match(scan, items, vectors)
        if self.feedback:
            self.feedback.remember(scan.id, image, results)

        scan.processing_ms = int((time.perf_counter() - t0) * 1000)
        self.store.add_scan(scan, frame_vec, results)
        log.info("scan %s: %d items in %d ms", scan.id, len(results), scan.processing_ms)
        return ScanCreated(scan_id=scan.id, suggested_episode=suggested)

    def _match(self, scan: Scan, items: list[DetectedItem], vectors: list) -> list[ItemResults]:
        with ThreadPoolExecutor(6) as pool:            # each item is a request to the database
            found = pool.map(lambda item, vec: self.matcher.find_similar(item, vec, scan.episode_id), items, vectors)
            return [ItemResults(item=item, matches=m, message=None if m else NO_MATCH) for item, m in zip(items, found)]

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
