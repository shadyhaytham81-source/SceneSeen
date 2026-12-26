"""Shared service instances, overridable in tests with app.dependency_overrides.

This is the one place that decides which implementation of each service runs.
"""
from __future__ import annotations

from functools import lru_cache, partial

from .services.analytics import AnalyticsService
from .services.catalogue import Catalogue, CatalogueMatcher
from .services.detector import ModelColour, Owlv2Detector
from .services.embedder import ClipEmbedder, Embedder
from .services.feedback import FeedbackLog
from .services.shared_feedback import SharedFeedbackLog
from .services.imaging import normalise
from .services.options import TypeOpinion
from .services.recommender import Recommender
from .services.scan_service import ScanService
from .services.spotlight import Outliner
from .services.cutouts import Cutouts
from .settings import settings
from .store import Store, store


def get_store() -> Store:
    return store


@lru_cache
def get_catalogue() -> Catalogue | None:
    return Catalogue(store, settings.match_weights) if settings.use_models else None


@lru_cache
def get_cutouts() -> Cutouts:
    return Cutouts(settings.cutouts_dir)


@lru_cache
def get_feedback() -> FeedbackLog | SharedFeedbackLog:
    """With Supabase: the team's shared crops, ratings and labels. Without: this computer's data/feedback/."""
    if settings.supabase_url:
        from .database import Database

        return SharedFeedbackLog(Database(settings.supabase_url, settings.supabase_secret_key), settings.feedback_cache,
                                 settings.contributor)
    return FeedbackLog(settings.feedback_dir)


@lru_cache
def get_scan_service() -> ScanService:
    catalogue = get_catalogue()
    if catalogue is None:
        return ScanService(store)
    from sceneseen.commercial.clip_pattern import ClipPattern
    from sceneseen.commercial.type_check import TypeCheck

    embedder = ClipEmbedder()
    catalogue.type_check = TypeCheck(embedder.encoder)
    colours = ModelColour(embedder.encoder)
    catalogue.colour_reader = colours.reader
    catalogue.pattern_reader = ClipPattern(embedder.encoder, settings.pattern_reader)

    def clear_photo(product) -> bool:
        file = catalogue.photo_file(product.id, product.image_url)
        return bool(file and get_cutouts().get(file))

    return ScanService(
        store, detector=Owlv2Detector(settings.max_items), embedder=embedder,
        matcher=CatalogueMatcher(store, catalogue, settings.match_cutoff, settings.matches_per_item),
        preprocess=partial(normalise, long_side=settings.image_long_side), feedback=get_feedback(),
        colours=colours if catalogue.cfg.colour_reader == "model" else None,
        opinion=TypeOpinion(catalogue), question_log=settings.question_log, clear_photo=clear_photo, outliner=Outliner(),
        patterns=catalogue.pattern_reader)


def get_embedder() -> Embedder:
    """For the CSV importer, which still embeds image URLs as text (see services/catalogue_importer.py)."""
    return Embedder()


def get_analytics() -> AnalyticsService:
    return AnalyticsService(store)


def get_recommender() -> Recommender:
    return Recommender(store)
