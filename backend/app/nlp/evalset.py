"""Scoring the language chain on a labelled question set (step C-11, test EVAL-NLP-001).

The set is data/eval/nlp_queries.csv, the campus it refers to is data/eval/eval_campus.json
(made up and fixed, so a growing seed never moves the scores). The numbers:

  intent accuracy       share of questions whose intent is the labelled one
  entity precision/recall/F1
                        room, person and place kind, counted slot by slot
  verified accuracy     "verified" matches the label (never true for a wrong answer)
  hallucination rate    questions whose output holds something that is not in the database
                        or not from the user (must be 0)
  latency               average and p95 of the whole chain, in milliseconds

Honesty rule: every row says who wrote it (`source`). A set written by the same people
who wrote the parser is easier than real users, so the report shows human-written rows
separately.
"""

import csv
import json
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from app.nlp.hours import TURKEY
from app.nlp.index import CampusIndex, LocationRecord, PersonRecord
from app.nlp.normalizer import code_key, extract_room_codes
from app.nlp.service import NlpService

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CSV = ROOT / "data" / "eval" / "nlp_queries.csv"
DEFAULT_CAMPUS = ROOT / "data" / "eval" / "eval_campus.json"
EVAL_NOW = datetime(2026, 12, 14, 10, 30, tzinfo=TURKEY)  # a Monday: fixed, so hours are stable

COLUMNS = (
    "query", "lang", "category", "source", "intent", "room", "person", "facility",
    "expected_verified", "must_not_contain",
)  # fmt: skip
SOURCES = ("synthetic", "human")
SLOTS = ("room", "person", "facility")


@dataclass(frozen=True)
class EvalRow:
    query: str
    lang: str
    category: str
    source: str
    intent: str
    room: str
    person: str
    facility: str
    expected_verified: bool
    must_not_contain: str


@dataclass
class RowResult:
    row: EvalRow
    intent: str
    room: str
    person: str
    facility: str
    verified: bool
    answer: str
    answer_tr: str
    millis: float
    problems: list[str] = field(default_factory=list)  # what was invented or leaked

    @property
    def intent_ok(self) -> bool:
        return self.intent == self.row.intent

    @property
    def verified_ok(self) -> bool:
        return self.verified == self.row.expected_verified


# ------------------------------------------------------------------------- loading
def load_campus(path: Path = DEFAULT_CAMPUS) -> CampusIndex:
    data = json.loads(path.read_text(encoding="utf-8"))
    locations = [
        LocationRecord(
            code=r["code"], name=r["name"], name_tr=r.get("name_tr"), type=r["type"], id=r["id"],
            building=r["building"], floor=r["floor"], x=r["x"], y=r["y"],
            accessible=r.get("accessible", True), opening_hours=r.get("opening_hours"),
        )
        for r in data["locations"]
    ]  # fmt: skip
    people = [
        PersonRecord(
            full_name=p["full_name"], location_code=p.get("office"), id=p["id"],
            title=p.get("title"), role=p.get("role"), office_hours=p.get("office_hours"),
        )
        for p in data["people"]
    ]  # fmt: skip
    return CampusIndex(locations, people)


def load_rows(path: Path = DEFAULT_CSV) -> list[EvalRow]:
    with path.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if tuple(reader.fieldnames or ()) != COLUMNS:
            raise ValueError(f"columns must be {COLUMNS}, found {reader.fieldnames}")
        rows = []
        for number, raw in enumerate(reader, start=2):
            if raw["source"] not in SOURCES or raw["expected_verified"] not in ("true", "false"):
                raise ValueError(f"line {number}: bad source or expected_verified: {raw}")
            rows.append(
                EvalRow(
                    query=raw["query"],
                    lang=raw["lang"],
                    category=raw["category"],
                    source=raw["source"],
                    intent=raw["intent"],
                    room=raw["room"],
                    person=raw["person"],
                    facility=raw["facility"],
                    expected_verified=raw["expected_verified"] == "true",
                    must_not_contain=raw["must_not_contain"],
                )
            )
    return rows


# ------------------------------------------------------------------------- running
def _problems(
    row: EvalRow, service: NlpService, outcome_texts: tuple[str, str], items
) -> list[str]:
    """Everything in the output that is not in the database, and not typed by the user."""
    index = service.index
    problems: list[str] = []
    for item in items.results + items.clarification_options:
        known = index.location_by_code(item.code)
        if known is None or known.id != item.locationId or known.name != item.name:
            problems.append(f"invented place {item.code}")
    known_codes = {code_key(loc.code) for loc in index.locations}
    typed = {code_key(c) for c in extract_room_codes(row.query)}
    for text in outcome_texts:
        for code in extract_room_codes(text):
            if code_key(code) not in known_codes and code_key(code) not in typed:
                problems.append(f"code in the answer that nobody typed: {code}")
    if row.must_not_contain and any(
        row.must_not_contain.lower() in text.lower() for text in outcome_texts
    ):
        problems.append(f"leaked {row.must_not_contain!r}")
    return problems


