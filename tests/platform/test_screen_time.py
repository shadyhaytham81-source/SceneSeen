"""Screen time is computed one way everywhere: appearances merged where they overlap or touch, gaps never counted."""
import csv
import io
from types import SimpleNamespace as O

from backend.services.instances import screen_seconds, screen_spans


def test_spans_merge_overlaps_and_touching_but_not_gaps():
    occ = [O(start=10, end=12), O(start=0, end=5), O(start=4, end=8), O(start=8, end=9), O(start=10, end=12), O(start=20, end=20)]
    s = screen_spans(occ)
    assert s == [[0, 9], [10, 12]]          # 0-5 + 4-8 overlap, 8-9 touches, the repeat of 10-12 counts once, the empty one is dropped
    assert screen_seconds(s) == 11


def test_export_carries_screen_time_and_ai_confidence(client, studio):
    w = studio
    sh = w.shots(w.ep)                       # four 10 s shots: 0-10, 10-20, 20-30, 30-40
    w.obj(w.ep, [sh[0], sh[1], sh[3]], label="Linen shirt")
    base = f"/api/v1/studio/episodes/{w.ep.id}/export"
    rows = client.get(base + ".json", headers=w.headers(w.producer)).json()["objects"]
    r = next(x for x in rows if x["label"] == "Linen shirt")
    assert r["screen_time_s"] == 30 and r["on_screen"] == "0.00-20.00; 30.00-40.00" and r["shots"] == 3
    assert r["ai_detection_confidence"] == 0.6
    text = client.get(base + ".csv", headers=w.headers(w.producer)).text.lstrip("﻿")
    c = next(x for x in csv.DictReader(io.StringIO(text)) if x["label"] == "Linen shirt")
    assert float(c["screen_time_s"]) == 30 and c["on_screen"] == "0.00-20.00; 30.00-40.00"
    assert client.get(base + ".json", headers=w.headers(w.outsider)).status_code == 404
