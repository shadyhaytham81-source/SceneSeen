from datetime import date
import pytest
from backend.errors import ApiError
from backend.services.shared_insights import Filters, export_csv, report, _READS


def sample():
    data = {key: [] for key in _READS}
    data.update(
        brands=[dict(id=b, name=b) for b in ("one", "two")],
        products=[dict(id=b, brand_id=b, title="=formula", category="shirt", price=100, colour=None,
                       image_url=None, product_url=None, product_photos=[dict(count=i)])
                  for i, b in enumerate(["one", "two"])],
        scans=[dict(id="s", created_at="2026-12-11T00:10:00+02:00", processing_ms=444)],
        detected_items=[dict(id=i, scan_id="s", category="shirt") for i in ("a", "b")],
        match_results=[dict(detected_item_id="a", product_id=b) for b in ("one", "two")],
        feedback_ratings=[dict(product_id="one", item_id="a", verdict="no", at="2026-12-11T12:00:00Z")],
    )
    return data


def test_scans_and_feedback_use_own_dates():
    d = report(sample(), Filters(end=date(2026,12,10)), None)
    t = d["totals"]
    assert (t["scans"], t["generated"], t["ratings"], t["unmatched"]) == (1,2,0,1)
    assert (t["indexed"], t["missing"]) == (1,1)
    assert "impressions" in d["unavailable"]
    t = report(sample(), Filters(start=date(2026,12,11)), None)["totals"]
    assert (t["generated"], t["no"]) == (0,1)


def test_scope_and_csv():
    with pytest.raises(ApiError):
        report(sample(), Filters(brand_id="two"), "one")
    f = Filters()
    d = report(sample(), f, "one", export=True)
    assert [p["id"] for p in d["products"]] == ["one"]
    assert len(d["brands"]) == 1 and not d["unmatched"]
    assert d["totals"]["detections"] is None
    csv = export_csv(dict(d, as_of="now", stale=False), f)
    assert b"two" not in csv and b"'=formula" in csv