@dataclass(frozen=True)
class _Items:
    results: list
    clarification_options: list


def run_row(service: NlpService, row: EvalRow) -> RowResult:
    start = time.perf_counter()
    out = service.answer(row.query, now=EVAL_NOW)
    millis = (time.perf_counter() - start) * 1000
    parsed, result, response = out.parsed, out.result, out.response

    # Room slot: the room the user NAMED. A kind of place ("nearest toilet") names none,
    # and a person's office belongs to the person, not to a second answer.
    named = parsed.entities.room is not None and len(parsed.room_candidates) <= 1
    facility = "" if named else (parsed.entities.facility_type or "")
    room = ""
    if result.verified and result.results and result.person is None and named:
        room = result.results[0].code
    person = result.person.full_name if result.person is not None else ""

    options = response.clarification.options if response.clarification else []
    problems = _problems(
        row,
        service,
        (response.answer.text, response.answer.textTr),
        _Items(response.results, options),
    )
    if (
        result.person is not None
        and service.index.people
        and not any(
            p.id == result.person.id and p.full_name == result.person.full_name
            for p in service.index.people
        )
    ):
        problems.append(f"invented person {result.person.full_name}")
    return RowResult(
        row=row, intent=parsed.intent.value, room=room, person=person, facility=facility,
        verified=response.verified, answer=response.answer.text, answer_tr=response.answer.textTr,
        millis=millis, problems=problems,
    )  # fmt: skip


def run_all(rows: list[EvalRow], index: CampusIndex | None = None) -> list[RowResult]:
    service = NlpService(index or load_campus())
    for row in rows[:5]:  # warm up: the first calls build caches and would distort p95
        service.answer(row.query, now=EVAL_NOW)
    return [run_row(service, row) for row in rows]


# ------------------------------------------------------------------------- scoring
@dataclass
class Score:
    total: int
    intent_accuracy: float
    verified_accuracy: float
    precision: float
    recall: float
    f1: float
    hallucination_rate: float
    mean_ms: float
    p95_ms: float
    confusion: dict[tuple[str, str], int]
    by_group: dict[str, dict[str, tuple[int, int]]]  # group -> name -> (correct, total)
    failures: list[RowResult]


def _share(part: float, whole: float) -> float:
    return part / whole if whole else 0.0


def score(results: list[RowResult]) -> Score:
    tp = fp = fn = 0
    for r in results:
        for slot in SLOTS:
            gold, pred = getattr(r.row, slot), getattr(r, slot)
            if gold and pred == gold:
                tp += 1
            else:
                fp += 1 if pred else 0
                fn += 1 if gold else 0
    precision, recall = _share(tp, tp + fp), _share(tp, tp + fn)
    f1 = _share(2 * precision * recall, precision + recall) if precision + recall else 0.0

    times = sorted(r.millis for r in results)
    p95 = times[min(len(times) - 1, int(0.95 * len(times)))] if times else 0.0
    confusion = Counter((r.row.intent, r.intent) for r in results)

    groups: dict[str, dict[str, list[int]]] = {"lang": defaultdict(lambda: [0, 0]),
        "category": defaultdict(lambda: [0, 0]), "source": defaultdict(lambda: [0, 0])}  # fmt: skip
    for r in results:
        for group in groups:
            cell = groups[group][getattr(r.row, group)]
            cell[0] += r.intent_ok
            cell[1] += 1
    return Score(
        total=len(results),
        intent_accuracy=_share(sum(r.intent_ok for r in results), len(results)),
        verified_accuracy=_share(sum(r.verified_ok for r in results), len(results)),
        precision=precision, recall=recall, f1=f1,
        hallucination_rate=_share(sum(bool(r.problems) for r in results), len(results)),
        mean_ms=sum(times) / len(times) if times else 0.0,
        p95_ms=p95,
        confusion=dict(confusion),
        by_group={g: {k: (v[0], v[1]) for k, v in sorted(d.items())} for g, d in groups.items()},
        failures=[r for r in results if not (r.intent_ok and r.verified_ok) or r.problems
                  or any(getattr(r.row, s) != getattr(r, s) for s in SLOTS)],
    )  # fmt: skip


# ------------------------------------------------------------------------- report
def _pct(value: float) -> str:
    return f"{100 * value:.1f}%"


