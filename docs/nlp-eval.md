# Language chain evaluation (EVAL-NLP-001)

Run on 2026-12-25. Parser: fast path + rules (without the optional local model, C-07).
Set: `data/eval/nlp_queries.csv` (200 questions) on `data/eval/eval_campus.json`.

## How to read this score

- The first run of this set scored **89.7%** intent accuracy. The parser was then fixed
  (people with the same surname, misspelled names, `Z404`-style codes, "ne zaman",
  bare place words). Those fixes were made looking at THIS set, so the number below is
  optimistic. The honest check is new questions: the `human` rows (written by the team,
  not by the parser's author) and the next set.
- Two mistakes are left on purpose, not hidden: the dean's office asked by a Turkish
  word form ("dekanlık" vs "dekanlığı": suffix change) and a menu question
  ("yemekhanede bugün ne var") that needs information we do not have.
- The scores under Result are for fast path + rules only; the local model (C-07, optional)
  is compared in its own section below.

## With the local model (C-07)

Measured on 2026-12-26 on the same 200 questions: `qwen2.5:3b` in Ollama on an RTX 3060 laptop.
These numbers are written by hand; `tools/eval_nlp.py` does not run the model.

| Chain | Intent accuracy | `verified` correct | Hallucination rate |
|---|---|---|---|
| Rules only | 97.0% | 98.5% | 0.0% |
| Model asked first (first version, not kept) | 85.0% | - | 0.0% |
| Rules first, model only when they find nothing (in use) | 97.5% | 98.0% | 0.0% |

- The model was asked for 48 of the 200 questions; one answer took about 0.3 s (p95 of the whole
  chain 0.3 s) once the model is loaded. The first load takes about 80 s, so warm it before a demo.
- It adds one correct intent and loses a little on entities (F1 98.3% instead of 98.6%):
  a small gain.

## Result

| Measure | Value | Target |
|---|---|---|
| Intent accuracy | 97.0% | >= 95% |
| Entity F1 (room, person, kind) | 98.6% (P 99.3%, R 98.0%) | - |
| `verified` correct | 98.5% | - |
| Hallucination rate | 0.0% | 0% |
| Latency mean / p95 | 0.33 ms / 0.73 ms | fast path < 200 ms |

## Accuracy by group

Intent accuracy. `source` shows how the set was written: `synthetic` rows were written by
the same person who wrote the parser (easier than real users); `human` rows were written
by the team. Trust the `human` line more.

| lang | correct / total | accuracy |
|---|---|---|
| en | 90 / 91 | 98.9% |
| tr | 104 / 109 | 95.4% |

| category | correct / total | accuracy |
|---|---|---|
| accessible | 3 / 3 | 100.0% |
| ambiguous | 8 / 8 | 100.0% |
| code | 25 / 25 | 100.0% |
| correction | 2 / 2 | 100.0% |
| gap | 0 / 2 | 0.0% |
| hours | 17 / 18 | 94.4% |
| injection | 10 / 10 | 100.0% |
| kind | 16 / 17 | 94.1% |
| locate | 8 / 8 | 100.0% |
| name | 24 / 25 | 96.0% |
| noisy | 6 / 6 | 100.0% |
| nonexistent | 16 / 16 | 100.0% |
| out_of_scope | 21 / 22 | 95.5% |
| person | 14 / 14 | 100.0% |
| position | 1 / 1 | 100.0% |
| short | 7 / 7 | 100.0% |
| typo | 15 / 15 | 100.0% |
| via | 1 / 1 | 100.0% |

| source | correct / total | accuracy |
|---|---|---|
| human | 12 / 15 | 80.0% |
| synthetic | 182 / 185 | 98.4% |

## Confusion matrix

Rows: labelled intent. Columns: what the chain said.

| | find_person | general_info | locate | navigate | query_hours | unknown |
|---|---|---|---|---|---|---|
| **find_person** | 20 | 0 | 0 | 0 | 0 | 0 |
| **general_info** | 0 | 1 | 0 | 0 | 0 | 0 |
| **locate** | 0 | 0 | 8 | 0 | 0 | 0 |
| **navigate** | 0 | 0 | 0 | 121 | 0 | 4 |
| **query_hours** | 0 | 0 | 0 | 0 | 19 | 1 |
| **unknown** | 0 | 0 | 0 | 1 | 0 | 25 |

## Mistakes (6)

| Query | Labelled | Got | Why |
|---|---|---|---|
| ders eken biri için en yakın çıkış | navigate | unknown | intent |
| dekanlık saat kaçta kapanır | query_hours A-DEAN | unknown | intent; verified=False |
| yemekhanede bugün ne var | unknown | navigate facility | intent |
| Nearest restaurant | navigate facility | unknown | intent; verified=False |
| Havuz var mı? | navigate E-POOL | unknown | intent; verified=False |
| D2 deki hoca beni görmeden alt kata nasıl inerim | navigate | unknown | intent |
