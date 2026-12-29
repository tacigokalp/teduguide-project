"""Opening hours for the answer templates (step C-09).

The database keeps hours as JSON (locations.opening_hours, people.office_hours). The LLD
(3.6.1) wants a richer OpeningHours class; it does not exist yet, so this module reads what
we really have and is forgiving: a broken value means "no hours known", never a crash.

Accepted shapes (day keys mon..sun, or monday..sunday; "weekly" may wrap them):
    {"mon": "10:00-12:00"}                       one interval as text (the seed uses this)
    {"mon": ["08:30-22:00", "23:00-23:30"]}      several intervals as text
    {"mon": [["08:30", "22:00"]]}                intervals as pairs (LLD 3.6.1)
    {"sun": "closed"}   or   {"sun": []}         closed that day
    {"exceptions": [{"date": "2026-12-25", "closed": true}]}   holidays (optional)
A day that is missing while other days are given means closed that day.
"""

import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

# Turkey has no daylight saving since 2016: a fixed UTC+3 needs no tz database.
TURKEY = timezone(timedelta(hours=3))
_DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_LONG = {
    "monday": "mon",
    "tuesday": "tue",
    "wednesday": "wed",
    "thursday": "thu",
    "friday": "fri",
    "saturday": "sat",
    "sunday": "sun",
}
_TIME = re.compile(r"^\s*(\d{1,2}):(\d{2})\s*$")
_RANGE = re.compile(r"^\s*(\d{1,2}:\d{2})\s*[-\u2013\u2014]\s*(\d{1,2}:\d{2})\s*$")

Interval = tuple[time, time]


@dataclass(frozen=True)
class HoursStatus:
    """What the hours say at one moment (Istanbul time)."""

    is_open: bool
    closes_at: time | None = None  # when open now: the end of the current interval
    opens_at: time | None = None  # when closed now: the next opening later today
    intervals_today: tuple[Interval, ...] = ()


def _time(text: str) -> time | None:
    match = _TIME.match(text)
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    return time(hour, minute) if hour < 24 and minute < 60 else None


def _intervals(value: Any) -> list[Interval] | None:
    """Intervals of one day, [] for closed, None when the value makes no sense."""
    if value is None:
        return None
    if isinstance(value, str):
        if value.strip().lower() in ("closed", "kapali", "kapalı", ""):
            return []
        value = [value]
    if not isinstance(value, list | tuple):
        return None
    found: list[Interval] = []
    for item in value:
        if isinstance(item, str):
            match = _RANGE.match(item)
            start, end = (_time(match.group(1)), _time(match.group(2))) if match else (None, None)
        elif isinstance(item, list | tuple) and len(item) == 2:
            start = _time(item[0]) if isinstance(item[0], str) else None
            end = _time(item[1]) if isinstance(item[1], str) else None
        else:
            return None
        if start is None or end is None or start >= end:
            return None
        found.append((start, end))
    return sorted(found)


def intervals_on(hours: Any, day: date) -> list[Interval] | None:
    """The opening intervals of one day. None = we do not know (no or unreadable hours)."""
    if not isinstance(hours, dict) or not hours:
        return None
    exceptions = hours.get("exceptions")
    for exception in exceptions if isinstance(exceptions, list) else []:
        if isinstance(exception, dict) and exception.get("date") == day.isoformat():
            if exception.get("closed"):
                return []
            return _intervals(exception.get("intervals"))
    weekly = hours.get("weekly", hours)
    if not isinstance(weekly, dict):
        return None
    normal = {_LONG.get(str(k).lower(), str(k).lower()): v for k, v in weekly.items()}
    if not any(k in _DAYS for k in normal):
        return None
    key = _DAYS[day.weekday()]
    if key not in normal:
        return []  # other days are listed, this one is not: closed
    return _intervals(normal[key])


def status_at(hours: Any, now: datetime) -> HoursStatus | None:
    """Open or closed at `now`. None when no readable hours exist."""
    local = now.replace(tzinfo=TURKEY) if now.tzinfo is None else now.astimezone(TURKEY)
    today = intervals_on(hours, local.date())
    if today is None:
        return None
    at = local.time().replace(second=0, microsecond=0)
    for start, end in today:
        if start <= at < end:
            return HoursStatus(True, closes_at=end, intervals_today=tuple(today))
    later = [start for start, _ in today if start > at]
    return HoursStatus(False, opens_at=min(later) if later else None, intervals_today=tuple(today))


def _day_problem(day: str, value: Any) -> str | None:
    if _intervals(value) is None:
        return f'"{day}" is not readable. Write for example "08:30-22:00" or "closed".'
    return None


def hours_problem(hours: dict[str, Any]) -> str | None:
    """What is wrong with hours an admin typed (A-18)? None = we can read all of it.

    Reading is forgiving (see the top of this file), but saving is strict: otherwise a typo
    would be stored silently and the place would have "no hours known".
    """
    weekly = hours.get("weekly", {k: v for k, v in hours.items() if k != "exceptions"})
    if not isinstance(weekly, dict):
        return '"weekly" must be a list of days.'
    if "weekly" in hours and set(hours) - {"weekly", "exceptions"}:
        return 'Put every day inside "weekly".'
    for name, value in weekly.items():
        if _LONG.get(name.lower(), name.lower()) not in _DAYS:
            return f'"{name}" is not a day. Use mon, tue, wed, thu, fri, sat, sun.'
        if problem := _day_problem(name, value):
            return problem
    exceptions = hours.get("exceptions", [])
    if not isinstance(exceptions, list):
        return '"exceptions" must be a list.'
    for exception in exceptions:
        try:
            day = date.fromisoformat(exception["date"]).isoformat()
        except (TypeError, KeyError, ValueError):
            return 'Every exception needs a "date" like "2026-12-25".'
        if exception.get("closed") is True:
            continue
        if problem := _day_problem(day, exception.get("intervals")):
            return problem
    return None


def format_time(value: time) -> str:
    return f"{value.hour:02d}:{value.minute:02d}"


def format_intervals(intervals: tuple[Interval, ...]) -> str:
    return ", ".join(f"{format_time(a)}\u2013{format_time(b)}" for a, b in intervals)
