import random
from datetime import UTC, date, datetime, time

import pytest

from app.nlp.hours import TURKEY, format_intervals, intervals_on, status_at

# 2026-12-14 is a Monday.
MON_10 = datetime(2026, 12, 14, 10, 0, tzinfo=TURKEY)


def at(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=TURKEY)


@pytest.mark.parametrize(
    "value",
    [
        {"mon": "08:30-22:00"},  # text (the seed)
        {"mon": ["08:30-22:00"]},  # list of texts
        {"mon": [["08:30", "22:00"]]},  # pairs (LLD 3.6.1)
        {"weekly": {"mon": "08:30-22:00"}},  # wrapped
        {"Monday": "08:30\u201322:00"},  # long day name, en dash
    ],
)
def test_all_known_shapes_say_the_same(value):
    assert intervals_on(value, date(2026, 12, 14)) == [(time(8, 30), time(22, 0))]


def test_open_closed_and_next_opening():
    hours = {"mon": ["08:30-12:00", "13:00-22:00"]}
    open_now = status_at(hours, at(14, 9))
    assert open_now.is_open and open_now.closes_at == time(12, 0)
    lunch = status_at(hours, at(14, 12, 30))
    assert not lunch.is_open and lunch.opens_at == time(13, 0)
    late = status_at(hours, at(14, 23))
    assert not late.is_open and late.opens_at is None
    assert status_at(hours, at(14, 22, 0)).is_open is False  # the closing minute is closed


def test_a_day_that_is_not_listed_is_closed_but_no_hours_at_all_is_unknown():
    hours = {"mon": "08:30-22:00"}
    tuesday = status_at(hours, at(15, 10))
    assert tuesday is not None and not tuesday.is_open and tuesday.intervals_today == ()
    assert intervals_on({"sun": "closed"}, date(2026, 12, 20)) == []
    for nothing in (None, {}, [], "text", 5):
        assert status_at(nothing, MON_10) is None


def test_holiday_exceptions():
    hours = {"mon": "08:30-22:00", "exceptions": [{"date": "2026-12-14", "closed": True}]}
    assert status_at(hours, MON_10).is_open is False
    other = {
        "mon": "08:30-22:00",
        "exceptions": [{"date": "2026-12-14", "intervals": ["10:00-12:00"]}],
    }
    assert intervals_on(other, date(2026, 12, 14)) == [(time(10, 0), time(12, 0))]


def test_the_clock_is_turkish_time():
    hours = {"mon": "09:00-10:00"}
    # 06:30 UTC is 09:30 in Istanbul (UTC+3, no daylight saving).
    assert status_at(hours, datetime(2026, 12, 14, 6, 30, tzinfo=UTC)).is_open
    assert not status_at(hours, datetime(2026, 12, 14, 9, 30, tzinfo=UTC)).is_open
    assert status_at(hours, datetime(2026, 12, 14, 9, 30)).is_open  # no zone: read as Turkish time


@pytest.mark.parametrize(
    "broken",
    [
        {"mon": "25:00-26:00"},
        {"mon": "22:00-08:00"},  # ends before it starts
        {"mon": "soon"},
        {"mon": 5},
        {"mon": [["08:30"]]},
        {"mon": [None]},
        {"funday": "08:00-09:00"},
        {"weekly": "nope"},
        {"exceptions": 3},
    ],
)
def test_broken_hours_mean_unknown_not_a_crash(broken):
    assert status_at(broken, MON_10) is None or status_at(broken, MON_10).is_open is False


def test_random_junk_never_raises():
    rng = random.Random(3)
    junk = ["", "x", "08:30-22:00", "closed", None, 7, [], [[1, 2]], {"a": 1}, ["08:30-"], "9-5"]
    for _ in range(500):
        value = {rng.choice(["mon", "tue", "weekly", "exceptions", "x"]): rng.choice(junk)}
        status_at(value, MON_10)


def test_format_intervals():
    assert format_intervals(((time(8, 30), time(12, 0)), (time(13, 0), time(22, 0)))) == (
        "08:30\u201312:00, 13:00\u201322:00"
    )