def render_markdown(s: Score, results: list[RowResult], when: str) -> str:
    out = [
        "# Language chain evaluation (EVAL-NLP-001)",
        "",
        f"Run on {when}. Parser: fast path + rules (without the optional local model, C-07).",
        f"Set: `data/eval/nlp_queries.csv` ({s.total} questions) on `data/eval/eval_campus.json`.",
        "",
        "## How to read this score",
        "",
        "- The first run of this set scored **89.7%** intent accuracy. The parser was then fixed",
        '  (people with the same surname, misspelled names, `Z404`-style codes, "ne zaman",',
        "  bare place words). Those fixes were made looking at THIS set, so the number below is",
        "  optimistic. The honest check is new questions: the `human` rows (written by the team,",
        "  not by the parser's author) and the next set.",
        "- Two mistakes are left on purpose, not hidden: the dean's office asked by a Turkish",
        '  word form ("dekanl\u0131k" vs "dekanl\u0131\u011f\u0131": suffix change) and a menu question',
        '  ("yemekhanede bug\u00fcn ne var") that needs information we do not have.',
        "- The scores under Result are for fast path + rules only; the local model (C-07, optional)",
        "  is compared in its own section below.",
        "",
        "## With the local model (C-07)",
        "",
        "Measured on 2026-12-26 on the same 200 questions: `qwen2.5:3b` in Ollama on an RTX 3060 laptop.",
        "These numbers are written by hand; `tools/eval_nlp.py` does not run the model.",
        "",
        "| Chain | Intent accuracy | `verified` correct | Hallucination rate |",
        "|---|---|---|---|",
        "| Rules only | 97.0% | 98.5% | 0.0% |",
        "| Model asked first (first version, not kept) | 85.0% | - | 0.0% |",
        "| Rules first, model only when they find nothing (in use) | 97.5% | 98.0% | 0.0% |",
        "",
        "- The model was asked for 48 of the 200 questions; one answer took about 0.3 s (p95 of the whole",
        "  chain 0.3 s) once the model is loaded. The first load takes about 80 s, so warm it before a demo.",
        "- It adds one correct intent and loses a little on entities (F1 98.3% instead of 98.6%):",
        "  a small gain.",
        "",
        "## Result",
        "",
        "| Measure | Value | Target |",
        "|---|---|---|",
        f"| Intent accuracy | {_pct(s.intent_accuracy)} | >= 95% |",
        f"| Entity F1 (room, person, kind) | {_pct(s.f1)} (P {_pct(s.precision)}, R {_pct(s.recall)}) | - |",
        f"| `verified` correct | {_pct(s.verified_accuracy)} | - |",
        f"| Hallucination rate | {_pct(s.hallucination_rate)} | 0% |",
        f"| Latency mean / p95 | {s.mean_ms:.2f} ms / {s.p95_ms:.2f} ms | fast path < 200 ms |",
        "",
        "## Accuracy by group",
        "",
        "Intent accuracy. `source` shows how the set was written: `synthetic` rows were written by",
        "the same person who wrote the parser (easier than real users); `human` rows were written",
        "by the team. Trust the `human` line more.",
        "",
    ]
    for group, cells in s.by_group.items():
        out += [f"| {group} | correct / total | accuracy |", "|---|---|---|"]
        out += [f"| {k} | {c} / {t} | {_pct(_share(c, t))} |" for k, (c, t) in cells.items()]
        out.append("")
    intents = sorted({k for pair in s.confusion for k in pair})
    out += ["## Confusion matrix", "", "Rows: labelled intent. Columns: what the chain said.", ""]
    out += ["| | " + " | ".join(intents) + " |", "|---|" + "---|" * len(intents)]
    for gold in intents:
        out.append(
            f"| **{gold}** | "
            + " | ".join(str(s.confusion.get((gold, p), 0)) or "0" for p in intents)
            + " |"
        )
    out += ["", f"## Mistakes ({len(s.failures)})", ""]
    if s.failures:
        out += ["| Query | Labelled | Got | Why |", "|---|---|---|---|"]
        for r in s.failures:
            exp = f"{r.row.intent} {r.row.room or r.row.person or r.row.facility}".strip()
            got = f"{r.intent} {r.room or r.person or r.facility}".strip()
            why = "; ".join(
                ([] if r.intent_ok else ["intent"])
                + ([] if r.verified_ok else [f"verified={r.verified}"])
                + r.problems
            )
            out.append(f"| {r.row.query.replace('|', '/')} | {exp} | {got} | {why or 'entity'} |")
    else:
        out.append("None.")
    return "\n".join(out) + "\n"


__all__ = ["EvalRow", "RowResult", "Score", "load_campus", "load_rows", "render_markdown",
    "run_all", "score"]  # fmt: skip
