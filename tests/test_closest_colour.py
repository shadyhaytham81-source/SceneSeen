"""A product sold in several colours is shown in the colour nearest to the scanned garment."""
import numpy as np

from backend.schemas import Product
from backend.services.catalogue import Catalogue

COLOURS = ["black", "red", "orange", "yellow"]


class Reader:
    """The first numbers of a vector are its colours, the last one its pose."""
    families = COLOURS

    def chances(self, vectors):
        v = np.atleast_2d(vectors)[:, :4] + 1e-9
        return v / v.sum(1, keepdims=True)

    def read(self, vectors):
        return [(COLOURS[int(p.argmax())], float(p.max())) for p in self.chances(vectors)]


def look(colour, pose=0.0):
    v = np.zeros(5)
    v[COLOURS.index(colour)], v[4] = 1.0, pose
    return v / np.linalg.norm(v)


def catalogue(photos: dict[str, np.ndarray]) -> Catalogue:
    """One product, "p", with these photos."""
    from types import SimpleNamespace

    c = object.__new__(Catalogue)
    c.store = SimpleNamespace(products={"p": Product(id="p", brand_id="b", title="Jacket", category="jacket", product_url="u")}, db=None)
    info = SimpleNamespace(colors=())
    c.index = SimpleNamespace(indices={"b": SimpleNamespace(embeddings=np.stack(list(photos.values())), infos=lambda: [info] * len(photos))})
    c.rows, c.images = {"p": [("b", n) for n in range(len(photos))]}, {"p": list(photos)}
    c.colour_reader, c._photo_colours, c._photo_chances, c._beside = Reader(), {}, {}, None
    return c


def first(c, vector, colour=None):
    return c._in_colour("p", vector, c._wanted(vector, colour), "anything").image_url


def test_colour_beats_pose():
    c = catalogue({"black, same pose": look("black", 3), "yellow, other pose": look("yellow")})
    scan = look("yellow", 3)
    assert c._embeddings("p")[0] @ scan > c._embeddings("p")[1] @ scan          # the pose alone would pick the black one
    assert first(c, scan) == "yellow, other pose"
    assert c.photos_like("p", scan)[0] == "yellow, other pose"                  # the rating page shows the same photo


def test_among_photos_in_the_right_colour_the_most_alike_wins():
    c = catalogue({"far": look("yellow"), "alike": look("yellow", 1), "black": look("black", 1)})
    assert first(c, look("yellow", 1)) == "alike"


def test_the_colour_the_viewer_chose_counts_more_than_the_scan():
    c = catalogue({"red": look("red"), "yellow": look("yellow")})
    assert first(c, look("yellow"), "red") == "red"


def test_a_neighbouring_colour_comes_before_a_far_one():
    c = catalogue({"black": look("black", 1), "red": look("red")})
    assert first(c, look("orange", 1)) == "red"


def test_without_a_colour_reader_nothing_changes():
    c = catalogue({"black": look("black"), "red": look("red")})
    c.colour_reader = None
    assert first(c, look("red")) == "anything"
