# Language chain evaluation (EVAL-NLP-001)

Run on 2026-12-11. Parser: fast path + rules (no OpenAI yet, C-07 is on hold).
Set: `data/eval/nlp_queries.csv` (184 questions) on `data/eval/eval_campus.json`.

## How to read this score

- The first run of this set scored **89.7%** intent accuracy. The parser was then fixed
  (people with the same surname, misspelled names, `Z404`-style codes, "ne zaman",
  bare place words). Those fixes were made looking at THIS set, so the number below is
  optimistic. The honest check is new questions: the `human` rows (written by the team,
  not by the parser's author) and the next set.
- Two mistakes are left on purpose, not hidden: the dean's office asked by a Turkish
  word form ("dekanlık" vs "dekanlığı": suffix change) and a menu question
  ("yemekhanede bugün ne var") that needs information we do not have.
- The scores are for fast path + rules only. The OpenAI parser (C-07) is not built yet;
  the same set must be run on it for a comparison.

## Result

| Measure | Value | Target |
|---|---|---|
| Intent accuracy | 98.9% | >= 95% |
| Entity F1 (room, person, kind) | 99.3% (P 99.3%, R 99.3%) | - |
| `verified` correct | 99.5% | - |
| Hallucination rate | 0.0% | 0% |
| Latency mean / p95 | 0.31 ms / 0.72 ms | fast path < 200 ms |

## Accuracy by group

Intent accuracy. `source` shows how the set was written: `synthetic` rows were written by
the same person who wrote the parser (easier than real users); `human` rows were written
by the team. Trust the `human` line more.

| lang | correct / total | accuracy |
|---|---|---|
| en | 89 / 89 | 100.0% |
| tr | 93 / 95 | 97.9% |

| category | correct / total | accuracy |
|---|---|---|
| accessible | 3 / 3 | 100.0% |
| ambiguous | 8 / 8 | 100.0% |
| code | 23 / 23 | 100.0% |
| hours | 17 / 18 | 94.4% |
| injection | 10 / 10 | 100.0% |
| kind | 15 / 15 | 100.0% |
| locate | 8 / 8 | 100.0% |
| name | 23 / 23 | 100.0% |
| noisy | 6 / 6 | 100.0% |
| nonexistent | 14 / 14 | 100.0% |
| out_of_scope | 19 / 20 | 95.0% |
| person | 14 / 14 | 100.0% |
| short | 7 / 7 | 100.0% |
| typo | 15 / 15 | 100.0% |

| source | correct / total | accuracy |
|---|---|---|
| synthetic | 182 / 184 | 98.9% |

## Confusion matrix

Rows: labelled intent. Columns: what the chain said.

| | find_person | locate | navigate | query_hours | unknown |
|---|---|---|---|---|---|
| **find_person** | 20 | 0 | 0 | 0 | 0 |
| **locate** | 0 | 8 | 0 | 0 | 0 |
| **navigate** | 0 | 0 | 112 | 0 | 0 |
| **query_hours** | 0 | 0 | 0 | 19 | 1 |
| **unknown** | 0 | 0 | 1 | 0 | 23 |

## Mistakes (2)

| Query | Labelled | Got | Why |
|---|---|---|---|
| dekanlık saat kaçta kapanır | query_hours A-DEAN | unknown | intent; verified=False |
| yemekhanede bugün ne var | unknown | navigate facility | intent |
