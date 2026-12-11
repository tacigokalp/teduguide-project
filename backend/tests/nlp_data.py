"""Small campus index for the NLP tests: the real seed plus a few extra places.

The seed only has D block and no people yet, so the extra records stand in for
places we expect later (E-POOL, library, basement codes...).
"""

import json
from pathlib import Path

from app.nlp.index import CampusIndex, LocationRecord, PersonRecord

SEED = Path(__file__).resolve().parents[2] / "data" / "seed" / "fake_d_block.json"

EXTRA_LOCATIONS = [
    LocationRecord("E-POOL", "Swimming Pool", "Yüzme Havuzu", "facility"),
    LocationRecord("B-Library", "Library", "Kütüphane", "facility"),
    LocationRecord("DB014", "Classroom DB014", "DB014 Sınıfı", "classroom"),
    LocationRecord("A-B013", "Radio TEDU", "Radyo TEDÜ", "facility"),
    LocationRecord("B000B", "Storage B000B", None, "facility"),
    # A long name (7 words) and two prayer rooms whose names only share a stem with "mescit".
    LocationRecord(
        "A-DEAN",
        "Faculty of Arts & Sciences Dean's Office",
        "Fen Edebiyat Fakültesi Dekanlığı",
        "office",
    ),
    LocationRecord("A-B008", "Women Prayer Room", "Kadın Mescidi", "facility"),
    LocationRecord("A-B009", "Men Prayer Room", "Erkek Mescidi", "facility"),
    # Two places with the same name: a name alone is ambiguous.
    LocationRecord("G-CAF", "Cafeteria", "Kafeterya", "facility"),
    LocationRecord("D-CAF", "Cafeteria", "Kafeterya", "facility"),
]

PEOPLE = [
    PersonRecord("Aylin Demirtaş", "D203"),
    PersonRecord("Ece Ar", None),  # "ar" must not match inside "library"
]


# Seed places that would clash with the EXTRA_LOCATIONS below. The seed gained a "Library"
# (D-LIB) while these tests use their own B-Library: two places with one name are ambiguous.
SKIP_SEED_CODES = frozenset({"D-LIB"})


def build_index() -> CampusIndex:
    seed = json.loads(SEED.read_text(encoding="utf-8"))
    locations = [
        LocationRecord(loc["code"], loc["name"], loc.get("name_tr"), loc["type"])
        for loc in seed["locations"]
        if loc["code"] not in SKIP_SEED_CODES
    ]
    return CampusIndex([*locations, *EXTRA_LOCATIONS], PEOPLE)
