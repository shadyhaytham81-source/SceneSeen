"""Shared service instances, overridable in tests with app.dependency_overrides.

This is the one place that decides which implementation of each service runs.
"""
from __future__ import annotations

from functools import lru_cache, partial

from .services.analytics import AnalyticsService
from .services.catalogue import Catalogue, CatalogueMatcher
from .services.detector import Owlv2Detector
from .services.embedder import ClipEmbedder, Embedder
from .services.feedback import FeedbackLog
from .services.imaging import normalise
from .services.recommender import Recommender
from .services.scan_service import ScanService
from .settings import settings
from .store import Store, store


def get_store() -> Store:
    return store


@lru_cache
def get_catalogue() -> Catalogue | None:
    return Catalogue(store, settings.match_weights) if settings.use_models else None


@lru_cache
def get_feedback() -> FeedbackLog:
    return FeedbackLog(settings.feedback_dir)


@lru_cache
def get_scan_service() -> ScanService:
    catalogue = get_catalogue()
    if catalogue is None:
        return ScanService(store)
    return ScanService(
        store, detector=Owlv2Detector(settings.max_items), embedder=ClipEmbedder(),
        matcher=CatalogueMatcher(store, catalogue, settings.match_cutoff, settings.matches_per_item),
        preprocess=partial(normalise, long_side=settings.image_long_side), feedback=get_feedback())


def get_embedder() -> Embedder:
    """For the CSV importer, which still embeds image URLs as text (see services/catalogue_importer.py)."""
    return Embedder()


def get_analytics() -> AnalyticsService:
    return AnalyticsService(store)


def get_recommender() -> Recommender:
    return Recommender(store)
