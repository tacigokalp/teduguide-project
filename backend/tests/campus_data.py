"""A small MADE-UP campus for the C-09 tests (resolver, validation, answers).

Every record has an id, like a row of the database. Names of people are invented
(the repository is public).
"""

from app.nlp.index import CampusIndex, LocationRecord, PersonRecord

LIBRARY_HOURS = {
    "mon": "08:30-22:00",
    "tue": "08:30-22:00",
    "wed": "08:30-22:00",
    "thu": "08:30-22:00",
    "fri": "08:30-18:00",
    "sat": "10:00-16:00",
}  # Sunday is not listed: closed


def _loc(
    id_: int,
    code: str,
    name: str,
    name_tr: str | None,
    type_: str,
    building: str,
    floor: int,
    x: float,
    y: float,
    accessible: bool = True,
    hours: dict | None = None,
) -> LocationRecord:
    return LocationRecord(code, name, name_tr, type_, id_, building, floor, x, y, accessible, hours)


LOCATIONS = [
    _loc(1, "D001", "Classroom D001", "D001 Sınıfı", "classroom", "D", 0, 10, 8),
    _loc(2, "D002", "Computer Lab D002", "D002 Bilgisayar Laboratuvarı", "lab", "D", 0, 30, 8),
    _loc(3, "D-WC0", "Restroom (ground floor)", "Tuvalet (zemin kat)", "wc", "D", 0, 50, 8),
    _loc(4, "D-WC1", "Restroom (first floor)", "Tuvalet (1. kat)", "wc", "D", 1, 50, 8),
    _loc(5, "D-WC2", "Restroom (second floor)", "Tuvalet (2. kat)", "wc", "D", 2, 50, 8, False),
    _loc(6, "D101", "Classroom D101", "D101 Sınıfı", "classroom", "D", 1, 10, 8),
    _loc(7, "D102", "Office D102", "D102 Ofis", "office", "D", 1, 30, 8),
    _loc(8, "D201", "Classroom D201", "D201 Sınıfı", "classroom", "D", 2, 10, 8),
    _loc(9, "D202", "Electronics Lab D202", "D202 Elektronik Laboratuvarı", "lab", "D", 2, 30, 8),
    _loc(10, "D203", "Office D203", "D203 Ofis", "office", "D", 2, 40, 8),
    _loc(11, "D232", "Classroom D232", "D232 Sınıfı", "classroom", "D", 2, 25, 8),
    _loc(12, "B-Library", "Library", "Kütüphane", "facility", "B", 0, 20, 20, True, LIBRARY_HOURS),
    _loc(
        13, "B-LMR", "Library Meeting Room", "Kütüphane Toplantı Odası", "meeting", "B", 0, 25, 20
    ),
    _loc(14, "D-CAF", "Cafeteria", "Kafeterya", "facility", "D", 0, 40, 22),
    _loc(15, "G-CAF", "Cafeteria", "Kafeterya", "facility", "G", 0, 15, 12),
    _loc(16, "E-POOL", "Swimming Pool", "Yüzme Havuzu", "facility", "E", 0, 30, 30),
    _loc(17, "A-B013", "Radio TEDU", "Radyo TEDÜ", "facility", "A", -1, 12, 6),
    _loc(18, "DB014", "Basement Store", "Bodrum Depo", "office", "D", -1, 12, 6),
]

PEOPLE = [
    PersonRecord(
        "Aylin Demirtaş",
        "D203",
        1,
        "Prof.",
        "Faculty member",
        {"mon": "10:00-12:00", "wed": "14:00-16:00"},
    ),
    PersonRecord("Ece Ar", None, 2, "Dr.", "Instructor", None),  # no office, short surname
    PersonRecord("Deniz Örnek", "D102", 3, "Dr.", "Instructor", None),
    PersonRecord("Mert Kaya", "D201", 4, "Dr.", "Instructor", None),  # two people named Kaya
    PersonRecord("Selin Kaya", "D202", 5, None, "Assistant", None),
]


def build_campus() -> CampusIndex:
    return CampusIndex(LOCATIONS, PEOPLE)
